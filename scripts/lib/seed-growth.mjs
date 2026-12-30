/**
 * Pure, deterministic planning helpers for the production growth seed.
 *
 * Nothing in this module touches the database, filesystem or network. The CLI
 * script reads rows from Prisma, passes them in, and writes only the plan
 * returned here. Session/event ids are derived from the session index so a
 * rerun converges on the same namespace, and every random-looking choice comes
 * from a deterministic PRNG so a dry run matches the applied plan.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { parseSeedEnv } from "./seed-env.mjs";

export const SESSION_BASE_COUNT = 600;
export const SESSION_SPAN_DAYS = 45;
export const SEED_GROWTH_PREFIX = "seed-growth-";
export const GARAGE_DRAFT_PREFIX = `${SEED_GROWTH_PREFIX}draft-`;
export const PRICE_WATCH_PREFIX = `${SEED_GROWTH_PREFIX}watch-`;

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const DATABASE_ENV_KEYS = ["DATABASE_URL", "DATABASE_URL_UNPOOLED"];
const ALLOWED_RESULTS = new Set([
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

function digestHex(value) {
  return createHash("sha256").update(value).digest("hex");
}

/** Only DATABASE_URL and DATABASE_URL_UNPOOLED are ever taken from an env file. */
export function parseDatabaseEnv(text) {
  const parsed = parseSeedEnv(text, { prefix: "" });
  const out = {};
  for (const key of DATABASE_ENV_KEYS) {
    if (typeof parsed[key] === "string" && parsed[key] !== "") out[key] = parsed[key];
  }
  return out;
}

/** Fill missing DATABASE_URL* keys without overriding a value from the shell. */
export function applyDatabaseEnv(parsed, env) {
  const applied = [];
  for (const [key, value] of Object.entries(parsed)) {
    if (!DATABASE_ENV_KEYS.includes(key) || typeof value !== "string" || value === "") continue;
    if (env[key] !== undefined && env[key] !== "") continue;
    env[key] = value;
    applied.push(key);
  }
  return applied;
}

/**
 * Read an env file for the two database keys only. Returns the applied key
 * names (never the values) so the caller can report errors without leaking
 * credentials.
 */
export function loadDatabaseEnvFile({ root, file = ".env", env, fs = { existsSync, readFileSync } }) {
  const path = isAbsolute(file) ? file : resolve(root, file);
  if (!fs.existsSync(path)) return { path, found: false, applied: [] };
  const applied = applyDatabaseEnv(parseDatabaseEnv(fs.readFileSync(path, "utf8")), env);
  return { path, found: true, applied };
}

