/**
 * Pure normalization + chart math for the customer statistics dashboard
 * (GET /me/finance). Kept framework-free so node:test can import it directly
 * and so a partial/legacy payload can never crash rendering.
 */

export const CUSTOMER_STATS_PERIODS = [3, 6, 12, 24] as const;
export type CustomerStatsPeriod = (typeof CUSTOMER_STATS_PERIODS)[number];
export const DEFAULT_CUSTOMER_STATS_PERIOD: CustomerStatsPeriod = 12;

export function parseCustomerStatsPeriod(raw: unknown): CustomerStatsPeriod {
  const n = Number(raw);
  return (CUSTOMER_STATS_PERIODS as readonly number[]).includes(n)
    ? (n as CustomerStatsPeriod)
    : DEFAULT_CUSTOMER_STATS_PERIOD;
}

const VIOLET = "#6d28d9";
const SKY = "#0284c7";
const AMBER = "#d97706";
const EMERALD = "#059669";
const RED = "#dc2626";
const SLATE = "#64748b";
const BLUE = "#0066cc";
const TEAL = "#0d9488";

export const CHART_PALETTE = [BLUE, EMERALD, AMBER, VIOLET, SKY, RED, TEAL, SLATE] as const;

export const ORDER_STATUS_LABELS: Record<string, string> = {
  PENDING_DEPOSIT: "Chờ đặt cọc",
  DEPOSIT_PAID: "Đã đặt cọc",
  ALLOCATED: "Đã phân bổ",
  DELIVERED: "Đã giao",
  CANCELLED: "Đã hủy",
};

export const ORDER_STATUS_COLORS: Record<string, string> = {
  PENDING_DEPOSIT: AMBER,
  DEPOSIT_PAID: SKY,
  ALLOCATED: VIOLET,
  DELIVERED: EMERALD,
  CANCELLED: RED,
};

export const PAYMENT_STATUS_LABELS: Record<string, string> = {
  CREATED: "Chờ thanh toán",
  PENDING: "Chờ thanh toán",
  REFUND_PENDING: "Chờ hoàn cọc",
  SUCCEEDED: "Thành công",
  PAID: "Thành công",
  REFUNDED: "Đã hoàn cọc",
  FAILED: "Thất bại",
  EXPIRED: "Hết hạn",
};

export const PAYMENT_STATUS_COLORS: Record<string, string> = {
  CREATED: AMBER,
  PENDING: AMBER,
  REFUND_PENDING: SKY,
  SUCCEEDED: EMERALD,
  PAID: EMERALD,
  REFUNDED: SLATE,
  FAILED: RED,
  EXPIRED: RED,
};

export const REFUND_STATUS_LABELS: Record<string, string> = {
  REQUESTED: "Đang chờ xử lý",
  PROCESSED: "Đã xử lý",
  REJECTED: "Bị từ chối",
};

export const REFUND_STATUS_COLORS: Record<string, string> = {
  REQUESTED: AMBER,
  PROCESSED: EMERALD,
  REJECTED: RED,
};

export const VOUCHER_STATUS_LABELS: Record<string, string> = {
  AVAILABLE: "Có thể dùng",
  USED: "Đã dùng",
  EXPIRED: "Hết hạn",
};

export const LOYALTY_TIER_LABELS: Record<string, string> = {
  BRONZE: "Đồng",
  SILVER: "Bạc",
  GOLD: "Vàng",
  PLATINUM: "Bạch kim",
};

export function orderStatusLabel(status: string): string {
  return ORDER_STATUS_LABELS[status] ?? status;
}

export function paymentStatusLabel(status: string): string {
  return PAYMENT_STATUS_LABELS[status] ?? status;
}

export function refundStatusLabel(status: string): string {
  return REFUND_STATUS_LABELS[status] ?? status;
}

export function voucherStatusLabel(status: string): string {
  return VOUCHER_STATUS_LABELS[status] ?? status;
}

export function loyaltyTierLabel(tier: string, label?: string | null): string {
  const trimmed = (label ?? "").trim();
  if (trimmed) return trimmed;
  return LOYALTY_TIER_LABELS[tier] ?? tier;
}

