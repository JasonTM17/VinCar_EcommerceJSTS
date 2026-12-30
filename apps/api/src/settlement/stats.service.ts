import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

const MS_PER_DAY = 86_400_000;
/** Windows longer than this are rejected outright; DAILY is capped tighter still. */
const MAX_WINDOW_DAYS = 365;
const MAX_DAILY_WINDOW_DAYS = 92;
const TOP_DEALERS = 10;

export type Granularity = 'DAILY' | 'MONTHLY';

export interface WindowQuery {
  from?: string;
  to?: string;
}

export interface StatsQuery extends WindowQuery {
  granularity?: string;
}

/**
 * One row of the per-bucket order aggregation produced by the date_trunc
 * $queryRaw. `orders` is cast to int4 in SQL and the sums to bigint, because
 * COUNT is int8 and SUM(bigint) is numeric in Postgres — the casts make
 * Prisma deserialize them as number/BigInt.
 */
interface OrderBucketRow {
  bucket: string;
  orders: number;
  gmvVnd: bigint;
  netRevenueVnd: bigint;
  commissionVnd: bigint;
  couponDiscountVnd: bigint;
}

/** One row of the per-bucket payment/refund sum produced by the date_trunc $queryRaw. */
interface MoneyBucketRow {
  bucket: string;
  totalVnd: bigint;
}

interface SeriesBucket {
  bucket: string;
  orders: number;
  gmvVnd: bigint;
  netRevenueVnd: bigint;
  commissionVnd: bigint;
  couponDiscountVnd: bigint;
  depositsVnd: bigint;
  refundsVnd: bigint;
}

export interface SettlementStatsTotals {
  orders: number;
  gmvVnd: string;
  netRevenueVnd: string;
  couponDiscountVnd: string;
  commissionVnd: string;
  depositsCollectedVnd: string;
  refundsVnd: string;
  avgOrderValueVnd: string;
  takeRateBps: number;
  discountBurdenBps: number;
  refundRateBps: number;
  cancelRateBps: number;
}

export interface SettlementStatsPrevious {
  orders: number;
  gmvVnd: string;
  netRevenueVnd: string;
  commissionVnd: string;
}

export interface SettlementStatsDeltas {
  ordersPct: number | null;
  gmvPct: number | null;
  netRevenuePct: number | null;
  commissionPct: number | null;
}

export interface SettlementStatsSeriesPoint {
  bucket: string;
  orders: number;
  gmvVnd: string;
  netRevenueVnd: string;
  commissionVnd: string;
  depositsVnd: string;
  refundsVnd: string;
  couponDiscountVnd: string;
  /** true when the window covers only part of this calendar month. */
  partial: boolean;
}

export interface SettlementStatsFunnel {
  pendingValueVnd: string;
  /** Orders currently sitting at DEPOSIT_PAID only. */
  depositPaidValueVnd: string;
  /** Cumulative value of DEPOSIT_PAID + ALLOCATED + DELIVERED (paid stages). */
  paidCumulativeValueVnd: string;
  /** Cumulative value of ALLOCATED + DELIVERED (allocated stages). */
  allocatedValueVnd: string;
  deliveredValueVnd: string;
  cancelledValueVnd: string;
  /** All orders created in the same window, every status included (matches cancelRateBps). */
  totalCount: number;
  pendingCount: number;
  depositPaidCount: number;
  /** Cumulative count of DEPOSIT_PAID + ALLOCATED + DELIVERED orders. */
  paidCumulativeCount: number;
  /** Cumulative count of ALLOCATED + DELIVERED orders. */
  allocatedCount: number;
  deliveredCount: number;
  cancelledCount: number;
}

export interface SettlementStatsDealerRow {
  dealerId: string;
  dealerName: string;
  orders: number;
  gmvVnd: string;
  netRevenueVnd: string;
  commissionVnd: string;
  takeRateBps: number;
  /** Whole-ledger balance (credit - debit): NOT window-scoped like the columns above. */
  balanceVnd: string;
}

