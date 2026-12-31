/**
 * Pure, deterministic planning helpers for the production-safe order-detail
 * enrichment seed (`pnpm seed:order-details`).
 *
 * Nothing here touches the network, filesystem or database. The CLI drives
 * the real checkout/admin HTTP API; these helpers decide the fixed slot list,
 * idempotency keys, deterministic stock assignment, coupon/campaign selection
 * and the remaining API steps for every slot so `--dry-run`, apply, rerun and
 * `--verify` all agree.
 */

export const SEED_ORDER_DETAILS_PREFIX = "seeddetail-";
export const REFERRER_EMAIL = "seed.detail.ref@demo.lacviet.local";
export const REFERRER_NAME = "Lê Hoàng Nam";
export const FALLBACK_CAMPAIGN_CODE = "SEED27C1";
export const SYNTHETIC_DETAIL_EMAIL_PATTERN =
  /^seed\.detail\.(?:ref|\d{2})@demo\.lacviet\.local$/;

const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9_-]{8,80}$/;
const COUPON_CODE_PATTERN = /^[A-Za-z0-9_-]{3,32}$/;
const CAMPAIGN_CODE_PATTERN = /^[A-Za-z0-9_-]{3,32}$/;
const REFERRAL_CODE_PATTERN = /^LV-[A-Z0-9]{6}$/;

function pad2(value) {
  return String(value).padStart(2, "0");
}

function slot(definition) {
  const seq = definition.seq;
  const customerEmail = customerEmailForSlot(seq);
  const key = orderIdempotencyKey(definition);
  return Object.freeze({
    useCoupon: false,
    useCampaign: false,
    useReferral: false,
    rewardReferral: false,
    useTradeIn: false,
    refundOutcome: null,
    cancelReason: null,
    deliverNote: null,
    tradeIn: null,
    ...definition,
    seq,
    customerEmail,
    key,
  });
}

function customerEmailForSlot(seq) {
  return `seed.detail.${pad2(seq)}@demo.lacviet.local`;
}

/**
 * Deterministic order slots in creation order (1 = oldest, 15 = newest). The
 * last slots are deliberately the showcase set so the first admin order page
 * (newest first) shows PENDING_DEPOSIT, DEPOSIT_PAID, ALLOCATED, DELIVERED and
 * CANCELLED with refunds, coupons, campaigns, referral and trade-in detail.
 *
 * paymentPlan:
 *   NONE                    leave the order PENDING_DEPOSIT (payment CREATED)
 *   PAY                     mock-pay the deposit then stop at desiredStatus
 *   CANCEL_BEFORE_PAY       cancel while PENDING_DEPOSIT (no refund)
 *   CANCEL_AFTER_PAY        pay, then cancel (refund requested by the API)
 *   CANCEL_THEN_LATE_CAPTURE cancel unpaid, then mock-pay late (refund + event)
 */
