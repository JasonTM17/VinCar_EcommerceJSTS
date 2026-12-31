/**
 * Shared order-detail view model and safe endpoint builders.
 *
 * Kept dependency-free so Node's test runner can import it directly. The API
 * returns money as bigint-safe decimal strings, never raw provider payloads or
 * user secret columns; these helpers only format that contract for display.
 */

export interface OrderDetailUser {
  id: string;
  name: string;
  email: string;
  role?: string | null;
}

export interface OrderDetailDealer {
  id: string;
  name: string;
  province: string;
  city: string;
  address: string;
  phone: string;
  status: string;
}

export interface OrderDetailQuote {
  id: string;
  totalVnd: string;
  status: string;
  expiresAt: string | null;
  createdAt: string | null;
  config: unknown;
  snapshot: unknown;
}

export interface OrderDetailPaymentEvent {
  id: string;
  type: string;
  createdAt: string | null;
}

export interface OrderDetailPayment {
  id: string;
  provider: string;
  amountVnd: string;
  status: string;
  createdAt: string | null;
  events: OrderDetailPaymentEvent[];
}

export interface OrderDetailRefund {
  id: string;
  amountVnd: string;
  reason: string | null;
  status: string;
  createdAt: string | null;
}

export interface OrderDetailReservation {
  id: string;
  status: string;
  expiresAt: string | null;
  createdAt: string | null;
  vehicleUnit: {
    id: string;
    vin: string | null;
    status: string;
    modelId: string;
    trimId: string | null;
    createdAt: string | null;
  } | null;
}

export interface OrderDetailCouponRedemption {
  id: string;
  discountVnd: string;
  createdAt: string | null;
  coupon: {
    id: string;
    code: string;
    name: string;
    description: string | null;
    discountType: string;
    discountValue: string;
    maxDiscountVnd: string | null;
    minOrderVnd: string;
    startsAt: string | null;
    endsAt: string | null;
    status: string;
  } | null;
}

export interface OrderDetailReferral {
  id: string;
  code: string;
  status: string;
  rewardType: string;
  rewardVnd: string;
  qualifiedAt: string | null;
  rewardedAt: string | null;
  cancelledAt: string | null;
  createdAt: string | null;
}

