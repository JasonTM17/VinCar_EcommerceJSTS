import { formatCount, formatVnd } from "./admin-finance-insights.ts";

export type OwnerAlertCode =
  | "NEGATIVE_OPERATING_PROFIT"
  | "MARKETING_OVER_BUDGET"
  | "REFUND_BACKLOG"
  | "PAYOUT_BACKLOG"
  | "HIGH_REFUND_RATE"
  | "HIGH_DISCOUNT_BURDEN"
  | "HIGH_CANCEL_RATE"
  | "DEALER_CONCENTRATION"
  | "MARKETING_EFFICIENCY_LOW";

export type OwnerFinanceAlert = {
  code: OwnerAlertCode;
  severity: "critical" | "warning" | "info";
  valueVnd?: string;
  valueBps?: number;
  count?: number;
  ageHours?: number;
};

export type OwnerFinanceCampaignRow = {
  id: string;
  code: string;
  name: string;
  channel: string;
  status: string;
  budgetVnd: string;
  spendVnd: string;
  remainingVnd: string;
  utilizationBps: number | null;
  attributedValueVnd: string;
  roas: number | null;
  overBudget: boolean;
};

export type OwnerFinanceSeriesPoint = {
  bucket: string;
  orders: number;
  gmvVnd: string;
  netRevenueVnd: string;
  commissionVnd: string;
  couponDiscountVnd: string;
  marketingSpendVnd: string;
  referralRewardCostVnd: string;
  operatingProfitVnd: string;
  depositsVnd: string;
  refundsVnd: string;
  payoutsVnd: string;
};

export type OwnerFinanceSummary = {
  from: string;
  to: string;
  granularity: "DAILY" | "MONTHLY";
  asOf: string;
  pnl: {
    orders: number;
    gmvVnd: string;
    couponDiscountVnd: string;
    netRevenueVnd: string;
    commissionRevenueVnd: string;
    marketingSpendVnd: string;
    referralRewardCostVnd: string;
    operatingProfitVnd: string;
    takeRateBps: number;
    discountBurdenBps: number;
    operatingMarginBps: number;
    marketingRatioBps: number;
    referralRatioBps: number;
    refundRateBps: number;
    cancelRateBps: number;
    avgOrderValueVnd: string;
  };
  previous: {
    orders: number;
    gmvVnd: string;
    netRevenueVnd: string;
    commissionRevenueVnd: string;
    marketingSpendVnd: string;
    referralRewardCostVnd: string;
    operatingProfitVnd: string;
  };
  deltas: {
    ordersPct: number | null;
    gmvPct: number | null;
    netRevenuePct: number | null;
    commissionRevenuePct: number | null;
    marketingSpendPct: number | null;
    referralRewardCostPct: number | null;
    operatingProfitPct: number | null;
  };
  breakEven: {
    totalCostsVnd: string;
    breakEvenGmvVnd: string | null;
    coverageBps: number | null;
  };
  cashFlow: {
    depositsCollectedVnd: string;
    refundsPaidVnd: string;
    payoutsPaidVnd: string;
    netCashFlowVnd: string;
  };
  obligations: {
    asOf: string;
    dealerPayableVnd: string;
    refundsOutstandingVnd: string;
    refundsOutstandingCount: number;
    oldestRefundRequestedAt: string | null;
    payoutsPendingVnd: string;
    payoutsPendingCount: number;
    oldestPayoutPendingAt: string | null;
    payoutsApprovedVnd: string;
    payoutsApprovedCount: number;
    oldestPayoutApprovedAt: string | null;
    totalObligationsVnd: string;
  };
  campaigns: OwnerFinanceCampaignRow[];
  concentration: {
    totalDealerGmvVnd: string;
    totalModelGmvVnd: string;
    topDealerShareBps: number;
    top3DealerShareBps: number;
    topModelShareBps: number;
    hhiDealer: number;
    topDealers: Array<{
      dealerId: string;
      dealerName: string;
      orders: number;
      gmvVnd: string;
      shareBps: number;
    }>;
    topModels: Array<{
      modelName: string;
      orders: number;
      gmvVnd: string;
      shareBps: number;
    }>;
  };
  series: OwnerFinanceSeriesPoint[];
  alerts: OwnerFinanceAlert[];
};