export const ORDER_DETAIL_SLOTS = Object.freeze([
  slot({
    seq: 1,
    slug: "01-deposit-paid-coupon-campaign",
    customerName: "Nguyễn Minh Anh",
    desiredStatus: "DEPOSIT_PAID",
    paymentPlan: "PAY",
    useCoupon: true,
    useCampaign: true,
  }),
  slot({
    seq: 2,
    slug: "02-cancelled-unpaid",
    customerName: "Trần Quốc Bảo",
    desiredStatus: "CANCELLED",
    paymentPlan: "CANCEL_BEFORE_PAY",
    cancelReason: "Khách đổi mẫu xe khác trước khi đặt cọc.",
  }),
  slot({
    seq: 3,
    slug: "03-cancelled-refund-rejected",
    customerName: "Lê Thu Hà",
    desiredStatus: "CANCELLED",
    paymentPlan: "CANCEL_AFTER_PAY",
    refundOutcome: "REJECTED",
    useCoupon: true,
    useCampaign: true,
    cancelReason: "Khách hủy đơn sau khi đã thanh toán cọc.",
  }),
  slot({
    seq: 4,
    slug: "04-allocated-campaign",
    customerName: "Phạm Đức Huy",
    desiredStatus: "ALLOCATED",
    paymentPlan: "PAY",
    useCampaign: true,
  }),
  slot({
    seq: 5,
    slug: "05-delivered-coupon",
    customerName: "Hoàng Mai Linh",
    desiredStatus: "DELIVERED",
    paymentPlan: "PAY",
    useCoupon: true,
    deliverNote: "Bàn giao xe tại showroom, khách đã kiểm tra và ký biên bản.",
  }),
  slot({
    seq: 6,
    slug: "06-cancelled-refund-processed",
    customerName: "Vũ Tấn Phát",
    desiredStatus: "CANCELLED",
    paymentPlan: "CANCEL_AFTER_PAY",
    refundOutcome: "PROCESSED",
    useCoupon: true,
    useCampaign: true,
    cancelReason: "Khách hủy đơn vì thay đổi kế hoạch tài chính.",
  }),
  slot({
    seq: 7,
    slug: "07-cancelled-late-capture",
    customerName: "Đặng Khánh Ly",
    desiredStatus: "CANCELLED",
    paymentPlan: "CANCEL_THEN_LATE_CAPTURE",
    refundOutcome: "PROCESSED",
    useCampaign: true,
    cancelReason: "Khách hủy đơn trước khi hoàn tất thanh toán.",
  }),
  slot({
    seq: 8,
    slug: "08-deposit-paid-referral-rewarded",
    customerName: "Bùi Trung Kiên",
    desiredStatus: "DEPOSIT_PAID",
    paymentPlan: "PAY",
    useCoupon: true,
    useCampaign: true,
    useReferral: true,
    rewardReferral: true,
  }),
  slot({
    seq: 9,
    slug: "09-pending-referral",
    customerName: "Đỗ Ngọc Diệp",
    desiredStatus: "PENDING_DEPOSIT",
    paymentPlan: "NONE",
    useCoupon: true,
    useCampaign: true,
    useReferral: true,
  }),
  slot({
    seq: 10,
    slug: "10-deposit-paid-referral",
    customerName: "Ngô Văn Lộc",
    desiredStatus: "DEPOSIT_PAID",
    paymentPlan: "PAY",
    useCoupon: true,
    useCampaign: true,
    useReferral: true,
  }),
  slot({
    seq: 11,
    slug: "11-allocated-coupon-campaign",
    customerName: "Trịnh Hải Yến",
    desiredStatus: "ALLOCATED",
    paymentPlan: "PAY",
    useCoupon: true,
    useCampaign: true,
  }),
  slot({
    seq: 12,
    slug: "12-delivered-trade-in",
    customerName: "Lý Gia Bảo",
    desiredStatus: "DELIVERED",
    paymentPlan: "PAY",
    useCoupon: true,
    useCampaign: true,
    useTradeIn: true,
    deliverNote: "Bàn giao xe kèm hồ sơ thu cũ đổi mới đã đối chiếu.",
    tradeIn: {
      marker: "seeddetail-12-trade-in",
      brand: "Toyota",
      model: "Vios",
      year: 2020,
      mileageKm: 45_000,
      plate: "30A-512.34",
      conditionNotes:
        "Xe gia đình sử dụng kỹ, bảo dưỡng định kỳ tại hãng. seeddetail-12-trade-in",
      offerVnd: "25000000",
      offerNote: "Giá thu mua sau khi kiểm tra xe tại showroom.",
    },
  }),
  slot({
    seq: 13,
    slug: "13-cancelled-refund-pending",
    customerName: "Phan Thanh Tùng",
    desiredStatus: "CANCELLED",
    paymentPlan: "CANCEL_AFTER_PAY",
    refundOutcome: "REQUESTED",
    useCoupon: true,
    useCampaign: true,
    cancelReason: "Khách hủy đơn trước khi xe được phân bổ.",
  }),
  slot({
    seq: 14,
    slug: "14-cancelled-refund-processed-new",
    customerName: "Đinh Thu Trang",
    desiredStatus: "CANCELLED",
    paymentPlan: "CANCEL_AFTER_PAY",
    refundOutcome: "PROCESSED",
    useCampaign: true,
    cancelReason: "Khách hủy đơn vì chờ phiên bản mới.",
  }),
  slot({
    seq: 15,
    slug: "15-pending-coupon",
    customerName: "Tạ Hoài Nam",
    desiredStatus: "PENDING_DEPOSIT",
    paymentPlan: "NONE",
    useCoupon: true,
    useCampaign: true,
  }),
]);

