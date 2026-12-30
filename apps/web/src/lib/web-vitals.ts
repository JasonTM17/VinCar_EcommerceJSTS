/**
 * Pure Core Web Vitals definitions, transport normalization and formatting.
 *
 * Transport values never contain floats:
 * - LCP, INP, FCP, TTFB: integer milliseconds, clamped 0..120000.
 * - CLS: integer milli-units (Math.round(cls * 1000)), clamped 0..120000
 *   (i.e. 0.000..120.000 CLS).
 *
 * Thresholds follow web.dev's Core Web Vitals bands (2025):
 * - LCP: good <= 2500 ms, poor > 4000 ms
 * - INP: good <= 200 ms, poor > 500 ms
 * - CLS: good <= 0.1 (100 milli-units), poor > 0.25 (250 milli-units)
 * - FCP: good <= 1800 ms, poor > 3000 ms
 * - TTFB: good <= 800 ms, poor > 1800 ms
 */

export const VITAL_METRICS = ["lcp", "inp", "cls", "fcp", "ttfb"] as const;
export type VitalMetric = (typeof VITAL_METRICS)[number];

export const VITAL_RATINGS = ["good", "needs_improvement", "poor"] as const;
export type VitalRating = (typeof VITAL_RATINGS)[number];

export const VITAL_MAX_VALUE = 120_000;

export type VitalThresholds = {
  /** Upper bound (inclusive) of the "good" band, in transport units. */
  good: number;
  /** Lower bound (exclusive) of the "poor" band, in transport units. */
  poor: number;
  /** Transport unit for documentation/formatting. */
  unit: "ms" | "cls_milli";
};

export const VITAL_THRESHOLDS: Record<VitalMetric, VitalThresholds> = {
  lcp: { good: 2500, poor: 4000, unit: "ms" },
  inp: { good: 200, poor: 500, unit: "ms" },
  cls: { good: 100, poor: 250, unit: "cls_milli" },
  fcp: { good: 1800, poor: 3000, unit: "ms" },
  ttfb: { good: 800, poor: 1800, unit: "ms" },
};

const VITAL_METRIC_SET = new Set<string>(VITAL_METRICS);
const VITAL_RATING_SET = new Set<string>(VITAL_RATINGS);

export function isVitalMetric(value: unknown): value is VitalMetric {
  return typeof value === "string" && VITAL_METRIC_SET.has(value);
}

export function isVitalRating(value: unknown): value is VitalRating {
  return typeof value === "string" && VITAL_RATING_SET.has(value);
}

/**
 * Normalizes a raw metric value to its integer transport form.
 * - Non-numeric, NaN and +/-Infinity values are rejected (null).
 * - Finite values are rounded then clamped to 0..120000.
 * - CLS is scaled to milli-units before rounding.
 */
export function normalizeVitalValue(metric: string, rawValue: unknown): number | null {
  if (!isVitalMetric(metric)) return null;
  if (typeof rawValue !== "number" || !Number.isFinite(rawValue)) return null;

  const maxRaw = VITAL_THRESHOLDS[metric].unit === "cls_milli" ? VITAL_MAX_VALUE / 1000 : VITAL_MAX_VALUE;
  if (rawValue <= 0) return 0;
  if (rawValue >= maxRaw) return VITAL_MAX_VALUE;

  const scaled = VITAL_THRESHOLDS[metric].unit === "cls_milli" ? rawValue * 1000 : rawValue;
  const rounded = Math.round(scaled);
  if (!Number.isFinite(rounded)) return VITAL_MAX_VALUE;
  return Math.min(VITAL_MAX_VALUE, Math.max(0, rounded));
}

/** Rates a normalized integer transport value against its metric thresholds. */
export function rateVital(metric: string, normalizedValue: unknown): VitalRating | null {
  if (!isVitalMetric(metric)) return null;
  if (
    typeof normalizedValue !== "number" ||
    !Number.isInteger(normalizedValue) ||
    normalizedValue < 0 ||
    normalizedValue > VITAL_MAX_VALUE
  ) {
    return null;
  }
  const { good, poor } = VITAL_THRESHOLDS[metric];
  if (normalizedValue <= good) return "good";
  if (normalizedValue > poor) return "poor";
  return "needs_improvement";
}