export interface OrderDetailTradeIn {
  id: string;
  brand: string;
  model: string;
  year: number;
  mileageKm: number;
  plate: string | null;
  conditionNotes: string | null;
  photos: string[];
  status: string;
  offerVnd: string | null;
  offerNote: string | null;
  rejectionReason: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface OrderDetailLedgerEntry {
  id: string;
  type: string;
  direction: string;
  amountVnd: string;
  note: string | null;
  createdAt: string | null;
}

export interface OrderDetailAuditRow {
  id: string;
  actorId: string | null;
  action: string;
  resource: string;
  resourceId: string | null;
  meta: unknown;
  createdAt: string | null;
}

export interface OrderDetailTotals {
  quoteTotalVnd: string;
  amountVnd: string;
  discountVnd: string;
  tradeInCreditVnd: string;
  payableVnd: string;
  depositVnd: string;
  paidVnd: string;
  refundPendingVnd: string;
  refundedVnd: string;
  outstandingDepositVnd: string;
  commissionVnd?: string;
}

export interface OrderDetailTimelineEntry {
  kind: string;
  at: string;
  status?: string;
  paymentId?: string;
  eventType?: string;
  paymentStatus?: string;
  amountVnd?: string;
  reservationId?: string;
  expiresAt?: string | null;
  refundId?: string;
  action?: string;
  resource?: string;
  resourceId?: string | null;
}

export interface OrderDetail {
  id: string;
  status: string;
  createdAt: string;
  amountVnd: string;
  discountVnd: string;
  depositVnd: string;
  tradeInCreditVnd: string;
  campaignCode: string | null;
  referralCode: string | null;
  quoteId: string;
  dealerId: string;
  user?: OrderDetailUser | null;
  commissionRateBps?: number;
  commissionVnd?: string;
  dealer: OrderDetailDealer | null;
  quote: OrderDetailQuote | null;
  payments: OrderDetailPayment[];
  refunds: OrderDetailRefund[];
  reservation: OrderDetailReservation | null;
  couponRedemption: OrderDetailCouponRedemption | null;
  referral: OrderDetailReferral | null;
  tradeInRequest: OrderDetailTradeIn | null;
  totals: OrderDetailTotals;
  timeline: OrderDetailTimelineEntry[];
  ledgerEntries?: OrderDetailLedgerEntry[];
  auditLogs?: OrderDetailAuditRow[];
}

/** Staff order-detail endpoint; ADMIN must include the dealer scope. */
export function sellingOrderDetailApiPath(orderId: string, dealerId?: string | null): string {
  const path = `/selling/orders/${encodeURIComponent(orderId)}`;
  return dealerId ? `${path}?dealerId=${encodeURIComponent(dealerId)}` : path;
}

/** Customer-owned order-detail endpoint (AuthGuard scopes to user.sub). */
export function customerOrderDetailApiPath(orderId: string): string {
  return `/orders/${encodeURIComponent(orderId)}`;
}

export function formatOrderMoneyVi(value: string | number | bigint | null | undefined): string {
  if (value === null || value === undefined || value === "") return "0 ₫";
  let amount: bigint;
  try {
    if (typeof value === "bigint") amount = value;
    else if (typeof value === "number") amount = BigInt(Math.trunc(value));
    else amount = BigInt(value.trim());
  } catch {
    return "0 ₫";
  }
  return `${new Intl.NumberFormat("vi-VN").format(amount)} ₫`;
}

export function formatOrderDateVi(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("vi-VN");
}

const ORDER_STATUS_LABELS_VI: Record<string, string> = {
  PENDING_DEPOSIT: "Chờ đặt cọc",
  DEPOSIT_PAID: "Đã đặt cọc",
  ALLOCATED: "Đã phân bổ xe",
  DELIVERED: "Đã giao xe",
  CANCELLED: "Đã hủy",
};

export function orderStatusLabelVi(status: string | null | undefined): string {
  const key = (status ?? "").trim().toUpperCase();
  if (!key) return "—";
  return ORDER_STATUS_LABELS_VI[key] ?? "Đang xử lý";
}

const PAYMENT_STATUS_LABELS_VI: Record<string, string> = {
  CREATED: "Chờ thanh toán",
  SUCCEEDED: "Thành công",
  REFUND_PENDING: "Chờ hoàn tiền",
  REFUNDED: "Đã hoàn tiền",
  FAILED: "Thất bại",
};

export function paymentStatusLabelVi(status: string | null | undefined): string {
  const key = (status ?? "").trim().toUpperCase();
  if (!key) return "—";
  return PAYMENT_STATUS_LABELS_VI[key] ?? key;
}

const REFUND_STATUS_LABELS_VI: Record<string, string> = {
  REQUESTED: "Chờ duyệt",
  PROCESSED: "Đã hoàn tiền",
  REJECTED: "Đã từ chối",
};

export function refundStatusLabelVi(status: string | null | undefined): string {
  const key = (status ?? "").trim().toUpperCase();
  if (!key) return "—";
  return REFUND_STATUS_LABELS_VI[key] ?? key;
}

const GENERIC_STATUS_LABELS_VI: Record<string, string> = {
  ACTIVE: "Đang hoạt động",
  ACCEPTED: "Đã chấp nhận",
  APPROVED: "Đã duyệt",
  CANCELLED: "Đã hủy",
  CONVERTED: "Đã chuyển đổi",
  CREDIT: "Ghi có",
  DEBIT: "Ghi nợ",
  DELIVERED: "Đã giao xe",
  FAILED: "Thất bại",
  HELD: "Đang giữ",
  PENDING: "Chờ xử lý",
  PROCESSED: "Đã xử lý",
  QUALIFIED: "Đủ điều kiện",
  REJECTED: "Đã từ chối",
  RELEASED: "Đã giải phóng",
  REQUESTED: "Chờ duyệt",
  RESERVED: "Đã giữ chỗ",
  REWARDED: "Đã thưởng",
  SOLD: "Đã bán",
  SUBMITTED: "Đã gửi",
  ...ORDER_STATUS_LABELS_VI,
  ...PAYMENT_STATUS_LABELS_VI,
  ...REFUND_STATUS_LABELS_VI,
};

export function orderDetailStatusLabelVi(status: string | null | undefined): string {
  const key = (status ?? "").trim().toUpperCase();
  if (!key) return "—";
  return GENERIC_STATUS_LABELS_VI[key] ?? key;
}

const TIMELINE_KIND_LABELS_VI: Record<string, string> = {
  ORDER_CREATED: "Khởi tạo đơn hàng",
  RESERVATION_CREATED: "Giữ chỗ xe",
  PAYMENT_CREATED: "Tạo yêu cầu thanh toán",
  PAYMENT_EVENT: "Sự kiện thanh toán",
  REFUND_CREATED: "Tạo yêu cầu hoàn tiền",
  AUDIT: "Nhật ký thao tác",
};

export function timelineKindLabelVi(kind: string | null | undefined): string {
  const key = (kind ?? "").trim().toUpperCase();
  if (!key) return "—";
  return TIMELINE_KIND_LABELS_VI[key] ?? key;
}

export function couponTypeLabelVi(discountType: string | null | undefined): string {
  const key = (discountType ?? "").trim().toUpperCase();
  if (key === "PERCENTAGE") return "Phần trăm";
  if (key === "FIXED") return "Số tiền cố định";
  return key || "—";
}

/** Coupon values are basis points for PERCENTAGE and VND for FIXED. */
export function formatCouponValueVi(
  discountType: string | null | undefined,
  discountValue: string | number | null | undefined,
): string {
  const type = (discountType ?? "").trim().toUpperCase();
  if (type !== "PERCENTAGE") return formatOrderMoneyVi(discountValue);
  let basisPoints: bigint;
  try {
    basisPoints = BigInt(String(discountValue ?? "0").trim() || "0");
  } catch {
    return "0%";
  }
  const whole = basisPoints / 100n;
  const remainder = basisPoints % 100n;
  const fraction = remainder === 0n ? "" : `,${remainder.toString().padStart(2, "0").replace(/0+$/, "")}`;
  return `${new Intl.NumberFormat("vi-VN").format(whole)}${fraction}%`;
}

export function hasPositiveMoney(value: string | number | bigint | null | undefined): boolean {
  if (value === null || value === undefined || value === "") return false;
  try {
    if (typeof value === "bigint") return value > 0n;
    if (typeof value === "number") return value > 0;
    return BigInt(value.trim()) > 0n;
  } catch {
    return false;
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function stringField(record: Record<string, unknown> | null, key: string): string | null {
  const value = record?.[key];
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

export interface OrderDetailConfigurationSummary {
  modelName: string | null;
  trimName: string | null;
  colorName: string | null;
  trimId: string | null;
  optionCount: number;
}

/** Reads the vehicle configuration summary from a quote snapshot/config defensively. */
export function readOrderConfiguration(detail: Pick<OrderDetail, "quote">): OrderDetailConfigurationSummary {
  const snapshot = asRecord(detail.quote?.snapshot);
  const snapshotConfiguration = asRecord(snapshot?.configuration);
  const config = asRecord(detail.quote?.config);
  const optionIds = snapshotConfiguration?.optionIds ?? config?.optionIds;
  return {
    modelName: stringField(snapshotConfiguration, "modelName") ?? stringField(config, "modelName"),
    trimName: stringField(snapshotConfiguration, "trimName") ?? stringField(config, "trimName"),
    colorName: stringField(snapshotConfiguration, "colorName") ?? stringField(config, "colorName"),
    trimId: stringField(snapshotConfiguration, "trimId") ?? stringField(config, "trimId"),
    optionCount: Array.isArray(optionIds) ? optionIds.length : 0,
  };
}

/** Safe pretty-print for the quote snapshot/config details; never throws on cycles. */
export function formatOrderJson(value: unknown): string {
  if (value === null || value === undefined) return "—";
  try {
    const text = JSON.stringify(value, null, 2);
    return text && text.length > 0 ? text : "—";
  } catch {
    return "—";
  }
}
