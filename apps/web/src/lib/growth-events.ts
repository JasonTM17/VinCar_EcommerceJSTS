import { STORAGE_KEYS } from "./storage-keys.ts";
import { VITAL_METRICS, VITAL_RATINGS, VITAL_MAX_VALUE } from "./web-vitals.ts";

export { VITAL_METRICS, VITAL_RATINGS };

const CONSENT_MEASURE = "ev.measure";
const CONSENT_PERSONAL = "ev.personal";
const JOURNEY_KEY = "ev.journey";
const RECENT_KEY = "ev.recent";
const RESUME_KEY = "ev.resume";
const RESUME_HIDDEN_KEY = "ev.resume_hidden";
const FINDER_KEY = "ev.finder";
export const EXPERIMENT_MARKS_KEY = "ev.experiment_impressions";

export const GROWTH_SESSION_IDLE_MS = 30 * 60 * 1000;
export const GROWTH_READY_EVENT = "ev-growth-enabled";
/** Fired after `track()` persists a growth session so experiment arms can sync. */
export const GROWTH_SESSION_EVENT = "ev-growth-session";

const UUID_PATTERN = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const TOKEN_PATTERN = /^[a-z][a-z0-9_-]{0,63}$/i;
const RESULT_VALUES = new Set([
  "draft",
  "compare",
  "recent",
  "default",
  "guided",
  "text",
  "energy",
  "full",
  "control",
  "personal",
]);
const GROUP_VALUES = new Set(["control", "personal", "variant"]);
const TRACK_KINDS = new Set([
  "session_start",
  "vehicle_view",
  "showroom_3d_open",
  "finance_calculated",
  "test_drive_start",
  "finder_start",
  "finder_complete",
  "finder_step",
  "finder_result_click",
  "tco_calculated",
  "tco_share",
  "garage_saved",
  "alert_enabled",
  "resume_impression",
  "resume_click",
  "pdp_cta_impression",
  "pdp_cta_click",
  "voucher_offer_impression",
  "voucher_offer_click",
  "price_alert_open",
  "price_alert_test_drive_click",
  "web_vital",
]);
const VITAL_METRIC_VALUES = new Set<string>(VITAL_METRICS);
const VITAL_RATING_VALUES = new Set<string>(VITAL_RATINGS);

let measurementEnabled = false;
let pending: Promise<void> = Promise.resolve();
let inflight: AbortController | null = null;