export type VitalPayload = {
  metric: VitalMetric;
  value: number;
  rating: VitalRating;
};

/**
 * Builds the exact allowlisted payload emitted by WebVitals -> track("web_vital").
 * Returns null for invalid metrics or non-finite/non-numeric samples.
 */
export function buildVitalPayload(metric: string, rawValue: unknown): VitalPayload | null {
  if (!isVitalMetric(metric)) return null;
  const value = normalizeVitalValue(metric, rawValue);
  if (value === null) return null;
  const rating = rateVital(metric, value);
  if (rating === null) return null;
  return { metric, value, rating };
}

/**
 * Formats a normalized transport value for logs/tables (display only).
 * Returns null when the metric/value pair is not a valid transport value.
 */
export function formatVitalValue(metric: string, value: unknown): string | null {
  if (!isVitalMetric(metric)) return null;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > VITAL_MAX_VALUE) {
    return null;
  }
  if (VITAL_THRESHOLDS[metric].unit === "cls_milli") {
    return (value / 1000).toFixed(3);
  }
  return value < 1000 ? `${value} ms` : `${(value / 1000).toFixed(2)} s`;
}

/* -------------------------------------------------------------------------- */
/* Consent-gated, per-page-view collector (environment-injected for tests).   */
/* -------------------------------------------------------------------------- */

const VITAL_CLS_SESSION_GAP_MS = 1000;
const VITAL_CLS_SESSION_MAX_MS = 5000;

type PaintEntry = PerformanceEntry & { name?: unknown };
type LayoutShiftEntry = PerformanceEntry & { value?: unknown; hadRecentInput?: unknown };
type EventTimingEntry = PerformanceEntry & { interactionId?: unknown };

/**
 * Browser runtime surface used by `createVitalsCollector`. The React component
 * supplies the real PerformanceObserver/DOM implementation; unit tests supply
 * a deterministic fake. `observe` must never replay entries from before the
 * observer call (production uses `buffered: false`) — collection starts only
 * after measurement consent AND the growthEvents flag are ready.
 */
export type VitalsCollectorRuntime = {
  now(): number;
  readEntries(type: string): PerformanceEntry[];
  observe(type: string, onEntries: (entries: PerformanceEntry[]) => void): (() => void) | null;
  onPageHide(listener: () => void): () => void;
  onVisibilityHidden(listener: () => void): () => void;
  listenInteractions(listener: () => void): () => void;
  schedulePaint(callback: () => void): () => void;
  legacyTtfb?(): number | undefined;
};

export type VitalsCollectorDeps = {
  runtime: VitalsCollectorRuntime;
  /** Snapshot of `measurementReady() && allowed("measure")`. */
  isActive: () => boolean;
  /** Sends the allowlisted payload (`track("web_vital", payload)`); returns success. */
  emit: (payload: VitalPayload) => boolean;
};

export type VitalsCollector = {
  /**
   * Starts collecting only if active. `captureExisting` is true only when the
   * collector starts on the initial mount while consent+flag are already
   * active; delayed consent / flag-ready activation must keep it false so
   * pre-consent/pre-ready entries are never replayed.
   */
  start(options?: { captureExisting?: boolean }): void;
  stop(): void;
  readonly running: boolean;
};

/**
 * Creates one collector instance per page view. `stop()` discards every local
 * observation and unobserved aggregate (raw values are never queued for a
 * later flush); `emit` failures drop the sample. The emitted set prevents
 * duplicate metric events within the same page view, including across a
 * consent withdraw -> re-grant cycle.
 */
