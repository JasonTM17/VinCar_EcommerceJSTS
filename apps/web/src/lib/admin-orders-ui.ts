import { formatVND } from "./formatters.ts";

/**
 * Pure helpers for the admin order-detail drawer.
 *
 * The admin order-list endpoint returns a light row shape; the detail endpoint
 * `GET /admin/orders/:id` is expected to return the order with quote, payments
 * (+ payment events), refunds, reservation/vehicleUnit, couponRedemption,
 * referral, tradeInRequest, ledger entries, audit/timeline and summary money
 * fields. Because that endpoint is additive and can evolve, every value here is
 * read defensively from `unknown`: missing, malformed or renamed optional fields
 * degrade to safe empty values instead of crashing the drawer.
 */

type UnknownRecord = Record<string, unknown>;

export type AdminOrderDetailUser = {
  id: string | null;
  name: string | null;
  email: string | null;
  phone: string | null;
};

export type AdminOrderDetailDealer = {
  id: string | null;
  name: string | null;
  province: string | null;
  phone: string | null;
};

export type AdminOrderDetailOption = {
  name: string;
  priceVnd: string | null;
};

export type AdminOrderDetailPromotion = {
  code: string | null;
  name: string | null;
  discountVnd: string | null;
};

export type AdminOrderDetailBatteryRental = {
  mode: string | null;
  planId: string | null;
  planCode: string | null;
  planName: string | null;
  monthlyFeeVnd: string | null;
  deductedVnd: string | null;
};

export type AdminOrderDetailQuote = {
  id: string | null;
  totalVnd: string;
  status: string | null;
  expiresAt: string | null;
  vehicle: {
    modelName: string | null;
    trimName: string | null;
    colorName: string | null;
    modelSlug: string | null;
    province: string | null;
    promotionCode: string | null;
    options: AdminOrderDetailOption[];
    batteryRental: AdminOrderDetailBatteryRental | null;
    promotions: AdminOrderDetailPromotion[];
    breakdown: {
      vehicleBeforeDiscountVnd: string | null;
      discountVnd: string | null;
      onRoadTotalVnd: string | null;
      registrationFeeVnd: string | null;
      plateFeeVnd: string | null;
      otherFeesVnd: string | null;
      optionsTotalVnd: string | null;
    };
  };
  rawConfigFields: Array<{ label: string; value: string }>;
};

export type AdminOrderDetailPaymentEvent = {
  id: string;
  type: string;
  providerEventId: string | null;
  createdAt: string | null;
  raw: unknown;
};

export type AdminOrderDetailPayment = {
  id: string;
  provider: string | null;
  amountVnd: string;
  status: string;
  createdAt: string | null;
  providerRef: string | null;
  events: AdminOrderDetailPaymentEvent[];
};

export type AdminOrderDetailRefund = {
  id: string;
  amountVnd: string;
  status: string;
  reason: string | null;
  createdAt: string | null;
};

export type AdminOrderDetailReservation = {
  id: string | null;
  status: string;
  expiresAt: string | null;
  vehicleUnitId: string | null;
  vehicleUnit: {
    id: string | null;
    vin: string | null;
    status: string | null;
    modelName: string | null;
    trimName: string | null;
  } | null;
};

export type AdminOrderDetailCoupon = {
  id: string | null;
  code: string | null;
  name: string | null;
  description: string | null;
  discountType: string | null;
  discountVnd: string | null;
  createdAt: string | null;
};

export type AdminOrderDetailReferral = {
  id: string | null;
  code: string | null;
  status: string | null;
  rewardType: string | null;
  rewardVnd: string | null;
  qualifiedAt: string | null;
  rewardedAt: string | null;
  referrerName: string | null;
};

export type AdminOrderDetailTradeIn = {
  id: string | null;
  brand: string | null;
  model: string | null;
  year: number | null;
  mileageKm: number | null;
  plate: string | null;
  status: string | null;
  offerVnd: string | null;
  creditVnd: string | null;
  offerNote: string | null;
  rejectionReason: string | null;
};

export type AdminOrderDetailLedgerEntry = {
  id: string;
  type: string | null;
  direction: string | null;
  amountVnd: string;
  marker: string | null;
  note: string | null;
  createdAt: string | null;
};

