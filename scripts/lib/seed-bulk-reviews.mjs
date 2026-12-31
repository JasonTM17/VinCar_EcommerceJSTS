/**
 * Pure, deterministic planning and content helpers for the bulk verified-review
 * production seed.
 *
 * Nothing here touches the database, filesystem or network. The CLI loads the
 * catalog / demo accounts / existing state from Prisma, passes them in, and
 * writes only the plan returned here. Every id, timestamp, rating, review body,
 * reply and synthetic order lives in the `seed-bulkrev-*` namespace and is
 * derived from the slot ordinal, so dry-run and apply agree and a rerun skips
 * existing rows instead of duplicating them.
 */
import { createHash } from "node:crypto";
import { createRng } from "./seed-growth.mjs";
import { isSyntheticDemoCustomer, selectSyntheticOwners } from "./seed-community.mjs";

export {
  applyDatabaseEnv,
  loadDatabaseEnvFile,
  parseDatabaseEnv,
} from "./seed-growth.mjs";
export { isSyntheticDemoCustomer, selectSyntheticOwners };

export const SEED_BULK_REVIEWS_PREFIX = "seed-bulkrev-";
export const OWN_REVIEW_ID_PREFIX = `${SEED_BULK_REVIEWS_PREFIX}review-`;
export const OWN_QUOTE_ID_PREFIX = `${SEED_BULK_REVIEWS_PREFIX}quote-`;
export const OWN_ORDER_ID_PREFIX = `${SEED_BULK_REVIEWS_PREFIX}order-`;
export const OWN_PAYMENT_ID_PREFIX = `${SEED_BULK_REVIEWS_PREFIX}payment-`;
export const OWN_LEDGER_ID_PREFIX = `${SEED_BULK_REVIEWS_PREFIX}ledger-`;
export const ORDER_IDEMPOTENCY_PREFIX = "seed-bulkrev:";
export const PAYMENT_REF_PREFIX = `${SEED_BULK_REVIEWS_PREFIX}payref-`;

/** Target new reviews at scale 1; 780 / 13 published models = 60 each. */
export const BASE_TOTAL_REVIEWS = 780;
/** Reviews land between ~1.5 and ~460 days ago (~15 months). */
export const REVIEW_SPAN_DAYS = 460;
/** Synthetic orders/quotes stay inside the last ~18 months (540 days). */
export const MAX_HISTORY_DAYS = 540;
export const PRE_REVIEW_MIN_DAYS = 18;
export const PRE_REVIEW_MAX_DAYS = 72;
/**
 * Rating mix aims at ~4.1 average with realistic spread: 5: 46%, 4: 32%,
 * 3: 12%, 2: 6%, 1: 4%.
 */
export const RATING_WEIGHTS = Object.freeze([
  [5, 46],
  [4, 32],
  [3, 12],
  [2, 6],
  [1, 4],
]);
/** Ordinal pattern replies roughly 1 in 6 (~16.7%) reviews. */
export const REPLY_PERIOD = 6;
export const REPLY_OFFSET = 3;
export const REPLY_MIN_VARIANT_LENGTH = 3;
export const REVIEW_REPLY_SIGNATURE = "Đội ngũ Lạc Việt EV";

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;

function pad(value, width = 4) {
  return String(value).padStart(width, "0");
}

function positiveIndex(value) {
  const numeric = Number(value);
  return Number.isSafeInteger(numeric) && numeric >= 1 ? numeric : 1;
}

