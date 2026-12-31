import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { resolveDealerId } from '../common/dealer-scope';
import {
  ORDER_DETAIL_INCLUDE,
  ORDER_DETAIL_RELATED_LIMIT,
  buildOrderDetail,
} from './order-detail';

/** JWT payload attached to the request by AuthGuard; @CurrentUser() returns this. */
export interface AuthUser {
  sub: string;
  email: string;
  role: string;
}

/** UTC midnight of the current day: slot dates are stored as UTC day timestamps. */
function startOfTodayUtc(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/** 'YYYY-MM' bucket key for a timestamp, in UTC like every other date in the API. */
function monthKey(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

/**
 * One row of the monthly revenue raw aggregation. `orders` is cast to int4 in
 * SQL and the sums to bigint, because COUNT is int8 and SUM(bigint) is numeric
 * in Postgres — the casts make Prisma deserialize them as number/BigInt.
 */
interface RevenueMonthAggregateRow {
  month: string;
  orders: number;
  gmvVnd: bigint;
  netRevenueVnd: bigint;
  commissionVnd: bigint;
}

@Injectable()
export class SellingService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Resolves which dealer's data the caller may see. The pinning rule lives in
   * common/dealer-scope.ts: the binding is always loaded server-side from the
   * user record, so a DEALER_MANAGER is pinned to their own dealer exactly like
   * a SELLER, while ADMIN stays platform-wide with an explicit dealerId.
   */
  async requireSeller(user: AuthUser, dealerIdQuery?: string): Promise<string> {
    return resolveDealerId(this.prisma, user, dealerIdQuery);
  }

  /** Seller dashboard; every figure is derived here from the database with an explicit formula. */
  async overview(user: AuthUser, dealerIdQuery?: string) {
    const dealerId = await this.requireSeller(user, dealerIdQuery);

    const [dealer, orderTotals, statusGroups, recentOrders, ledgerGroups, payoutGroups, unitGroups, testDriveTotal, testDriveUpcoming] = await Promise.all([
      this.prisma.dealer.findUnique({ where: { id: dealerId }, select: { id: true, name: true, province: true, city: true, status: true } }),
      // Money totals are SUM-ed in Postgres over every non-cancelled order;
      // a row-capped read would silently truncate them past the cap.
      this.prisma.order.aggregate({
        where: { dealerId, status: { not: 'CANCELLED' } },
        _sum: { amountVnd: true, discountVnd: true, commissionVnd: true },
      }),
      // The status funnel is a small cardinality GROUP BY (one row per status),
      // so the total is exact no matter how many orders the dealer has.
      this.prisma.order.groupBy({ by: ['status'], where: { dealerId }, _count: { _all: true } }),
      // recentOrders is a display list, not a total: it stays a tiny bounded page.
      this.prisma.order.findMany({
        where: { dealerId },
        select: { id: true, status: true, amountVnd: true, discountVnd: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 5,
      }),
      this.prisma.ledgerEntry.groupBy({ by: ['direction'], where: { dealerId }, _sum: { amountVnd: true } }),
      this.prisma.payout.groupBy({ by: ['status'], where: { dealerId, status: { in: ['PENDING', 'APPROVED'] } }, _sum: { amountVnd: true } }),
      this.prisma.vehicleUnit.groupBy({ by: ['status'], where: { dealerId }, _count: { _all: true } }),
      this.prisma.testDrive.count({ where: { dealerId } }),
      this.prisma.testDrive.count({ where: { dealerId, slot: { date: { gte: startOfTodayUtc() } } } }),
    ]);

    if (!dealer) throw new NotFoundException('Dealer not found');

    const byStatus: Record<string, number> = {};
    let totalOrders = 0;
    for (const group of statusGroups) {
      byStatus[group.status] = group._count._all;
      totalOrders += group._count._all;
    }
    const gmvVnd = orderTotals._sum.amountVnd ?? 0n;
    const discountVnd = orderTotals._sum.discountVnd ?? 0n;
    const netRevenueVnd = gmvVnd - discountVnd;
    const commissionVnd = orderTotals._sum.commissionVnd ?? 0n;

    const ledgerSum = (direction: string) =>
      ledgerGroups.filter((row) => row.direction === direction).reduce((sum, row) => sum + (row._sum.amountVnd ?? 0n), 0n);
    const unitCount = (status: string) =>
      unitGroups.filter((row) => row.status === status).reduce((sum, row) => sum + row._count._all, 0);

    return {
      dealer,
      orders: {
        total: totalOrders,
        byStatus,
        depositPaid: byStatus.DEPOSIT_PAID ?? 0,
        delivered: byStatus.DELIVERED ?? 0,
        cancelled: byStatus.CANCELLED ?? 0,
      },
      money: {
        gmvVnd,
        netRevenueVnd,
        commissionVnd,
        // The ledger is double-sided: what the platform owes is CREDIT minus DEBIT.
        balanceVnd: ledgerSum('CREDIT') - ledgerSum('DEBIT'),
        pendingPayoutsVnd: payoutGroups.reduce((sum, row) => sum + (row._sum.amountVnd ?? 0n), 0n),
      },
      inventory: {
        inStock: unitCount('IN_STOCK'),
        inTransit: unitCount('IN_TRANSIT'),
        preorder: unitCount('PREORDER'),
        reserved: unitCount('RESERVED'),
        allocated: unitCount('ALLOCATED'),
        sold: unitCount('SOLD'),
      },
      testDrives: { upcoming: testDriveUpcoming, total: testDriveTotal },
      recentOrders: recentOrders.map((order) => ({
        id: order.id,
        status: order.status,
        amountVnd: order.amountVnd,
        discountVnd: order.discountVnd,
        createdAt: order.createdAt,
      })),
    };
  }

  async listOrders(user: AuthUser, dealerIdQuery?: string, status?: string) {
    const dealerId = await this.requireSeller(user, dealerIdQuery);
    return this.prisma.order.findMany({
      where: { dealerId, ...(status ? { status } : {}) },
      include: {
        payments: { select: { id: true, status: true, amountVnd: true } },
        couponRedemption: { include: { coupon: { select: { id: true, code: true, name: true } } } },
        quote: { select: { id: true, totalVnd: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  /**
   * Dealer-scoped order detail for the seller portal. The dealer scope is
   * resolved first (ADMIN must name it, SELLER/DEALER_MANAGER are pinned), then
   * a missing order or an order belonging to another dealer answers the same
   * 404 so callers cannot probe foreign order ids. Staff-only ledger/audit/
   * commission data is added by the shared safe mapper.
   */
  async orderDetail(user: AuthUser, id: string, dealerIdQuery?: string) {
    const dealerId = await this.requireSeller(user, dealerIdQuery);
    const order = await this.prisma.order.findUnique({ where: { id }, include: ORDER_DETAIL_INCLUDE });
    if (!order || order.dealerId !== dealerId) throw new NotFoundException('Order not found');

    const [ledgerEntries, auditLogs] = await Promise.all([
      this.prisma.ledgerEntry.findMany({
        where: { orderId: id },
        select: { id: true, type: true, direction: true, amountVnd: true, note: true, createdAt: true },
        orderBy: { createdAt: 'asc' },
        take: ORDER_DETAIL_RELATED_LIMIT,
      }),
      this.prisma.auditLog.findMany({
        where: {
          OR: [
            { resource: 'Order', resourceId: id },
            ...(order.tradeInRequestId
              ? [{ resource: 'TradeInRequest', resourceId: order.tradeInRequestId }]
              : []),
          ],
        },
        select: { id: true, actorId: true, action: true, resource: true, resourceId: true, meta: true, createdAt: true },
        orderBy: { createdAt: 'asc' },
        take: ORDER_DETAIL_RELATED_LIMIT,
      }),
    ]);

    return buildOrderDetail({ ...order, ledgerEntries, auditLogs }, { includeInternal: true });
  }

  /**
   * Monthly revenue series over non-cancelled orders. Every month in the window
   * is pre-seeded so gaps surface as explicit zeros instead of missing points.
   */
  async revenue(user: AuthUser, dealerIdQuery?: string, months?: number) {
    const dealerId = await this.requireSeller(user, dealerIdQuery);
    const window = months ?? 12;
    if (!Number.isInteger(window) || window < 1 || window > 24) {
      throw new BadRequestException('months must be an integer between 1 and 24');
    }

    const now = new Date();
    const windowStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (window - 1), 1));
    const nextMonthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));

    // The month buckets cannot be expressed in the Prisma query API. date_trunc
    // does the bucketing in Postgres over every matching row, which matches the
    // old createdAt.toISOString().slice(0, 7) keys exactly without a row cap.
    const monthRows = await this.prisma.$queryRaw<RevenueMonthAggregateRow[]>`
      SELECT
        to_char(date_trunc('month', "createdAt"), 'YYYY-MM') AS month,
        COUNT(*)::int AS orders,
        SUM("amountVnd")::bigint AS "gmvVnd",
        SUM("amountVnd" - "discountVnd")::bigint AS "netRevenueVnd",
        SUM("commissionVnd")::bigint AS "commissionVnd"
      FROM "Order"
      WHERE "dealerId" = ${dealerId}
        AND "status" <> 'CANCELLED'
        AND "createdAt" >= ${windowStart}
        AND "createdAt" < ${nextMonthStart}
      GROUP BY 1
      ORDER BY 1 ASC
    `;

    const buckets = new Map<
      string,
      { month: string; orders: number; gmvVnd: bigint; netRevenueVnd: bigint; commissionVnd: bigint }
    >();
    for (let offset = 0; offset < window; offset++) {
      const key = monthKey(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (window - 1) + offset, 1)));
      buckets.set(key, { month: key, orders: 0, gmvVnd: 0n, netRevenueVnd: 0n, commissionVnd: 0n });
    }

    for (const row of monthRows) {
      const bucket = buckets.get(row.month);
      if (!bucket) continue; // outside the window; unreachable given the where clause
      bucket.orders = row.orders;
      bucket.gmvVnd = row.gmvVnd;
      bucket.netRevenueVnd = row.netRevenueVnd;
      bucket.commissionVnd = row.commissionVnd;
    }

    return [...buckets.values()]; // seeded in ascending month order
  }

  async listPayouts(user: AuthUser, dealerIdQuery?: string) {
    const dealerId = await this.requireSeller(user, dealerIdQuery);
    return this.prisma.payout.findMany({ where: { dealerId }, orderBy: { createdAt: 'desc' }, take: 100 });
  }

  async inventory(user: AuthUser, dealerIdQuery?: string) {
    const dealerId = await this.requireSeller(user, dealerIdQuery);
    const [byStatus, units] = await Promise.all([
      this.prisma.vehicleUnit.groupBy({ by: ['status'], where: { dealerId }, _count: { _all: true } }),
      this.prisma.vehicleUnit.findMany({
        where: { dealerId },
        select: { id: true, vin: true, status: true, modelId: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
    ]);
    return {
      byStatus: byStatus.map((row) => ({ status: row.status, count: row._count._all })),
      units,
    };
  }

  async listTestDrives(user: AuthUser, dealerIdQuery?: string) {
    const dealerId = await this.requireSeller(user, dealerIdQuery);
    return this.prisma.testDrive.findMany({
      // From today onward: past bookings are history, not a seller's agenda.
      where: { dealerId, slot: { date: { gte: startOfTodayUtc() } } },
      include: {
        slot: { select: { date: true, startTime: true } },
        user: { select: { id: true, name: true } },
      },
      orderBy: { slot: { date: 'asc' } },
      take: 50,
    });
  }
}