export type AdminOrderDetailAuditEntry = {
  id: string;
  action: string;
  actorId: string | null;
  resource: string | null;
  createdAt: string | null;
  meta: unknown;
};

export type AdminOrderDetailTimelineEntry = {
  id: string;
  label: string;
  description: string | null;
  status: string | null;
  at: string | null;
  kind: string | null;
};

export type AdminOrderDetailMoney = {
  amountVnd: string;
  discountVnd: string;
  tradeInCreditVnd: string;
  depositVnd: string;
  commissionVnd: string;
  commissionRateBps: number;
  netPayableVnd: string;
  remainingVnd: string;
  paymentsTotalVnd: string;
  paidTotalVnd: string;
  refundsTotalVnd: string;
};

export type AdminOrderDetail = {
  id: string;
  status: string;
  createdAt: string | null;
  updatedAt: string | null;
  dealerId: string | null;
  dealer: AdminOrderDetailDealer | null;
  userId: string | null;
  user: AdminOrderDetailUser | null;
  campaignCode: string | null;
  referralCode: string | null;
  money: AdminOrderDetailMoney;
  quote: AdminOrderDetailQuote | null;
  payments: AdminOrderDetailPayment[];
  refunds: AdminOrderDetailRefund[];
  reservation: AdminOrderDetailReservation | null;
  coupon: AdminOrderDetailCoupon | null;
  referral: AdminOrderDetailReferral | null;
  tradeIn: AdminOrderDetailTradeIn | null;
  ledgerEntries: AdminOrderDetailLedgerEntry[];
  audit: AdminOrderDetailAuditEntry[];
  timeline: AdminOrderDetailTimelineEntry[];
  extraFields: Array<{ label: string; value: string }>;
};

/** Canonical vi-VN timeline/audit labels. Unknown keys fall back to the raw key. */
export const ORDER_TIMELINE_LABELS_VI: Record<string, string> = {
  ORDER_CREATED: "Tạo đơn hàng",
  ORDER_DEPOSIT_PAID: "Khách đặt cọc",
  ORDER_ALLOCATED: "Phân bổ xe cho đơn",
  ORDER_DELIVERED: "Bàn giao xe",
  ORDER_CANCELLED: "Hủy đơn hàng",
  PAYMENT_SUCCEEDED: "Thanh toán thành công",
  PAYMENT_FAILED: "Thanh toán thất bại",
  "payment.succeeded": "Thanh toán thành công",
  "payment.failed": "Thanh toán thất bại",
  "payment.refunded": "Đã hoàn tiền",
  REFUND_REQUESTED: "Yêu cầu hoàn tiền",
  REFUND_PROCESSED: "Đã xử lý hoàn tiền",
  REFUND_REJECTED: "Từ chối hoàn tiền",
  COUPON_REDEEMED: "Sử dụng mã giảm giá",
  REFERRAL_CREATED: "Tạo lượt giới thiệu",
  REFERRAL_QUALIFIED: "Lượt giới thiệu đủ điều kiện",
  REFERRAL_REWARDED: "Xác nhận thưởng giới thiệu",
  REFERRAL_CANCELLED: "Hủy lượt giới thiệu",
  TRADE_IN_SUBMITTED: "Gửi yêu cầu thu cũ đổi mới",
  TRADE_IN_REVIEW_STARTED: "Bắt đầu thẩm định xe cũ",
  TRADE_IN_OFFERED: "Đã báo giá thu cũ đổi mới",
  TRADE_IN_ACCEPTED: "Chấp nhận thu cũ đổi mới",
  TRADE_IN_REJECTED: "Từ chối thu cũ đổi mới",
  TRADE_IN_CANCELLED: "Hủy yêu cầu thu cũ đổi mới",
  TRADE_IN_CREDIT_APPLIED: "Áp dụng giá trị thu cũ đổi mới",
  TRADE_IN_CREDIT_RELEASED: "Giải phóng giá trị thu cũ đổi mới",
  LEDGER_ADJUSTED: "Điều chỉnh sổ cái",
};

/** vi-VN label for an order audit/timeline action or payment event type. */
export function orderTimelineLabelVi(action: string | null | undefined): string {
  const key = (action ?? "").trim();
  if (!key) return "—";
  return ORDER_TIMELINE_LABELS_VI[key] ?? ORDER_TIMELINE_LABELS_VI[key.toUpperCase()] ?? key;
}

