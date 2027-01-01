import { BadRequestException, Injectable } from '@nestjs/common';
import {
  computeLoyaltyScore,
  loyaltyAvailablePoints,
  LOYALTY_PAID_ORDER_STATUSES,
  LOYALTY_REFERRAL_STATUSES,
  netSpendVnd,
} from '../engagement/loyalty.constants';
import { PrismaService } from '../prisma/prisma.service';

export const MY_FINANCE_MONTHS_DEFAULT = 12;
export const MY_FINANCE_MONTHS_MIN = 1;
export const MY_FINANCE_MONTHS_MAX = 24;
const RECENT_TAKE = 10;
const RECENT_REDEMPTIONS_TAKE = 10;

const MONTHS_ERROR = `FINANCE_MONTHS_INVALID: months phai la so nguyen tu ${MY_FINANCE_MONTHS_MIN} den ${MY_FINANCE_MONTHS_MAX}.`;

/** Parses ?months= for GET /me/finance: empty/absent = 12, anything else must be 1..24. */
export function parseFinanceMonths(raw: unknown): number {
  if (raw === undefined || raw === null) return MY_FINANCE_MONTHS_DEFAULT;
  if (typeof raw !== 'string') throw new BadRequestException(MONTHS_ERROR);
  const trimmed = raw.trim();
  if (trimmed === '') return MY_FINANCE_MONTHS_DEFAULT;
  if (!/^\d+$/.test(trimmed)) throw new BadRequestException(MONTHS_ERROR);
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < MY_FINANCE_MONTHS_MIN || parsed > MY_FINANCE_MONTHS_MAX) {
    throw new BadRequestException(MONTHS_ERROR);
  }
  return parsed;
}

function monthKey(date: Date): string {
  return date.toISOString().slice(0, 7);
}

function rawBigInt(value: unknown): bigint {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return BigInt(Math.trunc(value));
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) return BigInt(value.trim());
  return 0n;
}

function rawInt(value: unknown): number {
  if (typeof value === 'bigint') return Number(value);
  if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) {
    const parsed = Number(value.trim());
    return Number.isSafeInteger(parsed) ? parsed : 0;
  }
  return 0;
}

interface CustomerMonthAggregateRow {
  month: string;
  orders: number | bigint | string;
  spendVnd: bigint | string | number;
  couponSavingsVnd: bigint | string | number;
  depositsPaidVnd: bigint | string | number;
  succeededPayments: number | bigint | string;
  pendingRefundsVnd: bigint | string | number;
  refunds: number | bigint | string;
}

interface MonthBucket {
  month: string;
  orders: number;
  spendVnd: bigint;
  netSpendVnd: bigint;
  couponSavingsVnd: bigint;
  depositsPaidVnd: bigint;
  succeededPayments: number;
  pendingRefundsVnd: bigint;
  refunds: number;
}

function emptyMonthBucket(month: string): MonthBucket {
  return {
    month,
    orders: 0,
    spendVnd: 0n,
    netSpendVnd: 0n,
    couponSavingsVnd: 0n,
    depositsPaidVnd: 0n,
    succeededPayments: 0,
    pendingRefundsVnd: 0n,
    refunds: 0,
  };
}

interface LoyaltyRedemptionRow {
  id: string;
  rewardKey: string;
  rewardLabel: string;
  pointsCost: number;
  couponCode: string | null;
  discountVnd: bigint;
  expiresAt: Date | null;
  createdAt: Date;
  coupon: {
    status: string;
    endsAt: Date;
    redemptions: Array<{ id: string }>;
  } | null;
}

function redemptionStatus(
  row: Pick<LoyaltyRedemptionRow, 'coupon' | 'expiresAt'>,
  now: Date,
): 'AVAILABLE' | 'USED' | 'EXPIRED' {
  if (row.coupon && row.coupon.redemptions.length > 0) return 'USED';
  if (!row.coupon || row.coupon.status !== 'ACTIVE') return 'EXPIRED';
  const couponExpired = row.coupon.endsAt ? row.coupon.endsAt.getTime() < now.getTime() : false;
  const redemptionExpired = row.expiresAt ? row.expiresAt.getTime() < now.getTime() : false;
  return couponExpired || redemptionExpired ? 'EXPIRED' : 'AVAILABLE';
}

function groupCount(row: { _count?: { _all?: number } }): number {
  return row._count?._all ?? 0;
}