export function safeCount(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? Math.max(0, Math.trunc(n)) : 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Safely turns a BigInt-string/decimal payload field into a non-negative integer string. */
export function safeAmountString(value: unknown): string {
  if (typeof value === "bigint") return (value < 0n ? 0n : value).toString();
  if (typeof value === "number" && Number.isFinite(value)) {
    return value <= 0 ? "0" : String(Math.trunc(value));
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (/^-?\d+$/.test(trimmed)) {
      try {
        const parsed = BigInt(trimmed);
        return (parsed < 0n ? 0n : parsed).toString();
      } catch {
        return "0";
      }
    }
  }
  return "0";
}

/** Numeric value for chart math only (display always uses safeAmountString/formatVND). */
export function amountToChartNumber(value: unknown): number {
  const str = safeAmountString(value);
  const n = Number(str);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function formatCountVi(value: unknown): string {
  return safeCount(value).toLocaleString("vi-VN");
}

export function formatDateVi(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("vi-VN");
}

export function formatDateTimeVi(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function trimNumber(n: number): string {
  return new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 }).format(n);
}

/** Compact Vietnamese VND label for chart axes/tooltips (e.g. 1.250.000 -> "1,3 tr"). */
export function compactVnd(value: unknown): string {
  const n = amountToChartNumber(value);
  if (n >= 1_000_000_000) return `${trimNumber(n / 1_000_000_000)} tỷ`;
  if (n >= 1_000_000) return `${trimNumber(n / 1_000_000)} tr`;
  if (n >= 1_000) return `${trimNumber(n / 1_000)} nghìn`;
  return `${trimNumber(n)} đ`;
}

/** "2025-06" -> "T6/25" for compact chart axis labels. */
export function monthShortLabel(month: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) return month;
  return `T${Number(match[2])}/${match[1].slice(2)}`;
}

/** "2025-06" -> "Tháng 6/2025". */
export function monthLongLabel(month: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) return month;
  return `Tháng ${Number(match[2])}/${match[1]}`;
}

/** Up to `maxLabels` evenly spaced indexes, always including first and last. */
export function labelIndexesFor(count: number, maxLabels = 8): number[] {
  if (count <= 0) return [];
  const labelCount = Math.min(Math.max(2, maxLabels), count);
  if (count === 1) return [0];
  const indexes: number[] = [];
  for (let i = 0; i < labelCount; i++) {
    const idx = Math.round((i * (count - 1)) / (labelCount - 1));
    if (!indexes.includes(idx)) indexes.push(idx);
  }
  return indexes;
}

/** Rounded-up, chart-friendly maximum so bars/axes never overflow. Returns 0 for no positive data. */
export function niceChartMax(values: unknown[]): number {
  const max = values.reduce<number>((acc, value) => {
    const n = amountToChartNumber(value);
    return n > acc ? n : acc;
  }, 0);
  if (!Number.isFinite(max) || max <= 0) return 0;
  const raw = max * 1.1;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const normalized = raw / magnitude;
  const step = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 2.5 ? 2.5 : normalized <= 5 ? 5 : 10;
  return step * magnitude;
}

export function barHeightRatio(value: unknown, max: unknown): number {
  const n = amountToChartNumber(value);
  const m = amountToChartNumber(max);
  if (n <= 0 || m <= 0) return 0;
  return Math.min(1, n / m);
}

export interface DonutInput {
  label: string;
  value: number;
  color?: string;
}