export function paymentEventLabelVi(type: string | null | undefined): string {
  const key = (type ?? "").trim();
  if (!key) return "—";
  return ORDER_TIMELINE_LABELS_VI[key] ?? ORDER_TIMELINE_LABELS_VI[key.toUpperCase()] ?? key;
}

function asRecord(value: unknown): UnknownRecord {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as UnknownRecord) : {};
}

function hasKeys(record: UnknownRecord): boolean {
  return Object.keys(record).length > 0;
}

function listOf(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object") return [value];
  return [];
}

function text(value: unknown): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "bigint") return value.toString();
  return null;
}

function dateText(value: unknown): string | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  return text(value);
}

function pickText(...values: unknown[]): string | null {
  for (const value of values) {
    const found = text(value);
    if (found !== null) return found;
  }
  return null;
}

function pickDate(...values: unknown[]): string | null {
  for (const value of values) {
    const found = dateText(value);
    if (found !== null) return found;
  }
  return null;
}

function hasValue(value: unknown): boolean {
  return value !== null && value !== undefined && !(typeof value === "string" && value.trim() === "");
}

function pickRaw(...values: unknown[]): unknown {
  for (const value of values) {
    if (hasValue(value)) return value;
  }
  return undefined;
}

function toIntOrNull(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === "bigint") {
    const num = Number(value);
    return Number.isSafeInteger(num) ? num : null;
  }
  if (typeof value === "string" && /^-?\d+$/.test(value.trim())) {
    const parsed = Number(value.trim());
    return Number.isFinite(parsed) ? Math.trunc(parsed) : null;
  }
  return null;
}

/**
 * Normalizes any VND-ish value to an integer digit string (BigInt-safe, never
 * NaN, never floats). Unparseable values fall back to "0".
 */
export function normalizeVndString(value: unknown): string {
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return "0";
    return String(Math.trunc(value));
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed === "") return "0";
    if (/^-?\d+$/.test(trimmed)) return trimmed;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? String(Math.trunc(parsed)) : "0";
  }
  return "0";
}

function vndBigInt(value: unknown): bigint {
  try {
    return BigInt(normalizeVndString(value));
  } catch {
    return 0n;
  }
}

function sumVnd(values: unknown[]): string {
  let total = 0n;
  for (const value of values) total += vndBigInt(value);
  return total.toString();
}

function subtractVnd(left: unknown, right: unknown): string {
  return (vndBigInt(left) - vndBigInt(right)).toString();
}

function pickVnd(...values: unknown[]): string {
  for (const value of values) {
    if (hasValue(value)) return normalizeVndString(value);
  }
  return "0";
}

/** vi-VN money formatter shared by the drawer and timeline summaries. */
export function formatOrderMoneyVnd(value: string | number | bigint | null | undefined): string {
  return formatVND(value);
}