export function isSyntheticDetailCustomer(email) {
  return typeof email === "string" && SYNTHETIC_DETAIL_EMAIL_PATTERN.test(email.trim().toLowerCase());
}

/** Stable key: `seeddetail-<slug>`; matches POST /orders idempotencyKey rules. */
export function orderIdempotencyKey(definitionOrSlug) {
  const slug =
    typeof definitionOrSlug === "string"
      ? definitionOrSlug
      : String(definitionOrSlug?.slug ?? "");
  const key = `${SEED_ORDER_DETAILS_PREFIX}${slug}`;
  return key;
}

export function isOwnOrderKey(key) {
  return typeof key === "string" && key.startsWith(SEED_ORDER_DETAILS_PREFIX);
}

export function isValidIdempotencyKey(key) {
  return typeof key === "string" && IDEMPOTENCY_KEY_PATTERN.test(key) && key.length <= 80;
}

export function isValidReferralCode(code) {
  return typeof code === "string" && REFERRAL_CODE_PATTERN.test(code);
}

export function parseVnd(value) {
  if (typeof value === "bigint") return value >= 0n ? value : 0n;
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value >= 0 ? BigInt(value) : 0n;
  }
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    return BigInt(value.trim());
  }
  return 0n;
}

function toTime(value) {
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number") return value;
  if (typeof value === "string") return Date.parse(value);
  return NaN;
}

/**
 * Public, ACTIVE, in-window coupons with remaining global usage and a
 * minimum-order threshold satisfied by `grossAmountVnd`. Rotated by
 * `startIndex` so adjacent slots use different coupon codes deterministically.
 */
export function selectCouponCandidates(
  coupons,
  { grossAmountVnd, now = Date.now(), startIndex = 0 } = {},
) {
  const gross = parseVnd(grossAmountVnd);
  const nowMs = toTime(now);
  const rows = Array.isArray(coupons) ? coupons : [];
  const eligible = [];
  for (const coupon of rows) {
    if (!coupon || typeof coupon !== "object") continue;
    const code = typeof coupon.code === "string" ? coupon.code.trim() : "";
    if (!COUPON_CODE_PATTERN.test(code)) continue;
    if (coupon.assigned === true || coupon.assignedUserId !== null && coupon.assignedUserId !== undefined) {
      continue;
    }
    if (coupon.status !== "ACTIVE") continue;
    const startsAt = toTime(coupon.startsAt);
    const endsAt = toTime(coupon.endsAt);
    if (!Number.isFinite(nowMs) || !Number.isFinite(startsAt) || !Number.isFinite(endsAt)) continue;
    if (startsAt > nowMs || endsAt < nowMs) continue;
    if (parseVnd(coupon.minOrderVnd) > gross) continue;
    const usageLimit = coupon.usageLimit;
    const redemptions = Number(
      coupon.redemptions ?? coupon._count?.redemptions ?? coupon.usedCount ?? 0,
    );
    if (
      usageLimit !== null &&
      usageLimit !== undefined &&
      Number.isFinite(Number(usageLimit)) &&
      redemptions >= Number(usageLimit)
    ) {
      continue;
    }
    eligible.push(code);
  }
  eligible.sort((left, right) => (left < right ? -1 : left > right ? 1 : 0));
  const unique = [...new Set(eligible)];
  if (unique.length === 0) return [];
  const offset = ((Number(startIndex) || 0) % unique.length + unique.length) % unique.length;
  return [...unique.slice(offset), ...unique.slice(0, offset)];
}