export interface DonutSegment {
  label: string;
  value: number;
  color: string;
  fraction: number;
  percent: number;
  dashArray: string;
  dashOffset: number;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** SVG stroke-dasharray geometry for a donut; returns [] when there is nothing to draw. */
export function donutSegments(items: DonutInput[], radius = 52): DonutSegment[] {
  const clean = items
    .map((item) => ({
      label: item.label,
      value: Math.max(0, Number.isFinite(item.value) ? item.value : 0),
      color: item.color,
    }))
    .filter((item) => item.value > 0);
  const total = clean.reduce((sum, item) => sum + item.value, 0);
  if (total <= 0) return [];
  const circumference = 2 * Math.PI * radius;
  let cumulative = 0;
  return clean.map((item, index) => {
    const fraction = item.value / total;
    const dashLength = fraction * circumference;
    const segment: DonutSegment = {
      label: item.label,
      value: item.value,
      color: item.color ?? CHART_PALETTE[index % CHART_PALETTE.length],
      fraction,
      percent: Math.round(fraction * 1000) / 10,
      dashArray: `${round2(dashLength)} ${round2(circumference - dashLength)}`,
      dashOffset: round2(-cumulative * circumference),
    };
    cumulative += fraction;
    return segment;
  });
}

export interface NormalizedMonth {
  month: string;
  orders: number;
  spendVnd: string;
  netSpendVnd: string;
  couponSavingsVnd: string;
  depositsPaidVnd: string;
  succeededPayments: number;
  pendingRefundsVnd: string;
  refunds: number;
}

export interface StatusCount {
  status: string;
  count: number;
}

export interface PaymentStatusRow {
  status: string;
  count: number;
  amountVnd: string;
}

export interface NormalizedPayment {
  id: string;
  orderId: string;
  orderStatus: string;
  amountVnd: string;
  status: string;
  createdAt: string;
}

export interface NormalizedRefund {
  id: string;
  orderId: string;
  orderStatus: string;
  amountVnd: string;
  status: string;
  reason: string;
  createdAt: string;
}

export interface NormalizedOrder {
  id: string;
  status: string;
  amountVnd: string;
  discountVnd: string;
  depositVnd: string;
  tradeInCreditVnd: string | null;
  createdAt: string;
}

export interface NormalizedRedemption {
  id: string;
  rewardKey: string;
  rewardLabel: string;
  pointsCost: number;
  couponCode: string | null;
  discountVnd: string;
  expiresAt: string | null;
  status: string;
  createdAt: string;
}

export interface NormalizedNextTier {
  tier: string;
  tierLabel: string;
  requiredPoints: number;
  remainingPoints: number;
}

export interface NormalizedCustomerStats {
  totals: {
    orders: number;
    activeOrders: number;
    deliveredOrders: number;
    cancelledOrders: number;
    totalOrderValueVnd: string;
    totalDepositsPaidVnd: string;
    pendingRefundsVnd: string;
    couponSavingsVnd: string;
  };
  months: NormalizedMonth[];
  period: { months: number; from: string; to: string };
  orderStatuses: StatusCount[];
  paymentStatuses: PaymentStatusRow[];
  refunds: {
    pendingCount: number;
    pendingVnd: string;
    processedCount: number;
    processedVnd: string;
    rejectedCount: number;
    rejectedVnd: string;
    totalCount: number;
    totalVnd: string;
    byStatus: PaymentStatusRow[];
  };
  couponSavings: { totalVnd: string; redemptions: number };
  tradeIn: { totalCreditVnd: string; ordersWithCredit: number; byStatus: StatusCount[] };
  ownership: {
    ownedVehicles: number;
    activeOrders: number;
    deliveredOrders: number;
    cancelledOrders: number;
    savedVehicles: number;
    testDrives: { total: number; byStatus: StatusCount[] };
    reviews: { total: number; published: number; byStatus: StatusCount[] };
  };
  loyalty: {
    tier: string;
    tierLabel: string;
    points: number;
    lifetimePoints: number;
    redeemedPoints: number;
    nextTier: NormalizedNextTier | null;
    spendVnd: string;
    referralRewardsVnd: string;
    vouchersRedeemed: number;
    recentRedemptions: NormalizedRedemption[];
  };
  recentPayments: NormalizedPayment[];
  recentRefunds: NormalizedRefund[];
  recentOrders: NormalizedOrder[];
}

function normalizeStatusCounts(raw: unknown): StatusCount[] {
  if (!Array.isArray(raw)) return [];
  const rows = raw
    .filter(isRecord)
    .map((row) => ({ status: typeof row.status === "string" ? row.status.trim() : "", count: safeCount(row.count) }))
    .filter((row) => row.status.length > 0);
  return rows.sort((a, b) => b.count - a.count || a.status.localeCompare(b.status));
}

function normalizeAmountStatuses(raw: unknown): PaymentStatusRow[] {
  if (!Array.isArray(raw)) return [];
  const rows = raw
    .filter(isRecord)
    .map((row) => ({
      status: typeof row.status === "string" ? row.status.trim() : "",
      count: safeCount(row.count),
      amountVnd: safeAmountString(row.amountVnd),
    }))
    .filter((row) => row.status.length > 0);
  return rows.sort((a, b) => b.count - a.count || a.status.localeCompare(b.status));
}

function normalizeMonths(raw: unknown): NormalizedMonth[] {
  if (!Array.isArray(raw)) return [];
  const months: NormalizedMonth[] = [];
  for (const row of raw) {
    if (!isRecord(row) || typeof row.month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(row.month)) continue;
    months.push({
      month: row.month,
      orders: safeCount(row.orders),
      spendVnd: safeAmountString(row.spendVnd),
      netSpendVnd: safeAmountString(row.netSpendVnd),
      couponSavingsVnd: safeAmountString(row.couponSavingsVnd),
      depositsPaidVnd: safeAmountString(row.depositsPaidVnd),
      succeededPayments: safeCount(row.succeededPayments),
      pendingRefundsVnd: safeAmountString(row.pendingRefundsVnd),
      refunds: safeCount(row.refunds),
    });
  }
  return months.sort((a, b) => a.month.localeCompare(b.month));
}

function normalizePayments(raw: unknown): NormalizedPayment[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isRecord).flatMap((row, index) => {
    if (typeof row.id !== "string" && typeof row.orderId !== "string") return [];
    return [
      {
        id: typeof row.id === "string" ? row.id : `payment-${index}`,
        orderId: typeof row.orderId === "string" ? row.orderId : "",
        orderStatus: typeof row.orderStatus === "string" ? row.orderStatus : "",
        amountVnd: safeAmountString(row.amountVnd),
        status: typeof row.status === "string" ? row.status : "",
        createdAt: typeof row.createdAt === "string" ? row.createdAt : "",
      },
    ];
  });
}

