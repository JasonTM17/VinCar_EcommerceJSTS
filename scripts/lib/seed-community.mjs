/**
 * Pure, deterministic planning helpers for the production community seed.
 *
 * Nothing in this module touches the database, filesystem or network. The CLI
 * script reads rows from Prisma, passes them in, and writes only the plan
 * returned here. Waitlist ids are derived from the row position so a rerun
 * converges on the same `seed-community-waitlist-*` namespace, and review
 * reply candidates are selected by a stable order independent of existing
 * replies so an admin reply is never overwritten.
 */
import { createHash } from "node:crypto";
import { createRng } from "./seed-growth.mjs";

export { applyDatabaseEnv, loadDatabaseEnvFile, parseDatabaseEnv } from "./seed-growth.mjs";

export const SEED_COMMUNITY_WAITLIST_PREFIX = "seed-community-waitlist-";
export const WAITLIST_BASE_COUNT = 18;
export const WAITLIST_GUEST_BASE_COUNT = 4;
export const WAITLIST_SPAN_DAYS = 14;
export const WAITLIST_STATUS_PLAN = Object.freeze([
  ...Array(8).fill("WAITING"),
  ...Array(4).fill("NOTIFIED"),
  ...Array(3).fill("FULFILLED"),
  ...Array(3).fill("CANCELLED"),
]);

export const REVIEW_REPLY_BASE_COUNT = 8;
export const REVIEW_REPLY_MIN_BODY = 60;
export const REVIEW_REPLY_SIGNATURE = "Đội ngũ Lạc Việt EV";

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const ACTIVE_WAITLIST_STATUSES = new Set(["WAITING", "NOTIFIED"]);
const SYNTHETIC_OWNER_RULES = [
  { prefix: "demo.customer", suffix: "@autonova.local" },
  { prefix: "seed.customer.", suffix: "@demo.lacviet.local" },
];