/**
 * Pick a RUNNING campaign inside its validity window, deterministically rotated
 * by slot index; falls back to the seeded campaign code so the order still
 * carries stable attribution when no campaign is currently running.
 */
export function selectCampaignCode(campaigns, { now = Date.now(), startIndex = 0 } = {}) {
  const nowMs = toTime(now);
  const rows = Array.isArray(campaigns) ? campaigns : [];
  const eligible = [];
  for (const campaign of rows) {
    if (!campaign || typeof campaign !== "object") continue;
    const code = typeof campaign.code === "string" ? campaign.code.trim().toUpperCase() : "";
    if (!CAMPAIGN_CODE_PATTERN.test(code)) continue;
    if (campaign.status !== "RUNNING") continue;
    const startsAt = toTime(campaign.startsAt);
    const endsAt = toTime(campaign.endsAt);
    if (!Number.isFinite(nowMs) || !Number.isFinite(startsAt) || !Number.isFinite(endsAt)) continue;
    if (startsAt > nowMs || endsAt < nowMs) continue;
    eligible.push(code);
  }
  const unique = [...new Set(eligible)].sort((left, right) =>
    left < right ? -1 : left > right ? 1 : 0,
  );
  if (unique.length === 0) return FALLBACK_CAMPAIGN_CODE;
  const offset = ((Number(startIndex) || 0) % unique.length + unique.length) % unique.length;
  return unique[offset];
}

function normalizePairs(pairs) {
  const rows = Array.isArray(pairs) ? pairs : [];
  return rows
    .filter(
      (pair) =>
        pair &&
        pair.dealerId &&
        pair.modelId &&
        pair.trimId &&
        Number.isFinite(Number(pair.count)) &&
        Number(pair.count) > 0,
    )
    .map((pair) => ({
      dealerId: String(pair.dealerId),
      dealerName: String(pair.dealerName ?? ""),
      dealerProvince: String(pair.dealerProvince ?? "Ho Chi Minh"),
      modelId: String(pair.modelId),
      modelName: String(pair.modelName ?? ""),
      trimId: String(pair.trimId),
      trimName: String(pair.trimName ?? ""),
      count: Math.trunc(Number(pair.count)),
    }))
    .sort((left, right) => {
      if (left.dealerId !== right.dealerId) return left.dealerId < right.dealerId ? -1 : 1;
      if (left.modelId !== right.modelId) return left.modelId < right.modelId ? -1 : 1;
      return 0;
    });
}

/**
 * Deterministic stock assignment for missing slots: cycles through the sorted
 * dealer/model pairs so models and dealers vary, consuming one unit per slot.
 * Slots that cannot be covered are returned in `shortfall` (never oversold).
 */
export function assignSlotsToStock(slots, pairs) {
  const normalized = normalizePairs(pairs);
  const remaining = normalized.map((pair) => ({ ...pair }));
  const assignments = [];
  const shortfall = [];
  if (remaining.length === 0) {
    return { assignments, shortfall: [...slots] };
  }
  for (const item of slots) {
    const start = ((Number(item.seq) || 0) - 1) % remaining.length;
    let picked = -1;
    for (let offset = 0; offset < remaining.length; offset += 1) {
      const index = (start + offset) % remaining.length;
      if (remaining[index].count > 0) {
        picked = index;
        break;
      }
    }
    if (picked < 0) {
      shortfall.push(item);
      continue;
    }
    const pair = { ...remaining[picked] };
    delete pair.count;
    assignments.push({ slot: item, pair });
    remaining[picked].count -= 1;
  }
  return { assignments, shortfall };
}