function normalizeRefunds(raw: unknown): NormalizedRefund[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isRecord).flatMap((row, index) => {
    if (typeof row.id !== "string") return [];
    return [
      {
        id: row.id,
        orderId: typeof row.orderId === "string" ? row.orderId : "",
        orderStatus: typeof row.orderStatus === "string" ? row.orderStatus : "",
        amountVnd: safeAmountString(row.amountVnd),
        status: typeof row.status === "string" ? row.status : "",
        reason: typeof row.reason === "string" ? row.reason : "",
        createdAt: typeof row.createdAt === "string" ? row.createdAt : "",
      },
    ];
  });
}

function normalizeOrders(raw: unknown): NormalizedOrder[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isRecord).flatMap((row) => {
    if (typeof row.id !== "string") return [];
    return [
      {
        id: row.id,
        status: typeof row.status === "string" ? row.status : "",
        amountVnd: safeAmountString(row.amountVnd),
        discountVnd: safeAmountString(row.discountVnd),
        depositVnd: safeAmountString(row.depositVnd),
        tradeInCreditVnd:
          row.tradeInCreditVnd === null || row.tradeInCreditVnd === undefined || row.tradeInCreditVnd === ""
            ? null
            : safeAmountString(row.tradeInCreditVnd),
        createdAt: typeof row.createdAt === "string" ? row.createdAt : "",
      },
    ];
  });
}

