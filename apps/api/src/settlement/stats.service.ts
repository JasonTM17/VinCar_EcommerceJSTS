import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/** Every aggregation query is a bounded read, like analytics/settlement. */
const BOUNDED_READ = 10_000;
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

/** Non-cancelled order aggregates — the shared basis for totals, series and dealers. */
interface OrderAggregate {
  orders: number;
  gmvVnd: bigint;
  netRevenueVnd: bigint;
  couponDiscountVnd: bigint;
  commissionVnd: bigint;
}

interface DealerAggregate extends OrderAggregate {
  dealerName: string;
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
}

export interface SettlementStatsFunnel {
  pendingValueVnd: string;
  depositPaidValueVnd: string;
  deliveredValueVnd: string;
  cancelledValueVnd: string;
}

export interface SettlementStatsDealerRow {
  dealerId: string;
  dealerName: string;
  orders: number;
  gmvVnd: string;
  netRevenueVnd: string;
  commissionVnd: string;
  takeRateBps: number;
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

function emptyAggregate(): OrderAggregate {
  return { orders: 0, gmvVnd: 0n, netRevenueVnd: 0n, couponDiscountVnd: 0n, commissionVnd: 0n };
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

/** Cancels never count as revenue; net is what the buyer actually pays. */
function addOrder(aggregate: OrderAggregate, order: { amountVnd: bigint; discountVnd: bigint; commissionVnd: bigint }): void {
  aggregate.orders += 1;
  aggregate.gmvVnd += order.amountVnd;
  aggregate.netRevenueVnd += order.amountVnd - order.discountVnd;
  aggregate.couponDiscountVnd += order.discountVnd;
  aggregate.commissionVnd += order.commissionVnd;
}

@Injectable()
export class SettlementStatsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Commerce-economics stats over [from, to). All statuses are fetched with the
   * window because the funnel and cancel rate need cancelled orders too;
   * gmv-style metrics drop them in the reduce below.
   */
  async stats(query: StatsQuery): Promise<SettlementStats> {
    const { from, to } = this.resolveWindow(query);
    const granularity = this.resolveGranularity(query.granularity, from, to);
    // The equal-length comparison window immediately before `from`.
    const previousFrom = new Date(from.getTime() - (to.getTime() - from.getTime()));
    const keyOf = granularity === 'DAILY' ? dayKey : monthKey;

    const [orders, previousOrders, payments, refunds] = await Promise.all([
      this.prisma.order.findMany({
        where: { createdAt: { gte: from, lt: to } },
        select: {
          status: true,
          amountVnd: true,
          discountVnd: true,
          commissionVnd: true,
          createdAt: true,
          dealerId: true,
          dealer: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: 'asc' },
        take: BOUNDED_READ,
      }),
      this.prisma.order.findMany({
        where: { createdAt: { gte: previousFrom, lt: from }, status: { not: 'CANCELLED' } },
        select: { amountVnd: true, discountVnd: true, commissionVnd: true },
        orderBy: { createdAt: 'asc' },
        take: BOUNDED_READ,
      }),
      this.prisma.payment.findMany({
        where: { status: 'SUCCEEDED', createdAt: { gte: from, lt: to } },
        select: { amountVnd: true, createdAt: true },
        take: BOUNDED_READ,
      }),
      this.prisma.refund.findMany({
        where: { createdAt: { gte: from, lt: to } },
        select: { amountVnd: true, createdAt: true },
        take: BOUNDED_READ,
      }),
    ]);

    const totals = emptyAggregate();
    const dealers = new Map<string, DealerAggregate>();
    const funnelByStatus = new Map<string, bigint>();
    const buckets = this.seedBuckets(from, to, granularity);
    let totalOrderCount = 0;
    let cancelledCount = 0;

    for (const order of orders) {
      totalOrderCount += 1;
      funnelByStatus.set(order.status, (funnelByStatus.get(order.status) ?? 0n) + order.amountVnd);
      if (order.status === 'CANCELLED') {
        cancelledCount += 1;
        continue;
      }
      addOrder(totals, order);

      const dealerRow = dealers.get(order.dealerId) ?? { dealerName: order.dealer.name, ...emptyAggregate() };
      addOrder(dealerRow, order);
      dealers.set(order.dealerId, dealerRow);

      const bucket = buckets.get(keyOf(order.createdAt));
      if (bucket) {
        bucket.orders += 1;
        bucket.gmvVnd += order.amountVnd;
        bucket.netRevenueVnd += order.amountVnd - order.discountVnd;
        bucket.commissionVnd += order.commissionVnd;
        bucket.couponDiscountVnd += order.discountVnd;
      }
    }

    // Deposits and refunds are bucketed by their own createdAt, not the order's.
    for (const payment of payments) {
      const bucket = buckets.get(keyOf(payment.createdAt));
      if (bucket) bucket.depositsVnd += payment.amountVnd;
    }
    for (const refund of refunds) {
      const bucket = buckets.get(keyOf(refund.createdAt));
      if (bucket) bucket.refundsVnd += refund.amountVnd;
    }

    const previousTotals = emptyAggregate();
    for (const order of previousOrders) addOrder(previousTotals, order);

    const depositsCollectedVnd = payments.reduce((sum, payment) => sum + payment.amountVnd, 0n);
    const refundsVnd = refunds.reduce((sum, refund) => sum + refund.amountVnd, 0n);

    const topDealers = [...dealers.entries()]
      .sort(([, a], [, b]) => (b.gmvVnd > a.gmvVnd ? 1 : b.gmvVnd < a.gmvVnd ? -1 : 0))
      .slice(0, TOP_DEALERS);
    // Same CREDIT-DEBIT computation as SettlementService.dealerBalance, bounded
    // to the top-10 dealer list so the report can never fan out unboundedly.
    const balanceGroups = topDealers.length
      ? await this.prisma.ledgerEntry.groupBy({
          by: ['dealerId', 'direction'],
          _sum: { amountVnd: true },
          where: { dealerId: { in: topDealers.map(([dealerId]) => dealerId) } },
        })
      : [];

    return {
      from: from.toISOString(),
      to: to.toISOString(),
      granularity,
      totals: {
        orders: totals.orders,
        gmvVnd: toStr(totals.gmvVnd),
        netRevenueVnd: toStr(totals.netRevenueVnd),
        couponDiscountVnd: toStr(totals.couponDiscountVnd),
        commissionVnd: toStr(totals.commissionVnd),
        depositsCollectedVnd: toStr(depositsCollectedVnd),
        refundsVnd: toStr(refundsVnd),
        // BigInt division truncates toward zero; the sub-dong remainder is dropped.
        avgOrderValueVnd: toStr(totals.orders === 0 ? 0n : totals.gmvVnd / BigInt(totals.orders)),
        takeRateBps: toBps(totals.commissionVnd, totals.gmvVnd),
        discountBurdenBps: toBps(totals.couponDiscountVnd, totals.gmvVnd),
        refundRateBps: toBps(refundsVnd, depositsCollectedVnd),
        cancelRateBps: toBps(BigInt(cancelledCount), BigInt(totalOrderCount)),
      },
      previous: {
        orders: previousTotals.orders,
        gmvVnd: toStr(previousTotals.gmvVnd),
        netRevenueVnd: toStr(previousTotals.netRevenueVnd),
        commissionVnd: toStr(previousTotals.commissionVnd),
      },
      deltas: {
        ordersPct: toPct(BigInt(totals.orders), BigInt(previousTotals.orders)),
        gmvPct: toPct(totals.gmvVnd, previousTotals.gmvVnd),
        netRevenuePct: toPct(totals.netRevenueVnd, previousTotals.netRevenueVnd),
        commissionPct: toPct(totals.commissionVnd, previousTotals.commissionVnd),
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
      })),
      funnel: {
        pendingValueVnd: toStr(funnelByStatus.get('PENDING_DEPOSIT') ?? 0n),
        depositPaidValueVnd: toStr(funnelByStatus.get('DEPOSIT_PAID') ?? 0n),
        deliveredValueVnd: toStr(funnelByStatus.get('DELIVERED') ?? 0n),
        cancelledValueVnd: toStr(funnelByStatus.get('CANCELLED') ?? 0n),
      },
      dealers: topDealers.map(([dealerId, row]) => {
        const credit = balanceGroups.find((group) => group.dealerId === dealerId && group.direction === 'CREDIT')?._sum.amountVnd ?? 0n;
        const debit = balanceGroups.find((group) => group.dealerId === dealerId && group.direction === 'DEBIT')?._sum.amountVnd ?? 0n;
        return {
          dealerId,
          dealerName: row.dealerName,
          orders: row.orders,
          gmvVnd: toStr(row.gmvVnd),
          netRevenueVnd: toStr(row.netRevenueVnd),
          commissionVnd: toStr(row.commissionVnd),
          takeRateBps: toBps(row.commissionVnd, row.gmvVnd),
          balanceVnd: toStr(credit - debit),
        };
      }),
    };
  }

  /**
   * Monthly finance rows backing GET /admin/reports/finance.csv — the same
   * definitions as the MONTHLY series, one zero-filled row per calendar month.
   */
  async financeMonthly(query: WindowQuery): Promise<FinanceCsvRow[]> {
    const { from, to } = this.resolveWindow(query);

    const [orders, payments, refunds] = await Promise.all([
      this.prisma.order.findMany({
        where: { createdAt: { gte: from, lt: to } },
        select: { status: true, amountVnd: true, discountVnd: true, commissionVnd: true, createdAt: true },
        orderBy: { createdAt: 'asc' },
        take: BOUNDED_READ,
      }),
      this.prisma.payment.findMany({
        where: { status: 'SUCCEEDED', createdAt: { gte: from, lt: to } },
        select: { amountVnd: true, createdAt: true },
        take: BOUNDED_READ,
      }),
      this.prisma.refund.findMany({
        where: { createdAt: { gte: from, lt: to } },
        select: { amountVnd: true, createdAt: true },
        take: BOUNDED_READ,
      }),
    ]);

    const buckets = this.seedBuckets(from, to, 'MONTHLY');
    for (const order of orders) {
      if (order.status === 'CANCELLED') continue; // cancelled orders never count as revenue
      const bucket = buckets.get(monthKey(order.createdAt));
      if (!bucket) continue;
      bucket.orders += 1;
      bucket.gmvVnd += order.amountVnd;
      bucket.netRevenueVnd += order.amountVnd - order.discountVnd;
      bucket.commissionVnd += order.commissionVnd;
      bucket.couponDiscountVnd += order.discountVnd;
    }
    for (const payment of payments) {
      const bucket = buckets.get(monthKey(payment.createdAt));
      if (bucket) bucket.depositsVnd += payment.amountVnd;
    }
    for (const refund of refunds) {
      const bucket = buckets.get(monthKey(refund.createdAt));
      if (bucket) bucket.refundsVnd += refund.amountVnd;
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
    }));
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
