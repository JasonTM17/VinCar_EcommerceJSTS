import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

const MS_PER_DAY = 86_400_000;
const HOUR_MS = 3_600_000;
const MAX_WINDOW_DAYS = 365;
const MAX_DAILY_WINDOW_DAYS = 92;
const TOP_CONCENTRATION_ROWS = 5;
const MAX_CAMPAIGNS = 100;

/** Deterministic thresholds backing the owner alert feed (basis points / hours). */
export const OWNER_ALERT_THRESHOLDS = {
  highRefundRateBps: 500,
  highDiscountBurdenBps: 1000,
  highCancelRateBps: 2500,
  dealerConcentrationBps: 5000,
  marketingEfficiencyLowBps: 5000,
  refundBacklogHours: 48,
  payoutBacklogHours: 168,
} as const;

export type OwnerGranularity = 'DAILY' | 'MONTHLY';

export interface OwnerFinanceQuery {
  from?: string;
  to?: string;
  granularity?: string;
}

export type OwnerAlertCode =
  | 'NEGATIVE_OPERATING_PROFIT'
  | 'MARKETING_OVER_BUDGET'
  | 'REFUND_BACKLOG'
  | 'PAYOUT_BACKLOG'
  | 'HIGH_REFUND_RATE'
  | 'HIGH_DISCOUNT_BURDEN'
  | 'HIGH_CANCEL_RATE'
  | 'DEALER_CONCENTRATION'
  | 'MARKETING_EFFICIENCY_LOW';

export interface OwnerFinanceAlert {
  code: OwnerAlertCode;
  severity: 'critical' | 'warning' | 'info';
  valueVnd?: string;
  valueBps?: number;
  count?: number;
  ageHours?: number;
}

export interface OwnerFinanceCampaignRow {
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
}

export interface OwnerFinanceSeriesPoint {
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
}

export interface OwnerFinanceSummary {
  from: string;
  to: string;
  granularity: OwnerGranularity;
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
}

interface OrderSeriesRow {
  bucket: string;
  orders: number;
  gmvVnd: bigint;
  netRevenueVnd: bigint;
  commissionVnd: bigint;
  couponDiscountVnd: bigint;
}

interface MoneySeriesRow {
  bucket: string;
  totalVnd: bigint;
}

interface ReferralSeriesRow {
  bucket: string;
  costVnd: bigint;
}

interface ModelAggregateRow {
  modelName: string;
  orders: number;
  gmvVnd: bigint;
}

interface OwnerBucket {
  bucket: string;
  orders: number;
  gmvVnd: bigint;
  netRevenueVnd: bigint;
  commissionVnd: bigint;
  couponDiscountVnd: bigint;
  marketingSpendVnd: bigint;
  referralRewardCostVnd: bigint;
  depositsVnd: bigint;
  refundsVnd: bigint;
  payoutsVnd: bigint;
}

function toStr(value: bigint): string {
  return value.toString();
}

/** part/whole in integer basis points, 0 when the base is 0. */
function toBps(part: bigint, whole: bigint): number {
  if (whole <= 0n) return 0;
  return Number((part * 10_000n) / whole);
}

/** Signed growth percentage at two decimals; null when the previous value is not positive. */
function growthPct(current: bigint, previous: bigint): number | null {
  if (previous <= 0n) return null;
  return Number(((current - previous) * 10_000n) / previous) / 100;
}