function normalizeRedemptions(raw: unknown): NormalizedRedemption[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isRecord).flatMap((row) => {
    if (typeof row.id !== "string") return [];
    return [
      {
        id: row.id,
        rewardKey: typeof row.rewardKey === "string" ? row.rewardKey : "",
        rewardLabel: typeof row.rewardLabel === "string" ? row.rewardLabel : "",
        pointsCost: safeCount(row.pointsCost),
        couponCode: typeof row.couponCode === "string" && row.couponCode.trim() ? row.couponCode.trim() : null,
        discountVnd: safeAmountString(row.discountVnd),
        expiresAt: typeof row.expiresAt === "string" ? row.expiresAt : null,
        status: typeof row.status === "string" ? row.status : "",
        createdAt: typeof row.createdAt === "string" ? row.createdAt : "",
      },
    ];
  });
}

function normalizeNextTier(raw: unknown): NormalizedNextTier | null {
  if (!isRecord(raw) || typeof raw.tier !== "string") return null;
  return {
    tier: raw.tier,
    tierLabel: loyaltyTierLabel(raw.tier, typeof raw.tierLabel === "string" ? raw.tierLabel : null),
    requiredPoints: safeCount(raw.requiredPoints),
    remainingPoints: safeCount(raw.remainingPoints),
  };
}