export interface SettlementStats {
  from: string;
  to: string;
  granularity: Granularity;
  totals: SettlementStatsTotals;
  previous: SettlementStatsPrevious;
  deltas: SettlementStatsDeltas;
  series: SettlementStatsSeriesPoint[];
  funnel: SettlementStatsFunnel;
  dealers: SettlementStatsDealerRow[];
}

export interface FinanceCsvRow {
  month: string;
  orders: number;
  gmvVnd: string;
  netRevenueVnd: string;
  couponDiscountVnd: string;
  commissionVnd: string;
  depositsCollectedVnd: string;
  refundsVnd: string;
  /** true when the requested window covers only part of this month (month-over-month comparisons must exclude it). */
  partial: boolean;
}

/** Money leaves the API only as a decimal string; a JSON number would lose precision. */
function toStr(value: bigint): string {
  return value.toString();
}

/** part/whole as integer basis points, 0 when the base is 0 so ratios never divide by zero. */
function toBps(part: bigint, whole: bigint): number {
  if (whole === 0n) return 0;
  return Number((part * 10_000n) / whole);
}

/**
 * (current - previous) / previous * 100 at two decimals. The scale-by-10_000
 * BigInt division keeps the math exact (zero float drift); null when the
 * previous value is 0 because there is no meaningful growth from nothing.
 */
function toPct(current: bigint, previous: bigint): number | null {
  if (previous === 0n) return null;
  return Number(((current - previous) * 10_000n) / previous) / 100;
}

/** UTC-aligned bucket keys, like every other date in the API. */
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

function emptyBucket(bucket: string): SeriesBucket {
  return {
    bucket,
    orders: 0,
    gmvVnd: 0n,
    netRevenueVnd: 0n,
    commissionVnd: 0n,
    couponDiscountVnd: 0n,
    depositsVnd: 0n,
    refundsVnd: 0n,
  };
}