/** Deterministic UUIDv4-formatted id derived from the session index. */
export function sessionIdFor(index) {
  const hex = digestHex(`${SEED_GROWTH_PREFIX}session:${index}`).slice(0, 32).split("");
  hex[12] = "4";
  hex[16] = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8).join("")}-${hex.slice(8, 12).join("")}-${hex.slice(12, 16).join("")}-${hex.slice(16, 20).join("")}-${hex.slice(20).join("")}`;
}

/** Non-start events use our own deterministic `seed-growth-*` namespace. */
export function eventIdFor(sessionIndex, ordinal) {
  return `${SEED_GROWTH_PREFIX}ev-${sessionIndex}-${ordinal}`;
}

/** Mirrors POST /growth/events, which stores the start event as `start:<session>`. */
export function sessionStartEventId(sessionId) {
  return `start:${sessionId}`;
}

/** Small deterministic PRNG (mulberry32); no Math.random anywhere in the seed. */
export function createRng(seed) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function rngFor(index, salt) {
  const digest = createHash("sha256").update(`${SEED_GROWTH_PREFIX}rng:${salt}:${index}`).digest();
  return createRng(digest.readUInt32BE(0));
}

function nowMsOf(now) {
  return now instanceof Date ? now.getTime() : Number(now);
}

function chunkPick(list, index, offset = 0) {
  return list[(index + offset) % list.length];
}

const SOURCE_POOL = [
  "facebook",
  "facebook",
  "facebook",
  "google",
  "google",
  "google",
  "direct",
  "direct",
  "direct",
  "zalo",
  "facebook",
  "google",
  "direct",
  "zalo",
  "facebook",
  "google",
  "direct",
  "direct",
  "facebook",
  "zalo",
];
const SOURCE_MEDIA = {
  facebook: ["paid_social", "cpc", "social", ""],
  google: ["cpc", "organic", "display", ""],
  direct: ["", "", "referral", "qr"],
  zalo: ["social", "cpc", "message", ""],
};
const CAMPAIGN_POOL = ["", "SEED27C1", "", "SEED27C4", "SEED27C2", "", "SEED27C3", "", "SEED27C1", ""];
const PERSONAL_RESULTS = ["draft", "draft", "compare", "compare", "recent", "recent", "recent"];

function flattenTrims(catalog) {
  const flat = [];
  for (const model of catalog?.models ?? []) {
    if (!model || typeof model.slug !== "string" || !model.slug) continue;
    if (model.status && model.status !== "PUBLISHED") continue;
    for (const trim of model.trims ?? []) {
      if (!trim || typeof trim.id !== "string" || !trim.id) continue;
      flat.push({
        modelId: typeof model.id === "string" ? model.id : null,
        modelSlug: model.slug,
        trimId: trim.id,
        trim,
      });
    }
  }
  return flat;
}

/**
 * Build the deterministic GrowthSession + GrowthEvent rows. Sessions are
 * spread over the last 45 days, always in the past, and each session's events
 * are chronological within a short active window. All 3 experiment event sets
 * are emitted; home_resume has >= 250 sessions per arm at scale 1.
 */
export function buildGrowthPlan({ now = Date.now(), scale = 1, catalog = { models: [], rentalPlans: [] } } = {}) {
  const nowMs = nowMsOf(now);
  const factor = Number.isSafeInteger(Number(scale)) && Number(scale) >= 1 ? Number(scale) : 1;
  const total = SESSION_BASE_COUNT * factor;
  const flatTrims = flattenTrims(catalog);
  const sessions = [];
  const events = [];
  let homeOrdinal = 0;
  let pdpOrdinal = 0;
  let voucherOrdinal = 0;

  for (let index = 0; index < total; index += 1) {
    const sessionId = sessionIdFor(index);
    const rng = rngFor(index, "session");
    const daysAgo = (index * 17) % SESSION_SPAN_DAYS;
    const minAge = 45 * 60 * 1000;
    const intraDay = Math.floor(rng() * (DAY_MS - minAge));
    const ageMs = Math.max(minAge, daysAgo * DAY_MS + intraDay);
    const createdAtMs = nowMs - ageMs;

    const source = chunkPick(SOURCE_POOL, (index * 7) % SOURCE_POOL.length);
    const medium = chunkPick(SOURCE_MEDIA[source], index, 1);
    const campaign = chunkPick(CAMPAIGN_POOL, index, 3);
    const device = (index * 3 + 1) % 5 < 3 ? "mobile" : "desktop";
    const target = flatTrims.length > 0 ? flatTrims[index % flatTrims.length] : null;
    const model = target ? target.modelSlug : null;
    const trimId = target ? target.trimId : null;

    let cursor = createdAtMs;
    let ordinal = 0;
    const sessionEvents = [];
    const pushEvent = (kind, { model: eventModel = null, trimId: eventTrimId = null, detail = {} } = {}) => {
      cursor += 10_000 + Math.floor(rng() * 50_000);
      ordinal += 1;
      const row = {
        id: eventIdFor(index, ordinal),
        sessionId,
        kind,
        model: eventModel,
        trimId: eventTrimId,
        detail,
        createdAt: new Date(cursor),
      };
      sessionEvents.push(row);
      events.push(row);
      return row;
    };

    const startEvent = {
      id: sessionStartEventId(sessionId),
      sessionId,
      kind: "session_start",
      model: null,
      trimId: null,
      detail: {},
      createdAt: new Date(createdAtMs),
    };
    sessionEvents.push(startEvent);
    events.push(startEvent);

    // home_resume: 90% of sessions enter the cohort, exactly split control/personal.
    if (index % 10 !== 0) {
      const group = homeOrdinal % 2 === 0 ? "control" : "personal";
      homeOrdinal += 1;
      let result = "default";
      if (group === "personal") {
        const pick = Math.floor(rng() * PERSONAL_RESULTS.length);
        result = PERSONAL_RESULTS[pick];
        if (!ALLOWED_RESULTS.has(result) || result === "default") result = "recent";
      }
      const detail = { group, result };
      pushEvent("resume_impression", { model, detail });
      const clickRate = group === "control" ? 0.08 : 0.14;
      if (rng() < clickRate) pushEvent("resume_click", { model, detail });
    }

    const hasView = rng() < 0.7;
    if (hasView) pushEvent("vehicle_view", { model, trimId });

    // pdp_cta: shown on the viewed PDP; control/variant detail carries only group.
    if (hasView) {
      const group = pdpOrdinal % 2 === 0 ? "control" : "variant";
      pdpOrdinal += 1;
      const detail = { group };
      pushEvent("pdp_cta_impression", { model, detail });
      const clickRate = group === "control" ? 0.07 : 0.12;
      if (rng() < clickRate) pushEvent("pdp_cta_click", { model, detail });
    }

    // voucher_offer: ~2/3 of sessions, balanced control/variant.
    if (index % 3 !== 0) {
      const group = voucherOrdinal % 2 === 0 ? "control" : "variant";
      voucherOrdinal += 1;
      const detail = { group };
      // The checkout voucher client payload carries the group only (no model).
      pushEvent("voucher_offer_impression", { detail });
      const clickRate = group === "control" ? 0.06 : 0.11;
      if (rng() < clickRate) pushEvent("voucher_offer_click", { detail });
    }

    if (rng() < 0.22) {
      const result = rng() < 0.65 ? "guided" : "text";
      pushEvent("finder_start", { detail: { result } });
      const steps = 2 + Math.floor(rng() * 3);
      for (let step = 1; step <= steps; step += 1) pushEvent("finder_step", { detail: { position: step } });
      if (rng() < 0.72) {
        const count = 1 + Math.floor(rng() * 4);
        const duration = 20_000 + Math.floor(rng() * 240_000);
        pushEvent("finder_complete", { detail: { duration, count, result } });
        if (rng() < 0.35) {
          const position = 1 + Math.floor(rng() * count);
          pushEvent("finder_result_click", { model, trimId, detail: { position } });
        }
      }
    }

    if (rng() < 0.12) pushEvent("garage_saved", { model, trimId });
    if (rng() < 0.1) pushEvent("alert_enabled", { model, trimId });

    // Funnel: view -> test_drive_start (~20% of sessions) -> booked for some.
    if (hasView && rng() < 0.285) {
      pushEvent("test_drive_start", { model, trimId });
      if (rng() < 0.45) {
        const booked = pushEvent("test_drive_booked", { model, trimId });
        if (rng() < 0.08) pushEvent("booking_cancelled", { model, trimId, detail: { parent: booked.id } });
      }
    }

    // Orders pair deposit_paid with detail.parent (order_created id) for journey attribution.
    if (hasView && rng() < 0.12) {
      const order = pushEvent("order_created", { model, trimId });
      if (rng() < 0.8) {
        pushEvent("deposit_paid", { model, trimId, detail: { parent: order.id } });
        if (rng() < 0.05) pushEvent("refund_processed", { model, trimId, detail: { parent: order.id } });
      } else if (rng() < 0.25) {
        pushEvent("order_cancelled", { model, trimId, detail: { parent: order.id } });
      }
    }

    const lastSeen = sessionEvents[sessionEvents.length - 1].createdAt;
    sessions.push({
      id: sessionId,
      source,
      medium,
      campaign,
      device,
      createdAt: new Date(createdAtMs),
      lastSeen,
    });
  }

  return { sessions, events };
}

export function summarizeGrowthPlan(plan) {
  return {
    sessions: plan.sessions.length,
    events: plan.events.length,
  };
}

function positivePrice(value) {
  if (typeof value === "bigint") return value > 0n ? value : null;
  if (typeof value === "number" && Number.isInteger(value) && value > 0) return BigInt(value);
  if (typeof value === "string" && /^\d+$/.test(value) && BigInt(value) > 0n) return BigInt(value);
  return null;
}

function uniqueOwnerIds(owners, limit) {
  const result = [];
  const seen = new Set();
  for (const owner of owners) {
    const id = typeof owner === "string" ? owner : owner?.id;
    if (typeof id !== "string" || !id || seen.has(id)) continue;
    seen.add(id);
    result.push(id);
    if (result.length >= limit) break;
  }
  return result;
}

/**
 * Build GarageDraft rows against the real published catalog and active rental
 * plans. Selections follow the server GarageSelection allowlist and stay
 * available under the documented availability rules.
 */
export function buildGarageDraftPlan({
  owners = [],
  catalog = { models: [] },
  rentalPlans = [],
  now = Date.now(),
  limit = 12,
} = {}) {
  const nowMs = nowMsOf(now);
  const ownerIds = uniqueOwnerIds(owners, limit);
  const trims = flattenTrims(catalog).filter(
    (entry) => typeof entry.modelId === "string" && entry.modelId && typeof entry.trimId === "string" && entry.trimId,
  );
  const activePlans = rentalPlans.filter((plan) => {
    if (!plan || (plan.status && plan.status !== "ACTIVE")) return false;
    const key = plan.code || plan.id;
    return typeof key === "string" && key.length > 0;
  });

  const drafts = [];
  for (let n = 0; n < ownerIds.length && trims.length > 0; n += 1) {
    const entry = trims[n % trims.length];
    const trim = entry.trim;
    const colors = (trim.colors ?? []).filter((color) => typeof color?.id === "string" && color.id);
    const colorId = colors.length > 0 ? colors[n % colors.length].id : null;

    const accessoryOptions = [];
    const seenOptions = new Set();
    for (const option of trim.options ?? []) {
      if (!option || option.category === "INSURANCE") continue;
      if (typeof option.id !== "string" || !option.id || seenOptions.has(option.id)) continue;
      seenOptions.add(option.id);
      accessoryOptions.push(option.id);
    }
    const optionCount = accessoryOptions.length === 0 ? 0 : Math.min(accessoryOptions.length, n % 2 === 0 ? 1 : 2);
    const optionIds = [];
    for (let k = 0; k < optionCount; k += 1) {
      optionIds.push(accessoryOptions[(n + k) % accessoryOptions.length]);
    }

    let batteryMode = "PURCHASE";
    let rentalPlanKey = null;
    if (n % 3 === 2 && activePlans.length > 0 && Number.isInteger(trim.rangeKm)) {
      const plan = activePlans.find(
        (candidate) =>
          trim.rangeKm >= (candidate.minRangeKm ?? 0) &&
          trim.rangeKm <= (candidate.maxRangeKm ?? Number.POSITIVE_INFINITY),
      );
      if (plan) {
        batteryMode = "RENTAL";
        rentalPlanKey = plan.code || plan.id;
      }
    }

    const selections = {
      model: entry.modelSlug,
      trimId: entry.trimId,
      colorId,
      optionIds,
      batteryMode,
      rentalPlanKey,
    };
    if (n % 2 === 0) {
      selections.loan = { months: [60, 72, 84][n % 3], downPercent: [20, 30, 40][n % 3] };
    }

    const hoursAgo = 1 + ((n * 11) % 160);
    drafts.push({
      id: `${GARAGE_DRAFT_PREFIX}${n + 1}`,
      ownerId: ownerIds[n],
      modelId: entry.modelId,
      trimId: entry.trimId,
      name: `Cấu hình demo ${String(n + 1).padStart(2, "0")}`,
      selections,
      version: 1,
      updatedAt: new Date(nowMs - hoursAgo * HOUR_MS - n * 60_000),
    });
  }

  return { drafts, skipped: 0 };
}

/**
 * Build PriceWatch rows for the first published, priced trim per selected
 * owner. Existing non-seed watches are never overwritten: their (owner, trim)
 * pair is skipped instead. Own `seed-growth-*` rows are ignored because the
 * caller removes them before reinserting.
 */
export function buildPriceWatchPlan({
  owners = [],
  trims = [],
  existingWatches = [],
  now = Date.now(),
  limit = 15,
} = {}) {
  const nowMs = nowMsOf(now);
  const ownerIds = uniqueOwnerIds(owners, limit);
  const pricedTrims = [];
  for (const trim of trims) {
    if (!trim || typeof trim.id !== "string" || !trim.id) continue;
    if (trim.model && trim.model.status && trim.model.status !== "PUBLISHED") continue;
    const price = positivePrice(trim.basePriceVnd);
    if (price === null) continue;
    pricedTrims.push({ id: trim.id, basePriceVnd: price });
  }

  const blockingPairs = new Set();
  for (const watch of existingWatches) {
    if (!watch) continue;
    const id = typeof watch.id === "string" ? watch.id : "";
    if (id.startsWith(SEED_GROWTH_PREFIX)) continue;
    if (typeof watch.ownerId === "string" && typeof watch.trimId === "string") {
      blockingPairs.add(`${watch.ownerId}\u0000${watch.trimId}`);
    }
  }

  const watches = [];
  const plannedPairs = new Set();
  let skipped = 0;
  for (let slot = 0; slot < ownerIds.length && pricedTrims.length > 0; slot += 1) {
    const ownerId = ownerIds[slot];
    const trim = pricedTrims[slot % pricedTrims.length];
    const pairKey = `${ownerId}\u0000${trim.id}`;
    if (blockingPairs.has(pairKey) || plannedPairs.has(pairKey)) {
      skipped += 1;
      continue;
    }
    plannedPairs.add(pairKey);
    const hoursAgo = 1 + ((slot * 13) % 160);
    watches.push({
      id: `${PRICE_WATCH_PREFIX}${slot + 1}`,
      ownerId,
      trimId: trim.id,
      enabled: true,
      paused: false,
      baselineVnd: trim.basePriceVnd,
      lastObservedVnd: trim.basePriceVnd,
      version: 1,
      updatedAt: new Date(nowMs - hoursAgo * HOUR_MS - slot * 60_000),
    });
  }

  return { watches, skipped };
}