/** vi-VN date-time formatter; invalid/missing dates render the em dash. */
export function formatOrderDateTimeVi(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  const date =
    value instanceof Date
      ? value
      : new Date(typeof value === "string" || typeof value === "number" ? value : NaN);
  if (Number.isNaN(date.getTime())) return "—";
  try {
    return date.toLocaleString("vi-VN", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  } catch {
    return "—";
  }
}

export function isPaidPaymentStatus(status: string | null | undefined): boolean {
  const key = (status ?? "").trim().toUpperCase();
  return key === "PAID" || key === "SUCCEEDED" || key === "COMPLETED";
}

/** API path for the detail endpoint. */
export function adminOrderDetailApiPath(orderId: string): string {
  return `/admin/orders/${encodeURIComponent(orderId)}`;
}

/** Reads `?order=<id>` from a query string (with or without leading `?`). */
export function selectedOrderIdFromSearch(search: string | null | undefined): string | null {
  if (!search) return null;
  try {
    const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
    const value = params.get("order");
    const trimmed = value?.trim();
    return trimmed ? trimmed : null;
  } catch {
    return null;
  }
}

/**
 * Returns the query string with `order` set (or removed when orderId is empty),
 * preserving every other filter/query parameter. Includes the leading `?` and
 * returns "" when no parameters remain.
 */
export function withSelectedOrderParam(search: string | null | undefined, orderId: string | null | undefined): string {
  const params = new URLSearchParams((search ?? "").replace(/^\?/, ""));
  const id = (orderId ?? "").trim();
  if (id) params.set("order", id);
  else params.delete("order");
  const next = params.toString();
  return next ? `?${next}` : "";
}

function normalizeUser(raw: UnknownRecord): { user: AdminOrderDetailUser | null; userId: string | null } {
  const userRaw = asRecord(pickRaw(raw.user, raw.customer));
  const id = pickText(userRaw.id, raw.userId, raw.customerId);
  const name = pickText(userRaw.name, raw.userName, raw.customerName);
  const email = pickText(userRaw.email, raw.customerEmail);
  const phone = pickText(userRaw.phone, raw.customerPhone);
  if (!id && !name && !email && !phone) return { user: null, userId: null };
  return { user: { id, name, email, phone }, userId: id };
}

function normalizeDealer(raw: UnknownRecord): AdminOrderDetailDealer | null {
  const dealerRaw = asRecord(raw.dealer);
  const id = pickText(dealerRaw.id, raw.dealerId);
  const name = pickText(dealerRaw.name, raw.dealerName);
  const province = pickText(dealerRaw.province, dealerRaw.city, raw.dealerProvince);
  const phone = pickText(dealerRaw.phone, raw.dealerPhone);
  if (!id && !name && !province && !phone) return null;
  return { id, name, province, phone };
}

function rawScalarFields(record: UnknownRecord): Array<{ label: string; value: string }> {
  const fields: Array<{ label: string; value: string }> = [];
  for (const [key, value] of Object.entries(record)) {
    if (value === null || value === undefined) continue;
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed) fields.push({ label: key, value: trimmed });
    } else if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
      fields.push({ label: key, value: String(value) });
    }
  }
  return fields;
}

function normalizeQuote(raw: UnknownRecord): AdminOrderDetailQuote | null {
  const quoteRaw = asRecord(raw.quote);
  if (!hasKeys(quoteRaw)) return null;
  const snapshot = asRecord(quoteRaw.snapshot);
  const configuration = asRecord(snapshot.configuration);
  const breakdown = asRecord(snapshot.breakdown);
  const config = asRecord(quoteRaw.config);

  const optionsRaw = listOf(breakdown.options).map(asRecord).filter(hasKeys);
  let options: AdminOrderDetailOption[] = optionsRaw.map((option) => ({
    name: pickText(option.name, option.id) ?? "Tùy chọn",
    priceVnd: hasValue(option.priceVnd) ? normalizeVndString(option.priceVnd) : null,
  }));
  if (options.length === 0) {
    const optionIds = listOf(config.optionIds)
      .map((value) => text(value))
      .filter((value): value is string => Boolean(value));
    options = optionIds.map((id) => ({ name: id, priceVnd: null }));
  }

  const rentalRaw = asRecord(breakdown.batteryRental);
  const batteryMode = pickText(config.batteryMode, rentalRaw.mode);
  const planId = pickText(config.batteryRentalPlanId, rentalRaw.planId);
  const hasRental = hasKeys(rentalRaw) || batteryMode?.toUpperCase() === "RENTAL" || Boolean(planId);
  const batteryRental: AdminOrderDetailBatteryRental | null = hasRental
    ? {
        mode: batteryMode,
        planId,
        planCode: pickText(rentalRaw.planCode),
        planName: pickText(rentalRaw.planName),
        monthlyFeeVnd: hasValue(rentalRaw.monthlyFeeVnd) ? normalizeVndString(rentalRaw.monthlyFeeVnd) : null,
        deductedVnd: hasValue(rentalRaw.deductedVnd) ? normalizeVndString(rentalRaw.deductedVnd) : null,
      }
    : null;

  const promotions: AdminOrderDetailPromotion[] = listOf(snapshot.promotions)
    .map(asRecord)
    .map((promotion) => ({
      code: pickText(promotion.code),
      name: pickText(promotion.name),
      discountVnd: hasValue(promotion.discountVnd) ? normalizeVndString(promotion.discountVnd) : null,
    }))
    .filter((promotion) => Boolean(promotion.code || promotion.name));

  return {
    id: pickText(quoteRaw.id),
    totalVnd: normalizeVndString(quoteRaw.totalVnd),
    status: pickText(quoteRaw.status),
    expiresAt: pickDate(quoteRaw.expiresAt),
    vehicle: {
      modelName: pickText(configuration.modelName, config.modelName, configuration.model),
      trimName: pickText(configuration.trimName, config.trimName),
      colorName: pickText(configuration.colorName, config.colorName),
      modelSlug: pickText(configuration.modelSlug, config.modelSlug),
      province: pickText(config.province),
      promotionCode: pickText(config.promotionCode),
      options,
      batteryRental,
      promotions,
      breakdown: {
        vehicleBeforeDiscountVnd: hasValue(breakdown.vehicleBeforeDiscountVnd)
          ? normalizeVndString(breakdown.vehicleBeforeDiscountVnd)
          : null,
        discountVnd: hasValue(breakdown.discountVnd) ? normalizeVndString(breakdown.discountVnd) : null,
        onRoadTotalVnd: hasValue(breakdown.onRoadTotalVnd) ? normalizeVndString(breakdown.onRoadTotalVnd) : null,
        registrationFeeVnd: hasValue(breakdown.registrationFeeVnd)
          ? normalizeVndString(breakdown.registrationFeeVnd)
          : null,
        plateFeeVnd: hasValue(breakdown.plateFeeVnd) ? normalizeVndString(breakdown.plateFeeVnd) : null,
        otherFeesVnd: hasValue(breakdown.otherFeesVnd) ? normalizeVndString(breakdown.otherFeesVnd) : null,
        optionsTotalVnd: hasValue(breakdown.optionsTotalVnd) ? normalizeVndString(breakdown.optionsTotalVnd) : null,
      },
    },
    rawConfigFields: rawScalarFields(config),
  };
}