export function buildOrderDetailPlan({
  slots = ORDER_DETAIL_SLOTS,
  existingKeys = [],
  stockPairs = [],
} = {}) {
  const existingSet = new Set(
    (Array.isArray(existingKeys) ? existingKeys : []).filter((key) => isOwnOrderKey(key)),
  );
  const orderedSlots = [...slots].sort((left, right) => left.seq - right.seq);
  const existingSlots = orderedSlots.filter((item) => existingSet.has(item.key));
  const missingSlots = orderedSlots.filter((item) => !existingSet.has(item.key));
  const { assignments, shortfall } = assignSlotsToStock(missingSlots, stockPairs);
  const pairByKey = new Map(assignments.map((entry) => [entry.slot.key, entry.pair]));
  return {
    total: orderedSlots.length,
    existingCount: existingSlots.length,
    existingKeys: existingSlots.map((item) => item.key),
    missingCount: missingSlots.length,
    missing: missingSlots.map((item) => ({
      slot: item,
      pair: pairByKey.get(item.key) ?? null,
    })),
    shortfall: shortfall.map((item) => item.key),
    stockUnits: normalizePairs(stockPairs).reduce((sum, pair) => sum + pair.count, 0),
  };
}

export function summarizeOrderDetailPlan(plan) {
  const statuses = {};
  const paymentStatuses = {};
  let coupons = 0;
  let campaigns = 0;
  let referrals = 0;
  let tradeIns = 0;
  let refunds = 0;
  for (const entry of plan.missing ?? []) {
    const item = entry.slot;
    statuses[item.desiredStatus] = (statuses[item.desiredStatus] ?? 0) + 1;
    paymentStatuses[expectedPaymentStatus(item)] =
      (paymentStatuses[expectedPaymentStatus(item)] ?? 0) + 1;
    if (item.useCoupon) coupons += 1;
    if (item.useCampaign) campaigns += 1;
    if (item.useReferral) referrals += 1;
    if (item.useTradeIn) tradeIns += 1;
    if (item.refundOutcome) refunds += 1;
  }
  return {
    total: plan.total,
    existing: plan.existingCount,
    missing: plan.missingCount,
    shortfall: plan.shortfall.length,
    statuses,
    paymentStatuses,
    coupons,
    campaigns,
    referrals,
    tradeIns,
    refunds,
  };
}

/** Payment status the API leaves after the slot's planned flow. */
export function expectedPaymentStatus(item) {
  switch (item.paymentPlan) {
    case "NONE":
      return "CREATED";
    case "PAY":
      return "SUCCEEDED";
    case "CANCEL_BEFORE_PAY":
      return "CREATED";
    case "CANCEL_AFTER_PAY":
      if (item.refundOutcome === "PROCESSED") return "REFUNDED";
      if (item.refundOutcome === "REJECTED") return "SUCCEEDED";
      return "REFUND_PENDING";
    case "CANCEL_THEN_LATE_CAPTURE":
      if (item.refundOutcome === "PROCESSED") return "REFUNDED";
      if (item.refundOutcome === "REJECTED") return "SUCCEEDED";
      return "REFUND_PENDING";
    default:
      return "CREATED";
  }
}

function outcomeSteps(outcome) {
  if (outcome === "PROCESSED") return ["APPROVE_REFUND"];
  if (outcome === "REJECTED") return ["REJECT_REFUND"];
  return [];
}

function allocationSteps(item, currentStatus) {
  if (item.desiredStatus === "ALLOCATED") {
    return currentStatus === "DEPOSIT_PAID" ? ["ALLOCATE"] : [];
  }
  if (item.desiredStatus === "DELIVERED") {
    if (currentStatus === "DEPOSIT_PAID") return ["ALLOCATE", "DELIVER"];
    if (currentStatus === "ALLOCATED") return ["DELIVER"];
    return [];
  }
  return [];
}

/**
 * Remaining API steps to bring an order to the slot's desired end state.
 * Pure and idempotent: a finished slot yields [], a partially progressed slot
 * yields only the remaining transitions, and externally advanced orders are
 * never downgraded.
 */