@Injectable()
export class SettlementStatsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Commerce-economics stats over [from, to). Every money figure is aggregated
   * server-side (SUM/GROUP BY in Postgres), so the report is exact no matter
   * how many rows the window contains — a row-capped read would silently
   * truncate the totals. Cancelled orders never count as revenue; the funnel
   * and the cancel rate group over every status, cancelled included.
   */
  async stats(query: StatsQuery): Promise<SettlementStats> {
    const { from, to } = this.resolveWindow(query);
    const granularity = this.resolveGranularity(query.granularity, from, to);
    // The equal-length comparison window immediately before `from`.
    const previousFrom = new Date(from.getTime() - (to.getTime() - from.getTime()));

    const windowWhere: Prisma.OrderWhereInput = { createdAt: { gte: from, lt: to } };
    const revenueWhere: Prisma.OrderWhereInput = { ...windowWhere, status: { not: 'CANCELLED' } };

    const [
      totalsRow,
      previousRow,
      statusGroups,
      dealerGroups,
      paymentTotals,
      refundTotals,
      orderSeries,
      paymentSeries,
      refundSeries,
    ] = await Promise.all([
      this.prisma.order.aggregate({
        where: revenueWhere,
        _sum: { amountVnd: true, discountVnd: true, commissionVnd: true },
        _count: { _all: true },
      }),
      this.prisma.order.aggregate({
        where: { createdAt: { gte: previousFrom, lt: from }, status: { not: 'CANCELLED' } },
        _sum: { amountVnd: true, discountVnd: true, commissionVnd: true },
        _count: { _all: true },
      }),
      // The funnel values and the cancel-rate counts need every status.
      this.prisma.order.groupBy({
        by: ['status'],
        where: windowWhere,
        _sum: { amountVnd: true },
        _count: { _all: true },
      }),
      // GMV-descending top 10 straight from the GROUP BY — the ordering and
      // the cap are enforced by the query, not by an in-memory sort of a
      // truncated row slice.
      this.prisma.order.groupBy({
        by: ['dealerId'],
        where: revenueWhere,
        _sum: { amountVnd: true, discountVnd: true, commissionVnd: true },
        _count: { _all: true },
        orderBy: { _sum: { amountVnd: 'desc' } },
        take: TOP_DEALERS,
      }),
      this.prisma.payment.aggregate({
        where: { status: 'SUCCEEDED', createdAt: { gte: from, lt: to } },
        _sum: { amountVnd: true },
      }),
      // Only PROCESSED refunds are money actually returned: REQUESTED is
      // still in the staff queue and REJECTED never left the platform.
      this.prisma.refund.aggregate({
        where: { status: 'PROCESSED', createdAt: { gte: from, lt: to } },
        _sum: { amountVnd: true },
      }),
      this.orderSeriesRows(from, to, granularity),
      this.paymentSeriesRows(from, to, granularity),
      this.refundSeriesRows(from, to, granularity),
    ]);

    const gmvVnd = totalsRow._sum.amountVnd ?? 0n;
    const couponDiscountVnd = totalsRow._sum.discountVnd ?? 0n;
    const commissionVnd = totalsRow._sum.commissionVnd ?? 0n;
    // sum(amount - discount) is exactly sum(amount) - sum(discount) in integer
    // math, so the net revenue needs no row-level scan either.
    const netRevenueVnd = gmvVnd - couponDiscountVnd;
    const totalOrders = totalsRow._count._all;
    const depositsCollectedVnd = paymentTotals._sum.amountVnd ?? 0n;
    const refundsVnd = refundTotals._sum.amountVnd ?? 0n;

    const funnelByStatus = new Map<string, bigint>();
    const funnelCountByStatus = new Map<string, number>();
    let totalOrderCount = 0;
    let cancelledCount = 0;
    for (const group of statusGroups) {
      funnelByStatus.set(group.status, group._sum.amountVnd ?? 0n);
      funnelCountByStatus.set(group.status, group._count._all);
      totalOrderCount += group._count._all;
      if (group.status === 'CANCELLED') cancelledCount = group._count._all;
    }
    // Funnel card counts come from the same window GROUP BY as the funnel
    // money values, so changing the period moves counts and value together.
    const pendingCount = funnelCountByStatus.get('PENDING_DEPOSIT') ?? 0;
    const depositPaidCount = funnelCountByStatus.get('DEPOSIT_PAID') ?? 0;
    const allocatedStageCount =
      (funnelCountByStatus.get('ALLOCATED') ?? 0) + (funnelCountByStatus.get('DELIVERED') ?? 0);
    const deliveredCount = funnelCountByStatus.get('DELIVERED') ?? 0;
    const paidCumulativeCount = depositPaidCount + allocatedStageCount;

    const buckets = this.seedBuckets(from, to, granularity);
    for (const row of orderSeries) {
      const bucket = buckets.get(row.bucket);
      if (!bucket) continue;
      bucket.orders += row.orders;
      bucket.gmvVnd += row.gmvVnd;
      bucket.netRevenueVnd += row.netRevenueVnd;
      bucket.commissionVnd += row.commissionVnd;
      bucket.couponDiscountVnd += row.couponDiscountVnd;
    }
    // Deposits and refunds are bucketed by their own createdAt, not the order's.
    for (const row of paymentSeries) {
      const bucket = buckets.get(row.bucket);
      if (bucket) bucket.depositsVnd += row.totalVnd;
    }
    for (const row of refundSeries) {
      const bucket = buckets.get(row.bucket);
      if (bucket) bucket.refundsVnd += row.totalVnd;
    }

    const previousGmvVnd = previousRow._sum.amountVnd ?? 0n;
    const previousNetRevenueVnd = previousGmvVnd - (previousRow._sum.discountVnd ?? 0n);
    const previousCommissionVnd = previousRow._sum.commissionVnd ?? 0n;
    const previousOrders = previousRow._count._all;

    // Dealer names join through one bounded findMany over the top-10 ids.
    const dealerIds = dealerGroups.map((group) => group.dealerId);
    const dealers = dealerIds.length
      ? await this.prisma.dealer.findMany({ where: { id: { in: dealerIds } }, select: { id: true, name: true } })
      : [];
    const dealerNames = new Map(dealers.map((dealer) => [dealer.id, dealer.name]));
    // Same CREDIT-DEBIT computation as SettlementService.dealerBalance, bounded
    // to the top-10 dealer list so the report can never fan out unboundedly.
    const balanceGroups = dealerIds.length
      ? await this.prisma.ledgerEntry.groupBy({
          by: ['dealerId', 'direction'],
          _sum: { amountVnd: true },
          where: { dealerId: { in: dealerIds } },
        })
      : [];

    return {
      from: from.toISOString(),
      to: to.toISOString(),
      granularity,
      totals: {
        orders: totalOrders,
        gmvVnd: toStr(gmvVnd),
        netRevenueVnd: toStr(netRevenueVnd),
        couponDiscountVnd: toStr(couponDiscountVnd),
        commissionVnd: toStr(commissionVnd),
        depositsCollectedVnd: toStr(depositsCollectedVnd),
        refundsVnd: toStr(refundsVnd),
        // BigInt division truncates toward zero; the sub-dong remainder is dropped.
        avgOrderValueVnd: toStr(totalOrders === 0 ? 0n : gmvVnd / BigInt(totalOrders)),
        takeRateBps: toBps(commissionVnd, gmvVnd),
        discountBurdenBps: toBps(couponDiscountVnd, gmvVnd),
        refundRateBps: toBps(refundsVnd, depositsCollectedVnd),
        cancelRateBps: toBps(BigInt(cancelledCount), BigInt(totalOrderCount)),
      },
      previous: {
        orders: previousOrders,
        gmvVnd: toStr(previousGmvVnd),
        netRevenueVnd: toStr(previousNetRevenueVnd),
        commissionVnd: toStr(previousCommissionVnd),
      },
      deltas: {
        ordersPct: toPct(BigInt(totalOrders), BigInt(previousOrders)),
        gmvPct: toPct(gmvVnd, previousGmvVnd),
        netRevenuePct: toPct(netRevenueVnd, previousNetRevenueVnd),
        commissionPct: toPct(commissionVnd, previousCommissionVnd),
      },
      series: [...buckets.values()].map((bucket) => ({
        bucket: bucket.bucket,
        orders: bucket.orders,
        gmvVnd: toStr(bucket.gmvVnd),
        netRevenueVnd: toStr(bucket.netRevenueVnd),
        commissionVnd: toStr(bucket.commissionVnd),
        depositsVnd: toStr(bucket.depositsVnd),
        refundsVnd: toStr(bucket.refundsVnd),
        couponDiscountVnd: toStr(bucket.couponDiscountVnd),
        partial: granularity === 'MONTHLY' ? isPartialMonthWindow(bucket.bucket, from, to) : false,
      })),
      funnel: {
        pendingValueVnd: toStr(funnelByStatus.get('PENDING_DEPOSIT') ?? 0n),
        depositPaidValueVnd: toStr(funnelByStatus.get('DEPOSIT_PAID') ?? 0n),
        paidCumulativeValueVnd: toStr(
          (funnelByStatus.get('DEPOSIT_PAID') ?? 0n) +
            (funnelByStatus.get('ALLOCATED') ?? 0n) +
            (funnelByStatus.get('DELIVERED') ?? 0n),
        ),
        allocatedValueVnd: toStr(
          (funnelByStatus.get('ALLOCATED') ?? 0n) + (funnelByStatus.get('DELIVERED') ?? 0n),
        ),
        deliveredValueVnd: toStr(funnelByStatus.get('DELIVERED') ?? 0n),
        cancelledValueVnd: toStr(funnelByStatus.get('CANCELLED') ?? 0n),
        totalCount: totalOrderCount,
        pendingCount,
        depositPaidCount,
        paidCumulativeCount,
        allocatedCount: allocatedStageCount,
        deliveredCount,
        cancelledCount,
      },
      dealers: dealerGroups.map((group) => {
        const dealerGmvVnd = group._sum.amountVnd ?? 0n;
        const dealerDiscountVnd = group._sum.discountVnd ?? 0n;
        const dealerCommissionVnd = group._sum.commissionVnd ?? 0n;
        const credit = balanceGroups.find((balance) => balance.dealerId === group.dealerId && balance.direction === 'CREDIT')?._sum.amountVnd ?? 0n;
        const debit = balanceGroups.find((balance) => balance.dealerId === group.dealerId && balance.direction === 'DEBIT')?._sum.amountVnd ?? 0n;
        return {
          dealerId: group.dealerId,
          dealerName: dealerNames.get(group.dealerId) ?? '',
          orders: group._count._all,
          gmvVnd: toStr(dealerGmvVnd),
          netRevenueVnd: toStr(dealerGmvVnd - dealerDiscountVnd),
          commissionVnd: toStr(dealerCommissionVnd),
          takeRateBps: toBps(dealerCommissionVnd, dealerGmvVnd),
          balanceVnd: toStr(credit - debit),
        };
      }),
    };
  }

  /**
   * Monthly finance rows backing GET /admin/reports/finance.csv — the same
   * definitions as the MONTHLY series, one zero-filled row per calendar month.
   * The bucketing runs in Postgres, so the CSV is complete no matter how many
   * rows the window contains.
   */
  async financeMonthly(query: WindowQuery): Promise<FinanceCsvRow[]> {
    const { from, to } = this.resolveWindow(query);

    const [orderSeries, paymentSeries, refundSeries] = await Promise.all([
      this.orderSeriesRows(from, to, 'MONTHLY'),
      this.paymentSeriesRows(from, to, 'MONTHLY'),
      this.refundSeriesRows(from, to, 'MONTHLY'),
    ]);

    const buckets = this.seedBuckets(from, to, 'MONTHLY');
    for (const row of orderSeries) {
      const bucket = buckets.get(row.bucket);
      if (!bucket) continue;
      bucket.orders += row.orders;
      bucket.gmvVnd += row.gmvVnd;
      bucket.netRevenueVnd += row.netRevenueVnd;
      bucket.commissionVnd += row.commissionVnd;
      bucket.couponDiscountVnd += row.couponDiscountVnd;
    }
    // Deposits and refunds are bucketed by their own createdAt, not the order's.
    for (const row of paymentSeries) {
      const bucket = buckets.get(row.bucket);
      if (bucket) bucket.depositsVnd += row.totalVnd;
    }
    for (const row of refundSeries) {
      const bucket = buckets.get(row.bucket);
      if (bucket) bucket.refundsVnd += row.totalVnd;
    }

    return [...buckets.values()].map((bucket) => ({
      month: bucket.bucket,
      orders: bucket.orders,
      gmvVnd: toStr(bucket.gmvVnd),
      netRevenueVnd: toStr(bucket.netRevenueVnd),
      couponDiscountVnd: toStr(bucket.couponDiscountVnd),
      commissionVnd: toStr(bucket.commissionVnd),
      depositsCollectedVnd: toStr(bucket.depositsVnd),
      refundsVnd: toStr(bucket.refundsVnd),
      partial: isPartialMonthWindow(bucket.bucket, from, to),
    }));
  }

  /**
   * Per-bucket non-cancelled order aggregation for the series. Prisma stores
   * DateTime columns as TIMESTAMP(3) (UTC wall clock without time zone), so
   * date_trunc runs directly on the column — adding AT TIME ZONE 'UTC' would
   * cast to timestamptz and shift buckets into the DB session timezone.
   * The unit and format are server-side constants bound as parameters.
   */
  private orderSeriesRows(from: Date, to: Date, granularity: Granularity): Promise<OrderBucketRow[]> {
    const unit = granularity === 'DAILY' ? 'day' : 'month';
    const format = granularity === 'DAILY' ? 'YYYY-MM-DD' : 'YYYY-MM';
    return this.prisma.$queryRaw<OrderBucketRow[]>`
      SELECT
        to_char(date_trunc(${unit}, "createdAt"), ${format}) AS bucket,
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

  /** Per-bucket succeeded-payment sums, bucketed by the payment's own createdAt. */
  private paymentSeriesRows(from: Date, to: Date, granularity: Granularity): Promise<MoneyBucketRow[]> {
    const unit = granularity === 'DAILY' ? 'day' : 'month';
    const format = granularity === 'DAILY' ? 'YYYY-MM-DD' : 'YYYY-MM';
    return this.prisma.$queryRaw<MoneyBucketRow[]>`
      SELECT
        to_char(date_trunc(${unit}, "createdAt"), ${format}) AS bucket,
        SUM("amountVnd")::bigint AS "totalVnd"
      FROM "Payment"
      WHERE "createdAt" >= ${from} AND "createdAt" < ${to} AND "status" = 'SUCCEEDED'
      GROUP BY 1
      ORDER BY 1 ASC
    `;
  }

  /** Per-bucket refund sums, bucketed by the refund's own createdAt. */
  private refundSeriesRows(from: Date, to: Date, granularity: Granularity): Promise<MoneyBucketRow[]> {
    const unit = granularity === 'DAILY' ? 'day' : 'month';
    const format = granularity === 'DAILY' ? 'YYYY-MM-DD' : 'YYYY-MM';
    return this.prisma.$queryRaw<MoneyBucketRow[]>`
      SELECT
        to_char(date_trunc(${unit}, "createdAt"), ${format}) AS bucket,
        SUM("amountVnd")::bigint AS "totalVnd"
      FROM "Refund"
      WHERE "createdAt" >= ${from} AND "createdAt" < ${to} AND "status" = 'PROCESSED'
      GROUP BY 1
      ORDER BY 1 ASC
    `;
  }

  /** Window rules shared by the stats and CSV endpoints: default last 30 days, at most 365. */
  private resolveWindow(query: WindowQuery): { from: Date; to: Date } {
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

  private resolveGranularity(raw: string | undefined, from: Date, to: Date): Granularity {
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

  /** Zero-filled buckets in ascending order so gaps surface as explicit zeros. */
  private seedBuckets(from: Date, to: Date, granularity: Granularity): Map<string, SeriesBucket> {
    const buckets = new Map<string, SeriesBucket>();
    if (granularity === 'DAILY') {
      for (
        let cursor = utcDayStart(from);
        cursor.getTime() < to.getTime();
        cursor = new Date(cursor.getTime() + MS_PER_DAY)
      ) {
        const key = dayKey(cursor);
        buckets.set(key, emptyBucket(key));
      }
      return buckets;
    }
    for (
      let cursor = utcMonthStart(from);
      cursor.getTime() < to.getTime();
      cursor = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1))
    ) {
      const key = monthKey(cursor);
      buckets.set(key, emptyBucket(key));
    }
    return buckets;
  }
}

/**
 * A 'YYYY-MM' bucket is partial when the requested window starts after the
 * month's first instant or ends before its next month. Partial months are still
 * reported (operators need current-month numbers) but flagged so a month-over-
 * month comparison never treats a half month as a full one.
 */
function isPartialMonthWindow(bucket: string, from: Date, to: Date): boolean {
  const monthStart = Date.parse(`${bucket}-01T00:00:00.000Z`);
  if (Number.isNaN(monthStart)) return false;
  const start = new Date(monthStart);
  const nextMonthStart = Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1);
  return from.getTime() > monthStart || to.getTime() < nextMonthStart;
}