const endpoint =
  (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api/v1") + "/growth/events";

function safeToken(value: unknown): string {
  return typeof value === "string" && TOKEN_PATTERN.test(value) ? value : "";
}

function readStorage(kind: "local" | "session", key: string): string | null {
  try {
    const storage = kind === "local" ? localStorage : sessionStorage;
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(kind: "local" | "session", key: string, value: string): boolean {
  try {
    const storage = kind === "local" ? localStorage : sessionStorage;
    storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function removeStorage(kind: "local" | "session", key: string): void {
  try {
    const storage = kind === "local" ? localStorage : sessionStorage;
    storage.removeItem(key);
  } catch {
    // Storage can be unavailable (private mode/quota); consent stays off and calls are no-ops.
  }
}

export function allowed(type: "measure" | "personal"): boolean {
  return readStorage("local", type === "measure" ? CONSENT_MEASURE : CONSENT_PERSONAL) === "yes";
}

function abortInflight(): void {
  inflight?.abort();
  inflight = null;
}

export function clearJourney(): void {
  abortInflight();
  removeStorage("session", JOURNEY_KEY);
  removeStorage("session", RESUME_KEY);
  removeStorage("session", RESUME_HIDDEN_KEY);
  removeStorage("session", FINDER_KEY);
  removeStorage("session", EXPERIMENT_MARKS_KEY);
  removeStorage("local", RECENT_KEY);
  try {
    window.dispatchEvent(new Event("ev-reset"));
  } catch {
    // No window (SSR/tests without a global window): storage cleanup still ran.
  }
}

export function choose(type: "measure" | "personal", yes: boolean): void {
  const key = type === "measure" ? CONSENT_MEASURE : CONSENT_PERSONAL;
  writeStorage("local", key, yes ? "yes" : "no");
  if (!yes && type === "measure") {
    abortInflight();
    removeStorage("session", JOURNEY_KEY);
    removeStorage("session", RESUME_KEY);
    removeStorage("session", RESUME_HIDDEN_KEY);
    removeStorage("session", FINDER_KEY);
    removeStorage("session", EXPERIMENT_MARKS_KEY);
  }
  if (!yes && type === "personal") {
    removeStorage("local", RECENT_KEY);
    removeStorage("session", RESUME_HIDDEN_KEY);
    removeStorage("session", FINDER_KEY);
  }
  try {
    window.dispatchEvent(new Event("ev-preferences"));
  } catch {
    // Best-effort cross-component notification.
  }
}

export function enableMeasurement(value: boolean): void {
  const changed = measurementEnabled !== value;
  measurementEnabled = value;
  if (!value) abortInflight();
  if (!changed) return;
  try {
    window.dispatchEvent(new Event(GROWTH_READY_EVENT));
  } catch {
    // No window: module state still updated for later client calls.
  }
}

/** True only while the growthEvents flag has enabled measurement this page load. */
export function measurementReady(): boolean {
  return measurementEnabled;
}

export function growthSession(): string | undefined {
  if (!measurementEnabled || !allowed("measure")) return undefined;
  try {
    const raw = sessionStorage.getItem(JOURNEY_KEY);
    if (!raw) return undefined;
    const state = JSON.parse(raw) as { id?: unknown; time?: unknown };
    if (
      typeof state.id !== "string" ||
      !UUID_PATTERN.test(state.id) ||
      typeof state.time !== "number" ||
      !Number.isFinite(state.time) ||
      state.time > Date.now() + 60_000 ||
      Date.now() - state.time >= GROWTH_SESSION_IDLE_MS
    ) {
      return undefined;
    }
    return state.id;
  } catch {
    return undefined;
  }
}

export function journeyHeaders(): Record<string, string> {
  const session = growthSession();
  return session ? { "x-growth-session": session } : {};
}

function cleanEventInfo(kind: string, info: Record<string, unknown>): Record<string, string | number> {
  const cleaned: Record<string, string | number> = {};
  for (const field of ["model", "trimId"] as const) {
    const value = safeToken(info[field]);
    if (value) cleaned[field] = value;
  }
  for (const [field, max] of [
    ["position", 100],
    ["duration", 3_600_000],
    ["count", 100],
  ] as const) {
    const value = info[field];
    if (Number.isInteger(value) && (value as number) >= 0 && (value as number) <= max) {
      cleaned[field] = value as number;
    }
  }
  if (typeof info.result === "string" && RESULT_VALUES.has(info.result)) cleaned.result = info.result;
  if (typeof info.group === "string" && GROUP_VALUES.has(info.group)) cleaned.group = info.group;
  if (kind === "web_vital") {
    // Vital details are strictly allowlisted and never carry free text/URLs.
    // Values are normalized client-side to integers 0..120000 (CLS in milli-units).
    if (typeof info.metric === "string" && VITAL_METRIC_VALUES.has(info.metric)) cleaned.metric = info.metric;
    if (Number.isInteger(info.value) && (info.value as number) >= 0 && (info.value as number) <= VITAL_MAX_VALUE) {
      cleaned.value = info.value as number;
    }
    if (typeof info.rating === "string" && VITAL_RATING_VALUES.has(info.rating)) cleaned.rating = info.rating;
  }
  return cleaned;
}

function campaignFromUrl(): string {
  try {
    const params = new URLSearchParams(location.search);
    const fromUrl = params.get("utm_campaign") || params.get("campaign") || "";
    if (TOKEN_PATTERN.test(fromUrl)) return fromUrl;
  } catch {
    // Fall through to the last verified campaign captured by CampaignCapture.
  }
  const stored = readStorage("local", STORAGE_KEYS.utmCampaign);
  return stored && TOKEN_PATTERN.test(stored) ? stored : "";
}

function urlTag(name: string): string {
  try {
    const value = new URLSearchParams(location.search).get(name) || "";
    return TOKEN_PATTERN.test(value) ? value : "";
  } catch {
    return "";
  }
}

/**
 * Fire-and-forget measurement: respects the consent switch, never blocks the
 * UI, retries at most once with the identical event ids, and stops on a
 * non-5xx answer (including the server's 404 when growthEvents is off).
 */
export function track(kind: string, info: Record<string, unknown> = {}): boolean {
  if (!TRACK_KINDS.has(kind) || !measurementEnabled || !allowed("measure")) return false;
  try {
    const prior = growthSession();
    const session = prior || crypto.randomUUID();
    if (!writeStorage("session", JOURNEY_KEY, JSON.stringify({ id: session, time: Date.now() }))) return false;
    try {
      window.dispatchEvent(new Event(GROWTH_SESSION_EVENT));
    } catch {
      // No window (SSR/tests without a global window): the session was still persisted.
    }

    const events: Array<Record<string, unknown>> = prior
      ? []
      : [{ id: crypto.randomUUID(), kind: "session_start" }];
    if (kind !== "session_start") {
      events.push({ ...cleanEventInfo(kind, info), id: crypto.randomUUID(), kind });
    }
    if (!events.length) return true;

    const body = JSON.stringify({
      session,
      events,
      source: urlTag("utm_source"),
      medium: urlTag("utm_medium"),
      campaign: campaignFromUrl(),
      device: innerWidth < 768 ? "mobile" : "desktop",
    });

    pending = pending
      .then(async () => {
        for (let attempt = 0; attempt < 2 && growthSession() === session; attempt += 1) {
          const controller = new AbortController();
          inflight = controller;
          const timeout = setTimeout(() => controller.abort(), 3_500);
          try {
            const response = await fetch(endpoint, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body,
              keepalive: true,
              signal: controller.signal,
            });
            if (response.status < 500) {
              // A 400 means the server does not know this session (for example
              // it was created locally while growthEvents was off, or the first
              // send never reached the server). Drop it so the next event starts
              // fresh with session_start instead of repeating 400s until idle.
              if (response.status === 400 && growthSession() === session) {
                removeStorage("session", JOURNEY_KEY);
              }
              return;
            }
          } catch {
            // Offline/timeout/aborted: retry once only if consent and session still match.
          } finally {
            clearTimeout(timeout);
            if (inflight === controller) inflight = null;
          }
        }
        // The initial event of a fresh session never reached the server: clear
        // the local id so the next event can bootstrap with session_start.
        if (!prior && growthSession() === session) removeStorage("session", JOURNEY_KEY);
      })
      .catch(() => undefined);
    return true;
  } catch {
    // Storage/crypto/location failures must never break the storefront.
    return false;
  }
}

/** Test-only reset of module-level queued work between isolated test cases. */
export function resetGrowthRuntimeForTests(): void {
  abortInflight();
  pending = Promise.resolve();
  measurementEnabled = false;
  removeStorage("session", JOURNEY_KEY);
  removeStorage("session", RESUME_KEY);
  removeStorage("session", RESUME_HIDDEN_KEY);
  removeStorage("session", FINDER_KEY);
  removeStorage("session", EXPERIMENT_MARKS_KEY);
  removeStorage("local", CONSENT_MEASURE);
  removeStorage("local", CONSENT_PERSONAL);
  removeStorage("local", RECENT_KEY);
}
