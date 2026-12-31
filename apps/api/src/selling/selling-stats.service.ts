import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SellingService } from './selling.service';
import type { AuthUser } from './selling.service';

const DEFAULT_MONTHS = 6;
const MAX_MONTHS = 24;
const TOP_MODELS = 5;

/**
 * One row of the combined order+payout month aggregation. `orders` is cast to
 * int4 in SQL and the sums to bigint, because COUNT is int8 and SUM(bigint) is
 * numeric in Postgres — the casts make Prisma deserialize them as number/BigInt.
 */
interface SellerMonthAggregateRow {
  month: string;
  orders: number;
  gmvVnd: bigint;
  netRevenueVnd: bigint;
  commissionVnd: bigint;
  discountVnd: bigint;
  payoutsVnd: bigint;
}

/** One GMV-descending top-model row, already grouped and capped in Postgres. */
interface SellerTopModelAggregateRow {
  modelId: string;
  modelName: string;
  orders: number;
  gmvVnd: bigint;
}

interface MonthBucket {
  month: string;
  orders: number;
  gmvVnd: bigint;
  netRevenueVnd: bigint;
  commissionVnd: bigint;
  discountVnd: bigint;
  payoutsVnd: bigint;
}

export interface SellerStatsTotals {
  orders: number;
  gmvVnd: string;
  netRevenueVnd: string;
  commissionVnd: string;
  discountAbsorbedVnd: string;
  avgOrderValueVnd: string;
  payoutPaidVnd: string;
  balanceVnd: string;
}

export interface SellerStatsSeriesPoint {
  month: string;
  orders: number;
  gmvVnd: string;
  netRevenueVnd: string;
  commissionVnd: string;
  discountVnd: string;
  payoutsVnd: string;
}

export interface SellerTopModel {
  modelId: string;
  modelName: string;
  orders: number;
  gmvVnd: string;
}

export interface SellerStatsOrderStatusRow {
  status: string;
  orders: number;
  gmvVnd: string;
}

export interface SellerStatsModelShare extends SellerTopModel {
  sharePct: number | null;
  avgOrderValueVnd: string;
}

export interface SellerStatsComparisons {
  period: 'MTD';
  netRevenueMoMPct: number | null;
  gmvMoMPct: number | null;
  ordersMoMPct: number | null;
  commissionMoMPct: number | null;
  avgOrderValueMoMPct: number | null;
}

export interface SellerStatsRatios {
  commissionPct: number | null;
  discountBurdenPct: number | null;
  netMarginPct: number | null;
  payoutCoveragePct: number | null;
  completionRatePct: number | null;
  cancelRatePct: number | null;
}

export interface SellerStatsPayouts {
  paidInWindowVnd: string;
  pendingVnd: string;
  approvedVnd: string;
  outstandingVnd: string;
  pendingCount: number;
  approvedCount: number;
}

export interface SellerStatsModelMix {
  totalGmvVnd: string;
  topGmvVnd: string;
  restGmvVnd: string;
  restOrders: number;
  restSharePct: number | null;
  models: SellerStatsModelShare[];
}

export interface SellerStats {
  dealerId: string;
  months: number;
  totals: SellerStatsTotals;
  growth: { netRevenueMoMPct: number | null };
  series: SellerStatsSeriesPoint[];
  topModels: SellerTopModel[];
  /** Additive analytics fields — existing fields above stay byte-compatible. */
  comparisons: SellerStatsComparisons;
  ordersByStatus: SellerStatsOrderStatusRow[];
  orderCounts: {
    all: number;
    nonCancelled: number;
    cancelled: number;
    delivered: number;
    depositPaid: number;
    pendingDeposit: number;
  };
  ratios: SellerStatsRatios;
  payouts: SellerStatsPayouts;
  modelMix: SellerStatsModelMix;
  avgOrderValueSeries: Array<{ month: string; avgOrderValueVnd: string }>;
}