export function createVitalsCollector(deps: VitalsCollectorDeps): VitalsCollector {
  const { runtime, isActive, emit } = deps;
  const emitted = new Set<VitalMetric>();
  let stopCurrent: (() => void) | null = null;
  let running = false;

  const start = (options: { captureExisting?: boolean } = {}) => {
    const captureExisting = options.captureExisting === true;
    if (running || !isActive()) return;

    let active = true;
    const disposers: Array<() => void> = [];
    const pendingFallbacks = new Set<() => void>();

    const emitMetric = (metric: VitalMetric, raw: number) => {
      if (!active || !isActive() || emitted.has(metric)) return;
      const payload = buildVitalPayload(metric, raw);
      if (!payload) return;
      if (emit(payload)) emitted.add(metric);
      // If emit refuses/fails (e.g. flag raced off), the sample is discarded:
      // raw pre-consent/pre-ready values are never queued for a later flush.
    };

    const observe = (type: string, onEntries: (entries: PerformanceEntry[]) => void): (() => void) | null => {
      let stopObserver: (() => void) | null = null;
      try {
        stopObserver = runtime.observe(type, (entries) => {
          if (!active) return;
          try {
            onEntries(entries);
          } catch {
            // Collector failures must never affect the storefront.
          }
        });
      } catch {
        stopObserver = null;
      }
      if (!stopObserver) return null;
      const dispose = () => {
        try {
          stopObserver?.();
        } catch {
          // Observer already disconnected.
        }
      };
      disposers.push(dispose);
      return dispose;
    };

    // --- TTFB: only captured when starting active on the initial mount ---
    if (captureExisting) {
      let ttfb: number | undefined;
      const navigation = runtime.readEntries("navigation")[0] as
        | (PerformanceEntry & { responseStart?: unknown })
        | undefined;
      if (
        navigation &&
        typeof navigation.responseStart === "number" &&
        Number.isFinite(navigation.responseStart) &&
        navigation.responseStart > 0
      ) {
        ttfb = navigation.responseStart;
      } else if (runtime.legacyTtfb) {
        try {
          const legacy = runtime.legacyTtfb();
          if (typeof legacy === "number" && Number.isFinite(legacy) && legacy > 0) ttfb = legacy;
        } catch {
          // Deprecated timing API unavailable.
        }
      }
      if (ttfb !== undefined) emitMetric("ttfb", ttfb);
    }

    // --- FCP ---
    const recordPaint = (entries: PerformanceEntry[]) => {
      for (const entry of entries) {
        const paint = entry as PaintEntry;
        if (paint.name !== "first-contentful-paint") continue;
        if (typeof paint.startTime === "number" && Number.isFinite(paint.startTime) && paint.startTime >= 0) {
          emitMetric("fcp", paint.startTime);
        }
      }
    };
    if (captureExisting) recordPaint(runtime.readEntries("paint"));
    observe("paint", recordPaint);

    // --- LCP (finalized on page hide) ---
    let lcpRaw: number | undefined;
    const recordLcp = (entries: PerformanceEntry[]) => {
      for (const entry of entries) {
        if (typeof entry.startTime === "number" && Number.isFinite(entry.startTime) && entry.startTime >= 0) {
          lcpRaw = entry.startTime;
        }
      }
    };
    if (captureExisting) recordLcp(runtime.readEntries("largest-contentful-paint"));
    observe("largest-contentful-paint", recordLcp);

    // --- CLS (session windows, finalized on page hide) ---
    let clsMax = 0;
    let clsObserved = false;
    let clsWindow: { value: number; start: number; last: number } | null = null;
    const recordLayoutShifts = (entries: PerformanceEntry[]) => {
      for (const entry of entries) {
        const shift = entry as LayoutShiftEntry;
        if (shift.hadRecentInput === true) continue;
        if (typeof shift.value !== "number" || !Number.isFinite(shift.value) || shift.value <= 0) continue;
        clsObserved = true;
        const start =
          typeof shift.startTime === "number" && Number.isFinite(shift.startTime) ? shift.startTime : 0;
        if (
          clsWindow &&
          start - clsWindow.last < VITAL_CLS_SESSION_GAP_MS &&
          start - clsWindow.start < VITAL_CLS_SESSION_MAX_MS
        ) {
          clsWindow.value += shift.value;
          clsWindow.last = start;
        } else {
          clsWindow = { value: shift.value, start, last: start };
        }
        if (clsWindow !== null && clsWindow.value > clsMax) clsMax = clsWindow.value;
      }
    };
    if (captureExisting) {
      const existingShifts = runtime.readEntries("layout-shift");
      if (existingShifts.length > 0) recordLayoutShifts(existingShifts);
    }
    observe("layout-shift", recordLayoutShifts);

    // --- INP (approximate maximum interaction duration, finalized on hide) ---
    let inpMax: number | undefined;
    const noteInteraction = (duration: number) => {
      if (!Number.isFinite(duration) || duration < 0) return;
      if (inpMax === undefined || duration > inpMax) inpMax = duration;
    };
    const recordEventTiming = (entries: PerformanceEntry[]) => {
      for (const entry of entries) {
        const event = entry as EventTimingEntry;
        if (typeof event.interactionId !== "number" || event.interactionId <= 0) continue;
        if (typeof event.duration !== "number") continue;
        noteInteraction(event.duration);
      }
    };
    const recordFirstInput = (entries: PerformanceEntry[]) => {
      for (const entry of entries) {
        if (typeof entry.duration === "number") noteInteraction(entry.duration);
      }
    };

    const eventStop = observe("event", recordEventTiming);
    if (eventStop !== null) {
      if (captureExisting) recordEventTiming(runtime.readEntries("event"));
    } else {
      if (captureExisting) recordFirstInput(runtime.readEntries("first-input"));
      observe("first-input", recordFirstInput);
      // Fallback interaction approximation for browsers without Event Timing:
      // measure DOM interaction dispatch to the next paint frame.
      let stopInteractions: (() => void) | null = null;
      try {
        stopInteractions = runtime.listenInteractions(() => {
          if (!active) return;
          const started = runtime.now();
          let settled = false;
          const cancel = runtime.schedulePaint(() => {
            settled = true;
            pendingFallbacks.delete(cancel);
            if (!active) return;
            noteInteraction(runtime.now() - started);
          });
          if (!settled) pendingFallbacks.add(cancel);
        });
      } catch {
        stopInteractions = null;
      }
      if (stopInteractions) {
        const disposeInteractions = stopInteractions;
        disposers.push(() => {
          try {
            disposeInteractions();
          } catch {
            // Listener already removed.
          }
        });
      }
    }

    const finalizeEnd = () => {
      if (!active) return;
      // Take and clear the aggregates before attempting to send: if consent/
      // flag raced off or emit refused, the raw samples are discarded rather
      // than kept for a later pagehide/visibility flush.
      const lcp = lcpRaw;
      const cls = clsObserved ? clsMax : undefined;
      const inp = inpMax;
      lcpRaw = undefined;
      clsObserved = false;
      clsWindow = null;
      clsMax = 0;
      inpMax = undefined;
      if (!isActive()) return;
      if (lcp !== undefined) emitMetric("lcp", lcp);
      if (cls !== undefined) emitMetric("cls", cls);
      if (inp !== undefined) emitMetric("inp", inp);
    };

    disposers.push(runtime.onVisibilityHidden(finalizeEnd));
    disposers.push(runtime.onPageHide(finalizeEnd));

    const stop = () => {
      if (!active) return;
      active = false;
      running = false;
      stopCurrent = null;
      for (const dispose of disposers.splice(0)) {
        try {
          dispose();
        } catch {
          // Listener/observer already disposed.
        }
      }
      for (const cancel of Array.from(pendingFallbacks)) {
        try {
          cancel();
        } catch {
          // Timer/frame already cancelled.
        }
      }
      pendingFallbacks.clear();
    };

    running = true;
    stopCurrent = stop;
  };

  const stop = () => {
    stopCurrent?.();
  };

  return {
    start,
    stop,
    get running() {
      return running;
    },
  };
}