function normalizeReservation(raw: UnknownRecord): AdminOrderDetailReservation | null {
  const reservationRaw = asRecord(pickRaw(raw.reservation, raw.inventoryReservation));
  if (!hasKeys(reservationRaw)) return null;
  const unitRaw = asRecord(reservationRaw.vehicleUnit);
  const unitId = pickText(unitRaw.id, reservationRaw.vehicleUnitId);
  const vehicleUnit = hasKeys(unitRaw)
    ? {
        id: unitId,
        vin: pickText(unitRaw.vin),
        status: pickText(unitRaw.status),
        modelName: pickText(asRecord(unitRaw.model).name, unitRaw.modelName),
        trimName: pickText(asRecord(unitRaw.trim).name, unitRaw.trimName),
      }
    : null;
  return {
    id: pickText(reservationRaw.id),
    status: pickText(reservationRaw.status) ?? "",
    expiresAt: pickDate(reservationRaw.expiresAt),
    vehicleUnitId: unitId,
    vehicleUnit,
  };
}

function normalizePayments(raw: UnknownRecord): AdminOrderDetailPayment[] {
  return listOf(raw.payments)
    .map(asRecord)
    .map((payment, index) => {
      const events = listOf(payment.events)
        .map(asRecord)
        .map((event, eventIndex) => ({
          id: pickText(event.id) ?? `event-${index}-${eventIndex}`,
          type: pickText(event.type) ?? "UNKNOWN",
          providerEventId: pickText(event.providerEventId),
          createdAt: pickDate(event.createdAt),
          raw: event.raw ?? null,
        }));
      return {
        id: pickText(payment.id) ?? `payment-${index}`,
        provider: pickText(payment.provider),
        amountVnd: normalizeVndString(payment.amountVnd),
        status: pickText(payment.status) ?? "UNKNOWN",
        createdAt: pickDate(payment.createdAt),
        providerRef: pickText(payment.providerRef),
        events,
      };
    });
}

function normalizeRefunds(raw: UnknownRecord): AdminOrderDetailRefund[] {
  return listOf(pickRaw(raw.refunds, raw.refund))
    .map(asRecord)
    .map((refund, index) => ({
      id: pickText(refund.id) ?? `refund-${index}`,
      amountVnd: normalizeVndString(refund.amountVnd),
      status: pickText(refund.status) ?? "UNKNOWN",
      reason: pickText(refund.reason),
      createdAt: pickDate(refund.createdAt),
    }));
}