export function normalizeCustomerStats(payload: unknown, fallbackMonths: number = DEFAULT_CUSTOMER_STATS_PERIOD): NormalizedCustomerStats {
  const root = isRecord(payload) ? payload : {};
  const totalsRaw = isRecord(root.totals) ? root.totals : {};
  const refundsRaw = isRecord(root.refunds) ? root.refunds : {};
  const couponRaw = isRecord(root.couponSavings) ? root.couponSavings : {};
  const tradeInRaw = isRecord(root.tradeIn) ? root.tradeIn : {};
  const ownershipRaw = isRecord(root.ownership) ? root.ownership : {};
  const testDriveRaw = isRecord(ownershipRaw.testDrives) ? ownershipRaw.testDrives : {};
  const reviewsRaw = isRecord(ownershipRaw.reviews) ? ownershipRaw.reviews : {};
  const loyaltyRaw = isRecord(root.loyalty) ? root.loyalty : {};
  const periodRaw = isRecord(root.period) ? root.period : {};

  const months = normalizeMonths(root.monthly);
  const requestedMonths = safeCount(root.months);
  const fallback = parseCustomerStatsPeriod(fallbackMonths);
  const periodMonths = requestedMonths > 0 && requestedMonths <= 24 ? requestedMonths : fallback;

  const testDriveByStatus = normalizeStatusCounts(testDriveRaw.byStatus);
  const reviewByStatus = normalizeStatusCounts(reviewsRaw.byStatus);
  const tier = typeof loyaltyRaw.tier === "string" && loyaltyRaw.tier ? loyaltyRaw.tier : "BRONZE";

  return {
    totals: {
      orders: safeCount(totalsRaw.orders),
      activeOrders: safeCount(totalsRaw.activeOrders),
      deliveredOrders: safeCount(totalsRaw.deliveredOrders),
      cancelledOrders: safeCount(totalsRaw.cancelledOrders),
      totalOrderValueVnd: safeAmountString(totalsRaw.totalOrderValueVnd),
      totalDepositsPaidVnd: safeAmountString(totalsRaw.totalDepositsPaidVnd),
      pendingRefundsVnd: safeAmountString(totalsRaw.pendingRefundsVnd),
      couponSavingsVnd: safeAmountString(totalsRaw.couponSavingsVnd),
    },
    months,
    period: {
      months: periodMonths,
      from: typeof periodRaw.from === "string" ? periodRaw.from : months[0]?.month ?? "",
      to: typeof periodRaw.to === "string" ? periodRaw.to : months[months.length - 1]?.month ?? "",
    },
    orderStatuses: normalizeStatusCounts(root.orderStatuses),
    paymentStatuses: normalizeAmountStatuses(root.paymentStatuses),
    refunds: {
      pendingCount: safeCount(refundsRaw.pendingCount),
      pendingVnd: safeAmountString(refundsRaw.pendingVnd),
      processedCount: safeCount(refundsRaw.processedCount),
      processedVnd: safeAmountString(refundsRaw.processedVnd),
      rejectedCount: safeCount(refundsRaw.rejectedCount),
      rejectedVnd: safeAmountString(refundsRaw.rejectedVnd),
      totalCount: safeCount(refundsRaw.totalCount),
      totalVnd: safeAmountString(refundsRaw.totalVnd),
      byStatus: normalizeAmountStatuses(refundsRaw.byStatus),
    },
    couponSavings: {
      totalVnd: safeAmountString(couponRaw.totalVnd ?? totalsRaw.couponSavingsVnd),
      redemptions: safeCount(couponRaw.redemptions),
    },
    tradeIn: {
      totalCreditVnd: safeAmountString(tradeInRaw.totalCreditVnd),
      ordersWithCredit: safeCount(tradeInRaw.ordersWithCredit),
      byStatus: normalizeStatusCounts(tradeInRaw.byStatus),
    },
    ownership: {
      ownedVehicles: safeCount(ownershipRaw.ownedVehicles ?? totalsRaw.deliveredOrders),
      activeOrders: safeCount(ownershipRaw.activeOrders ?? totalsRaw.activeOrders),
      deliveredOrders: safeCount(ownershipRaw.deliveredOrders ?? totalsRaw.deliveredOrders),
      cancelledOrders: safeCount(ownershipRaw.cancelledOrders ?? totalsRaw.cancelledOrders),
      savedVehicles: safeCount(ownershipRaw.savedVehicles),
      testDrives: {
        total: safeCount(testDriveRaw.total) || testDriveByStatus.reduce((sum, row) => sum + row.count, 0),
        byStatus: testDriveByStatus,
      },
      reviews: {
        total: safeCount(reviewsRaw.total) || reviewByStatus.reduce((sum, row) => sum + row.count, 0),
        published:
          safeCount(reviewsRaw.published) ||
          reviewByStatus.filter((row) => row.status === "PUBLISHED").reduce((sum, row) => sum + row.count, 0),
        byStatus: reviewByStatus,
      },
    },
    loyalty: {
      tier,
      tierLabel: loyaltyTierLabel(tier, typeof loyaltyRaw.tierLabel === "string" ? loyaltyRaw.tierLabel : null),
      points: safeCount(loyaltyRaw.points),
      lifetimePoints: safeCount(loyaltyRaw.lifetimePoints),
      redeemedPoints: safeCount(loyaltyRaw.redeemedPoints),
      nextTier: normalizeNextTier(loyaltyRaw.nextTier),
      spendVnd: safeAmountString(loyaltyRaw.spendVnd),
      referralRewardsVnd: safeAmountString(loyaltyRaw.referralRewardsVnd),
      vouchersRedeemed: safeCount(loyaltyRaw.vouchersRedeemed),
      recentRedemptions: normalizeRedemptions(loyaltyRaw.recentRedemptions),
    },
    recentPayments: normalizePayments(root.recentPayments),
    recentRefunds: normalizeRefunds(root.recentRefunds),
    recentOrders: normalizeOrders(root.recentOrders),
  };
}

/** True when the account has no customer activity to chart yet (honest empty state, never fake data). */
export function isEmptyCustomerStats(stats: NormalizedCustomerStats): boolean {
  const hasOrders = stats.totals.orders > 0;
  const hasPayments = stats.recentPayments.length > 0 || amountToChartNumber(stats.totals.totalDepositsPaidVnd) > 0;
  const hasRefunds = stats.refunds.totalCount > 0 || amountToChartNumber(stats.totals.pendingRefundsVnd) > 0;
  const hasMonthly = stats.months.some(
    (m) =>
      m.orders > 0 ||
      m.refunds > 0 ||
      amountToChartNumber(m.spendVnd) > 0 ||
      amountToChartNumber(m.depositsPaidVnd) > 0 ||
      amountToChartNumber(m.couponSavingsVnd) > 0,
  );
  return !hasOrders && !hasPayments && !hasRefunds && !hasMonthly;
}

export function monthlyFieldSum(months: NormalizedMonth[], field: "spendVnd" | "depositsPaidVnd" | "couponSavingsVnd" | "pendingRefundsVnd"): number {
  return months.reduce((sum, row) => sum + amountToChartNumber(row[field]), 0);
}