function safeOrdinal(value) {
  const numeric = Number(value);
  return Number.isSafeInteger(numeric) && numeric >= 0 ? numeric : 0;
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

function compareText(a, b) {
  const left = String(a ?? "");
  const right = String(b ?? "");
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

/** Deterministic ids derived from the 1-based plan slot index. */
export function reviewIdFor(index) {
  return `${OWN_REVIEW_ID_PREFIX}${pad(positiveIndex(index))}`;
}
export function quoteIdFor(index) {
  return `${OWN_QUOTE_ID_PREFIX}${pad(positiveIndex(index))}`;
}
export function orderIdFor(index) {
  return `${OWN_ORDER_ID_PREFIX}${pad(positiveIndex(index))}`;
}
export function paymentIdFor(index) {
  return `${OWN_PAYMENT_ID_PREFIX}${pad(positiveIndex(index))}`;
}
export function ledgerIdFor(index) {
  return `${OWN_LEDGER_ID_PREFIX}${pad(positiveIndex(index))}`;
}
export function paymentRefFor(index) {
  return `${PAYMENT_REF_PREFIX}${pad(positiveIndex(index))}`;
}
export function orderIdempotencyKeyFor(index) {
  return `${ORDER_IDEMPOTENCY_PREFIX}${positiveIndex(index)}`;
}

export function isOwnReviewId(id) {
  return typeof id === "string" && id.startsWith(SEED_BULK_REVIEWS_PREFIX);
}

export function isOwnNamespaceId(id) {
  return typeof id === "string" && id.startsWith(SEED_BULK_REVIEWS_PREFIX);
}

function digestUint32(text) {
  return createHash("sha256").update(text).digest().readUInt32BE(0);
}

/** Small deterministic PRNG seeded from a label; no Math.random anywhere. */
export function bulkReviewRng(label) {
  return createRng(digestUint32(`${SEED_BULK_REVIEWS_PREFIX}rng:${label}`));
}

function pick(rng, list) {
  return list[Math.floor(rng() * list.length)];
}

function fill(template, vars) {
  return String(template).replace(/\{(\w+)\}/g, (_match, key) => String(vars[key] ?? ""));
}

export function countWords(text) {
  const trimmed = String(text ?? "").trim();
  return trimmed === "" ? 0 : trimmed.split(/\s+/).length;
}

function toBigInt(value) {
  if (typeof value === "bigint") return value;
  if (typeof value === "number" && Number.isSafeInteger(value)) return BigInt(value);
  if (typeof value === "string" && /^\d+$/.test(value)) return BigInt(value);
  return 0n;
}

/**
 * Largest-remainder allocation of RATING_WEIGHTS over `total` slots, then a
 * deterministic Fisher-Yates shuffle so the mix is exact overall and varied
 * per model.
 */
export function buildRatingSequence(total) {
  const count = Number.isSafeInteger(Number(total)) && Number(total) >= 0 ? Number(total) : 0;
  if (count === 0) return [];
  const weightSum = RATING_WEIGHTS.reduce((sum, entry) => sum + entry[1], 0);
  const buckets = RATING_WEIGHTS.map(([rating, weight]) => {
    const exact = count * weight;
    return {
      rating,
      base: Math.floor(exact / weightSum),
      remainder: exact % weightSum,
    };
  });
  let assigned = buckets.reduce((sum, bucket) => sum + bucket.base, 0);
  const ranked = buckets.slice().sort((left, right) => right.remainder - left.remainder || right.rating - left.rating);
  for (const bucket of ranked) {
    if (assigned >= count) break;
    bucket.base += 1;
    assigned += 1;
  }
  const values = [];
  for (const bucket of buckets) {
    for (let i = 0; i < bucket.base; i += 1) values.push(bucket.rating);
  }
  const rng = bulkReviewRng(`ratings:${count}`);
  for (let i = values.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [values[i], values[j]] = [values[j], values[i]];
  }
  return values;
}

/** Roughly 1 in 6 ordinals (0-based) gets an official admin reply. */
export function isRepliedOrdinal(ordinal) {
  const value = safeOrdinal(ordinal);
  return ((value % REPLY_PERIOD) + REPLY_PERIOD) % REPLY_PERIOD === REPLY_OFFSET;
}

/**
 * Deterministic timestamps for one slot. Reviews spread over the last ~15
 * months; the matching quote/order/payment sit 18-72 days earlier so the whole
 * history stays inside the last ~18 months and is always <= now.
 */
export function timestampsForOrdinal(ordinal, now = Date.now()) {
  const value = safeOrdinal(ordinal);
  const nowMs = toMs(now);
  const rng = bulkReviewRng(`timestamps:${value}`);

  const reviewAgeDays = 1.5 + rng() * (REVIEW_SPAN_DAYS - 1.5);
  const reviewAgeMs = Math.floor(reviewAgeDays * DAY_MS) + Math.floor(rng() * 12 * HOUR_MS);
  const createdAtMs = Math.min(nowMs - MINUTE_MS, nowMs - reviewAgeMs);

  const preReviewDays = PRE_REVIEW_MIN_DAYS + rng() * (PRE_REVIEW_MAX_DAYS - PRE_REVIEW_MIN_DAYS);
  const orderAgeMs = Math.floor(preReviewDays * DAY_MS) + Math.floor(rng() * 12 * HOUR_MS);
  const orderCreatedAtMs = Math.min(nowMs - MINUTE_MS, createdAtMs - orderAgeMs - DAY_MS);

  const quoteLeadMs = (2 + Math.floor(rng() * 46)) * HOUR_MS + Math.floor(rng() * HOUR_MS);
  const quoteCreatedAtMs = orderCreatedAtMs - quoteLeadMs;
  const quoteExpiresAtMs = quoteCreatedAtMs + 7 * DAY_MS;
  const paymentCreatedAtMs = Math.min(
    createdAtMs,
    orderCreatedAtMs + (5 + Math.floor(rng() * 85)) * MINUTE_MS,
  );

  const replied = isRepliedOrdinal(value);
  let adminRepliedAtMs = null;
  if (replied) {
    const replyDeltaMs = (6 + Math.floor(rng() * 114)) * HOUR_MS + Math.floor(rng() * 60) * MINUTE_MS;
    adminRepliedAtMs = Math.min(nowMs, createdAtMs + replyDeltaMs);
    if (adminRepliedAtMs < createdAtMs) adminRepliedAtMs = createdAtMs;
  }
  const updatedAtMs = adminRepliedAtMs ?? createdAtMs;

  return {
    reviewed: value,
    createdAt: new Date(createdAtMs),
    updatedAt: new Date(updatedAtMs),
    adminRepliedAt: adminRepliedAtMs === null ? null : new Date(adminRepliedAtMs),
    quoteCreatedAt: new Date(quoteCreatedAtMs),
    quoteExpiresAt: new Date(quoteExpiresAtMs),
    orderCreatedAt: new Date(orderCreatedAtMs),
    paymentCreatedAt: new Date(paymentCreatedAtMs),
  };
}

/** Normalizes a published catalog snapshot: sorted models and trims with prices. */
export function normalizeCatalog(catalog) {
  const models = [];
  for (const model of catalog?.models ?? []) {
    if (!model || typeof model.id !== "string" || model.id === "") continue;
    if (model.status && model.status !== "PUBLISHED") continue;
    const trims = [];
    for (const trim of model.trims ?? []) {
      if (!trim || typeof trim.id !== "string" || trim.id === "") continue;
      const price = toBigInt(trim.basePriceVnd);
      if (price <= 0n) continue;
      const rangeKm = Number.isFinite(Number(trim.rangeKm)) && Number(trim.rangeKm) > 0 ? Math.round(Number(trim.rangeKm)) : 400;
      trims.push({
        id: trim.id,
        name: typeof trim.name === "string" && trim.name.trim() !== "" ? trim.name.trim() : "Tiêu chuẩn",
        basePriceVnd: price,
        rangeKm,
      });
    }
    if (trims.length === 0) continue;
    trims.sort((left, right) => compareText(left.name, right.name) || compareText(left.id, right.id));
    models.push({
      id: model.id,
      name: typeof model.name === "string" && model.name.trim() !== "" ? model.name.trim() : model.slug ?? model.id,
      slug: typeof model.slug === "string" ? model.slug : "",
      category: typeof model.category === "string" ? model.category : "",
      seats: Number.isFinite(Number(model.seats)) ? Number(model.seats) : 5,
      segment: typeof model.segment === "string" ? model.segment : null,
      trims,
    });
  }
  models.sort((left, right) => compareText(left.slug, right.slug) || compareText(left.id, right.id));
  return models;
}

export function normalizeDealers(dealers) {
  const result = [];
  const seen = new Set();
  for (const dealer of dealers ?? []) {
    if (!dealer || typeof dealer.id !== "string" || dealer.id === "") continue;
    if (dealer.status && dealer.status !== "ACTIVE") continue;
    if (seen.has(dealer.id)) continue;
    seen.add(dealer.id);
    result.push({
      id: dealer.id,
      name: typeof dealer.name === "string" ? dealer.name : dealer.id,
      province: typeof dealer.province === "string" ? dealer.province : "",
      city: typeof dealer.city === "string" ? dealer.city : "",
    });
  }
  result.sort((left, right) => compareText(left.id, right.id));
  return result;
}

/**
 * Mirrors SettlementService.resolveRateBps: most specific ACTIVE CommissionRule
 * wins, dealer+category > dealer+ALL > global+category > global+ALL; ties
 * resolve to the most recently created rule.
 */
export function resolveCommissionRateBps(rules = [], dealerId, category) {
  const active = (rules ?? []).filter((rule) => {
    if (!rule || (rule.status && rule.status !== "ACTIVE")) return false;
    if (rule.dealerId !== null && rule.dealerId !== undefined && rule.dealerId !== dealerId) return false;
    return rule.category === category || rule.category === "ALL";
  });
  active.sort((left, right) => toMs(right.createdAt) - toMs(left.createdAt) || compareText(right.id, left.id));
  let bestRate = 0;
  let bestScore = -1;
  for (const rule of active) {
    const score = (rule.dealerId === dealerId ? 2 : 0) + (rule.category === category ? 1 : 0);
    if (score > bestScore) {
      bestScore = score;
      bestRate = Number(rule.rateBps) || 0;
    }
  }
  return bestRate;
}

function gcd(a, b) {
  let left = Math.abs(a);
  let right = Math.abs(b);
  while (right !== 0) {
    [left, right] = [right, left % right];
  }
  return left || 1;
}

function coprimeStep(ownerCount) {
  if (ownerCount <= 1) return 1;
  let candidate = 37;
  while (gcd(candidate, ownerCount) !== 1) candidate += 1;
  return candidate % ownerCount || 1;
}

function pairKey(userId, modelId) {
  return `${String(userId ?? "")}\u0000${String(modelId ?? "")}`;
}

function normalizeEligiblePairs(existingEligibleOrders = []) {
  const keys = new Set();
  for (const row of existingEligibleOrders ?? []) {
    if (!row || typeof row !== "object") continue;
    const userId = row.userId ?? row.user?.id;
    const modelId = row.modelId ?? row.vehicleModelId;
    if (typeof userId === "string" && userId && typeof modelId === "string" && modelId) {
      keys.add(pairKey(userId, modelId));
    }
  }
  return keys;
}

function buildQuoteSnapshot({ model, trim, amountVnd, dealer }) {
  const amount = amountVnd.toString();
  const fees = {
    registrationFeeVnd: "0",
    plateFeeVnd: "0",
    otherFeesVnd: "0",
    ruleCount: 0,
  };
  return {
    configuration: {
      trimId: trim.id,
      trimName: trim.name,
      modelSlug: model.slug,
      modelName: model.name,
      colorId: null,
      colorName: null,
      optionIds: [],
    },
    promotions: [],
    fees,
    breakdown: {
      vehicleBeforeDiscountVnd: amount,
      discountVnd: "0",
      vehicleAfterDiscountVnd: amount,
      registrationFeeVnd: "0",
      plateFeeVnd: "0",
      otherFeesVnd: "0",
      onRoadTotalVnd: amount,
      options: [],
      optionsTotalVnd: "0",
      ...(dealer.province ? { registrationProvince: dealer.province } : {}),
    },
  };
}

function buildQuoteConfig({ trim, dealer }) {
  return {
    trimId: trim.id,
    colorId: null,
    optionIds: [],
    province: dealer.province || "",
    promotionCode: null,
    batteryMode: "PURCHASE",
    batteryRentalPlanId: null,
  };
}

/* -------------------------------------------------------------------------- */
/* Vietnamese review content                                                   */
/* -------------------------------------------------------------------------- */

const MODEL_LEADS = [
  "Tôi đã dùng {model} bản {trim} được {months} tháng nay và muốn ghi lại cảm nhận thực tế của mình.",
  "Sau {months} tháng đồng hành cùng {model} bản {trim}, tôi chia sẻ những điều hài lòng và chưa hài lòng.",
  "Đây là đánh giá của tôi sau {months} tháng sử dụng {model} bản {trim} mỗi ngày.",
  "Tôi chọn {model} bản {trim} cho gia đình và đã trải nghiệm được {months} tháng, dưới đây là nhận xét thật.",
];

const OPENERS = {
  family: [
    "Nhà tôi có hai con nhỏ nên tiêu chí an toàn và không gian cho gia đình luôn được đặt lên đầu.",
    "Vợ chồng tôi chuyển từ sedan xăng sang xe điện vì cần chỗ ngồi rộng hơn cho cả nhà và ông bà.",
    "Tôi thường đưa đón con đi học và đi làm mỗi ngày, nên xe phải dễ dùng, êm và an toàn.",
  ],
  commuter: [
    "Quãng đường đi làm của tôi khoảng 40 km mỗi ngày nên tôi rất quan tâm tầm xa và chi phí sạc.",
    "Tôi đi làm xuyên nội thành, kẹt xe nhiều nên cần một chiếc xe điện êm, dễ lái và tiết kiệm.",
    "Trước đây tôi chạy xe xăng tốn gần hai triệu tiền nhiên liệu mỗi tháng, nay tôi chuyển sang xe điện.",
  ],
  firstEv: [
    "Đây là chiếc xe điện đầu tiên của tôi sau nhiều năm chạy xe xăng nên tôi khá thận trọng khi xuống tiền.",
    "Trước khi mua xe, tôi đọc nhiều đánh giá và hỏi kỹ đại lý về pin, sạc và bảo hành.",
    "Tôi chuyển sang xe điện vì muốn đi lại êm hơn nhưng vẫn lo về trạm sạc và giá trị bán lại.",
  ],
  business: [
    "Công ty tôi dùng xe cho đội giao hàng nội thành, ưu tiên chi phí vận hành và thời gian dừng sạc.",
    "Tôi cần xe chạy dịch vụ mỗi ngày nên tính kỹ chi phí sạc, bảo dưỡng và độ bền của pin.",
    "Xe chạy tuyến cố định khoảng 120 km mỗi ngày, tôi cần biết chi phí thực tế và thời gian sạc.",
  ],
  tech: [
    "Tôi thích thử công nghệ mới nên chọn mẫu xe này để trải nghiệm hỗ trợ lái và cập nhật phần mềm.",
    "Tôi quan tâm màn hình, trợ lý giọng nói và khả năng cập nhật qua mạng hơn là thông số quảng cáo.",
    "Tôi dùng xe như một thiết bị công nghệ và theo dõi từng bản cập nhật trong vài tháng qua.",
  ],
  budget: [
    "Ngân sách của tôi khá chặt nên tôi so sánh kỹ giá bán, gói thuê pin và chi phí sạc hằng tháng.",
    "Tôi mua xe bằng khoản vay nên mọi chi phí ẩn đều ảnh hưởng trực tiếp đến quyết định của tôi.",
    "Tôi cần một chiếc xe tiết kiệm để đi làm, đây là phương án cân bằng nhất tôi tìm được.",
  ],
  enthusiast: [
    "Tôi muốn một chiếc xe điện có cảm giác lái thật sự chứ không chỉ là phương tiện đi lại.",
    "Tôi đã chạy thử nhiều mẫu xe điện khác và chọn mẫu này vì độ ổn định cùng phản hồi chân ga.",
    "Cuối tuần tôi hay chạy đường đèo nên rất coi trọng khung gầm, vô lăng và độ êm.",
  ],
  city: [
    "Nhà tôi trong hẻm nhỏ nên tôi cần một chiếc xe gọn để đi lại trong phố và đỗ xe dễ dàng.",
    "Tôi đi làm quãng ngắn trong nội thành, xe nhỏ giúp tôi luồn lách và tìm chỗ đỗ thuận tiện hơn.",
    "Gia đình tôi chỉ hai người nên không cần xe lớn, miễn là gọn, êm và dễ sạc tại nhà.",
  ],
};

const CONTEXTS = {
  family: [
    "Mỗi ngày chúng tôi đi khoảng 50 km, cuối tuần về quê hoặc đi siêu thị nên cần không gian rộng và an toàn.",
    "Nhà tôi có hai người lớn và hai em bé, thỉnh thoảng chở thêm ông bà nên ưu tiên sự thoải mái.",
  ],
  commuter: [
    "Cung đường của tôi gồm 60% nội thành kẹt xe và 40% cao tốc, tôi ghi lại chi phí sạc mỗi tuần.",
    "Tôi đi làm hai chiều mỗi ngày, tối về sạc tại nhà nên thời gian sạc ảnh hưởng trực tiếp sinh hoạt.",
  ],
  firstEv: [
    "Trước khi chuyển sang xe điện tôi đã chạy xe xăng hơn mười năm nên so sánh từng thói quen sử dụng.",
    "Tôi sống ở chung cư, ban đầu lo nhất chỗ sạc nhưng sau đó mới quan tâm màn hình và trang bị.",
  ],
  business: [
    "Xe chạy tuyến cố định mỗi ngày, tôi theo dõi chi phí mỗi km và thời gian chờ sạc thực tế.",
    "Đội xe có tài xế thay nhau nên tôi cần quy trình sạc và bảo dưỡng rõ ràng cho từng người.",
  ],
  tech: [
    "Tôi dùng xe như thiết bị công nghệ, theo dõi bản cập nhật và thử tính năng mới mỗi tháng.",
    "Tôi thường đi phố và cao tốc nên đánh giá hệ thống hỗ trợ lái trong cả hai điều kiện.",
  ],
  budget: [
    "Tôi mua xe bằng khoản vay ba năm nên theo dõi sát từng khoản chi phí hằng tháng.",
    "Tôi đi khoảng 30 km mỗi ngày chủ yếu trong phố nên cần xe tiết kiệm và ít phát sinh.",
  ],
  enthusiast: [
    "Tôi chạy xe mỗi cuối tuần trên đường đèo và cao tốc nên cảm giác lái là tiêu chí đầu tiên.",
    "Tôi từng chạy xe hiệu năng nên so sánh độ chắc khung gầm và phản hồi vô lăng của mẫu xe này.",
  ],
  city: [
    "Tôi đi khoảng 25 km mỗi ngày trong nội thành, chỗ đỗ xe nhỏ nên kích thước xe rất quan trọng.",
    "Nhà tôi trong hẻm rộng khoảng bốn mét, tôi phải thử xoay trở và đỗ xe trước khi quyết định.",
  ],
};

const ASPECT_POOLS = {
  price: {
    pro: [
      "Giá {model} cao hơn xe xăng cùng phân khúc nhưng chi phí sạc mỗi tháng chỉ khoảng {cost} nghìn, sau hai năm gần như hoàn vốn.",
      "Tôi chọn gói thuê pin để giảm giá xe ban đầu, khoản trả góp hằng tháng vẫn nằm trong ngân sách gia đình.",
      "Chính sách trả góp linh hoạt, thủ tục vay nhanh và giá lăn bánh được báo rõ nên tôi không gặp phí ẩn.",
      "So với tiền xăng và bảo dưỡng xe cũ, tổng chi phí sở hữu {model} thấp hơn đáng kể.",
      "Mức giá bản {trim} hợp lý so với trang bị nhận được, tôi thấy khoản đầu tư này xứng đáng.",
    ],
    con: [
      "Giá lăn bánh vượt ngân sách ban đầu của tôi gần 80 triệu nên tôi phải vay thêm.",
      "Phí đặt cọc và các khoản phụ tôi thấy hơi cao so với kỳ vọng ban đầu.",
      "Giá bán cao hơn xe xăng cùng cỡ, nếu không có ưu đãi tôi đã chọn phương án khác.",
      "Chi phí thay pin về lâu dài vẫn là điều tôi còn do dự khi tính tổng chi phí sở hữu.",
      "Gói thuê pin cộng tiền sạc mỗi tháng không rẻ như tôi tưởng, cần cân nhắc kỹ ngân sách.",
    ],
  },
  range: {
    pro: [
      "Pin bản {trim} chạy thực tế khoảng {range} km trong phố, đủ cho cả tuần làm việc của tôi.",
      "Tôi sạc tại nhà vào ban đêm, sáng ra đủ dùng cả ngày, gần như không cần ghé trạm sạc nhanh.",
      "Một lần chạy đường dài hơn 200 km, tôi dừng sạc nhanh 25 phút rồi đi tiếp rất thoải mái.",
      "Mức tiêu thụ thực tế quanh 15 kWh/100 km, chi phí sạc rẻ hơn nhiều so với tiền xăng trước đây.",
      "Sau vài tuần tôi đã quen lịch sạc, cảm giác lo hết pin không còn như hồi mới nhận xe.",
    ],
    con: [
      "Trạm sạc nhanh ngoài tỉnh vẫn thưa nên tôi phải tính trước lộ trình mỗi lần về quê.",
      "Khi trời lạnh hoặc bật điều hòa mạnh, quãng đường thực tế giảm rõ so với con số hãng công bố.",
      "Sạc tại nhà cần lắp thêm bộ sạc và kiểm tra đường điện, chi phí ban đầu tôi chưa tính trước.",
      "Có lần trạm sạc bị chiếm chỗ, tôi phải chờ gần một tiếng khá bất tiện khi có việc gấp.",
    ],
  },
  charging: {
    pro: [
      "Bộ sạc tại nhà lắp đặt gọn gàng, mỗi tối cắm sạc khoảng bảy tiếng là đầy pin cho ngày hôm sau.",
      "Trạm sạc nhanh gần nhà hoạt động ổn định, tôi sạc từ 20% lên 80% chỉ mất khoảng 35 phút.",
      "Ứng dụng chỉ rõ trạm sạc còn trống và giá điện, tôi chủ động được lịch sạc mỗi ngày.",
      "Chi phí sạc tại nhà chỉ bằng một phần nhỏ tiền xăng, tôi tiết kiệm rõ rệt mỗi tháng.",
    ],
    con: [
      "Một số trạm sạc nhanh ngoài tỉnh hoạt động chập chờn, tôi phải thử hai trạm mới sạc được.",
      "Giá sạc nhanh giờ cao điểm khá cao nên tôi hạn chế dùng khi đi đường dài.",
      "Sạc tại nhà mất nhiều giờ, nếu tối về muộn tôi phải chờ đến sáng mới đủ pin.",
      "Chỗ sạc ở chung cư hạn chế, tôi phải xếp hàng với các xe khác vào buổi tối.",
    ],
  },
  rental: {
    pro: [
      "Tôi chọn thuê pin để giảm giá mua xe ban đầu, khoản phí thuê pin hằng tháng rõ ràng và dễ dự toán.",
      "Gói thuê pin giúp tôi yên tâm về tuổi thọ pin, khi dung lượng giảm sẽ được bảo hành hoặc đổi theo hợp đồng.",
      "Thuê pin giúp số tiền ban đầu vừa ngân sách, tôi không phải lo khoản thay pin lớn sau vài năm.",
    ],
    con: [
      "Phí thuê pin hằng tháng cộng thêm tiền sạc khiến chi phí sở hữu thực tế cao hơn tôi tính ban đầu.",
      "Điều khoản thuê pin còn phức tạp, tôi phải hỏi lại đại lý nhiều lần mới hiểu rõ quyền lợi.",
      "Tôi cân nhắc giữa thuê pin và kèm pin rất lâu vì chưa chắc phương án nào tiết kiệm hơn trong năm năm.",
    ],
  },
  family: {
    pro: [
      "Không gian rộng, hai ghế sau lắp được hai ghế trẻ em mà vẫn ngồi thoải mái người lớn.",
      "Cốp để được xe đẩy gấp gọn và vài túi đồ đi siêu thị, cuối tuần đi chơi không phải chật vật.",
      "Sàn phẳng, trẻ nhỏ lên xuống dễ, ông bà cũng không phải cúi người nhiều.",
      "Hàng ghế thứ ba đủ cho người cao 1m65 ngồi chặng 100 km, cả gia đình tôi rất hài lòng.",
      "Điều hòa làm lạnh nhanh cả khoang sau, các con ngồi sau không phàn nàn mỗi khi trời nóng.",
    ],
    con: [
      "Hàng ghế thứ ba hơi chật với người lớn, chỉ phù hợp trẻ em hoặc chặng đường ngắn.",
      "Cốp khi mở cả ba hàng ghế khá nhỏ, đi xa gia đình tôi phải để đồ gọn lại.",
      "Trẻ nhỏ lên xuống hơi cao, tôi phải bế con mỗi lần thay vì để con tự bước lên.",
      "Khoang sau thiếu cửa gió riêng, mùa hè các con ngồi sau hơi nóng.",
    ],
  },
  safety: {
    pro: [
      "Phanh tự động và cảnh báo điểm mù hoạt động ổn định, tôi thấy an toàn hơn khi đi phố đông.",
      "Xe có camera 360, đỗ xe trong hẻm hẹp dễ hơn nhiều so với xe cũ của tôi.",
      "Cảnh báo giữ làn giúp tôi tỉnh táo hơn trên đường cao tốc dài, đặc biệt lúc trời tối.",
      "Thân xe chắc, túi khí đầy đủ, tôi yên tâm cho con ngồi hàng ghế sau.",
    ],
    con: [
      "Cảnh báo điểm mù đôi khi báo nhầm khi trời mưa nên tôi phải tắt bớt một số chức năng.",
      "Camera 360 ban đêm hơi nhiễu, tôi vẫn phải quan sát trực tiếp thay vì tin hoàn toàn vào màn hình.",
      "Hệ thống phanh khẩn cấp can thiệp hơi sớm, có lần làm tôi giật mình trên phố.",
    ],
  },
  performance: {
    pro: [
      "Cảm giác lái êm, cách âm tốt, qua gờ giảm tốc không bồng bềnh như tôi lo lúc chạy thử.",
      "Tăng tốc tức thì, vượt xe trên cao tốc rất tự tin dù xe đang chở đủ người.",
      "Vô lăng chắc, vào cua ổn định nhờ trọng tâm thấp, tôi thấy kiểm soát tốt trong phố.",
      "Chạy đường đèo vẫn đầm và ổn định, cả gia đình tôi không ai bị say xe.",
    ],
    con: [
      "Treo hơi cứng, đi đường xấu trong phố hơi xóc khiến hành khách sau khó chịu.",
      "Tiếng ồn lốp rõ khi chạy cao tốc, tôi phải tăng âm lượng nhạc để dễ chịu hơn.",
      "Xe nặng nên phản hồi phanh đầu hơi mềm, tôi cần thời gian làm quen mới tự tin.",
    ],
  },
  interior: {
    pro: [
      "Nội thất sạch sẽ, màn hình lớn dễ dùng, các nút điều khiển quen tay và bố trí hợp lý.",
      "Thiết kế ngoại thất gọn gàng, nhiều người trong cơ quan khen, tôi thấy tự tin khi đi gặp khách.",
      "Ghế da mềm, chất liệu hoàn thiện tốt tạo cảm giác cao cấp hơn mức giá của {model}.",
      "Trần kính và khoang cabin thoáng giúp hành khách thấy dễ chịu hơn nhiều trên đường dài.",
    ],
    con: [
      "Màn hình thỉnh thoảng khựng khi khởi động, tôi phải chờ vài giây mới dùng được bản đồ.",
      "Nội thất dùng nhiều nhựa cứng, chưa xứng với mức giá tôi bỏ ra.",
      "Một số tiện nghi phải mua gói thêm, tôi thấy hơi tiếc vì giá niêm yết đã không thấp.",
    ],
  },
  quality: {
    pro: [
      "Chất lượng hoàn thiện tốt, các chi tiết nội thất và ngoại thất đều chắc chắn sau nhiều tháng sử dụng.",
      "Độ bền vận hành thuyết phục, tôi chưa gặp lỗi gì đáng kể sau hàng nghìn km chạy mỗi ngày.",
      "Cảm giác lái êm và ổn định, chất lượng cách âm tốt hơn tôi kỳ vọng ở mẫu xe cùng tầm tiền.",
    ],
    con: [
      "Sau vài tháng đã có tiếng rè nhỏ ở taplo, chúng tôi phải mang vào xưởng kiểm tra lại.",
      "Chất lượng nhựa và đường chỉ nội thất chưa đều, tôi kỳ vọng xe mới phải hoàn thiện hơn.",
      "Phần mềm đôi lúc báo lỗi cảm biến, dù ít nhưng làm tôi chưa thật sự yên tâm về chất lượng.",
    ],
  },
  service: {
    pro: [
      "Đại lý giao xe đúng hẹn, nhân viên giải thích kỹ về sạc và bảo hành pin trước khi tôi ký hợp đồng.",
      "Tư vấn viên theo tôi từ lúc xem xe đến khi bàn giao, không hối thúc nên tôi thấy thoải mái.",
      "Khi xe gặp lỗi cảm biến, đại lý nhận sửa trong ngày và cập nhật tiến độ rõ ràng qua điện thoại.",
      "Bộ phận chăm sóc khách hàng gọi lại đúng hẹn, tôi không phải chờ đợi hay gọi nhắc nhiều lần.",
    ],
    con: [
      "Thủ tục giao xe ở đại lý chậm, tôi phải chờ gần hai tuần mới nhận được xe đúng hẹn.",
      "Nhân viên ít cập nhật tiến độ, tôi phải chủ động gọi hỏi nhiều lần mới biết xe đang ở đâu.",
      "Khi bảo dưỡng, đại lý báo thêm hạng mục không rõ lý do, tôi phải yêu cầu giải thích mới đồng ý.",
      "Đường dây hỗ trợ cuối tuần phản hồi chậm, tôi phải chờ hơn một tiếng mới được kết nối.",
    ],
  },
  delivery: {
    pro: [
      "Bàn giao xe nhanh gọn, nhân viên hướng dẫn đầy đủ tính năng và kết nối ứng dụng ngay tại showroom.",
      "Thủ tục giấy tờ được chuẩn bị trước nên ngày giao xe tôi chỉ ký vài giấy tờ là xong.",
      "Xe được vệ sinh sạch và kiểm tra kỹ trước bàn giao, tôi hài lòng với quy trình giao xe.",
    ],
    con: [
      "Ngày giao xe tôi phải chờ gần một buổi sáng vì giấy tờ chưa hoàn tất, trải nghiệm chưa trọn vẹn.",
      "Xe bàn giao thiếu một phụ kiện nhỏ đã đặt trước, đại lý hẹn bổ sung nhưng tôi phải chờ gần hai tuần.",
      "Nhân viên bàn giao khá vội, ít hướng dẫn sạc tại nhà khiến tôi mất thêm thời gian tự tìm hiểu.",
    ],
  },
  warranty: {
    pro: [
      "Bảo hành pin mười năm khiến tôi yên tâm hơn hẳn khi quyết định chuyển sang xe điện.",
      "Lịch bảo dưỡng định kỳ được nhắc qua ứng dụng, tôi không bỏ lỡ lần nào và xưởng làm nhanh.",
      "Cứu hộ 24/7 đã hỗ trợ tôi một lần hết ắc quy phụ, phản hồi chỉ trong 30 phút.",
      "Đại lý giải thích rõ điều kiện bảo hành pin trước khi tôi ký hợp đồng nên tôi không thấy bất ngờ.",
    ],
    con: [
      "Điều kiện bảo hành pin còn nhiều điều khoản tôi chưa hiểu rõ, cần tư vấn thêm mới dám yên tâm.",
      "Phụ tùng thay thế phải chờ đặt hàng, thời gian sửa chữa kéo dài gần một tuần.",
      "Tôi lo chi phí thay pin sau khi hết bảo hành vẫn còn cao, chưa thấy chính sách hỗ trợ rõ ràng.",
    ],
  },
  accessories: {
    pro: [
      "Phụ kiện chính hãng như thảm lót sàn và bọc vô lăng lắp vừa khít, tôi hài lòng với chất lượng.",
      "Bộ sạc di động theo xe tiện khi về quê, tôi chỉ cần cắm ổ điện thường là sạc được qua đêm.",
      "Tôi đặt thêm gói tiện nghi và camera hành trình, trang bị được lắp gọn và dùng ổn định.",
    ],
    con: [
      "Phụ kiện chính hãng giá khá cao so với thị trường, tôi phải chọn lọc mới dám mua thêm.",
      "Bộ sạc tặng kèm công suất thấp nên sạc khá lâu, tôi phải mua thêm bộ sạc treo tường.",
      "Một vài phụ kiện tôi đặt trước không có sẵn, đại lý hẹn bổ sung sau khá bất tiện.",
    ],
  },
  resale: {
    pro: [
      "Chính sách thu cũ đổi mới minh bạch, tôi biết trước giá trị còn lại nên yên tâm xuống tiền.",
      "Giá xe giữ khá tốt sau một năm, đại lý định giá lại cao hơn tôi nghĩ ban đầu.",
    ],
    con: [
      "Tôi vẫn lo xe điện mất giá nhanh, chưa có nhiều dữ liệu bán lại để yên tâm.",
      "Đại lý định giá xe cũ thấp hơn kỳ vọng, tôi chưa quyết định đổi xe trong lúc này.",
    ],
  },
};

const PERSONA_ASPECTS = {
  family: ["family", "safety", "range", "charging", "interior", "performance", "price", "warranty", "service", "delivery", "accessories", "quality", "rental"],
  commuter: ["range", "charging", "price", "performance", "interior", "safety", "resale", "warranty", "service", "delivery", "quality", "accessories", "rental"],
  firstEv: ["range", "charging", "rental", "price", "resale", "safety", "interior", "quality", "service", "delivery", "warranty", "accessories", "performance"],
  business: ["price", "range", "charging", "performance", "quality", "rental", "service", "delivery", "warranty", "safety", "resale", "accessories", "interior"],
  tech: ["interior", "safety", "performance", "charging", "quality", "range", "price", "accessories", "service", "delivery", "warranty", "resale", "rental"],
  budget: ["price", "rental", "range", "charging", "resale", "quality", "safety", "service", "delivery", "warranty", "accessories", "interior", "performance"],
  enthusiast: ["performance", "interior", "range", "charging", "quality", "safety", "price", "resale", "service", "warranty", "accessories", "delivery", "rental"],
  city: ["interior", "charging", "range", "price", "safety", "performance", "quality", "service", "delivery", "warranty", "accessories", "resale", "rental"],
};

const REFLECTIONS = {
  family: [
    "Điều tôi cân nhắc nhất trước khi mua là không gian đủ cho cả nhà và an toàn cho trẻ nhỏ; giờ tôi thấy lo lắng ban đầu đã được giải tỏa.",
    "Tôi hỏi rất kỹ về bảo hành pin và túi khí, vì với gia đình tôi chiếc xe phải bảo vệ được con trước khi nói đến tốc độ.",
  ],
  commuter: [
    "Trước khi mua tôi tính chi phí sạc, phí đỗ xe và thời gian sạc, vì với tôi xe phải tiết kiệm thật chứ không chỉ đẹp.",
    "Tôi đã cân nhắc giữa xe điện và xe xăng rất lâu, cuối cùng chọn điện vì chi phí mỗi tháng thấp hơn rõ rệt.",
  ],
  firstEv: [
    "Tôi đọc nhiều bài về pin và trạm sạc trước khi xuống tiền, cảm giác hồi hộp chỉ giảm khi tôi đã sạc tại nhà vài lần.",
    "Điều làm tôi yên tâm nhất là bảo hành pin dài hạn, vì rủi ro lớn nhất trong đầu tôi là chi phí thay pin.",
  ],
  business: [
    "Tôi quyết định dựa trên chi phí mỗi km và thời gian xe dừng chờ sạc, không phải cảm giác lái nhất thời.",
    "Với đội xe, điều quan trọng là ổn định và minh bạch chi phí; tôi theo dõi từng chuyến để biết xe có thật sự tiết kiệm.",
  ],
  tech: [
    "Tôi thích thử tính năng mới, nhưng điều giữ tôi lại là phần mềm cập nhật đều và ít lỗi hơn tôi tưởng.",
    "Tôi so sánh màn hình, trợ lý giọng nói và khả năng cập nhật qua mạng với xe cũ, đây là điểm tôi quan tâm nhất.",
  ],
  budget: [
    "Tôi cân nhắc rất lâu vì sợ chi phí ẩn, sau cùng chọn thuê pin để số tiền ban đầu vừa với khả năng.",
    "Điều tôi quan tâm nhất là tổng chi phí sở hữu ba năm, không phải giá niêm yết trên brochure.",
  ],
  enthusiast: [
    "Tôi chấp nhận đổi vài tiện nghi để lấy cảm giác lái, miễn là xe ổn định và phản hồi đúng ý.",
    "Tôi đã chạy thử ba mẫu trước khi chọn, điều tôi tìm là sự cân bằng giữa êm và chắc.",
  ],
  city: [
    "Tôi cần xe nhỏ để đỗ trong hẻm, nhưng vẫn muốn đủ an toàn và tiện nghi cho hai người.",
    "Điều tôi sợ nhất là xe quá khổ, khó xoay trở; sau khi dùng tôi thấy kích thước này đúng nhu cầu.",
  ],
};

const DETAIL_SENTENCES = [
  "Tôi ghi lại cảm nhận này sau khi đã sử dụng xe hằng ngày trong điều kiện thời tiết và cung đường khác nhau.",
  "Trước khi quyết định, tôi đã đến showroom xem xe hai lần và chạy thử cả đường phố lẫn cao tốc.",
  "Chi tiêu cho xe nằm trong kế hoạch gia đình nên tôi theo dõi hóa đơn sạc và bảo dưỡng mỗi tháng.",
  "Tôi thường đi làm một mình vào ngày thường và chở đủ người vào cuối tuần, nên cần xe cân bằng.",
  "Sau khi nhận xe, tôi dành thời gian đọc hướng dẫn và làm quen các tính năng trước khi dùng thường xuyên.",
  "Tôi mong hãng tiếp tục cải thiện phần mềm và dịch vụ hậu mãi để trải nghiệm ngày càng tốt hơn.",
];

const CLOSINGS = {
  5: [
    "Tôi đã giới thiệu mẫu xe này cho đồng nghiệp và sẽ cân nhắc mua thêm cho gia đình nếu cần.",
    "Sau vài tháng dùng, tôi thấy đây là khoản đầu tư xứng đáng cho gia đình.",
    "Tôi không hối tiếc khi chọn mẫu xe này, mức độ hài lòng vượt kỳ vọng ban đầu.",
  ],
  4: [
    "Tổng thể tôi hài lòng, chỉ cần vài điểm nhỏ được cải thiện là hoàn hảo.",
    "Tôi thấy mẫu xe này đáng tiền, dù vẫn còn vài chi tiết chưa thật sự ưng ý.",
    "Sau vài tháng, tôi vẫn chọn mẫu xe này nếu phải quyết định lại, nhưng sẽ cân nhắc thêm trang bị.",
  ],
  3: [
    "Tôi thấy xe ổn nhưng chưa thuyết phục hoàn toàn, cần thêm thời gian trải nghiệm.",
    "Có điểm tôi thích và có điểm tôi chưa hài lòng, tổng thể ở mức chấp nhận được.",
    "Với mức giá này tôi kỳ vọng nhiều hơn, nên tôi sẽ chờ bản cập nhật tiếp theo.",
  ],
  2: [
    "Tôi hơi thất vọng so với kỳ vọng ban đầu, sẽ cân nhắc kỹ nếu giới thiệu cho người khác.",
    "Vấn đề lớn nhất của tôi là trải nghiệm sau bán, chiếc xe vẫn đi được nhưng niềm tin chưa cao.",
    "Nếu được chọn lại, tôi sẽ so sánh thêm vài mẫu khác trước khi xuống tiền.",
  ],
  1: [
    "Tôi không hài lòng với trải nghiệm này và đang cân nhắc các phương án khác.",
    "Tôi chia sẻ để hãng biết và cải thiện, vì với tôi trải nghiệm hiện tại chưa xứng với số tiền bỏ ra.",
  ],
};

const TITLES = {
  5: ["Rất đáng tiền cho nhu cầu của tôi", "Hài lòng hơn mong đợi sau vài tháng", "Chọn {model} là quyết định đúng", "Gia đình tôi dùng hằng ngày và rất ưng"],
  4: ["Đáng tiền, còn vài điểm nhỏ cần cải thiện", "Ổn trong tầm giá, sẽ giới thiệu cho bạn bè", "{model} đáp ứng đúng nhu cầu", "Tốt, chỉ cần cải thiện trải nghiệm đại lý"],
  3: ["Ổn nhưng chưa thuyết phục hoàn toàn", "Có điểm mạnh, có điểm chưa hài lòng", "Trải nghiệm ở mức chấp nhận được"],
  2: ["Chưa xứng với kỳ vọng của tôi", "Xe đi được nhưng dịch vụ sau bán cần cải thiện", "Hơi thất vọng sau tháng đầu sử dụng"],
  1: ["Trải nghiệm chưa xứng với số tiền", "Tôi sẽ cân nhắc lại lựa chọn của mình"],
};

const REPLY_TEMPLATES = {
  positive: [
    "Cảm ơn bạn đã chia sẻ trải nghiệm tích cực về {model}. Đội ngũ Lạc Việt EV rất vui khi nhận được đánh giá chi tiết của bạn và luôn sẵn sàng hỗ trợ khi bạn cần.\n\nĐội ngũ Lạc Việt EV",
    "Cảm ơn bạn đã chia sẻ cảm nhận về {model}. Những góp ý chân thành của bạn giúp Đội ngũ Lạc Việt EV tiếp tục nâng cao chất lượng sản phẩm và dịch vụ.\n\nĐội ngũ Lạc Việt EV",
  ],
  neutral: [
    "Cảm ơn bạn đã chia sẻ đánh giá trung thực về {model}. Đội ngũ Lạc Việt EV ghi nhận những điểm bạn nêu và sẽ tiếp tục cải thiện trải nghiệm sản phẩm, dịch vụ.\n\nĐội ngũ Lạc Việt EV",
    "Cảm ơn bạn đã chia sẻ quan điểm về {model}. Đội ngũ Lạc Việt EV trân trọng cả mặt tích cực lẫn điểm cần khắc phục mà bạn phản ánh để hoàn thiện hơn.\n\nĐội ngũ Lạc Việt EV",
  ],
  negative: [
    "Cảm ơn bạn đã chia sẻ trải nghiệm chưa trọn vẹn về {model}. Đội ngũ Lạc Việt EV thành thật xin lỗi vì những bất tiện bạn gặp phải và mong bạn liên hệ bộ phận hỗ trợ khách hàng để được ghi nhận chi tiết.\n\nĐội ngũ Lạc Việt EV",
    "Cảm ơn bạn đã chia sẻ góp ý về {model}. Đội ngũ Lạc Việt EV xin lỗi về trải nghiệm chưa tốt và rất mong bạn liên hệ bộ phận chăm sóc khách hàng để được hỗ trợ trực tiếp.\n\nĐội ngũ Lạc Việt EV",
  ],
};

function ratingBand(rating) {
  if (rating >= 4) return "positive";
  if (rating === 3) return "neutral";
  return "negative";
}

export function generateAdminReply({ rating, modelName, variant = 0 } = {}) {
  const value = Number(rating);
  if (!Number.isInteger(value) || value < 1 || value > 5) throw new Error(`invalid rating ${rating}`);
  const name = typeof modelName === "string" && modelName.trim() !== "" ? modelName.trim() : "mẫu xe Lạc Việt EV";
  const templates = REPLY_TEMPLATES[ratingBand(value)];
  const offset = Math.abs(Number.isInteger(Number(variant)) ? Number(variant) : 0) % templates.length;
  return fill(templates[offset], { model: name });
}

export function personaForModel(rng, model) {
  const segment = String(model?.segment ?? "").toLowerCase();
  const category = String(model?.category ?? "").toLowerCase();
  const seats = Number(model?.seats ?? 5);
  let allowed;
  if (segment === "doanh-nghiep" || category === "van" || category === "pickup") {
    allowed = ["business", "budget", "firstEv"];
  } else if (segment === "hieu-nang" || category === "coupe") {
    allowed = ["enthusiast", "tech", "commuter"];
  } else if (segment === "do-thi" || category === "mini" || category === "hatchback") {
    allowed = ["city", "budget", "firstEv", "commuter"];
  } else if (seats >= 7 || category === "mpv") {
    allowed = ["family", "business", "firstEv"];
  } else {
    allowed = ["family", "commuter", "firstEv", "tech", "budget", "city"];
  }
  return pick(rng, allowed);
}

function realRange(trim, rng) {
  const declared = Number(trim?.rangeKm ?? 400);
  const usable = Math.max(120, Math.round((declared * (0.72 + rng() * 0.16)) / 5) * 5);
  return Math.max(120, usable);
}

function aspectPlan(rng, persona, rating) {
  const pool = PERSONA_ASPECTS[persona] ?? PERSONA_ASPECTS.commuter;
  const shuffled = [...pool];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const proCount = rating === 5 ? 4 + (rng() < 0.4 ? 1 : 0) : rating === 4 ? 3 : rating === 3 ? 2 : rating === 2 ? 1 : 0;
  const conCount = rating === 5 ? 0 : rating === 4 ? 1 : rating === 3 ? 2 : rating === 2 ? 3 : 4;
  const pros = shuffled.slice(0, proCount);
  const cons = shuffled.slice(proCount, proCount + conCount);
  return { pros, cons };
}

function sentenceForAspect(rng, aspect, kind, model, vars) {
  const bucket = ASPECT_POOLS[aspect]?.[kind];
  if (!bucket || bucket.length === 0) return "";
  const base = aspect === "family" && (model.seats ?? 5) < 7
    ? bucket.filter((template) => !/ghế thứ ba|ba hàng ghế/.test(template))
    : bucket;
  const templates = base.length > 0 ? base : bucket;
  return fill(pick(rng, templates), vars);
}

/**
 * Builds one deterministic Vietnamese review body (80-220 words) and title.
 * Topics cover price, range/charging, battery rental, family/space, safety,
 * performance, interior/design, quality, service/handover, delivery, warranty,
 * accessories and resale so the admin psychology digest has real signals.
 */
export function generateBulkReview({ ordinal = 0, model, trim, rating } = {}) {
  const value = Number(rating);
  if (!Number.isInteger(value) || value < 1 || value > 5) throw new Error(`invalid rating ${rating}`);
  if (!model || !model.id || !model.name) throw new Error("model with id and name is required");
  const seedLabel = `${safeOrdinal(ordinal)}|${model.id}|${model.slug ?? ""}|${value}|${trim?.id ?? trim?.name ?? ""}`;
  const rng = bulkReviewRng(`content:${seedLabel}`);
  const persona = personaForModel(rng, model);
  const vars = {
    model: model.name,
    trim: trim?.name ?? "Tiêu chuẩn",
    range: realRange(trim, rng),
    months: 3 + Math.floor(rng() * 10),
    cost: 450 + Math.floor(rng() * 250),
  };

  const parts = [];
  const push = (template, optional) => {
    const text = fill(template, vars).trim();
    if (text) parts.push({ text, optional });
  };
  push(pick(rng, MODEL_LEADS), false);
  push(pick(rng, OPENERS[persona] ?? OPENERS.commuter), false);
  push(pick(rng, CONTEXTS[persona] ?? CONTEXTS.commuter), true);

  const { pros, cons } = aspectPlan(rng, persona, value);
  const usedAspects = new Set();
  const addAspect = (aspect, kind) => {
    if (!aspect || usedAspects.has(aspect)) return;
    usedAspects.add(aspect);
    const sentence = sentenceForAspect(rng, aspect, kind, model, vars);
    if (sentence) push(sentence, true);
  };
  for (const aspect of pros) addAspect(aspect, "pro");
  for (const aspect of cons) addAspect(aspect, "con");

  // Keep service/handover/delivery/warranty/accessories present across the corpus.
  const commonCandidates = ["service", "delivery", "warranty", "accessories"];
  const commonAspect = pick(rng, commonCandidates);
  if (!usedAspects.has(commonAspect)) {
    addAspect(commonAspect, value <= 2 ? "con" : value === 3 ? (rng() < 0.5 ? "pro" : "con") : "pro");
  }

  push(pick(rng, REFLECTIONS[persona] ?? REFLECTIONS.commuter), false);
  push(pick(rng, CLOSINGS[value]), false);

  let body = parts
    .map((part) => part.text)
    .map((part) => part.trim())
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();

  const usedDetails = new Set();
  let guard = 0;
  while (countWords(body) < 92 && guard < 20) {
    guard += 1;
    const detail = pick(rng, DETAIL_SENTENCES);
    if (usedDetails.has(detail)) continue;
    usedDetails.add(detail);
    const text = fill(detail, vars).trim();
    if (!text) continue;
    parts.push({ text, optional: true });
    body = parts.map((part) => part.text.trim()).filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
  }

  guard = 0;
  while (countWords(body) > 218 && guard < 40) {
    guard += 1;
    let removed = false;
    for (let i = parts.length - 1; i >= 2; i -= 1) {
      if (parts[i].optional) {
        parts.splice(i, 1);
        removed = true;
        break;
      }
    }
    if (!removed) break;
    body = parts.map((part) => part.text.trim()).filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
  }

  if (countWords(body) > 220) {
    const clipped = body.split(/\s+/).slice(0, 220).join(" ").replace(/[,;:.\s]+$/u, "");
    body = `${clipped}.`;
  }
  if (countWords(body) < 80) {
    guard = 0;
    while (countWords(body) < 84 && guard < 20) {
      guard += 1;
      const detail = pick(rng, DETAIL_SENTENCES);
      const text = fill(detail, vars).trim();
      if (!text) continue;
      body = `${body} ${text}`.replace(/\s+/g, " ").trim();
    }
  }

  const title = fill(pick(rng, TITLES[value]), vars).slice(0, 120);
  return { rating: value, title, body };
}

/* -------------------------------------------------------------------------- */
/* Plan builder                                                                */
/* -------------------------------------------------------------------------- */

function allocateModelTargets(modelCount, totalTarget) {
  if (modelCount <= 0) return [];
  const base = Math.floor(totalTarget / modelCount);
  const remainder = totalTarget % modelCount;
  return Array.from({ length: modelCount }, (_value, index) => base + (index < remainder ? 1 : 0));
}

/**
 * Builds the deterministic bulk-review plan.
 *
 * - Owners are synthetic demo customers only, sorted, rotated per model with a
 *   coprime stride so a model never gets the same owner twice and coverage is
 *   balanced across models.
 * - Existing review pairs/ids are skipped; existing own seeded rows are ignored
 *   during owner probing so partial reruns keep the same slot ids/pairs.
 * - A slot needs a synthetic quote/order/payment/ledger only when the owner has
 *   no existing eligible purchase for that model.
 * - `limit` caps newly planned reviews this run; `scale` multiplies the base
 *   target (780).
 */
export function buildBulkReviewPlan({
  owners = [],
  catalog = { models: [] },
  existingReviews = [],
  existingEligibleOrders = [],
  dealers = [],
  commissionRules = [],
  now = Date.now(),
  scale = 1,
  limit = null,
} = {}) {
  const nowMs = toMs(now);
  const factor = Number.isSafeInteger(Number(scale)) && Number(scale) >= 1 ? Number(scale) : 1;
  const totalTarget = BASE_TOTAL_REVIEWS * factor;
  const limitValue = limit === null || limit === undefined ? Infinity : Number(limit);
  const cap = Number.isSafeInteger(limitValue) && limitValue >= 1 ? limitValue : Infinity;

  const normalizedOwners = selectSyntheticOwners(owners);
  const models = normalizeCatalog(catalog);
  const activeDealers = normalizeDealers(dealers);
  const eligiblePairs = normalizeEligiblePairs(existingEligibleOrders);

  const existingPairs = new Set();
  const blockingPairs = new Set();
  const existingReviewIds = new Set();
  for (const review of existingReviews ?? []) {
    if (!review || typeof review !== "object") continue;
    const id = typeof review.id === "string" ? review.id : "";
    if (id) existingReviewIds.add(id);
    const userId = typeof review.userId === "string" ? review.userId : "";
    const modelId = typeof review.vehicleModelId === "string" ? review.vehicleModelId : "";
    if (!userId || !modelId) continue;
    const key = pairKey(userId, modelId);
    existingPairs.add(key);
    if (!id.startsWith(SEED_BULK_REVIEWS_PREFIX)) blockingPairs.add(key);
  }

  const ratings = buildRatingSequence(totalTarget);
  const items = [];
  const targetByModel = allocateModelTargets(models.length, totalTarget);
  const ownerCount = normalizedOwners.length;
  const step = coprimeStep(ownerCount);

  let ordinal = 0;
  let skippedExisting = 0;
  let skippedNoOwner = 0;
  let shortfall = 0;
  let capped = false;

  if (ownerCount === 0 || models.length === 0 || activeDealers.length === 0) {
    return finalizePlan({
      items: [],
      totalTarget,
      skippedExisting: 0,
      skippedNoOwner: totalTarget,
      models: models.length,
      ownersAvailable: ownerCount,
      dealersAvailable: activeDealers.length,
      existingPairs: existingPairs.size,
      factor,
    });
  }

  for (let modelRank = 0; modelRank < models.length && !capped; modelRank += 1) {
    const model = models[modelRank];
    const modelSlots = targetByModel[modelRank] ?? 0;
    const usedOwners = new Set();
    const baseOffset = (modelRank * 11) % ownerCount;

    for (let slotIndex = 0; slotIndex < modelSlots; slotIndex += 1) {
      const slotOrdinal = ordinal;
      ordinal += 1;
      if (ordinal > ratings.length) break;

      let owner = null;
      for (let probe = 0; probe < ownerCount; probe += 1) {
        const position = (baseOffset + (slotIndex + probe) * step) % ownerCount;
        const candidate = normalizedOwners[position];
        if (!candidate || usedOwners.has(candidate.id)) continue;
        if (blockingPairs.has(pairKey(candidate.id, model.id))) continue;
        owner = candidate;
        usedOwners.add(candidate.id);
        break;
      }
      if (!owner) {
        skippedNoOwner += 1;
        continue;
      }

      const index = slotOrdinal + 1;
      const reviewId = reviewIdFor(index);
      const key = pairKey(owner.id, model.id);
      if (existingPairs.has(key) || existingReviewIds.has(reviewId)) {
        skippedExisting += 1;
        continue;
      }

      if (items.length >= cap) {
        capped = true;
        break;
      }

      const trim = model.trims[(slotOrdinal + modelRank) % model.trims.length];
      const rating = ratings[slotOrdinal] ?? 4;
      const content = generateBulkReview({ ordinal: slotOrdinal, model, trim, rating });
      const replied = isRepliedOrdinal(slotOrdinal);
      const timestamps = timestampsForOrdinal(slotOrdinal, nowMs);
      const adminReply = replied
        ? generateAdminReply({ rating, modelName: model.name, variant: slotOrdinal })
        : null;

      const review = {
        id: reviewId,
        userId: owner.id,
        vehicleModelId: model.id,
        rating,
        title: content.title,
        body: content.body,
        status: "PUBLISHED",
        adminReply,
        adminRepliedAt: replied ? timestamps.adminRepliedAt : null,
        createdAt: timestamps.createdAt,
        updatedAt: timestamps.updatedAt,
      };

      const needsOrder = !eligiblePairs.has(key);
      let quote = null;
      let order = null;
      let payment = null;
      let ledgerEntry = null;
      let dealerId = null;

      if (needsOrder) {
        const dealer = activeDealers[slotOrdinal % activeDealers.length];
        dealerId = dealer.id;
        const amountVnd = trim.basePriceVnd;
        const depositVnd = (amountVnd * 10n) / 100n;
        const commissionRateBps = resolveCommissionRateBps(commissionRules, dealer.id, model.category);
        const commissionVnd = (amountVnd * BigInt(commissionRateBps)) / 10_000n;
        const dealerEarningVnd = amountVnd - commissionVnd;
        const quoteId = quoteIdFor(index);
        const orderId = orderIdFor(index);
        const paymentId = paymentIdFor(index);
        const ledgerId = ledgerIdFor(index);

        quote = {
          id: quoteId,
          userId: owner.id,
          config: buildQuoteConfig({ trim, dealer }),
          snapshot: buildQuoteSnapshot({ model, trim, amountVnd, dealer }),
          totalVnd: amountVnd,
          expiresAt: timestamps.quoteExpiresAt,
          status: "ACTIVE",
          createdAt: timestamps.quoteCreatedAt,
        };
        order = {
          id: orderId,
          userId: owner.id,
          quoteId,
          dealerId: dealer.id,
          amountVnd,
          discountVnd: 0n,
          depositVnd,
          commissionRateBps,
          commissionVnd,
          status: "DELIVERED",
          idempotencyKey: orderIdempotencyKeyFor(index),
          createdAt: timestamps.orderCreatedAt,
        };
        payment = {
          id: paymentId,
          orderId,
          provider: "mock",
          amountVnd: depositVnd,
          status: "SUCCEEDED",
          providerRef: paymentRefFor(index),
          createdAt: timestamps.paymentCreatedAt,
        };
        ledgerEntry = {
          id: ledgerId,
          dealerId: dealer.id,
          orderId,
          type: "COMMISSION_ACCRUAL",
          direction: "CREDIT",
          amountVnd: dealerEarningVnd,
          marker: `ACCRUAL:${orderId}`,
          note: `Commission accrual for order ${orderId}`,
          createdAt: timestamps.paymentCreatedAt,
        };
      }

      items.push({
        ordinal: slotOrdinal,
        index,
        modelId: model.id,
        modelSlug: model.slug,
        modelName: model.name,
        trimId: trim.id,
        trimName: trim.name,
        dealerId,
        ownerId: owner.id,
        ownerEmail: owner.email,
        needsOrder,
        replied,
        timestamps,
        review,
        quote,
        order,
        payment,
        ledgerEntry,
      });
    }
  }

  shortfall = Math.max(0, totalTarget - (items.length + skippedExisting + skippedNoOwner));
  return finalizePlan({
    items,
    totalTarget,
    skippedExisting,
    skippedNoOwner,
    shortfall,
    models: models.length,
    ownersAvailable: ownerCount,
    dealersAvailable: activeDealers.length,
    existingPairs: existingPairs.size,
    factor,
  });
}

function finalizePlan(input) {
  const items = input.items;
  return {
    items,
    reviews: items.map((item) => item.review),
    quotes: items.filter((item) => item.quote).map((item) => item.quote),
    orders: items.filter((item) => item.order).map((item) => item.order),
    payments: items.filter((item) => item.payment).map((item) => item.payment),
    ledgerEntries: items.filter((item) => item.ledgerEntry).map((item) => item.ledgerEntry),
    summary: {
      target: input.totalTarget,
      scale: input.factor,
      planned: items.length,
      skippedExisting: input.skippedExisting,
      skippedNoOwner: input.skippedNoOwner,
      shortfall: input.shortfall ?? Math.max(0, input.totalTarget - items.length - input.skippedExisting - input.skippedNoOwner),
      models: input.models,
      ownersAvailable: input.ownersAvailable,
      dealersAvailable: input.dealersAvailable,
      existingPairs: input.existingPairs,
    },
  };
}

/** Aggregates a plan for dry-run / tests: totals by model, rating and reply. */
export function summarizeBulkReviewPlan(plan) {
  const ratings = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  const byModelMap = new Map();
  let replies = 0;
  let ratingSum = 0;
  let needsOrders = 0;
  let reusedExistingOrders = 0;
  let totalBodyWords = 0;
  let shortBodies = 0;
  for (const item of plan?.items ?? []) {
    const review = item.review;
    const rating = Number(review.rating);
    if (Number.isInteger(rating) && rating >= 1 && rating <= 5) {
      ratings[rating] += 1;
      ratingSum += rating;
    }
    if (review.adminReply) replies += 1;
    if (item.needsOrder) needsOrders += 1;
    else reusedExistingOrders += 1;
    const words = countWords(review.body);
    totalBodyWords += words;
    if (words < 80 || words > 220) shortBodies += 1;
    const key = item.modelId;
    if (!byModelMap.has(key)) {
      byModelMap.set(key, {
        modelId: item.modelId,
        slug: item.modelSlug,
        name: item.modelName,
        count: 0,
        ratings: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
        replies: 0,
      });
    }
    const entry = byModelMap.get(key);
    entry.count += 1;
    if (Number.isInteger(rating) && rating >= 1 && rating <= 5) entry.ratings[rating] += 1;
    if (review.adminReply) entry.replies += 1;
  }
  const byModel = [...byModelMap.values()].sort(
    (left, right) => compareText(left.slug, right.slug) || compareText(left.modelId, right.modelId),
  );
  const total = plan?.items?.length ?? 0;
  return {
    ...plan?.summary,
    total,
    ratings,
    replies,
    replyShare: total === 0 ? 0 : replies / total,
    averageRating: total === 0 ? 0 : ratingSum / total,
    averageBodyWords: total === 0 ? 0 : Math.round(totalBodyWords / total),
    shortBodies,
    needsOrders,
    reusedExistingOrders,
    byModel,
  };
}