function normalizeCoupon(raw: UnknownRecord): AdminOrderDetailCoupon | null {
  const redemptionRaw = asRecord(raw.couponRedemption);
  const couponRaw = asRecord(pickRaw(redemptionRaw.coupon, raw.coupon));
  const code = pickText(couponRaw.code, redemptionRaw.code, raw.couponCode);
  if (!hasKeys(redemptionRaw) && !hasKeys(couponRaw) && !code) return null;
  return {
    id: pickText(redemptionRaw.id),
    code,
    name: pickText(couponRaw.name, redemptionRaw.name),
    description: pickText(couponRaw.description, redemptionRaw.description),
    discountType: pickText(couponRaw.discountType),
    discountVnd: hasValue(redemptionRaw.discountVnd)
      ? normalizeVndString(redemptionRaw.discountVnd)
      : hasValue(raw.discountVnd) && (hasKeys(redemptionRaw) || hasKeys(couponRaw))
        ? normalizeVndString(raw.discountVnd)
        : null,
    createdAt: pickDate(redemptionRaw.createdAt),
  };
}

function normalizeReferral(raw: UnknownRecord): AdminOrderDetailReferral | null {
  const referralRaw = asRecord(raw.referral);
  const code = pickText(referralRaw.code, raw.referralCode);
  if (!hasKeys(referralRaw) && !code) return null;
  const referrer = asRecord(referralRaw.referrer);
  return {
    id: pickText(referralRaw.id),
    code,
    status: pickText(referralRaw.status),
    rewardType: pickText(referralRaw.rewardType),
    rewardVnd: hasValue(referralRaw.rewardVnd) ? normalizeVndString(referralRaw.rewardVnd) : null,
    qualifiedAt: pickDate(referralRaw.qualifiedAt),
    rewardedAt: pickDate(referralRaw.rewardedAt),
    referrerName: pickText(referrer.name, referralRaw.referrerName),
  };
}

function normalizeTradeIn(raw: UnknownRecord): AdminOrderDetailTradeIn | null {
  const tradeRaw = asRecord(pickRaw(raw.tradeInRequest, raw.appliedTradeInRequest, raw.tradeIn));
  const creditRaw = pickRaw(raw.tradeInCreditVnd, raw.tradeInVnd, tradeRaw.creditVnd);
  const id = pickText(tradeRaw.id, raw.tradeInRequestId);
  if (!hasKeys(tradeRaw) && !hasValue(creditRaw) && !id) return null;
  return {
    id,
    brand: pickText(tradeRaw.brand),
    model: pickText(tradeRaw.model),
    year: toIntOrNull(tradeRaw.year),
    mileageKm: toIntOrNull(tradeRaw.mileageKm),
    plate: pickText(tradeRaw.plate),
    status: pickText(tradeRaw.status),
    offerVnd: hasValue(tradeRaw.offerVnd) ? normalizeVndString(tradeRaw.offerVnd) : null,
    creditVnd: hasValue(creditRaw) ? normalizeVndString(creditRaw) : null,
    offerNote: pickText(tradeRaw.offerNote),
    rejectionReason: pickText(tradeRaw.rejectionReason),
  };
}

function normalizeLedger(raw: UnknownRecord): AdminOrderDetailLedgerEntry[] {
  return listOf(pickRaw(raw.ledgerEntries, raw.ledger))
    .map(asRecord)
    .map((entry, index) => ({
      id: pickText(entry.id) ?? `ledger-${index}`,
      type: pickText(entry.type),
      direction: pickText(entry.direction),
      amountVnd: normalizeVndString(entry.amountVnd),
      marker: pickText(entry.marker),
      note: pickText(entry.note),
      createdAt: pickDate(entry.createdAt),
    }));
}

function normalizeAudit(raw: UnknownRecord): AdminOrderDetailAuditEntry[] {
  return listOf(pickRaw(raw.audit, raw.auditLogs, raw.auditTrail))
    .map(asRecord)
    .map((entry, index) => ({
      id: pickText(entry.id) ?? `audit-${index}`,
      action: pickText(entry.action) ?? "UNKNOWN",
      actorId: pickText(entry.actorId),
      resource: pickText(entry.resource),
      createdAt: pickDate(entry.createdAt),
      meta: entry.meta ?? null,
    }));
}