export function progressSteps(item, order) {
  const payments = Array.isArray(order?.payments) ? order.payments : [];
  const refunds = Array.isArray(order?.refunds) ? order.refunds : [];
  const succeeded = payments.find((payment) => payment?.status === "SUCCEEDED") ?? null;
  const pendingRefundPayment = payments.find((payment) => payment?.status === "REFUND_PENDING") ?? null;
  const created = payments.find((payment) => payment?.status === "CREATED") ?? null;
  const payment = succeeded ?? pendingRefundPayment ?? created ?? payments[0] ?? null;
  const refund = refunds[0] ?? null;

  if (!order) {
    if (item.paymentPlan === "NONE") return ["CREATE"];
    if (item.paymentPlan === "PAY") {
      return ["CREATE", "PAY", ...allocationSteps(item, "DEPOSIT_PAID")];
    }
    if (item.paymentPlan === "CANCEL_BEFORE_PAY") return ["CREATE", "CANCEL"];
    if (item.paymentPlan === "CANCEL_AFTER_PAY") {
      return ["CREATE", "PAY", "CANCEL", ...outcomeSteps(item.refundOutcome)];
    }
    if (item.paymentPlan === "CANCEL_THEN_LATE_CAPTURE") {
      return ["CREATE", "CANCEL", "LATE_PAY", ...outcomeSteps(item.refundOutcome)];
    }
    return ["CREATE"];
  }

  const status = String(order.status ?? "");

  if (item.paymentPlan === "NONE") return [];

  if (item.paymentPlan === "PAY") {
    if (status === "PENDING_DEPOSIT") {
      return ["PAY", ...allocationSteps(item, "DEPOSIT_PAID")];
    }
    if (status === "DEPOSIT_PAID" || status === "ALLOCATED") {
      return allocationSteps(item, status);
    }
    return [];
  }

  if (item.paymentPlan === "CANCEL_BEFORE_PAY") {
    if (status === "PENDING_DEPOSIT") return ["CANCEL"];
    if (status === "DEPOSIT_PAID" || status === "ALLOCATED") return ["CANCEL"];
    return [];
  }

  if (item.paymentPlan === "CANCEL_AFTER_PAY") {
    if (status === "PENDING_DEPOSIT") {
      if (payment?.status === "CREATED" || !payment) {
        return ["PAY", "CANCEL", ...outcomeSteps(item.refundOutcome)];
      }
      return ["CANCEL", ...outcomeSteps(item.refundOutcome)];
    }
    if (status === "DEPOSIT_PAID" || status === "ALLOCATED") {
      return ["CANCEL", ...outcomeSteps(item.refundOutcome)];
    }
    if (status !== "CANCELLED") return [];
    if (refund) {
      if (item.refundOutcome === "REQUESTED") return [];
      if (item.refundOutcome === "PROCESSED") {
        return refund.status === "REQUESTED" ? ["APPROVE_REFUND"] : [];
      }
      if (item.refundOutcome === "REJECTED") {
        return refund.status === "REQUESTED" ? ["REJECT_REFUND"] : [];
      }
      return [];
    }
    if (payment?.status === "CREATED") {
      return ["LATE_PAY", ...outcomeSteps(item.refundOutcome)];
    }
    return [];
  }

  if (item.paymentPlan === "CANCEL_THEN_LATE_CAPTURE") {
    if (status === "PENDING_DEPOSIT") {
      return ["CANCEL", "LATE_PAY", ...outcomeSteps(item.refundOutcome)];
    }
    if (status === "DEPOSIT_PAID" || status === "ALLOCATED") {
      return ["CANCEL", ...outcomeSteps(item.refundOutcome)];
    }
    if (status !== "CANCELLED") return [];
    if (refund) {
      if (item.refundOutcome === "REQUESTED") return [];
      if (item.refundOutcome === "PROCESSED") {
        return refund.status === "REQUESTED" ? ["APPROVE_REFUND"] : [];
      }
      if (item.refundOutcome === "REJECTED") {
        return refund.status === "REQUESTED" ? ["REJECT_REFUND"] : [];
      }
      return [];
    }
    if (payment?.status === "CREATED") {
      return ["LATE_PAY", ...outcomeSteps(item.refundOutcome)];
    }
    return [];
  }

  return [];
}