/** Money leaves the API only as a decimal string; a JSON number would lose precision. */
function toStr(value: bigint): string {
  return value.toString();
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

/** part / base * 100 at two decimals using exact BigInt math; null on a zero base. */
function toSharePct(part: bigint, base: bigint): number | null {
  if (base === 0n) return null;
  return Number((part * 10_000n) / base) / 100;
}

/** 'YYYY-MM' bucket key for a timestamp, in UTC like every other date in the API. */
function monthKey(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

function monthStart(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
}

function emptyBucket(month: string): MonthBucket {
  return { month, orders: 0, gmvVnd: 0n, netRevenueVnd: 0n, commissionVnd: 0n, discountVnd: 0n, payoutsVnd: 0n };
}

@Injectable()
export class SellingStatsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly selling: SellingService,
  ) {}

  /**
   * Dealer-scoped stats over the last N calendar months (current month
   * included). One extra month back is aggregated so MoM growth still has a
   * baseline when months === 1; it never reaches totals/series/topModels.
   */
  async stats(user: AuthUser, dealerIdQuery?: string, months?: number): Promise<SellerStats> {
    const dealerId = await this.selling.requireSeller(user, dealerIdQuery);
    const window = months ?? DEFAULT_MONTHS;
    if (!Number.isInteger(window) || window < 1 || window > MAX_MONTHS) {
      throw new BadRequestException(`months must be an integer between 1 and ${MAX_MONTHS}`);
    }

    const now = new Date();
    const currentMonthStart = monthStart(now);
    const windowStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (window - 1), 1));
    const previousMonthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
    const fetchStart = windowStart < previousMonthStart ? windowStart : previousMonthStart;
    const nextMonthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
    // MoM growth compares like-for-like periods: the current month TO DATE vs
    // the same elapsed span of the previous month (capped at that month's real
    // length), never a half-finished month against a full one.
    const elapsedMs = now.getTime() - currentMonthStart.getTime();
    const daysInPreviousMonth = new Date(Date.UTC(previousMonthStart.getUTCFullYear(), previousMonthStart.getUTCMonth() + 1, 0)).getUTCDate();
    const previousMtdEnd = new Date(previousMonthStart.getTime() + Math.min(elapsedMs, daysInPreviousMonth * 24 * 60 * 60 * 1000));

    const [
      orderTotals,
      payoutTotals,
      monthRows,
      topModelRows,
      ledgerGroups,
      currentMtdTotals,
      previousMtdTotals,
      orderStatusGroups,
      payoutStatusGroups,
    ] = await Promise.all([
      // Totals are SUM/COUNT-ed in Postgres over every non-cancelled order in
      // the window; a row-capped read would silently truncate them past the cap.
      this.prisma.order.aggregate({
        where: { dealerId, status: { not: 'CANCELLED' }, createdAt: { gte: windowStart } },
        _count: { _all: true },
        _sum: { amountVnd: true, discountVnd: true, commissionVnd: true },
      }),
      // Paid payouts are summed in Postgres over the same calendar window that
      // the series can represent (through the end of the current month).
      this.prisma.payout.aggregate({
        where: { dealerId, status: 'PAID', createdAt: { gte: windowStart, lt: nextMonthStart } },
        _sum: { amountVnd: true },
      }),
      // Orders and payouts feed one logical month series. Their date_trunc-ed
      // buckets are aggregated separately in Postgres and FULL JOIN-ed by month,
      // so neither money table is ever page-read into memory.
      this.prisma.$queryRaw<SellerMonthAggregateRow[]>`
        WITH order_months AS (
          SELECT
            date_trunc('month', "createdAt") AS month_start,
            COUNT(*)::int AS orders,
            SUM("amountVnd")::bigint AS "gmvVnd",
            SUM("amountVnd" - "discountVnd")::bigint AS "netRevenueVnd",
            SUM("commissionVnd")::bigint AS "commissionVnd",
            SUM("discountVnd")::bigint AS "discountVnd"
          FROM "Order"
          WHERE "dealerId" = ${dealerId}
            AND "status" <> 'CANCELLED'
            AND "createdAt" >= ${fetchStart}
            AND "createdAt" < ${nextMonthStart}
          GROUP BY 1
        ),
        payout_months AS (
          SELECT
            date_trunc('month', "createdAt") AS month_start,
            SUM("amountVnd")::bigint AS "payoutsVnd"
          FROM "Payout"
          WHERE "dealerId" = ${dealerId}
            AND "status" = 'PAID'
            AND "createdAt" >= ${windowStart}
            AND "createdAt" < ${nextMonthStart}
          GROUP BY 1
        )
        SELECT
          to_char(COALESCE(order_months.month_start, payout_months.month_start), 'YYYY-MM') AS month,
          COALESCE(order_months.orders, 0)::int AS orders,
          COALESCE(order_months."gmvVnd", 0)::bigint AS "gmvVnd",
          COALESCE(order_months."netRevenueVnd", 0)::bigint AS "netRevenueVnd",
          COALESCE(order_months."commissionVnd", 0)::bigint AS "commissionVnd",
          COALESCE(order_months."discountVnd", 0)::bigint AS "discountVnd",
          COALESCE(payout_months."payoutsVnd", 0)::bigint AS "payoutsVnd"
        FROM order_months
        FULL JOIN payout_months ON payout_months.month_start = order_months.month_start
        ORDER BY 1 ASC
      `,
      // The trim id lives inside the quote's JSON configuration, so Prisma's
      // groupBy cannot express this top-N. Postgres extracts it, joins the trim
      // to its model, groups by model and enforces the GMV-descending cap in
      // one query; trimless and deleted-trim orders collapse into 'Khác' exactly
      // as before.
      this.prisma.$queryRaw<SellerTopModelAggregateRow[]>`
        SELECT
          COALESCE(vm."id", 'other') AS "modelId",
          COALESCE(vm."name", 'Khác') AS "modelName",
          COUNT(*)::int AS orders,
          SUM(o."amountVnd")::bigint AS "gmvVnd"
        FROM "Order" AS o
        INNER JOIN "Quote" AS q ON q."id" = o."quoteId"
        LEFT JOIN "VehicleTrim" AS vt ON vt."id" = (q."config" ->> 'trimId')
        LEFT JOIN "VehicleModel" AS vm ON vm."id" = vt."modelId"
        WHERE o."dealerId" = ${dealerId}
          AND o."status" <> 'CANCELLED'
          AND o."createdAt" >= ${windowStart}
        GROUP BY 1, 2
        ORDER BY "gmvVnd" DESC, "modelId" ASC
        LIMIT ${TOP_MODELS}
      `,
      this.prisma.ledgerEntry.groupBy({ by: ['direction'], where: { dealerId }, _sum: { amountVnd: true } }),
      // Month-to-date totals of the current month (up to now)...
      this.prisma.order.aggregate({
        where: { dealerId, status: { not: 'CANCELLED' }, createdAt: { gte: currentMonthStart, lt: now } },
        _count: { _all: true },
        _sum: { amountVnd: true, discountVnd: true, commissionVnd: true },
      }),
      // ...and of the same elapsed span of the previous month.
      this.prisma.order.aggregate({
        where: { dealerId, status: { not: 'CANCELLED' }, createdAt: { gte: previousMonthStart, lt: previousMtdEnd } },
        _count: { _all: true },
        _sum: { amountVnd: true, discountVnd: true, commissionVnd: true },
      }),
      // Small-cardinality status funnel over every order created in the window
      // (cancelled included, so the breakdown is honest about dead orders).
      this.prisma.order.groupBy({
        by: ['status'],
        where: { dealerId, createdAt: { gte: windowStart } },
        _count: { _all: true },
        _sum: { amountVnd: true },
      }),
      // All-time payout backlog vs paid, grouped by the four payout statuses.
      this.prisma.payout.groupBy({
        by: ['status'],
        where: { dealerId },
        _count: { _all: true },
        _sum: { amountVnd: true },
      }),
    ]);

    // Every month from the growth baseline to the current one is pre-seeded so
    // gaps surface as explicit zeros instead of missing points.
    const buckets = new Map<string, MonthBucket>();
    for (
      let cursor = monthStart(fetchStart);
      cursor.getTime() <= currentMonthStart.getTime();
      cursor = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1))
    ) {
      const key = monthKey(cursor);
      buckets.set(key, emptyBucket(key));
    }
    const windowKey = monthKey(windowStart);

    const gmvVnd = orderTotals._sum.amountVnd ?? 0n;
    const discountVnd = orderTotals._sum.discountVnd ?? 0n;
    const totals = {
      orders: orderTotals._count._all,
      gmvVnd,
      netRevenueVnd: gmvVnd - discountVnd,
      commissionVnd: orderTotals._sum.commissionVnd ?? 0n,
      discountVnd,
    };

    // Each row is already a complete month aggregate. The pre-seeded buckets
    // keep gaps as explicit zeros and drop nothing inside the fetched window.
    for (const row of monthRows) {
      const bucket = buckets.get(row.month);
      if (!bucket) continue; // outside the window; unreachable given the where clause
      bucket.orders = row.orders;
      bucket.gmvVnd = row.gmvVnd;
      bucket.netRevenueVnd = row.netRevenueVnd;
      bucket.commissionVnd = row.commissionVnd;
      bucket.discountVnd = row.discountVnd;
      bucket.payoutsVnd = row.payoutsVnd;
    }

    // Payouts are bucketed by their own createdAt in the series; the total is
    // the independent server-side aggregate over window months only, so the
    // growth-baseline month can never leak in when months === 1.
    const payoutPaidVnd = payoutTotals._sum.amountVnd ?? 0n;

    const topModels = topModelRows.map((row) => ({
      modelId: row.modelId,
      modelName: row.modelName,
      orders: row.orders,
      gmvVnd: toStr(row.gmvVnd),
    }));

    // The ledger is double-sided: what the platform owes is CREDIT minus DEBIT.
    const ledgerSum = (direction: string) =>
      ledgerGroups.filter((row) => row.direction === direction).reduce((sum, row) => sum + (row._sum.amountVnd ?? 0n), 0n);

    const currentMtdGmv = currentMtdTotals._sum.amountVnd ?? 0n;
    const currentMtdDiscount = currentMtdTotals._sum.discountVnd ?? 0n;
    const currentMtdNet = currentMtdGmv - currentMtdDiscount;
    const currentMtdCommission = currentMtdTotals._sum.commissionVnd ?? 0n;
    const currentMtdOrders = BigInt(currentMtdTotals._count?._all ?? 0);
    const currentMtdAov = currentMtdOrders === 0n ? 0n : currentMtdGmv / currentMtdOrders;

    const previousMtdGmv = previousMtdTotals._sum.amountVnd ?? 0n;
    const previousMtdDiscount = previousMtdTotals._sum.discountVnd ?? 0n;
    const previousMtdNet = previousMtdGmv - previousMtdDiscount;
    const previousMtdCommission = previousMtdTotals._sum.commissionVnd ?? 0n;
    const previousMtdOrders = BigInt(previousMtdTotals._count?._all ?? 0);
    const previousMtdAov = previousMtdOrders === 0n ? 0n : previousMtdGmv / previousMtdOrders;

    const netRevenueMoMPct = toPct(currentMtdNet, previousMtdNet);

    const ordersByStatus = orderStatusGroups
      .map((row) => ({
        status: row.status,
        orders: row._count._all,
        gmvVnd: toStr(row._sum.amountVnd ?? 0n),
      }))
      .sort((a, b) => b.orders - a.orders || a.status.localeCompare(b.status));

    const statusCount = (status: string) =>
      ordersByStatus.find((row) => row.status === status)?.orders ?? 0;
    const allOrders = ordersByStatus.reduce((sum, row) => sum + row.orders, 0);
    const deliveredOrders = statusCount('DELIVERED');
    const cancelledOrders = statusCount('CANCELLED');

    const payoutByStatus = (status: string) => {
      const row = payoutStatusGroups.find((item) => item.status === status);
      return { amount: row?._sum.amountVnd ?? 0n, count: row?._count._all ?? 0 };
    };
    const pendingPayout = payoutByStatus('PENDING');
    const approvedPayout = payoutByStatus('APPROVED');
    const outstandingPayout = pendingPayout.amount + approvedPayout.amount;

    const totalNetRevenue = totals.netRevenueVnd;
    const topGmv = topModels.reduce((sum, model) => sum + BigInt(model.gmvVnd), 0n);
    const topOrders = topModels.reduce((sum, model) => sum + model.orders, 0);
    const restGmv = totals.gmvVnd > topGmv ? totals.gmvVnd - topGmv : 0n;
    const restOrders = Math.max(0, totals.orders - topOrders);

    const series = [...buckets.values()]
      .filter((bucket) => bucket.month >= windowKey)
      .map((bucket) => ({
        month: bucket.month,
        orders: bucket.orders,
        gmvVnd: toStr(bucket.gmvVnd),
        netRevenueVnd: toStr(bucket.netRevenueVnd),
        commissionVnd: toStr(bucket.commissionVnd),
        discountVnd: toStr(bucket.discountVnd),
        payoutsVnd: toStr(bucket.payoutsVnd),
      }));

    return {
      dealerId,
      months: window,
      totals: {
        orders: totals.orders,
        gmvVnd: toStr(totals.gmvVnd),
        netRevenueVnd: toStr(totalNetRevenue),
        commissionVnd: toStr(totals.commissionVnd),
        discountAbsorbedVnd: toStr(totals.discountVnd),
        // BigInt division truncates toward zero; the sub-dong remainder is dropped.
        avgOrderValueVnd: toStr(totals.orders === 0 ? 0n : totals.gmvVnd / BigInt(totals.orders)),
        payoutPaidVnd: toStr(payoutPaidVnd),
        balanceVnd: toStr(ledgerSum('CREDIT') - ledgerSum('DEBIT')),
      },
      // Month-to-date vs the same span of last month; null when there is no
      // comparable baseline yet (e.g. nothing sold in the previous span).
      growth: { netRevenueMoMPct },
      series,
      topModels,
      comparisons: {
        period: 'MTD',
        netRevenueMoMPct,
        gmvMoMPct: toPct(currentMtdGmv, previousMtdGmv),
        ordersMoMPct: toPct(currentMtdOrders, previousMtdOrders),
        commissionMoMPct: toPct(currentMtdCommission, previousMtdCommission),
        avgOrderValueMoMPct: toPct(currentMtdAov, previousMtdAov),
      },
      ordersByStatus,
      orderCounts: {
        all: allOrders,
        nonCancelled: totals.orders,
        cancelled: cancelledOrders,
        delivered: deliveredOrders,
        depositPaid: statusCount('DEPOSIT_PAID'),
        pendingDeposit: statusCount('PENDING_DEPOSIT'),
      },
      ratios: {
        commissionPct: toSharePct(totals.commissionVnd, totals.gmvVnd),
        discountBurdenPct: toSharePct(totals.discountVnd, totals.gmvVnd),
        netMarginPct: toSharePct(totalNetRevenue, totals.gmvVnd),
        payoutCoveragePct: toSharePct(payoutPaidVnd, totalNetRevenue),
        completionRatePct:
          totals.orders === 0 ? null : toSharePct(BigInt(deliveredOrders), BigInt(totals.orders)),
        cancelRatePct: allOrders === 0 ? null : toSharePct(BigInt(cancelledOrders), BigInt(allOrders)),
      },
      payouts: {
        paidInWindowVnd: toStr(payoutPaidVnd),
        pendingVnd: toStr(pendingPayout.amount),
        approvedVnd: toStr(approvedPayout.amount),
        outstandingVnd: toStr(outstandingPayout),
        pendingCount: pendingPayout.count,
        approvedCount: approvedPayout.count,
      },
      modelMix: {
        totalGmvVnd: toStr(totals.gmvVnd),
        topGmvVnd: toStr(topGmv),
        restGmvVnd: toStr(restGmv),
        restOrders,
        restSharePct: toSharePct(restGmv, totals.gmvVnd),
        models: topModels.map((model) => {
          const gmv = BigInt(model.gmvVnd);
          return {
            ...model,
            sharePct: toSharePct(gmv, totals.gmvVnd),
            avgOrderValueVnd: toStr(model.orders === 0 ? 0n : gmv / BigInt(model.orders)),
          };
        }),
      },
      avgOrderValueSeries: [...buckets.values()]
        .filter((bucket) => bucket.month >= windowKey)
        .map((bucket) => ({
          month: bucket.month,
          avgOrderValueVnd: toStr(bucket.orders === 0 ? 0n : bucket.gmvVnd / BigInt(bucket.orders)),
        })),
    };
  }
}