@Injectable()
export class MyFinanceService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * The buyer's own spend statistics. Every query carries the caller's userId in
   * its where clause before any sum runs, so the scope is fixed at the database
   * boundary - role is never consulted and can never widen the read.
   *
   * The legacy totals/recentPayments shape is preserved; richer chart-oriented
   * fields are additive and bounded (month rows <= 24, recent lists <= 10).
   */
  async summary(userId: string, monthsInput?: unknown) {
    const window = parseFinanceMonths(monthsInput);
    const now = new Date();
    const windowStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (window - 1), 1));
    const nextMonthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));

    const [
      orderStatusGroups,
      orderTotals,
      paymentGroups,
      refundGroups,
      recentPayments,
      monthRows,
      tradeInTotals,
      tradeInRequestGroups,
      testDriveGroups,
      reviewGroups,
      savedVehicles,
      paidOrderTotals,
      referralTotals,
      redemptionTotals,
      availableRedemptions,
      recentRedemptions,
      recentRefunds,
      recentOrders,
      couponRedemptions,
    ] = await Promise.all([
      // Server-side aggregation feeds every order-derived figure, so the totals
      // are exact no matter how many orders the buyer has - a row-capped slice
      // would silently stop counting past the cap.
      this.prisma.order.groupBy({ by: ['status'], where: { userId }, _count: { _all: true } }),
      // Cancelled orders never count as spend, so the sums exclude them in the where.
      this.prisma.order.aggregate({
        where: { userId, status: { not: 'CANCELLED' } },
        _sum: { amountVnd: true, discountVnd: true },
      }),
      // Deposit/refund scope rides the order relation; the status split is folded in JS.
      this.prisma.payment.groupBy({
        by: ['status'],
        where: { order: { userId } },
        _sum: { amountVnd: true },
        _count: { _all: true },
      }),
      this.prisma.refund.groupBy({
        by: ['status'],
        where: { order: { userId } },
        _sum: { amountVnd: true },
        _count: { _all: true },
      }),
      this.prisma.payment.findMany({
        where: { order: { userId } },
        select: {
          id: true,
          orderId: true,
          amountVnd: true,
          status: true,
          createdAt: true,
          order: { select: { status: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: RECENT_TAKE,
      }),
      // Month buckets cannot be expressed in the Prisma query API. Postgres does
      // the date_trunc grouping over every matching row, scoped to the caller, and
      // returns at most one row per month in the bounded window.
      this.prisma.$queryRaw<CustomerMonthAggregateRow[]>`
        WITH order_months AS (
          SELECT
            date_trunc('month', "createdAt") AS month_start,
            COUNT(*)::int AS orders,
            SUM("amountVnd")::bigint AS "spendVnd",
            SUM("discountVnd")::bigint AS "couponSavingsVnd"
          FROM "Order"
          WHERE "userId" = ${userId}
            AND "status" <> 'CANCELLED'
            AND "createdAt" >= ${windowStart}
            AND "createdAt" < ${nextMonthStart}
          GROUP BY 1
        ),
        payment_months AS (
          SELECT
            date_trunc('month', p."createdAt") AS month_start,
            COALESCE(SUM(CASE WHEN p."status" = 'SUCCEEDED' THEN p."amountVnd" ELSE 0 END), 0)::bigint AS "depositsPaidVnd",
            COUNT(*) FILTER (WHERE p."status" = 'SUCCEEDED')::int AS "succeededPayments"
          FROM "Payment" p
          INNER JOIN "Order" o ON o."id" = p."orderId"
          WHERE o."userId" = ${userId}
            AND p."createdAt" >= ${windowStart}
            AND p."createdAt" < ${nextMonthStart}
          GROUP BY 1
        ),
        refund_months AS (
          SELECT
            date_trunc('month', r."createdAt") AS month_start,
            COALESCE(SUM(CASE WHEN r."status" = 'REQUESTED' THEN r."amountVnd" ELSE 0 END), 0)::bigint AS "pendingRefundsVnd",
            COUNT(*)::int AS "refunds"
          FROM "Refund" r
          INNER JOIN "Order" o ON o."id" = r."orderId"
          WHERE o."userId" = ${userId}
            AND r."createdAt" >= ${windowStart}
            AND r."createdAt" < ${nextMonthStart}
          GROUP BY 1
        ),
        month_keys AS (
          SELECT month_start FROM order_months
          UNION
          SELECT month_start FROM payment_months
          UNION
          SELECT month_start FROM refund_months
        )
        SELECT
          to_char(m.month_start, 'YYYY-MM') AS month,
          COALESCE(om.orders, 0)::int AS orders,
          COALESCE(om."spendVnd", 0)::bigint AS "spendVnd",
          COALESCE(om."couponSavingsVnd", 0)::bigint AS "couponSavingsVnd",
          COALESCE(pm."depositsPaidVnd", 0)::bigint AS "depositsPaidVnd",
          COALESCE(pm."succeededPayments", 0)::int AS "succeededPayments",
          COALESCE(rm."pendingRefundsVnd", 0)::bigint AS "pendingRefundsVnd",
          COALESCE(rm.refunds, 0)::int AS refunds
        FROM month_keys m
        LEFT JOIN order_months om ON om.month_start = m.month_start
        LEFT JOIN payment_months pm ON pm.month_start = m.month_start
        LEFT JOIN refund_months rm ON rm.month_start = m.month_start
        ORDER BY 1 ASC
      `,
      this.prisma.order.aggregate({
        where: { userId, status: { not: 'CANCELLED' }, tradeInCreditVnd: { not: null } },
        _sum: { tradeInCreditVnd: true },
        _count: { _all: true },
      }),
      this.prisma.tradeInRequest.groupBy({ by: ['status'], where: { userId }, _count: { _all: true } }),
      this.prisma.testDrive.groupBy({ by: ['status'], where: { userId }, _count: { _all: true } }),
      this.prisma.vehicleReview.groupBy({ by: ['status'], where: { userId }, _count: { _all: true } }),
      this.prisma.savedVehicle.count({ where: { userId } }),
      this.prisma.order.aggregate({
        where: { userId, status: { in: [...LOYALTY_PAID_ORDER_STATUSES] } },
        _sum: { amountVnd: true, discountVnd: true },
        _count: { _all: true },
      }),
      this.prisma.referral.aggregate({
        where: { referrerUserId: userId, status: { in: [...LOYALTY_REFERRAL_STATUSES] } },
        _sum: { rewardVnd: true },
        _count: { _all: true },
      }),
      this.prisma.loyaltyRedemption.aggregate({
        where: { userId },
        _sum: { pointsCost: true },
        _count: { _all: true },
      }),
      // Full count of still-usable vouchers, independent of the bounded
      // recent-redemptions list, using the same availability rule as below.
      this.prisma.loyaltyRedemption.count({
        where: {
          userId,
          coupon: {
            is: {
              status: 'ACTIVE',
              endsAt: { gte: now },
              redemptions: { none: {} },
            },
          },
          OR: [{ expiresAt: null }, { expiresAt: { gte: now } }],
        },
      }),
      this.prisma.loyaltyRedemption.findMany({
        where: { userId },
        select: {
          id: true,
          rewardKey: true,
          rewardLabel: true,
          pointsCost: true,
          couponCode: true,
          discountVnd: true,
          expiresAt: true,
          createdAt: true,
          coupon: {
            select: {
              status: true,
              endsAt: true,
              redemptions: { take: 1, select: { id: true } },
            },
          },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: RECENT_REDEMPTIONS_TAKE,
      }),
      this.prisma.refund.findMany({
        where: { order: { userId } },
        select: {
          id: true,
          orderId: true,
          amountVnd: true,
          status: true,
          reason: true,
          createdAt: true,
          order: { select: { status: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: RECENT_TAKE,
      }),
      this.prisma.order.findMany({
        where: { userId },
        select: {
          id: true,
          status: true,
          amountVnd: true,
          discountVnd: true,
          depositVnd: true,
          tradeInCreditVnd: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
        take: RECENT_TAKE,
      }),
      this.prisma.couponRedemption.count({ where: { userId } }),
    ]);

    let totalOrders = 0;
    let activeOrders = 0;
    let deliveredOrders = 0;
    let cancelledOrders = 0;
    for (const group of orderStatusGroups) {
      totalOrders += group._count._all;
      if (group.status === 'CANCELLED') cancelledOrders += group._count._all;
      else if (group.status === 'DELIVERED') deliveredOrders += group._count._all;
      else activeOrders += group._count._all; // anything still in flight counts as active
    }

    // Only SUCCEEDED money actually left the buyer's pocket; only REQUESTED refunds are still owed.
    const depositsPaidVnd = paymentGroups
      .filter((row) => row.status === 'SUCCEEDED')
      .reduce((sum, row) => sum + (row._sum.amountVnd ?? 0n), 0n);
    const pendingRefundsVnd = refundGroups
      .filter((row) => row.status === 'REQUESTED')
      .reduce((sum, row) => sum + (row._sum.amountVnd ?? 0n), 0n);
    const couponSavingsVnd = orderTotals._sum.discountVnd ?? 0n;

    const buckets = new Map<string, MonthBucket>();
    for (let offset = 0; offset < window; offset++) {
      const key = monthKey(
        new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (window - 1) + offset, 1)),
      );
      buckets.set(key, emptyMonthBucket(key));
    }
    for (const row of monthRows) {
      const bucket = buckets.get(row.month);
      if (!bucket) continue; // outside the window; unreachable given the where clause
      const spendVnd = rawBigInt(row.spendVnd);
      const savingsVnd = rawBigInt(row.couponSavingsVnd);
      bucket.orders = rawInt(row.orders);
      bucket.spendVnd = spendVnd;
      bucket.couponSavingsVnd = savingsVnd;
      bucket.netSpendVnd = spendVnd - savingsVnd > 0n ? spendVnd - savingsVnd : 0n;
      bucket.depositsPaidVnd = rawBigInt(row.depositsPaidVnd);
      bucket.succeededPayments = rawInt(row.succeededPayments);
      bucket.pendingRefundsVnd = rawBigInt(row.pendingRefundsVnd);
      bucket.refunds = rawInt(row.refunds);
    }
    const monthly = [...buckets.values()].map((bucket) => ({
      month: bucket.month,
      orders: bucket.orders,
      spendVnd: bucket.spendVnd.toString(),
      netSpendVnd: bucket.netSpendVnd.toString(),
      couponSavingsVnd: bucket.couponSavingsVnd.toString(),
      depositsPaidVnd: bucket.depositsPaidVnd.toString(),
      succeededPayments: bucket.succeededPayments,
      pendingRefundsVnd: bucket.pendingRefundsVnd.toString(),
      refunds: bucket.refunds,
    }));

    const paymentStatuses = paymentGroups.map((row) => ({
      status: row.status,
      count: groupCount(row),
      amountVnd: (row._sum.amountVnd ?? 0n).toString(),
    }));
    const refundStatuses = refundGroups.map((row) => ({
      status: row.status,
      count: groupCount(row),
      amountVnd: (row._sum.amountVnd ?? 0n).toString(),
    }));
    const refundAmount = (status: string) =>
      refundGroups
        .filter((row) => row.status === status)
        .reduce((sum, row) => sum + (row._sum.amountVnd ?? 0n), 0n);
    const refundCount = (status: string) =>
      refundGroups.filter((row) => row.status === status).reduce((sum, row) => sum + groupCount(row), 0);
    const refundTotalCount = refundGroups.reduce((sum, row) => sum + groupCount(row), 0);
    const refundTotalVnd = refundGroups.reduce((sum, row) => sum + (row._sum.amountVnd ?? 0n), 0n);

    const testDriveByStatus = testDriveGroups.map((row) => ({ status: row.status, count: groupCount(row) }));
    const testDrivesTotal = testDriveByStatus.reduce((sum, row) => sum + row.count, 0);
    const reviewByStatus = reviewGroups.map((row) => ({ status: row.status, count: groupCount(row) }));
    const reviewsTotal = reviewByStatus.reduce((sum, row) => sum + row.count, 0);
    const publishedReviews = reviewGroups
      .filter((row) => row.status === 'PUBLISHED')
      .reduce((sum, row) => sum + groupCount(row), 0);
    const tradeInByStatus = tradeInRequestGroups.map((row) => ({ status: row.status, count: groupCount(row) }));

    // Loyalty mirrors GET /me/loyalty's read-only computation from the same
    // customer-owned aggregates; no writes and no cross-user reads.
    const loyaltySpendVnd = netSpendVnd(
      paidOrderTotals._sum?.amountVnd ?? 0n,
      paidOrderTotals._sum?.discountVnd ?? 0n,
    );
    const referralCount = referralTotals._count?._all ?? 0;
    const referralRewardsVnd = referralTotals._sum?.rewardVnd ?? 0n;
    const score = computeLoyaltyScore({
      spendVnd: loyaltySpendVnd,
      orders: paidOrderTotals._count?._all ?? 0,
      reviews: publishedReviews,
      referrals: referralCount,
    });
    const redeemedPoints = redemptionTotals._sum?.pointsCost ?? 0;
    const points = loyaltyAvailablePoints(score.points, redeemedPoints);

    return {
      totals: {
        orders: totalOrders,
        activeOrders,
        deliveredOrders,
        cancelledOrders,
        totalOrderValueVnd: (orderTotals._sum.amountVnd ?? 0n).toString(),
        totalDepositsPaidVnd: depositsPaidVnd.toString(),
        pendingRefundsVnd: pendingRefundsVnd.toString(),
        couponSavingsVnd: couponSavingsVnd.toString(),
      },
      recentPayments: recentPayments.map((payment) => ({
        id: payment.id,
        orderId: payment.orderId,
        orderStatus: payment.order.status,
        amountVnd: payment.amountVnd.toString(),
        status: payment.status,
        createdAt: payment.createdAt,
      })),
      months: window,
      period: {
        months: window,
        from: monthly[0]?.month ?? monthKey(now),
        to: monthly[monthly.length - 1]?.month ?? monthKey(now),
      },
      monthly,
      orderStatuses: orderStatusGroups.map((row) => ({ status: row.status, count: row._count._all })),
      paymentStatuses,
      refunds: {
        pendingCount: refundCount('REQUESTED'),
        pendingVnd: refundAmount('REQUESTED').toString(),
        processedCount: refundCount('PROCESSED'),
        processedVnd: refundAmount('PROCESSED').toString(),
        rejectedCount: refundCount('REJECTED'),
        rejectedVnd: refundAmount('REJECTED').toString(),
        totalCount: refundTotalCount,
        totalVnd: refundTotalVnd.toString(),
        byStatus: refundStatuses,
      },
      couponSavings: {
        totalVnd: couponSavingsVnd.toString(),
        redemptions: couponRedemptions,
      },
      tradeIn: {
        totalCreditVnd: (tradeInTotals._sum?.tradeInCreditVnd ?? 0n).toString(),
        ordersWithCredit: tradeInTotals._count?._all ?? 0,
        byStatus: tradeInByStatus,
      },
      ownership: {
        ownedVehicles: deliveredOrders,
        activeOrders,
        deliveredOrders,
        cancelledOrders,
        savedVehicles,
        testDrives: { total: testDrivesTotal, byStatus: testDriveByStatus },
        reviews: {
          total: reviewsTotal,
          published: publishedReviews,
          byStatus: reviewByStatus,
        },
      },
      loyalty: {
        tier: score.tier,
        tierLabel: score.tierLabel,
        points,
        lifetimePoints: score.points,
        redeemedPoints,
        nextTier: score.nextTier,
        spendVnd: loyaltySpendVnd.toString(),
        referralRewardsVnd: referralRewardsVnd.toString(),
        vouchersRedeemed: redemptionTotals._count?._all ?? 0,
        vouchersAvailable: availableRedemptions,
        recentRedemptions: (recentRedemptions as LoyaltyRedemptionRow[]).map((row) => ({
          id: row.id,
          rewardKey: row.rewardKey,
          rewardLabel: row.rewardLabel,
          pointsCost: row.pointsCost,
          couponCode: row.couponCode ?? null,
          discountVnd: row.discountVnd.toString(),
          expiresAt: row.expiresAt,
          status: redemptionStatus(row, now),
          createdAt: row.createdAt,
        })),
      },
      recentRefunds: recentRefunds.map((refund) => ({
        id: refund.id,
        orderId: refund.orderId,
        orderStatus: refund.order.status,
        amountVnd: refund.amountVnd.toString(),
        status: refund.status,
        reason: refund.reason ?? null,
        createdAt: refund.createdAt,
      })),
      recentOrders: recentOrders.map((order) => ({
        id: order.id,
        status: order.status,
        amountVnd: order.amountVnd.toString(),
        discountVnd: order.discountVnd.toString(),
        depositVnd: order.depositVnd.toString(),
        tradeInCreditVnd: order.tradeInCreditVnd == null ? null : order.tradeInCreditVnd.toString(),
        createdAt: order.createdAt,
      })),
    };
  }
}
