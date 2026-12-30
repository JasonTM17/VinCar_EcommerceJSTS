"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { allowed, GROWTH_READY_EVENT, measurementReady, track } from "@/lib/growth-events";
import { createVitalsCollector, type VitalsCollectorRuntime } from "@/lib/web-vitals";

/**
 * Lightweight Core Web Vitals collector (no dependencies).
 *
 * Privacy / capture-time gate:
 * - Collection only starts when `measurementReady()` (growthEvents flag enabled)
 *   AND `allowed("measure")` (existing measurement consent) are both true.
 * - Observers use `buffered: false`; metrics observed while consent/flag are off
 *   are never captured, queued, or flushed later. Consent withdrawal or flag-off
 *   stops observers and discards local aggregates.
 * - No raw performance entries leave the page; only allowlisted `web_vital`
 *   payloads via growth-events `track("web_vital", payload)`.
 *
 * Page-view / route lifecycle:
 * - One collector instance per `pathname` effect. Client-side route changes
 *   dispose the previous observers/listeners and start a fresh page-view
 *   collector (with the once-per-metric emitted set reset).
 * - FCP and TTFB are initial-document metrics: they are only read when the
 *   collector mounts already active on the initial document; client-side route
 *   changes and delayed activation never replay them. LCP/CLS/INP finalize on
 *   pagehide / visibilitychange(hidden) for the current route.
 * - INP is approximate: max Event Timing `duration` among entries with an
 *   interactionId (upper-bound proxy, not the standard 98th percentile).
 *   Without Event Timing it falls back to first-input plus pointerdown/click/
 *   keydown latency to the next animation frame.
 */

const FALLBACK_INTERACTION_EVENTS = ["pointerdown", "click", "keydown"] as const;

function safeNow(): number {
  try {
    return performance.now();
  } catch {
    return 0;
  }
}

function readEntries(type: string): PerformanceEntry[] {
  try {
    if (typeof performance.getEntriesByType !== "function") return [];
    const entries = performance.getEntriesByType(type);
    return Array.isArray(entries) ? entries : [];
  } catch {
    return [];
  }
}

function createBrowserVitalsRuntime(): VitalsCollectorRuntime {
  const supportedEntryTypes = (() => {
    try {
      if (typeof PerformanceObserver === "undefined") return null;
      const types = PerformanceObserver.supportedEntryTypes;
      return Array.isArray(types) ? types : null;
    } catch {
      return null;
    }
  })();

  const supportsEntryType = (type: string): boolean =>
    supportedEntryTypes === null || supportedEntryTypes.includes(type);

  return {
    now: () => safeNow(),
    readEntries,
    observe: (type, onEntries) => {
      if (typeof PerformanceObserver === "undefined" || !supportsEntryType(type)) return null;
      try {
        const observer = new PerformanceObserver((list) => {
          try {
            onEntries(list.getEntries());
          } catch {
            // Collector failures must never affect the storefront.
          }
        });
        // Never replay entries captured before measurement became active.
        observer.observe({ type, buffered: false });
        return () => {
          try {
            observer.disconnect();
          } catch {
            // Observer already disconnected.
          }
        };
      } catch {
        return null;
      }
    },
    onPageHide: (listener) => {
      window.addEventListener("pagehide", listener);
      return () => window.removeEventListener("pagehide", listener);
    },
    onVisibilityHidden: (listener) => {
      const onChange = () => {
        try {
          if (document.visibilityState === "hidden") listener();
        } catch {
          // Ignore document visibility failures.
        }
      };
      document.addEventListener("visibilitychange", onChange);
      return () => document.removeEventListener("visibilitychange", onChange);
    },
    listenInteractions: (listener) => {
      for (const eventType of FALLBACK_INTERACTION_EVENTS) {
        window.addEventListener(eventType, listener, { passive: true, capture: true });
      }
      return () => {
        for (const eventType of FALLBACK_INTERACTION_EVENTS) {
          window.removeEventListener(eventType, listener, { capture: true } as EventListenerOptions);
        }
      };
    },
    schedulePaint: (callback) => {
      let rafId = 0;
      let timeoutId = 0;
      let cancelled = false;
      const run = () => {
        if (cancelled) return;
        callback();
      };
      if (typeof window.requestAnimationFrame === "function") {
        rafId = window.requestAnimationFrame(() => {
          timeoutId = window.setTimeout(run, 0);
        });
      } else {
        timeoutId = window.setTimeout(run, 0);
      }
      return () => {
        cancelled = true;
        if (rafId) window.cancelAnimationFrame(rafId);
        if (timeoutId) window.clearTimeout(timeoutId);
      };
    },
    legacyTtfb: () => {
      try {
        const timing = performance.timing;
        if (timing && timing.responseStart > 0 && timing.navigationStart > 0) {
          return timing.responseStart - timing.navigationStart;
        }
      } catch {
        // Deprecated timing API unavailable.
      }
      return undefined;
    },
  };
}

export function WebVitals() {
  const pathname = usePathname() ?? "/";
  const lastPathRef = useRef<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined" || typeof performance === "undefined") return;

    const initialDocument = lastPathRef.current === null;
    lastPathRef.current = pathname;
    const isActive = () => measurementReady() && allowed("measure");
    const runtime = createBrowserVitalsRuntime();
    const collector = createVitalsCollector({
      runtime,
      isActive,
      emit: (payload) => track("web_vital", payload),
    });
    let disposed = false;

    // Start only when consent + flag are ready. Existing paint/navigation
    // entries are read only on the initial document mount; delayed activation
    // (GROWTH_READY_EVENT / ev-preferences) and route changes discard them.
    if (isActive()) collector.start({ captureExisting: initialDocument });

    const sync = () => {
      if (disposed) return;
      if (isActive()) {
        if (!collector.running) collector.start({ captureExisting: false });
      } else {
        collector.stop();
      }
    };
    window.addEventListener(GROWTH_READY_EVENT, sync);
    window.addEventListener("ev-preferences", sync);

    return () => {
      disposed = true;
      window.removeEventListener(GROWTH_READY_EVENT, sync);
      window.removeEventListener("ev-preferences", sync);
      collector.stop();
    };
  }, [pathname]);

  return null;
}