/** Builds a compact Vietnamese detail line from common audit meta keys. */
export function auditMetaSummaryVi(meta: unknown): string | null {
  const record = asRecord(meta);
  if (!hasKeys(record)) return null;
  const parts: string[] = [];
  if (hasValue(record.from) || hasValue(record.to)) {
    parts.push(`${pickText(record.from) ?? "—"} → ${pickText(record.to) ?? "—"}`);
  }
  const moneyLabels: Array<[string, string]> = [
    ["amountVnd", "Số tiền"],
    ["payableAmountVnd", "Phải trả"],
    ["depositVnd", "Đặt cọc"],
    ["couponDiscountVnd", "Giảm giá"],
    ["tradeInCreditVnd", "Thu cũ đổi mới"],
    ["creditVnd", "Giá trị thu cũ đổi mới"],
  ];
  for (const [key, label] of moneyLabels) {
    if (hasValue(record[key])) parts.push(`${label} ${formatVND(normalizeVndString(record[key]))}`);
  }
  const reason = pickText(record.reason);
  if (reason) parts.push(`Lý do: ${reason}`);
  return parts.length > 0 ? parts.join(" · ") : null;
}

function normalizeTimeline(
  raw: UnknownRecord,
  audit: AdminOrderDetailAuditEntry[],
): AdminOrderDetailTimelineEntry[] {
  const explicitTimeline = listOf(pickRaw(raw.timeline, raw.orderTimeline));
  if (explicitTimeline.length > 0) {
    return explicitTimeline.map((item, index) => {
      const entry = asRecord(item);
      const rawLabel = pickText(entry.label, entry.title, entry.action, entry.status, entry.type) ?? "Sự kiện";
      return {
        id: pickText(entry.id) ?? `timeline-${index}`,
        label: orderTimelineLabelVi(rawLabel),
        description:
          pickText(entry.description, entry.detail, entry.message) ?? auditMetaSummaryVi(entry.data),
        status: pickText(entry.status, entry.type),
        at: pickDate(entry.at, entry.createdAt, entry.timestamp),
        kind: pickText(entry.kind, entry.type),
      };
    });
  }
  return audit.map((entry) => ({
    id: `audit-${entry.id}`,
    label: orderTimelineLabelVi(entry.action),
    description: auditMetaSummaryVi(entry.meta),
    status: entry.action,
    at: entry.createdAt,
    kind: "audit",
  }));
}

const KNOWN_TOP_LEVEL_KEYS = new Set([
  "id",
  "status",
  "createdAt",
  "updatedAt",
  "dealerId",
  "dealer",
  "dealerName",
  "dealerProvince",
  "dealerPhone",
  "userId",
  "user",
  "customer",
  "customerId",
  "userName",
  "customerName",
  "customerEmail",
  "customerPhone",
  "amountVnd",
  "discountVnd",
  "tradeInCreditVnd",
  "tradeInVnd",
  "tradeInRequestId",
  "tradeInRequest",
  "appliedTradeInRequest",
  "tradeIn",
  "depositVnd",
  "commissionRateBps",
  "commissionVnd",
  "netPayableVnd",
  "campaignCode",
  "referralCode",
  "referral",
  "quote",
  "quoteId",
  "payments",
  "paymentsTotalVnd",
  "paidTotalVnd",
  "refunds",
  "refund",
  "refundsTotalVnd",
  "reservation",
  "inventoryReservation",
  "couponRedemption",
  "coupon",
  "couponCode",
  "ledgerEntries",
  "ledger",
  "audit",
  "auditLogs",
  "auditTrail",
  "timeline",
  "orderTimeline",
  "summary",
  "money",
]);

function collectExtraFields(raw: UnknownRecord): Array<{ label: string; value: string }> {
  const fields: Array<{ label: string; value: string }> = [];
  for (const [key, value] of Object.entries(raw)) {
    if (KNOWN_TOP_LEVEL_KEYS.has(key)) continue;
    if (value === null || value === undefined) continue;
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed) fields.push({ label: key, value: trimmed });
    } else if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
      fields.push({ label: key, value: String(value) });
    }
    if (fields.length >= 24) break;
  }
  return fields;
}

/**
 * Normalizes `GET /admin/orders/:id` (or any defensive payload) into the drawer
 * view model. Never throws, even for `null`, arrays, strings or malformed JSON.
 */