/** Parses a non-negative integer VND digit string; malformed input becomes 0n. */
export function parseVndToBigInt(value: string | number | null | undefined): bigint {
  if (value === null || value === undefined) return 0n;
  const digits = String(value).replace(/[^\d]/g, "");
  return digits ? BigInt(digits) : 0n;
}

/** Formats basis points as a Vietnamese percentage (450 -> "4,5%"). */
export function formatOwnerBps(bps: number | null | undefined): string {
  if (bps === null || bps === undefined || !Number.isFinite(bps)) return "—";
  return `${(bps / 100).toLocaleString("vi-VN", { maximumFractionDigits: 2 })}%`;
}

export type OwnerScenarioInput = {
  currentGmvVnd: string;
  takeRateBps: number;
  marketingSpendVnd: string;
  referralCostVnd: string;
  growthPct: number;
  targetProfitVnd: string;
  avgOrderValueVnd: string;
};

export type OwnerScenarioResult = {
  projectedGmvVnd: string;
  projectedCommissionVnd: string;
  totalCostsVnd: string;
  projectedProfitVnd: string;
  projectedMarginBps: number;
  breakEvenGmvVnd: string | null;
  requiredGmvForTargetVnd: string | null;
  requiredOrdersForTarget: number | null;
};

/**
 * Pure, BigInt-exact owner planning calculator: projects one growth scenario
 * and solves the GMV/order count needed to hit a target operating profit at
 * the chosen take rate. Growth is clamped to [-100%, +500%].
 */
export function computeOwnerScenario(input: OwnerScenarioInput): OwnerScenarioResult {
  const currentGmv = parseVndToBigInt(input.currentGmvVnd);
  const marketingSpend = parseVndToBigInt(input.marketingSpendVnd);
  const referralCost = parseVndToBigInt(input.referralCostVnd);
  const targetProfit = parseVndToBigInt(input.targetProfitVnd);
  const avgOrder = parseVndToBigInt(input.avgOrderValueVnd);
  const rateBps = Number.isFinite(input.takeRateBps) ? Math.max(0, Math.round(input.takeRateBps)) : 0;
  const growthPct = Number.isFinite(input.growthPct) ? Math.min(500, Math.max(-100, input.growthPct)) : 0;
  const growthBps = BigInt(Math.round(growthPct * 100));
  const projectedGmv = (currentGmv * (10_000n + growthBps)) / 10_000n;
  const rate = BigInt(rateBps);
  const projectedCommission = (projectedGmv * rate) / 10_000n;
  const totalCosts = marketingSpend + referralCost;
  const projectedProfit = projectedCommission - totalCosts;
  const projectedMarginBps = projectedCommission > 0n ? Number((projectedProfit * 10_000n) / projectedCommission) : 0;
  const breakEven = rateBps > 0 ? (totalCosts * 10_000n + rate - 1n) / rate : null;
  const requiredGmv = rateBps > 0 ? ((targetProfit + totalCosts) * 10_000n + rate - 1n) / rate : null;
  let requiredOrders: number | null = null;
  if (requiredGmv !== null && avgOrder > 0n) {
    const orders = (requiredGmv + avgOrder - 1n) / avgOrder;
    requiredOrders = orders > BigInt(Number.MAX_SAFE_INTEGER) ? Number.MAX_SAFE_INTEGER : Number(orders);
  }
  return {
    projectedGmvVnd: projectedGmv.toString(),
    projectedCommissionVnd: projectedCommission.toString(),
    totalCostsVnd: totalCosts.toString(),
    projectedProfitVnd: projectedProfit.toString(),
    projectedMarginBps,
    breakEvenGmvVnd: breakEven === null ? null : breakEven.toString(),
    requiredGmvForTargetVnd: requiredGmv === null ? null : requiredGmv.toString(),
    requiredOrdersForTarget: requiredOrders,
  };
}