function compareText(a, b) {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function toMs(value) {
  if (value instanceof Date) {
    const time = value.getTime();
    return Number.isNaN(time) ? 0 : time;
  }
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

function normalizeScale(scale) {
  const value = Number(scale);
  return Number.isSafeInteger(value) && value >= 1 ? value : 1;
}

function digestUint32(text) {
  return createHash("sha256").update(text).digest().readUInt32BE(0);
}

/** Waitlist ids use the documented `seed-community-waitlist-NN` namespace. */
export function waitlistIdFor(position) {
  const value = Number.isSafeInteger(Number(position)) && Number(position) >= 1 ? Number(position) : 1;
  return `${SEED_COMMUNITY_WAITLIST_PREFIX}${String(value).padStart(2, "0")}`;
}

/** Cleanup predicate: only rows in our own waitlist namespace may be deleted. */
export function waitlistCleanupWhere() {
  return { id: { startsWith: SEED_COMMUNITY_WAITLIST_PREFIX } };
}

export function isOwnWaitlistId(id) {
  return typeof id === "string" && id.startsWith(SEED_COMMUNITY_WAITLIST_PREFIX);
}

/** 0-based slot index; repeats the 18-slot status plan for scaled runs. */
export function waitlistStatusForIndex(index) {
  const value = Number.isFinite(Number(index)) ? Math.max(0, Math.floor(Number(index))) : 0;
  return WAITLIST_STATUS_PLAN[value % WAITLIST_STATUS_PLAN.length];
}

/** Mirrors the partial unique index key: (email, modelId, COALESCE(trimId, '')). */
export function waitlistDedupeKey({ email, modelId, trimId } = {}) {
  return `${String(email ?? "").trim().toLowerCase()}\u0000${String(modelId ?? "")}\u0000${trimId ?? ""}`;
}

/**
 * Only synthetic demo accounts may own seeded waitlist entries. This matches
 * the growth seed allowlist: demo.customer*@autonova.local and
 * seed.customer.*@demo.lacviet.local.
 */
export function isSyntheticDemoCustomer(email) {
  if (typeof email !== "string") return false;
  const normalized = email.trim().toLowerCase();
  if (!normalized || /\s/.test(normalized)) return false;
  return SYNTHETIC_OWNER_RULES.some(
    ({ prefix, suffix }) => normalized.startsWith(prefix) && normalized.endsWith(suffix),
  );
}

function normalizeOwner(owner) {
  if (!owner || typeof owner !== "object") return null;
  if (typeof owner.id !== "string" || owner.id.trim() === "") return null;
  if (!isSyntheticDemoCustomer(owner.email)) return null;
  const name = typeof owner.name === "string" && owner.name.trim() !== "" ? owner.name.trim() : null;
  return { id: owner.id.trim(), email: owner.email.trim().toLowerCase(), name };
}

export function selectSyntheticOwners(owners = [], limit = Infinity) {
  const max = Number.isFinite(limit) && limit >= 0 ? Math.floor(limit) : Infinity;
  const candidates = [];
  for (const owner of owners ?? []) {
    const normalized = normalizeOwner(owner);
    if (normalized) candidates.push(normalized);
  }
  candidates.sort((a, b) => {
    const emailDiff = compareText(a.email, b.email);
    return emailDiff !== 0 ? emailDiff : compareText(a.id, b.id);
  });
  const selected = [];
  const seenIds = new Set();
  const seenEmails = new Set();
  for (const owner of candidates) {
    if (seenIds.has(owner.id) || seenEmails.has(owner.email)) continue;
    seenIds.add(owner.id);
    seenEmails.add(owner.email);
    selected.push(owner);
    if (selected.length >= max) break;
  }
  return selected;
}

export function guestEmailFor(guestNumber) {
  const value = Number.isSafeInteger(Number(guestNumber)) && Number(guestNumber) >= 1 ? Number(guestNumber) : 1;
  return `seed.community.guest${String(value).padStart(2, "0")}@demo.lacviet.local`;
}

/**
 * Existing non-seed WAITING/NOTIFIED rows occupy the partial unique index
 * slot; our own namespace rows are ignored because they are deleted before
 * reinsertion.
 */
export function collectBlockingActiveWaitlist(rows = []) {
  const keys = new Set();
  for (const row of rows ?? []) {
    if (!row || typeof row !== "object") continue;
    if (isOwnWaitlistId(row.id)) continue;
    if (!ACTIVE_WAITLIST_STATUSES.has(row.status)) continue;
    if (typeof row.email !== "string" || row.email.trim() === "") continue;
    if (typeof row.modelId !== "string" || row.modelId === "") continue;
    keys.add(waitlistDedupeKey(row));
  }
  return keys;
}

/** Deterministic timestamps relative to now; notifiedAt is always before now. */
export function waitlistTimestampsFor({ now = Date.now(), index = 0, status = "WAITING" } = {}) {
  const nowMs = toMs(now);
  const safeIndex = Number.isSafeInteger(Number(index)) && Number(index) >= 0 ? Number(index) : 0;
  const rng = createRng(digestUint32(`${SEED_COMMUNITY_WAITLIST_PREFIX}rng:${safeIndex}`));
  const minAgeMs = 2 * HOUR_MS;
  const maxAgeMs = WAITLIST_SPAN_DAYS * DAY_MS;
  const ageMs = minAgeMs + Math.floor(rng() * (maxAgeMs - minAgeMs));
  const createdAtMs = nowMs - ageMs;

  let notifiedAtMs = null;
  if (status === "NOTIFIED" || status === "FULFILLED") {
    const fraction = 0.2 + rng() * 0.25;
    const delta = Math.max(1_000, Math.floor((nowMs - createdAtMs) * fraction));
    notifiedAtMs = Math.min(nowMs - 1_000, createdAtMs + delta);
    if (notifiedAtMs < createdAtMs) notifiedAtMs = createdAtMs;
  }

  const baseMs = notifiedAtMs ?? createdAtMs;
  const updatedFraction = 0.05 + rng() * 0.15;
  const updatedDelta = Math.max(1_000, Math.floor((nowMs - baseMs) * updatedFraction));
  let updatedAtMs = Math.min(nowMs, baseMs + updatedDelta);
  if (updatedAtMs < baseMs) updatedAtMs = baseMs;
  if (updatedAtMs < createdAtMs) updatedAtMs = createdAtMs;

  return {
    createdAt: new Date(createdAtMs),
    updatedAt: new Date(updatedAtMs),
    notifiedAt: notifiedAtMs === null ? null : new Date(notifiedAtMs),
  };
}

function flattenPublishedTrims(catalog) {
  const models = [];
  for (const model of catalog?.models ?? []) {
    if (!model || typeof model.id !== "string" || !model.id) continue;
    if (model.status && model.status !== "PUBLISHED") continue;
    const trims = (model.trims ?? []).filter((trim) => trim && typeof trim.id === "string" && trim.id);
    if (trims.length === 0) continue;
    models.push({
      id: model.id,
      slug: typeof model.slug === "string" ? model.slug : "",
      trims: trims.slice().sort((a, b) => compareText(a.id, b.id)),
    });
  }
  models.sort((a, b) => {
    const slugDiff = compareText(a.slug, b.slug);
    return slugDiff !== 0 ? slugDiff : compareText(a.id, b.id);
  });
  const flat = [];
  for (const model of models) {
    for (const trim of model.trims) flat.push({ modelId: model.id, trimId: trim.id });
  }
  return { flat, modelCount: models.length };
}

/**
 * Build the deterministic waitlist rows. Rows are only emitted for owned
 * synthetic demo accounts plus guest entries, against published models with
 * trims; if owners or catalog are missing, fewer rows are seeded and the
 * shortfall is reported in `skipped`.
 */
export function buildWaitlistPlan({
  owners = [],
  catalog = { models: [] },
  existingWaitlist = [],
  now = Date.now(),
  scale = 1,
} = {}) {
  const nowMs = toMs(now);
  const factor = normalizeScale(scale);
  const target = WAITLIST_BASE_COUNT * factor;
  const guestCount = Math.min(WAITLIST_GUEST_BASE_COUNT * factor, target);
  const linkedTarget = target - guestCount;
  const { flat, modelCount } = flattenPublishedTrims(catalog);
  const selectedOwners = selectSyntheticOwners(owners, linkedTarget);
  const blockingActive = collectBlockingActiveWaitlist(existingWaitlist);
  const guestSlots = new Set();
  for (let guest = 0; guest < guestCount; guest += 1) {
    guestSlots.add(Math.floor(((guest + 0.5) * target) / guestCount));
  }

  const waitlist = [];
  if (modelCount === 0 || flat.length === 0) {
    return {
      waitlist,
      skipped: target,
      target,
      guestCount,
      linkedTarget,
      ownersAvailable: selectedOwners.length,
      models: 0,
    };
  }

  const plannedPairs = new Set();
  let skipped = 0;
  let ownerCursor = 0;
  let guestNumber = 0;

  for (let slot = 0; slot < target; slot += 1) {
    const status = waitlistStatusForIndex(slot);
    const active = ACTIVE_WAITLIST_STATUSES.has(status);
    let email;
    let userId;
    let name;

    if (guestSlots.has(slot)) {
      guestNumber += 1;
      email = guestEmailFor(guestNumber);
      userId = null;
      name = `Khách mời demo ${String(guestNumber).padStart(2, "0")}`;
    } else {
      if (ownerCursor >= selectedOwners.length) {
        skipped += 1;
        continue;
      }
      const owner = selectedOwners[ownerCursor];
      ownerCursor += 1;
      email = owner.email;
      userId = owner.id;
      name = owner.name ?? `Khách hàng demo ${String(ownerCursor).padStart(2, "0")}`;
    }

    const trimNullSlot = slot % 5 === 4;
    let chosen = null;
    for (let offset = 0; offset < flat.length; offset += 1) {
      const entry = flat[(slot + offset) % flat.length];
      const trimId = trimNullSlot ? null : entry.trimId;
      const key = waitlistDedupeKey({ email, modelId: entry.modelId, trimId });
      if (plannedPairs.has(key)) continue;
      if (active && blockingActive.has(key)) continue;
      chosen = { key, modelId: entry.modelId, trimId };
      break;
    }
    if (!chosen) {
      skipped += 1;
      continue;
    }
    plannedPairs.add(chosen.key);

    const timestamps = waitlistTimestampsFor({ now: nowMs, index: waitlist.length, status });
    waitlist.push({
      id: waitlistIdFor(waitlist.length + 1),
      userId,
      email,
      name,
      modelId: chosen.modelId,
      trimId: chosen.trimId,
      status,
      notifiedAt: timestamps.notifiedAt,
      createdAt: timestamps.createdAt,
      updatedAt: timestamps.updatedAt,
    });
  }

  return {
    waitlist,
    skipped,
    target,
    guestCount,
    linkedTarget,
    ownersAvailable: selectedOwners.length,
    models: modelCount,
  };
}

export function summarizeWaitlistStatuses(statuses = []) {
  const counts = { WAITING: 0, NOTIFIED: 0, FULFILLED: 0, CANCELLED: 0, OTHER: 0, total: 0 };
  for (const status of statuses ?? []) {
    counts.total += 1;
    if (status === "WAITING" || status === "NOTIFIED" || status === "FULFILLED" || status === "CANCELLED") {
      counts[status] += 1;
    } else {
      counts.OTHER += 1;
    }
  }
  return counts;
}

const REPLY_TEMPLATES = {
  positive: [
    (model) =>
      `Cảm ơn bạn đã chia sẻ trải nghiệm tích cực về ${model}. Đội ngũ Lạc Việt EV rất vui khi nhận được đánh giá của bạn và luôn sẵn sàng hỗ trợ khi bạn cần.\n\n${REVIEW_REPLY_SIGNATURE}`,
    (model) =>
      `Cảm ơn bạn đã chia sẻ cảm nhận của mình về ${model}. Những góp ý chân thành của bạn giúp Đội ngũ Lạc Việt EV tiếp tục nâng cao chất lượng sản phẩm và dịch vụ.\n\n${REVIEW_REPLY_SIGNATURE}`,
  ],
  neutral: [
    (model) =>
      `Cảm ơn bạn đã chia sẻ đánh giá trung thực về ${model}. Đội ngũ Lạc Việt EV ghi nhận những điểm bạn nêu và sẽ tiếp tục cải thiện trải nghiệm sản phẩm, dịch vụ.\n\n${REVIEW_REPLY_SIGNATURE}`,
    (model) =>
      `Cảm ơn bạn đã chia sẻ quan điểm về ${model}. Đội ngũ Lạc Việt EV trân trọng cả mặt tích cực lẫn điểm cần khắc phục mà bạn phản ánh để hoàn thiện hơn.\n\n${REVIEW_REPLY_SIGNATURE}`,
  ],
  negative: [
    (model) =>
      `Cảm ơn bạn đã chia sẻ trải nghiệm chưa trọn vẹn về ${model}. Đội ngũ Lạc Việt EV thành thật xin lỗi vì những bất tiện bạn gặp phải và mong bạn liên hệ bộ phận hỗ trợ khách hàng để được ghi nhận chi tiết.\n\n${REVIEW_REPLY_SIGNATURE}`,
    (model) =>
      `Cảm ơn bạn đã chia sẻ góp ý về ${model}. Đội ngũ Lạc Việt EV xin lỗi về những trải nghiệm chưa tốt và rất mong bạn liên hệ bộ phận chăm sóc khách hàng để chúng tôi có thể hỗ trợ trực tiếp.\n\n${REVIEW_REPLY_SIGNATURE}`,
  ],
};

export function ratingBand(rating) {
  const value = Number(rating);
  if (value >= 4) return "positive";
  if (value === 3) return "neutral";
  return "negative";
}

export function replyTextFor({ rating, modelName, variant = 0 } = {}) {
  const name =
    typeof modelName === "string" && modelName.trim() !== ""
      ? modelName.trim().replace(/\s+/g, " ")
      : "mẫu xe Lạc Việt EV";
  const templates = REPLY_TEMPLATES[ratingBand(rating)];
  const numericVariant = Number(variant);
  const offset = Number.isSafeInteger(numericVariant) ? Math.abs(numericVariant) % templates.length : 0;
  return templates[offset](name);
}

export function normalizeAdminReply(value) {
  return typeof value === "string" ? value.trim() : "";
}

export function hasAdminReply(value) {
  return normalizeAdminReply(value).length > 0;
}

function normalizeReviewLimit(limit) {
  const value = Number(limit);
  return Number.isSafeInteger(value) && value >= 1 ? value : REVIEW_REPLY_BASE_COUNT;
}

/**
 * Stable candidate selection: PUBLISHED only, trimmed body >= 60 characters,
 * ordered by createdAt asc then id asc, first `limit` rows. Existing replies
 * are intentionally ignored so reruns keep choosing the same target set.
 */
export function selectReviewReplyCandidates(reviews = [], limit = REVIEW_REPLY_BASE_COUNT) {
  const max = normalizeReviewLimit(limit);
  const candidates = [];
  for (const review of reviews ?? []) {
    if (!review || typeof review !== "object") continue;
    if (review.status !== "PUBLISHED") continue;
    if (typeof review.id !== "string" || review.id === "") continue;
    const body = typeof review.body === "string" ? review.body.trim() : "";
    if (body.length < REVIEW_REPLY_MIN_BODY) continue;
    candidates.push(review);
  }
  candidates.sort((a, b) => {
    const createdDiff = toMs(a.createdAt) - toMs(b.createdAt);
    return createdDiff !== 0 ? createdDiff : compareText(a.id, b.id);
  });
  return candidates.slice(0, max);
}

export function replyTimestampFor({ now = Date.now(), createdAt = 0, index = 0 } = {}) {
  const nowMs = toMs(now);
  const createdAtMs = toMs(createdAt);
  const safeIndex = Number.isSafeInteger(Number(index)) && Number(index) >= 0 ? Number(index) : 0;
  const targetMs = nowMs - (safeIndex + 1) * DAY_MS;
  return new Date(Math.min(nowMs, Math.max(createdAtMs, targetMs)));
}

function reviewModelName(review) {
  const name = typeof review.vehicleModel?.name === "string" ? review.vehicleModel.name.trim() : "";
  if (name !== "") return name.replace(/\s+/g, " ");
  const slug = typeof review.vehicleModel?.slug === "string" ? review.vehicleModel.slug.trim() : "";
  return slug !== "" ? slug : "mẫu xe Lạc Việt EV";
}

/**
 * Build the deterministic reply updates. Existing non-empty adminReply values
 * are never overwritten; only blank/null replies become update entries, and
 * updates carry only the reply text and timestamp (plus an exact-match guard
 * for the previous empty value used by the CLI).
 */
export function buildReviewReplyPlan({ reviews = [], now = Date.now(), limit = REVIEW_REPLY_BASE_COUNT } = {}) {
  const max = normalizeReviewLimit(limit);
  const nowMs = toMs(now);
  const candidates = selectReviewReplyCandidates(reviews, max);
  const selected = [];
  const updates = [];
  let skippedExisting = 0;

  candidates.forEach((review, index) => {
    const rawReply = typeof review.adminReply === "string" ? review.adminReply : null;
    const hasExisting = hasAdminReply(rawReply);
    const modelName = reviewModelName(review);
    const adminReply = replyTextFor({ rating: review.rating, modelName, variant: index });
    const adminRepliedAt = replyTimestampFor({ now: nowMs, createdAt: review.createdAt, index });
    selected.push({
      id: review.id,
      rating: review.rating,
      modelName,
      hasExistingReply: hasExisting,
      existingReplyRaw: rawReply,
      adminReply,
      adminRepliedAt,
      selectedIndex: index,
      action: hasExisting ? "skip_existing" : "update",
    });
    if (hasExisting) {
      skippedExisting += 1;
      return;
    }
    updates.push({ id: review.id, adminReply, adminRepliedAt, expectedAdminReply: rawReply });
  });

  return {
    selected,
    updates,
    skippedExisting,
    shortfall: max - candidates.length,
    limit: max,
    candidateCount: candidates.length,
  };
}

export function summarizeReviewReplyVerification({
  reviews = [],
  now = Date.now(),
  limit = REVIEW_REPLY_BASE_COUNT,
} = {}) {
  const plan = buildReviewReplyPlan({ reviews, now, limit });
  let replied = 0;
  let exact = 0;
  for (const row of plan.selected) {
    if (!row.hasExistingReply) continue;
    replied += 1;
    if (typeof row.existingReplyRaw === "string" && row.existingReplyRaw === row.adminReply) exact += 1;
  }
  const published = (reviews ?? []).filter((review) => review && review.status === "PUBLISHED");
  const publishedReplies = published.filter((review) => hasAdminReply(review.adminReply)).length;
  return {
    limit: plan.limit,
    selected: plan.selected.length,
    replied,
    exact,
    plannedUpdates: plan.updates.length,
    shortfall: plan.shortfall,
    published: published.length,
    publishedReplies,
    targetIds: plan.selected.map((row) => row.id),
  };
}