export function normalizeAdminOrderDetail(input: unknown, fallbackId = ""): AdminOrderDetail {
  const raw = asRecord(input);
  const summary = { ...asRecord(raw.money), ...asRecord(raw.summary) };

  const { user, userId } = normalizeUser(raw);
  const dealer = normalizeDealer(raw);
  const dealerId = pickText(asRecord(raw.dealer).id, raw.dealerId, dealer?.id);
  const quote = normalizeQuote(raw);
  const reservation = normalizeReservation(raw);
  const payments = normalizePayments(raw);
  const refunds = normalizeRefunds(raw);
  const coupon = normalizeCoupon(raw);
  const referral = normalizeReferral(raw);
  const tradeIn = normalizeTradeIn(raw);
  const ledgerEntries = normalizeLedger(raw);
  const audit = normalizeAudit(raw);
  const timeline = normalizeTimeline(raw, audit);

  // Fill missing vehicle names from the allocated/reserved unit if the quote
  // snapshot was pruned by an older payload.
  if (quote && reservation?.vehicleUnit) {
    const unit = reservation.vehicleUnit;
    if (!quote.vehicle.modelName && unit.modelName) quote.vehicle.modelName = unit.modelName;
    if (!quote.vehicle.trimName && unit.trimName) quote.vehicle.trimName = unit.trimName;
  }

  const amountVnd = pickVnd(raw.amountVnd, summary.amountVnd, quote?.totalVnd);
  const discountVnd = pickVnd(raw.discountVnd, summary.discountVnd);
  const tradeInCreditVnd = pickVnd(raw.tradeInCreditVnd, raw.tradeInVnd, summary.tradeInCreditVnd, tradeIn?.creditVnd);
  const depositVnd = pickVnd(raw.depositVnd, summary.depositVnd);
  const commissionVnd = pickVnd(raw.commissionVnd, summary.commissionVnd);
  const commissionRateBps =
    toIntOrNull(pickRaw(raw.commissionRateBps, summary.commissionRateBps)) ?? 0;

  const paymentsTotalFallback = sumVnd(payments.map((payment) => payment.amountVnd));
  const paidTotalFallback = sumVnd(
    payments.filter((payment) => isPaidPaymentStatus(payment.status)).map((payment) => payment.amountVnd),
  );
  const refundsTotalFallback = sumVnd(refunds.map((refund) => refund.amountVnd));
  const netPayableFallback = subtractVnd(amountVnd, discountVnd);
  const paidTotalVnd = pickVnd(raw.paidTotalVnd, summary.paidTotalVnd, paidTotalFallback);
  const netPayableVnd = pickVnd(raw.netPayableVnd, summary.netPayableVnd, netPayableFallback);
  const remainingFallback = vndBigInt(netPayableVnd) > vndBigInt(paidTotalVnd)
    ? subtractVnd(netPayableVnd, paidTotalVnd)
    : "0";

  const money: AdminOrderDetailMoney = {
    amountVnd,
    discountVnd,
    tradeInCreditVnd,
    depositVnd,
    commissionVnd,
    commissionRateBps,
    netPayableVnd,
    remainingVnd: pickVnd(raw.remainingVnd, summary.remainingVnd, remainingFallback),
    paymentsTotalVnd: pickVnd(raw.paymentsTotalVnd, summary.paymentsTotalVnd, paymentsTotalFallback),
    paidTotalVnd,
    refundsTotalVnd: pickVnd(
      raw.refundsTotalVnd,
      raw.refundedTotalVnd,
      summary.refundsTotalVnd,
      summary.refundedTotalVnd,
      refundsTotalFallback,
    ),
  };

  return {
    id: pickText(raw.id, fallbackId) ?? fallbackId,
    status: pickText(raw.status) ?? "UNKNOWN",
    createdAt: pickDate(raw.createdAt),
    updatedAt: pickDate(raw.updatedAt),
    dealerId,
    dealer,
    userId: userId ?? pickText(raw.userId),
    user,
    campaignCode: pickText(raw.campaignCode),
    referralCode: pickText(raw.referralCode, referral?.code),
    money,
    quote,
    payments,
    refunds,
    reservation,
    coupon,
    referral,
    tradeIn,
    ledgerEntries,
    audit,
    timeline,
    extraFields: collectExtraFields(raw),
  };
}