function isoOrNull(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

function ageHoursSince(value: Date | string | null | undefined, now: Date): number | null {
  if (!value) return null;
  const time = value instanceof Date ? value.getTime() : new Date(value).getTime();
  if (!Number.isFinite(time)) return null;
  return Math.max(0, Math.floor((now.getTime() - time) / HOUR_MS));
}

function dayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function monthKey(date: Date): string {
  return date.toISOString().slice(0, 7);
}

function utcDayStart(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function utcMonthStart(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
}

function emptyOwnerBucket(bucket: string): OwnerBucket {
  return {
    bucket,
    orders: 0,
    gmvVnd: 0n,
    netRevenueVnd: 0n,
    commissionVnd: 0n,
    couponDiscountVnd: 0n,
    marketingSpendVnd: 0n,
    referralRewardCostVnd: 0n,
    depositsVnd: 0n,
    refundsVnd: 0n,
    payoutsVnd: 0n,
  };
}

/** RFC-4180-style cell escaping; every value is a scalar and formulas are neutralized. */
function csvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function csvLine(values: Array<string | number | null | undefined>): string {
  return values.map(csvCell).join(',');
}

/**
 * Flat board-pack CSV for the owner cockpit. Sections are self-describing and
 * no row contains customer personal data.
 */
export function ownerFinanceCsv(summary: OwnerFinanceSummary): string {
  const header = 'section,key,label,status,count,amount_vnd,rate_bps,extra';
  const lines = [header];
  const pnlRows: Array<[string, string, string, string?]> = [
    ['gmv_vnd', 'Tổng giá trị giao dịch (GMV)', summary.pnl.gmvVnd],
    ['coupon_discount_vnd', 'Giảm giá mã ưu đãi', summary.pnl.couponDiscountVnd],
    ['net_revenue_vnd', 'Doanh thu thuần xe', summary.pnl.netRevenueVnd],
    ['commission_revenue_vnd', 'Doanh thu hoa hồng nền tảng', summary.pnl.commissionRevenueVnd],
    ['marketing_spend_vnd', 'Chi phí tiếp thị', summary.pnl.marketingSpendVnd],
    ['referral_reward_cost_vnd', 'Chi phí thưởng giới thiệu', summary.pnl.referralRewardCostVnd],
    ['operating_profit_vnd', 'Lợi nhuận vận hành ước tính', summary.pnl.operatingProfitVnd],
  ];
  for (const [key, label, value, extra] of pnlRows) {
    lines.push(csvLine(['pnl', key, label, '', '', value, '', extra ?? '']));
  }
  lines.push(csvLine(['pnl_ratio', 'take_rate_bps', 'Tỷ lệ hoa hồng', '', '', '', summary.pnl.takeRateBps, '']));
  lines.push(csvLine(['pnl_ratio', 'discount_burden_bps', 'Gánh nặng mã giảm giá', '', '', '', summary.pnl.discountBurdenBps, '']));
  lines.push(csvLine(['pnl_ratio', 'operating_margin_bps', 'Biên lợi nhuận vận hành', '', '', '', summary.pnl.operatingMarginBps, '']));
  lines.push(csvLine(['pnl_ratio', 'marketing_ratio_bps', 'Chi phí tiếp thị / hoa hồng', '', '', '', summary.pnl.marketingRatioBps, '']));
  lines.push(csvLine(['pnl_ratio', 'referral_ratio_bps', 'Chi phí giới thiệu / hoa hồng', '', '', '', summary.pnl.referralRatioBps, '']));
  lines.push(csvLine(['pnl_ratio', 'refund_rate_bps', 'Tỉ lệ hoàn cọc', '', '', '', summary.pnl.refundRateBps, '']));
  lines.push(csvLine(['pnl_ratio', 'cancel_rate_bps', 'Tỉ lệ huỷ đơn', '', '', '', summary.pnl.cancelRateBps, '']));

  lines.push(csvLine(['cashflow', 'deposits_collected_vnd', 'Tiền cọc thu được', '', '', summary.cashFlow.depositsCollectedVnd, '', '']));
  lines.push(csvLine(['cashflow', 'refunds_paid_vnd', 'Tiền hoàn đã chi', '', '', summary.cashFlow.refundsPaidVnd, '', '']));
  lines.push(csvLine(['cashflow', 'payouts_paid_vnd', 'Tiền chi trả đại lý', '', '', summary.cashFlow.payoutsPaidVnd, '', '']));
  lines.push(csvLine(['cashflow', 'net_cash_flow_vnd', 'Dòng tiền thuần trong kỳ', '', '', summary.cashFlow.netCashFlowVnd, '', '']));

  lines.push(csvLine(['balance', 'dealer_payable_vnd', 'Công nợ đại lý (sổ cái)', '', '', summary.obligations.dealerPayableVnd, '', `as_of=${summary.obligations.asOf}`]));
  lines.push(csvLine(['balance', 'refunds_outstanding_vnd', 'Hoàn tiền đang chờ', '', summary.obligations.refundsOutstandingCount, summary.obligations.refundsOutstandingVnd, '', `oldest=${summary.obligations.oldestRefundRequestedAt ?? ''}`]));
  lines.push(csvLine(['balance', 'payouts_pending_vnd', 'Payout chờ duyệt', '', summary.obligations.payoutsPendingCount, summary.obligations.payoutsPendingVnd, '', `oldest=${summary.obligations.oldestPayoutPendingAt ?? ''}`]));
  lines.push(csvLine(['balance', 'payouts_approved_vnd', 'Payout đã duyệt chờ chi', '', summary.obligations.payoutsApprovedCount, summary.obligations.payoutsApprovedVnd, '', `oldest=${summary.obligations.oldestPayoutApprovedAt ?? ''}`]));
  lines.push(csvLine(['balance', 'total_obligations_vnd', 'Tổng nghĩa vụ hiện tại', '', '', summary.obligations.totalObligationsVnd, '', '']));

  lines.push(csvLine(['break_even', 'total_costs_vnd', 'Tổng chi phí biến động', '', '', summary.breakEven.totalCostsVnd, '', '']));
  lines.push(csvLine(['break_even', 'break_even_gmv_vnd', 'GMV hoà vốn', '', '', summary.breakEven.breakEvenGmvVnd ?? '', summary.breakEven.coverageBps ?? '', '']));

  for (const campaign of summary.campaigns) {
    lines.push(
      csvLine([
        'campaign_budget',
        campaign.code,
        campaign.name,
        campaign.status,
        '',
        campaign.spendVnd,
        campaign.utilizationBps ?? '',
        `budget=${campaign.budgetVnd};remaining=${campaign.remainingVnd};attributed=${campaign.attributedValueVnd};roas=${campaign.roas ?? ''};over_budget=${campaign.overBudget};channel=${campaign.channel}`,
      ]),
    );
  }
  for (const dealer of summary.concentration.topDealers) {
    lines.push(csvLine(['dealer_concentration', dealer.dealerId, dealer.dealerName, '', dealer.orders, dealer.gmvVnd, dealer.shareBps, '']));
  }
  for (const model of summary.concentration.topModels) {
    lines.push(csvLine(['model_concentration', model.modelName, model.modelName, '', model.orders, model.gmvVnd, model.shareBps, '']));
  }
  for (const point of summary.series) {
    lines.push(
      csvLine([
        'series',
        point.bucket,
        point.bucket,
        '',
        point.orders,
        point.operatingProfitVnd,
        '',
        `gmv=${point.gmvVnd};net=${point.netRevenueVnd};commission=${point.commissionVnd};coupon=${point.couponDiscountVnd};spend=${point.marketingSpendVnd};referral=${point.referralRewardCostVnd};deposits=${point.depositsVnd};refunds=${point.refundsVnd};payouts=${point.payoutsVnd}`,
      ]),
    );
  }
  for (const alert of summary.alerts) {
    lines.push(
      csvLine([
        'alert',
        alert.code,
        alert.severity,
        '',
        alert.count ?? '',
        alert.valueVnd ?? '',
        alert.valueBps ?? '',
        alert.ageHours != null ? `age_hours=${alert.ageHours}` : '',
      ]),
    );
  }
  return lines.join('\n');
}

@Injectable()
export class OwnerFinanceService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Owner/executive finance cockpit over [from, to): accrual P&L, cash flow &
   * obligations snapshot, campaign budget vs actual, revenue concentration,
   * zero-filled owner series, break-even and deterministic alert feed. Every
   * money total is aggregated server-side in Postgres and serialized as a
   * decimal string (BigInt never passes through a float).
   */
  async summary(query: OwnerFinanceQuery): Promise<OwnerFinanceSummary> {
    const { from, to } = this.resolveWindow(query);
    const granularity = this.resolveGranularity(query.granularity, from, to);
    const now = new Date();
    const previousFrom = new Date(from.getTime() - (to.getTime() - from.getTime()));
    const createdAt = { gte: from, lt: to };
    const previousCreatedAt = { gte: previousFrom, lt: from };
    const revenueWhere = { createdAt, status: { not: 'CANCELLED' } };
    const previousRevenueWhere = { createdAt: previousCreatedAt, status: { not: 'CANCELLED' } };

    const [
      orderTotals,
      previousOrderTotals,
      orderStatusGroups,
      paymentTotals,
      refundTotals,
      payoutLedgerTotals,
      marketingSpendTotals,
      previousMarketingSpendTotals,
      referralTotals,
      previousReferralTotals,
      dealerGroups,
      modelRows,
      campaigns,
      ledgerDirectionGroups,
      refundOutstanding,
      payoutPendingOutstanding,
      payoutApprovedOutstanding,
      orderSeriesRows,
      marketingSeriesRows,
      referralSeriesRows,
      depositSeriesRows,
      refundSeriesRows,
      payoutSeriesRows,
    ] = await Promise.all([
      this.prisma.order.aggregate({
        where: revenueWhere,
        _sum: { amountVnd: true, discountVnd: true, commissionVnd: true },
        _count: { _all: true },
      }),
      this.prisma.order.aggregate({
        where: previousRevenueWhere,
        _sum: { amountVnd: true, discountVnd: true, commissionVnd: true },
        _count: { _all: true },
      }),
      this.prisma.order.groupBy({
        by: ['status'],
        where: { createdAt },
        _count: { _all: true },
      }),
      this.prisma.payment.aggregate({
        where: { status: 'SUCCEEDED', createdAt },
        _sum: { amountVnd: true },
      }),
      this.prisma.refund.aggregate({
        where: { status: 'PROCESSED', createdAt },
        _sum: { amountVnd: true },
      }),
      this.prisma.ledgerEntry.aggregate({
        where: { type: 'PAYOUT', direction: 'DEBIT', createdAt },
        _sum: { amountVnd: true },
      }),
      this.prisma.marketingEvent.aggregate({
        where: { type: 'SPEND', createdAt },
        _sum: { valueVnd: true },
      }),
      this.prisma.marketingEvent.aggregate({
        where: { type: 'SPEND', createdAt: previousCreatedAt },
        _sum: { valueVnd: true },
      }),
      this.prisma.referral.aggregate({
        where: { status: { in: ['QUALIFIED', 'REWARDED'] }, qualifiedAt: createdAt },
        _sum: { rewardVnd: true },
      }),
      this.prisma.referral.aggregate({
        where: { status: { in: ['QUALIFIED', 'REWARDED'] }, qualifiedAt: previousCreatedAt },
        _sum: { rewardVnd: true },
      }),
      this.prisma.order.groupBy({
        by: ['dealerId'],
        where: revenueWhere,
        _sum: { amountVnd: true },
        _count: { _all: true },
      }),
      this.modelRows(from, to),
      this.prisma.marketingCampaign.findMany({
        where: { startsAt: { lt: to }, endsAt: { gt: from } },
        select: { id: true, code: true, name: true, channel: true, status: true, budgetVnd: true },
        orderBy: { createdAt: 'desc' },
        take: MAX_CAMPAIGNS,
      }),
      this.prisma.ledgerEntry.groupBy({
        by: ['direction'],
        _sum: { amountVnd: true },
      }),
      this.prisma.refund.aggregate({
        where: { status: 'REQUESTED' },
        _count: { _all: true },
        _sum: { amountVnd: true },
        _min: { createdAt: true },
      }),
      this.prisma.payout.aggregate({
        where: { status: 'PENDING' },
        _count: { _all: true },
        _sum: { amountVnd: true },
        _min: { createdAt: true },
      }),
      this.prisma.payout.aggregate({
        where: { status: 'APPROVED' },
        _count: { _all: true },
        _sum: { amountVnd: true },
        _min: { createdAt: true },
      }),
      this.orderSeriesRows(from, to, granularity),
      this.marketingSeriesRows(from, to, granularity),
      this.referralSeriesRows(from, to, granularity),
      this.paymentSeriesRows(from, to, granularity),
      this.refundSeriesRows(from, to, granularity),
      this.payoutSeriesRows(from, to, granularity),
    ]);

    const gmvVnd = orderTotals._sum.amountVnd ?? 0n;
    const couponDiscountVnd = orderTotals._sum.discountVnd ?? 0n;
    const netRevenueVnd = gmvVnd - couponDiscountVnd;
    const commissionRevenueVnd = orderTotals._sum.commissionVnd ?? 0n;
    const orders = orderTotals._count._all;
    const marketingSpendVnd = marketingSpendTotals._sum.valueVnd ?? 0n;
    const referralRewardCostVnd = (referralTotals._sum.rewardVnd ?? 0n) * 2n;
    const operatingProfitVnd = commissionRevenueVnd - marketingSpendVnd - referralRewardCostVnd;

    const previousGmvVnd = previousOrderTotals._sum.amountVnd ?? 0n;
    const previousDiscountVnd = previousOrderTotals._sum.discountVnd ?? 0n;
    const previousNetRevenueVnd = previousGmvVnd - previousDiscountVnd;
    const previousCommissionVnd = previousOrderTotals._sum.commissionVnd ?? 0n;
    const previousOrders = previousOrderTotals._count._all;
    const previousMarketingSpendVnd = previousMarketingSpendTotals._sum.valueVnd ?? 0n;
    const previousReferralRewardCostVnd = (previousReferralTotals._sum.rewardVnd ?? 0n) * 2n;
    const previousOperatingProfitVnd = previousCommissionVnd - previousMarketingSpendVnd - previousReferralRewardCostVnd;

    const depositsCollectedVnd = paymentTotals._sum.amountVnd ?? 0n;
    const refundsPaidVnd = refundTotals._sum.amountVnd ?? 0n;
    const payoutsPaidVnd = payoutLedgerTotals._sum.amountVnd ?? 0n;
    const netCashFlowVnd = depositsCollectedVnd - refundsPaidVnd - payoutsPaidVnd;

    let totalOrderCount = 0;
    let cancelledCount = 0;
    for (const group of orderStatusGroups) {
      totalOrderCount += group._count._all;
      if (group.status === 'CANCELLED') cancelledCount = group._count._all;
    }

    const dealerCredit = ledgerDirectionGroups
      .filter((row) => row.direction === 'CREDIT')
      .reduce((sum, row) => sum + (row._sum.amountVnd ?? 0n), 0n);
    const dealerDebit = ledgerDirectionGroups
      .filter((row) => row.direction === 'DEBIT')
      .reduce((sum, row) => sum + (row._sum.amountVnd ?? 0n), 0n);
    const dealerPayableVnd = dealerCredit - dealerDebit;
    const refundsOutstandingVnd = refundOutstanding._sum.amountVnd ?? 0n;
    const payoutsPendingVnd = payoutPendingOutstanding._sum.amountVnd ?? 0n;
    const payoutsApprovedVnd = payoutApprovedOutstanding._sum.amountVnd ?? 0n;
    const totalObligationsVnd = dealerPayableVnd + refundsOutstandingVnd;

    const takeRateBps = toBps(commissionRevenueVnd, gmvVnd);
    const discountBurdenBps = toBps(couponDiscountVnd, gmvVnd);
    const operatingMarginBps =
      commissionRevenueVnd > 0n ? Number((operatingProfitVnd * 10_000n) / commissionRevenueVnd) : 0;
    const marketingRatioBps = toBps(marketingSpendVnd, commissionRevenueVnd);
    const referralRatioBps = toBps(referralRewardCostVnd, commissionRevenueVnd);
    const refundRateBps = toBps(refundsPaidVnd, depositsCollectedVnd);
    const cancelRateBps = toBps(BigInt(cancelledCount), BigInt(totalOrderCount));
    const avgOrderValueVnd = orders === 0 ? 0n : gmvVnd / BigInt(orders);

    const totalCostsVnd = marketingSpendVnd + referralRewardCostVnd;
    let breakEvenGmvVnd: bigint | null = null;
    let coverageBps: number | null = null;
    if (commissionRevenueVnd > 0n && gmvVnd > 0n) {
      if (totalCostsVnd === 0n) {
        breakEvenGmvVnd = 0n;
      } else {
        breakEvenGmvVnd = (totalCostsVnd * gmvVnd + commissionRevenueVnd - 1n) / commissionRevenueVnd;
        coverageBps = Number((gmvVnd * 10_000n) / breakEvenGmvVnd);
      }
    }

    const campaignRows = await this.campaignRows(campaigns);
    const concentration = await this.concentration(dealerGroups, modelRows);

    const buckets = this.seedBuckets(from, to, granularity);
    for (const row of orderSeriesRows) {
      const bucket = buckets.get(row.bucket);
      if (!bucket) continue;
      bucket.orders += row.orders;
      bucket.gmvVnd += row.gmvVnd;
      bucket.netRevenueVnd += row.netRevenueVnd;
      bucket.commissionVnd += row.commissionVnd;
      bucket.couponDiscountVnd += row.couponDiscountVnd;
    }
    for (const row of marketingSeriesRows) {
      const bucket = buckets.get(row.bucket);
      if (bucket) bucket.marketingSpendVnd += row.totalVnd;
    }
    for (const row of referralSeriesRows) {
      const bucket = buckets.get(row.bucket);
      if (bucket) bucket.referralRewardCostVnd += row.costVnd;
    }
    for (const row of depositSeriesRows) {
      const bucket = buckets.get(row.bucket);
      if (bucket) bucket.depositsVnd += row.totalVnd;
    }
    for (const row of refundSeriesRows) {
      const bucket = buckets.get(row.bucket);
      if (bucket) bucket.refundsVnd += row.totalVnd;
    }
    for (const row of payoutSeriesRows) {
      const bucket = buckets.get(row.bucket);
      if (bucket) bucket.payoutsVnd += row.totalVnd;
    }

    const alerts = this.buildAlerts({
      now,
      operatingProfitVnd,
      marketingRatioBps,
      refundRateBps,
      discountBurdenBps,
      cancelRateBps,
      hasCommissionRevenue: commissionRevenueVnd > 0n,
      refundOutstanding,
      payoutPendingOutstanding,
      payoutApprovedOutstanding,
      topDealerShareBps: concentration.topDealerShareBps,
      totalDealerGmvVnd: concentration.totalDealerGmvVnd,
      campaigns: campaignRows,
    });

    return {
      from: from.toISOString(),
      to: to.toISOString(),
      granularity,
      asOf: now.toISOString(),
      pnl: {
        orders,
        gmvVnd: toStr(gmvVnd),
        couponDiscountVnd: toStr(couponDiscountVnd),
        netRevenueVnd: toStr(netRevenueVnd),
        commissionRevenueVnd: toStr(commissionRevenueVnd),
        marketingSpendVnd: toStr(marketingSpendVnd),
        referralRewardCostVnd: toStr(referralRewardCostVnd),
        operatingProfitVnd: toStr(operatingProfitVnd),
        takeRateBps,
        discountBurdenBps,
        operatingMarginBps,
        marketingRatioBps,
        referralRatioBps,
        refundRateBps,
        cancelRateBps,
        avgOrderValueVnd: toStr(avgOrderValueVnd),
      },
      previous: {
        orders: previousOrders,
        gmvVnd: toStr(previousGmvVnd),
        netRevenueVnd: toStr(previousNetRevenueVnd),
        commissionRevenueVnd: toStr(previousCommissionVnd),
        marketingSpendVnd: toStr(previousMarketingSpendVnd),
        referralRewardCostVnd: toStr(previousReferralRewardCostVnd),
        operatingProfitVnd: toStr(previousOperatingProfitVnd),
      },
      deltas: {
        ordersPct: growthPct(BigInt(orders), BigInt(previousOrders)),
        gmvPct: growthPct(gmvVnd, previousGmvVnd),
        netRevenuePct: growthPct(netRevenueVnd, previousNetRevenueVnd),
        commissionRevenuePct: growthPct(commissionRevenueVnd, previousCommissionVnd),
        marketingSpendPct: growthPct(marketingSpendVnd, previousMarketingSpendVnd),
        referralRewardCostPct: growthPct(referralRewardCostVnd, previousReferralRewardCostVnd),
        operatingProfitPct: growthPct(operatingProfitVnd, previousOperatingProfitVnd),
      },
      breakEven: {
        totalCostsVnd: toStr(totalCostsVnd),
        breakEvenGmvVnd: breakEvenGmvVnd === null ? null : toStr(breakEvenGmvVnd),
        coverageBps,
      },
      cashFlow: {
        depositsCollectedVnd: toStr(depositsCollectedVnd),
        refundsPaidVnd: toStr(refundsPaidVnd),
        payoutsPaidVnd: toStr(payoutsPaidVnd),
        netCashFlowVnd: toStr(netCashFlowVnd),
      },
      obligations: {
        asOf: now.toISOString(),
        dealerPayableVnd: toStr(dealerPayableVnd),
        refundsOutstandingVnd: toStr(refundsOutstandingVnd),
        refundsOutstandingCount: refundOutstanding._count._all,
        oldestRefundRequestedAt: isoOrNull(refundOutstanding._min.createdAt),
        payoutsPendingVnd: toStr(payoutsPendingVnd),
        payoutsPendingCount: payoutPendingOutstanding._count._all,
        oldestPayoutPendingAt: isoOrNull(payoutPendingOutstanding._min.createdAt),
        payoutsApprovedVnd: toStr(payoutsApprovedVnd),
        payoutsApprovedCount: payoutApprovedOutstanding._count._all,
        oldestPayoutApprovedAt: isoOrNull(payoutApprovedOutstanding._min.createdAt),
        totalObligationsVnd: toStr(totalObligationsVnd),
      },
      campaigns: campaignRows,
      concentration,
      series: [...buckets.values()].map((bucket) => ({
        bucket: bucket.bucket,
        orders: bucket.orders,
        gmvVnd: toStr(bucket.gmvVnd),
        netRevenueVnd: toStr(bucket.netRevenueVnd),
        commissionVnd: toStr(bucket.commissionVnd),
        couponDiscountVnd: toStr(bucket.couponDiscountVnd),
        marketingSpendVnd: toStr(bucket.marketingSpendVnd),
        referralRewardCostVnd: toStr(bucket.referralRewardCostVnd),
        operatingProfitVnd: toStr(bucket.commissionVnd - bucket.marketingSpendVnd - bucket.referralRewardCostVnd),
        depositsVnd: toStr(bucket.depositsVnd),
        refundsVnd: toStr(bucket.refundsVnd),
        payoutsVnd: toStr(bucket.payoutsVnd),
      })),
      alerts,
    };
  }

  private async campaignRows(
    campaigns: Array<{
      id: string;
      code: string;
      name: string;
      channel: string;
      status: string;
      budgetVnd: bigint;
    }>,
  ): Promise<OwnerFinanceCampaignRow[]> {
    if (campaigns.length === 0) return [];
    const groups = await this.prisma.marketingEvent.groupBy({
      by: ['campaignId', 'type'],
      where: { campaignId: { in: campaigns.map((campaign) => campaign.id) }, type: { in: ['SPEND', 'CONVERTED'] } },
      _sum: { valueVnd: true },
    });
    const byCampaign = new Map<string, { spendVnd: bigint; attributedValueVnd: bigint }>();
    for (const group of groups) {
      const entry = byCampaign.get(group.campaignId) ?? { spendVnd: 0n, attributedValueVnd: 0n };
      if (group.type === 'SPEND') entry.spendVnd += group._sum.valueVnd ?? 0n;
      else if (group.type === 'CONVERTED') entry.attributedValueVnd += group._sum.valueVnd ?? 0n;
      byCampaign.set(group.campaignId, entry);
    }
    return campaigns.map((campaign) => {
      const entry = byCampaign.get(campaign.id) ?? { spendVnd: 0n, attributedValueVnd: 0n };
      const budgetVnd = campaign.budgetVnd;
      const remainingVnd = budgetVnd - entry.spendVnd;
      const utilizationBps = budgetVnd > 0n ? toBps(entry.spendVnd, budgetVnd) : null;
      const roas =
        entry.spendVnd > 0n ? Number((entry.attributedValueVnd * 100n) / entry.spendVnd) / 100 : null;
      return {
        id: campaign.id,
        code: campaign.code,
        name: campaign.name,
        channel: campaign.channel,
        status: campaign.status,
        budgetVnd: toStr(budgetVnd),
        spendVnd: toStr(entry.spendVnd),
        remainingVnd: toStr(remainingVnd),
        utilizationBps,
        attributedValueVnd: toStr(entry.attributedValueVnd),
        roas,
        overBudget: entry.spendVnd > budgetVnd,
      };
    });
  }

  private async concentration(
    dealerGroups: Array<{
      dealerId: string;
      _sum: { amountVnd: bigint | null };
      _count: { _all: number };
    }>,
    modelRows: ModelAggregateRow[],
  ): Promise<OwnerFinanceSummary['concentration']> {
    const dealerTotal = dealerGroups.reduce((sum, row) => sum + (row._sum.amountVnd ?? 0n), 0n);
    const sortedDealers = [...dealerGroups]
      .map((row) => ({
        dealerId: row.dealerId,
        orders: row._count._all,
        gmvVnd: row._sum.amountVnd ?? 0n,
      }))
      .sort((left, right) => {
        const diff = right.gmvVnd - left.gmvVnd;
        if (diff !== 0n) return diff > 0n ? 1 : -1;
        return left.dealerId.localeCompare(right.dealerId);
      });
    const topDealerSlice = sortedDealers.slice(0, TOP_CONCENTRATION_ROWS);
    const dealerRows = topDealerSlice.length
      ? await this.prisma.dealer.findMany({
          where: { id: { in: topDealerSlice.map((dealer) => dealer.dealerId) } },
          select: { id: true, name: true },
        })
      : [];
    const dealerNames = new Map(dealerRows.map((dealer) => [dealer.id, dealer.name]));

    let shareSquares = 0n;
    for (const row of sortedDealers) {
      const shareBps = dealerTotal > 0n ? (row.gmvVnd * 10_000n) / dealerTotal : 0n;
      shareSquares += shareBps * shareBps;
    }
    const hhiDealer = dealerTotal > 0n ? Number(shareSquares / 10_000n) : 0;
    const top3DealerGmv = sortedDealers.slice(0, 3).reduce((sum, row) => sum + row.gmvVnd, 0n);

    const sortedModels = [...modelRows].sort((left, right) => {
      const diff = right.gmvVnd - left.gmvVnd;
      if (diff !== 0n) return diff > 0n ? 1 : -1;
      return left.modelName.localeCompare(right.modelName);
    });
    const modelTotal = sortedModels.reduce((sum, row) => sum + row.gmvVnd, 0n);
    const topModelSlice = sortedModels.slice(0, TOP_CONCENTRATION_ROWS);

    return {
      totalDealerGmvVnd: toStr(dealerTotal),
      totalModelGmvVnd: toStr(modelTotal),
      topDealerShareBps: toBps(topDealerSlice[0]?.gmvVnd ?? 0n, dealerTotal),
      top3DealerShareBps: toBps(top3DealerGmv, dealerTotal),
      topModelShareBps: toBps(topModelSlice[0]?.gmvVnd ?? 0n, modelTotal),
      hhiDealer,
      topDealers: topDealerSlice.map((row) => ({
        dealerId: row.dealerId,
        dealerName: dealerNames.get(row.dealerId) ?? row.dealerId,
        orders: row.orders,
        gmvVnd: toStr(row.gmvVnd),
        shareBps: toBps(row.gmvVnd, dealerTotal),
      })),
      topModels: topModelSlice.map((row) => ({
        modelName: row.modelName,
        orders: row.orders,
        gmvVnd: toStr(row.gmvVnd),
        shareBps: toBps(row.gmvVnd, modelTotal),
      })),
    };
  }

  private buildAlerts(input: {
    now: Date;
    operatingProfitVnd: bigint;
    marketingRatioBps: number;
    refundRateBps: number;
    discountBurdenBps: number;
    cancelRateBps: number;
    hasCommissionRevenue: boolean;
    refundOutstanding: { _count: { _all: number }; _sum: { amountVnd: bigint | null }; _min: { createdAt: Date | null } };
    payoutPendingOutstanding: { _count: { _all: number }; _sum: { amountVnd: bigint | null }; _min: { createdAt: Date | null } };
    payoutApprovedOutstanding: { _count: { _all: number }; _sum: { amountVnd: bigint | null }; _min: { createdAt: Date | null } };
    topDealerShareBps: number;
    totalDealerGmvVnd: string;
    campaigns: OwnerFinanceCampaignRow[];
  }): OwnerFinanceAlert[] {
    const alerts: OwnerFinanceAlert[] = [];
    const thresholds = OWNER_ALERT_THRESHOLDS;

    if (input.operatingProfitVnd < 0n) {
      alerts.push({
        code: 'NEGATIVE_OPERATING_PROFIT',
        severity: 'critical',
        valueVnd: toStr(input.operatingProfitVnd),
      });
    }

    const overBudget = input.campaigns.filter((campaign) => campaign.overBudget);
    if (overBudget.length > 0) {
      const overage = overBudget.reduce((sum, campaign) => {
        const budget = BigInt(campaign.budgetVnd);
        const spend = BigInt(campaign.spendVnd);
        return sum + (spend > budget ? spend - budget : 0n);
      }, 0n);
      alerts.push({
        code: 'MARKETING_OVER_BUDGET',
        severity: 'warning',
        count: overBudget.length,
        valueVnd: toStr(overage),
      });
    }

    if (input.refundOutstanding._count._all > 0) {
      const ageHours = ageHoursSince(input.refundOutstanding._min.createdAt, input.now);
      if (ageHours !== null && ageHours >= thresholds.refundBacklogHours) {
        alerts.push({
          code: 'REFUND_BACKLOG',
          severity: 'warning',
          count: input.refundOutstanding._count._all,
          valueVnd: toStr(input.refundOutstanding._sum.amountVnd ?? 0n),
          ageHours,
        });
      }
    }

    const pendingPayoutCount = input.payoutPendingOutstanding._count._all;
    const approvedPayoutCount = input.payoutApprovedOutstanding._count._all;
    if (pendingPayoutCount + approvedPayoutCount > 0) {
      const dates = [
        input.payoutPendingOutstanding._min.createdAt,
        input.payoutApprovedOutstanding._min.createdAt,
      ].filter((value): value is Date => value instanceof Date);
      const oldest = dates.length ? new Date(Math.min(...dates.map((date) => date.getTime()))) : null;
      const ageHours = ageHoursSince(oldest, input.now);
      if (ageHours !== null && ageHours >= thresholds.payoutBacklogHours) {
        alerts.push({
          code: 'PAYOUT_BACKLOG',
          severity: 'warning',
          count: pendingPayoutCount + approvedPayoutCount,
          valueVnd: toStr(
            (input.payoutPendingOutstanding._sum.amountVnd ?? 0n) +
              (input.payoutApprovedOutstanding._sum.amountVnd ?? 0n),
          ),
          ageHours,
        });
      }
    }

    if (input.refundRateBps >= thresholds.highRefundRateBps) {
      alerts.push({ code: 'HIGH_REFUND_RATE', severity: 'warning', valueBps: input.refundRateBps });
    }
    if (input.discountBurdenBps >= thresholds.highDiscountBurdenBps) {
      alerts.push({ code: 'HIGH_DISCOUNT_BURDEN', severity: 'warning', valueBps: input.discountBurdenBps });
    }
    if (input.cancelRateBps >= thresholds.highCancelRateBps) {
      alerts.push({ code: 'HIGH_CANCEL_RATE', severity: 'warning', valueBps: input.cancelRateBps });
    }
    if (BigInt(input.totalDealerGmvVnd) > 0n && input.topDealerShareBps >= thresholds.dealerConcentrationBps) {
      alerts.push({ code: 'DEALER_CONCENTRATION', severity: 'warning', valueBps: input.topDealerShareBps });
    }
    if (
      input.operatingProfitVnd >= 0n &&
      input.hasCommissionRevenue &&
      input.marketingRatioBps >= thresholds.marketingEfficiencyLowBps
    ) {
      alerts.push({ code: 'MARKETING_EFFICIENCY_LOW', severity: 'info', valueBps: input.marketingRatioBps });
    }

    const rank: Record<OwnerFinanceAlert['severity'], number> = { critical: 0, warning: 1, info: 2 };
    return alerts.sort((left, right) => rank[left.severity] - rank[right.severity] || left.code.localeCompare(right.code));
  }

  private modelRows(from: Date, to: Date): Promise<ModelAggregateRow[]> {
    return this.prisma.$queryRaw<ModelAggregateRow[]>`
      SELECT
        COALESCE(NULLIF(btrim(q."snapshot" -> 'configuration' ->> 'modelName'), ''), 'Không xác định') AS "modelName",
        COUNT(*)::int AS orders,
        SUM(o."amountVnd")::bigint AS "gmvVnd"
      FROM "Order" AS o
      INNER JOIN "Quote" AS q ON q."id" = o."quoteId"
      WHERE o."createdAt" >= ${from}
        AND o."createdAt" < ${to}
        AND o."status" <> 'CANCELLED'
      GROUP BY 1
      ORDER BY "gmvVnd" DESC, "modelName" ASC
    `;
  }

  private orderSeriesRows(from: Date, to: Date, granularity: OwnerGranularity): Promise<OrderSeriesRow[]> {
    const unit = granularity === 'DAILY' ? 'day' : 'month';
    const format = granularity === 'DAILY' ? 'YYYY-MM-DD' : 'YYYY-MM';
    return this.prisma.$queryRaw<OrderSeriesRow[]>`
      SELECT
        to_char(date_trunc(${unit}, "createdAt" AT TIME ZONE 'UTC'), ${format}) AS bucket,
        COUNT(*)::int AS orders,
        SUM("amountVnd")::bigint AS "gmvVnd",
        SUM("amountVnd" - "discountVnd")::bigint AS "netRevenueVnd",
        SUM("commissionVnd")::bigint AS "commissionVnd",
        SUM("discountVnd")::bigint AS "couponDiscountVnd"
      FROM "Order"
      WHERE "createdAt" >= ${from} AND "createdAt" < ${to} AND "status" <> 'CANCELLED'
      GROUP BY 1
      ORDER BY 1 ASC
    `;
  }

  private marketingSeriesRows(from: Date, to: Date, granularity: OwnerGranularity): Promise<MoneySeriesRow[]> {
    const unit = granularity === 'DAILY' ? 'day' : 'month';
    const format = granularity === 'DAILY' ? 'YYYY-MM-DD' : 'YYYY-MM';
    return this.prisma.$queryRaw<MoneySeriesRow[]>`
      SELECT
        to_char(date_trunc(${unit}, "createdAt" AT TIME ZONE 'UTC'), ${format}) AS bucket,
        SUM("valueVnd")::bigint AS "totalVnd"
      FROM "MarketingEvent"
      WHERE "createdAt" >= ${from} AND "createdAt" < ${to} AND "type" = 'SPEND'
      GROUP BY 1
      ORDER BY 1 ASC
    `;
  }

  private referralSeriesRows(from: Date, to: Date, granularity: OwnerGranularity): Promise<ReferralSeriesRow[]> {
    const unit = granularity === 'DAILY' ? 'day' : 'month';
    const format = granularity === 'DAILY' ? 'YYYY-MM-DD' : 'YYYY-MM';
    return this.prisma.$queryRaw<ReferralSeriesRow[]>`
      SELECT
        to_char(date_trunc(${unit}, "qualifiedAt" AT TIME ZONE 'UTC'), ${format}) AS bucket,
        (SUM("rewardVnd") * 2)::bigint AS "costVnd"
      FROM "Referral"
      WHERE "qualifiedAt" >= ${from} AND "qualifiedAt" < ${to} AND "status" IN ('QUALIFIED', 'REWARDED')
      GROUP BY 1
      ORDER BY 1 ASC
    `;
  }

  private paymentSeriesRows(from: Date, to: Date, granularity: OwnerGranularity): Promise<MoneySeriesRow[]> {
    const unit = granularity === 'DAILY' ? 'day' : 'month';
    const format = granularity === 'DAILY' ? 'YYYY-MM-DD' : 'YYYY-MM';
    return this.prisma.$queryRaw<MoneySeriesRow[]>`
      SELECT
        to_char(date_trunc(${unit}, "createdAt" AT TIME ZONE 'UTC'), ${format}) AS bucket,
        SUM("amountVnd")::bigint AS "totalVnd"
      FROM "Payment"
      WHERE "createdAt" >= ${from} AND "createdAt" < ${to} AND "status" = 'SUCCEEDED'
      GROUP BY 1
      ORDER BY 1 ASC
    `;
  }

  private refundSeriesRows(from: Date, to: Date, granularity: OwnerGranularity): Promise<MoneySeriesRow[]> {
    const unit = granularity === 'DAILY' ? 'day' : 'month';
    const format = granularity === 'DAILY' ? 'YYYY-MM-DD' : 'YYYY-MM';
    return this.prisma.$queryRaw<MoneySeriesRow[]>`
      SELECT
        to_char(date_trunc(${unit}, "createdAt" AT TIME ZONE 'UTC'), ${format}) AS bucket,
        SUM("amountVnd")::bigint AS "totalVnd"
      FROM "Refund"
      WHERE "createdAt" >= ${from} AND "createdAt" < ${to} AND "status" = 'PROCESSED'
      GROUP BY 1
      ORDER BY 1 ASC
    `;
  }

  private payoutSeriesRows(from: Date, to: Date, granularity: OwnerGranularity): Promise<MoneySeriesRow[]> {
    const unit = granularity === 'DAILY' ? 'day' : 'month';
    const format = granularity === 'DAILY' ? 'YYYY-MM-DD' : 'YYYY-MM';
    return this.prisma.$queryRaw<MoneySeriesRow[]>`
      SELECT
        to_char(date_trunc(${unit}, "createdAt" AT TIME ZONE 'UTC'), ${format}) AS bucket,
        SUM("amountVnd")::bigint AS "totalVnd"
      FROM "LedgerEntry"
      WHERE "createdAt" >= ${from} AND "createdAt" < ${to} AND "type" = 'PAYOUT' AND "direction" = 'DEBIT'
      GROUP BY 1
      ORDER BY 1 ASC
    `;
  }

  /** Same window rules as the stats/insights endpoints: default 30 days, at most 365. */
  private resolveWindow(query: OwnerFinanceQuery): { from: Date; to: Date } {
    const to = query.to ? new Date(query.to) : new Date();
    const from = query.from ? new Date(query.from) : new Date(to.getTime() - 30 * MS_PER_DAY);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
      throw new BadRequestException('from/to must be valid ISO dates');
    }
    if (from > to) throw new BadRequestException('from must be before to');
    if (to.getTime() - from.getTime() > MAX_WINDOW_DAYS * MS_PER_DAY) {
      throw new BadRequestException(`window must be at most ${MAX_WINDOW_DAYS} days`);
    }
    return { from, to };
  }

  private resolveGranularity(raw: string | undefined, from: Date, to: Date): OwnerGranularity {
    const granularity = raw ?? 'DAILY';
    if (granularity !== 'DAILY' && granularity !== 'MONTHLY') {
      throw new BadRequestException('granularity must be DAILY or MONTHLY');
    }
    if (granularity === 'DAILY' && to.getTime() - from.getTime() > MAX_DAILY_WINDOW_DAYS * MS_PER_DAY) {
      throw new BadRequestException(
        `DAILY granularity is limited to ${MAX_DAILY_WINDOW_DAYS} days; use MONTHLY for longer windows`,
      );
    }
    return granularity;
  }

  private seedBuckets(from: Date, to: Date, granularity: OwnerGranularity): Map<string, OwnerBucket> {
    const buckets = new Map<string, OwnerBucket>();
    if (granularity === 'DAILY') {
      for (
        let cursor = utcDayStart(from);
        cursor.getTime() < to.getTime();
        cursor = new Date(cursor.getTime() + MS_PER_DAY)
      ) {
        const key = dayKey(cursor);
        buckets.set(key, emptyOwnerBucket(key));
      }
      return buckets;
    }
    for (
      let cursor = utcMonthStart(from);
      cursor.getTime() < to.getTime();
      cursor = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1))
    ) {
      const key = monthKey(cursor);
      buckets.set(key, emptyOwnerBucket(key));
    }
    return buckets;
  }
}