const OWNER_CHANNEL_LABELS: Record<string, string> = {
  EMAIL: "Thư điện tử",
  SMS: "Tin nhắn",
  PUSH: "Thông báo đẩy",
  BANNER: "Biểu ngữ",
  SOCIAL: "Mạng xã hội",
  AFFILIATE: "Đối tác liên kết",
};

export function ownerChannelLabel(channel: string | null | undefined): string {
  const key = (channel ?? "").trim().toUpperCase();
  return OWNER_CHANNEL_LABELS[key] ?? (channel || "—");
}

/** Vietnamese operator copy for each deterministic owner alert code. */
export function ownerAlertCopy(alert: OwnerFinanceAlert): { title: string; detail: string } {
  const bps = formatOwnerBps(alert.valueBps);
  switch (alert.code) {
    case "NEGATIVE_OPERATING_PROFIT":
      return {
        title: "Lợi nhuận vận hành đang âm",
        detail: `Doanh thu hoa hồng chưa bù được chi phí tiếp thị và thưởng giới thiệu (${formatVnd(alert.valueVnd ?? "0")}). Cần cắt giảm chi phí hoặc tăng doanh số/tỷ lệ hoa hồng.`,
      };
    case "MARKETING_OVER_BUDGET":
      return {
        title: "Chiến dịch vượt ngân sách",
        detail: `${formatCount(alert.count)} chiến dịch đã chi vượt ngân sách, tổng vượt ${formatVnd(alert.valueVnd ?? "0")}.`,
      };
    case "REFUND_BACKLOG":
      return {
        title: "Hàng đợi hoàn tiền tồn đọng",
        detail: `${formatCount(alert.count)} yêu cầu hoàn tiền đang chờ, tổng ${formatVnd(alert.valueVnd ?? "0")}; yêu cầu cũ nhất đã chờ ${formatCount(alert.ageHours)} giờ.`,
      };
    case "PAYOUT_BACKLOG":
      return {
        title: "Payout đại lý chờ xử lý quá hạn",
        detail: `${formatCount(alert.count)} payout chờ duyệt/chi, tổng ${formatVnd(alert.valueVnd ?? "0")}; hồ sơ cũ nhất đã chờ ${formatCount(alert.ageHours)} giờ.`,
      };
    case "HIGH_REFUND_RATE":
      return {
        title: "Tỉ lệ hoàn cọc cao",
        detail: `Tiền hoàn đã chi bằng ${bps} tiền cọc thu trong kỳ (ngưỡng cảnh báo 5%).`,
      };
    case "HIGH_DISCOUNT_BURDEN":
      return {
        title: "Gánh nặng mã giảm giá cao",
        detail: `Mã giảm giá chiếm ${bps} tổng giá trị giao dịch (ngưỡng cảnh báo 10%).`,
      };
    case "HIGH_CANCEL_RATE":
      return {
        title: "Tỉ lệ huỷ đơn cao",
        detail: `Đơn huỷ chiếm ${bps} tổng số đơn trong kỳ (ngưỡng cảnh báo 25%).`,
      };
    case "DEALER_CONCENTRATION":
      return {
        title: "Doanh thu tập trung vào một đại lý",
        detail: `Đại lý lớn nhất chiếm ${bps} tổng giá trị giao dịch (ngưỡng cảnh báo 50%).`,
      };
    case "MARKETING_EFFICIENCY_LOW":
      return {
        title: "Chi phí tiếp thị cao so với doanh thu hoa hồng",
        detail: `Chi phí tiếp thị bằng ${bps} doanh thu hoa hồng (ngưỡng cảnh báo 50%).`,
      };
    default:
      return { title: String(alert.code), detail: "" };
  }
}
