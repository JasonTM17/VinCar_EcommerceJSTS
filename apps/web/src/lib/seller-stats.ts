/**
 * Shared seller-stats response types and pure derivations used by the seller
 * overview and `/seller/stats` pages. Additive API fields are optional so an
 * older API payload still renders (ratios are derived from totals as fallback).
 */

import { percentOf } from "./charts.ts";

export type SellerStatsSeriesPoint = {
  month: string;
  orders: number;
  gmvVnd: string;
  netRevenueVnd: string;
  commissionVnd: string;
  discountVnd: string;
  payoutsVnd: string;
};

export type SellerStatsOrderStatusRow = {
  status: string;
  orders: number;
  gmvVnd: string;
};

export type SellerStatsModelShare = {
  modelId: string;
  modelName: string;
  orders: number;
  gmvVnd: string;
  sharePct?: number | null;
  avgOrderValueVnd?: string;
};

export type SellerStatsComparisons = {
  period: "MTD";
  netRevenueMoMPct: number | null;
  gmvMoMPct: number | null;
  ordersMoMPct: number | null;
  commissionMoMPct: number | null;
  avgOrderValueMoMPct: number | null;
};

export type SellerStatsRatios = {
  commissionPct: number | null;
  discountBurdenPct: number | null;
  netMarginPct: number | null;
  payoutCoveragePct: number | null;
  completionRatePct: number | null;
  cancelRatePct: number | null;
};

export type SellerStatsPayouts = {
  paidInWindowVnd: string;
  pendingVnd: string;
  approvedVnd: string;
  outstandingVnd: string;
  pendingCount: number;
  approvedCount: number;
};

export type SellerStatsModelMix = {
  totalGmvVnd: string;
  topGmvVnd: string;
  restGmvVnd: string;
  restOrders: number;
  restSharePct: number | null;
  models: SellerStatsModelShare[];
};

export type SellerStats = {
  dealerId: string;
  months: number;
  totals: {
    orders: number;
    gmvVnd: string;
    netRevenueVnd: string;
    commissionVnd: string;
    discountAbsorbedVnd: string;
    avgOrderValueVnd: string;
    payoutPaidVnd: string;
    balanceVnd: string;
  };
  growth: { netRevenueMoMPct: number | null };
  series: SellerStatsSeriesPoint[];
  topModels: Array<{ modelId: string; modelName: string; orders: number; gmvVnd: string }>;
  comparisons?: SellerStatsComparisons;
  ordersByStatus?: SellerStatsOrderStatusRow[];
  orderCounts?: {
    all: number;
    nonCancelled: number;
    cancelled: number;
    delivered: number;
    depositPaid: number;
    pendingDeposit: number;
  };
  ratios?: SellerStatsRatios;
  payouts?: SellerStatsPayouts;
  modelMix?: SellerStatsModelMix;
  avgOrderValueSeries?: Array<{ month: string; avgOrderValueVnd: string }>;
};

/** Money strings to chart-safe numbers; non-finite input becomes 0. */
export function toVndNumber(value: string | number | bigint | null | undefined): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

/** Ratios derived from totals when the API payload does not include them. */
export function deriveSellerRatios(
  totals: SellerStats["totals"],
  orderCounts?: SellerStats["orderCounts"],
): SellerStatsRatios {
  const gmv = toVndNumber(totals.gmvVnd);
  const net = toVndNumber(totals.netRevenueVnd);
  const commission = toVndNumber(totals.commissionVnd);
  const discount = toVndNumber(totals.discountAbsorbedVnd);
  const payout = toVndNumber(totals.payoutPaidVnd);
  const allOrders = orderCounts?.all ?? totals.orders;
  return {
    commissionPct: percentOf(commission, gmv),
    discountBurdenPct: percentOf(discount, gmv),
    netMarginPct: percentOf(net, gmv),
    payoutCoveragePct: percentOf(payout, net),
    completionRatePct:
      orderCounts && totals.orders > 0 ? percentOf(orderCounts.delivered, totals.orders) : null,
    cancelRatePct: orderCounts && allOrders > 0 ? percentOf(orderCounts.cancelled, allOrders) : null,
  };
}

/** API ratios when present, totals-derived fallback otherwise. */
export function resolveSellerRatios(stats: Pick<SellerStats, "totals" | "ratios" | "orderCounts">): SellerStatsRatios {
  return stats.ratios ?? deriveSellerRatios(stats.totals, stats.orderCounts);
}

/** Per-model share/AOV derived locally when `modelMix` is absent (old payload). */
export function resolveModelMix(stats: Pick<SellerStats, "totals" | "topModels" | "modelMix">): SellerStatsModelMix {
  if (stats.modelMix) return stats.modelMix;
  const totalGmv = toVndNumber(stats.totals.gmvVnd);
  const topGmv = stats.topModels.reduce((sum, model) => sum + toVndNumber(model.gmvVnd), 0);
  const topOrders = stats.topModels.reduce((sum, model) => sum + model.orders, 0);
  const restGmv = Math.max(0, totalGmv - topGmv);
  return {
    totalGmvVnd: stats.totals.gmvVnd,
    topGmvVnd: String(Math.round(topGmv)),
    restGmvVnd: String(Math.round(restGmv)),
    restOrders: Math.max(0, stats.totals.orders - topOrders),
    restSharePct: percentOf(restGmv, totalGmv),
    models: stats.topModels.map((model) => ({
      ...model,
      sharePct: percentOf(toVndNumber(model.gmvVnd), totalGmv),
      avgOrderValueVnd: String(model.orders > 0 ? Math.trunc(toVndNumber(model.gmvVnd) / model.orders) : 0),
    })),
  };
}

/** Average order value trend derived from the monthly series when absent. */
export function resolveAovSeries(
  stats: Pick<SellerStats, "series" | "avgOrderValueSeries">,
): Array<{ month: string; avgOrderValueVnd: string }> {
  if (Array.isArray(stats.avgOrderValueSeries)) return stats.avgOrderValueSeries;
  return stats.series.map((point) => ({
    month: point.month,
    avgOrderValueVnd: String(point.orders > 0 ? Math.trunc(toVndNumber(point.gmvVnd) / point.orders) : 0),
  }));
}
