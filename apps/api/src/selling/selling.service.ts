import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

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

@Injectable()
export class SellingService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Resolves which dealer's data the caller may see. The JWT never carries a
   * dealerId, so a SELLER's binding is loaded from the user record and any
   * dealerId query is ignored for them; ADMIN/DEALER_MANAGER must name the
   * dealer explicitly so scope is never implied.
   */
  async requireSeller(user: AuthUser, dealerIdQuery?: string): Promise<string> {
    if (user.role === 'SELLER') {
      const record = await this.prisma.user.findUnique({ where: { id: user.sub }, select: { dealerId: true } });
      if (!record?.dealerId) throw new ForbiddenException('Seller has no dealer bound');
      return record.dealerId;
    }
    if (user.role === 'ADMIN' || user.role === 'DEALER_MANAGER') {
      if (!dealerIdQuery) throw new BadRequestException('dealerId required');
      return dealerIdQuery;
    }
    throw new ForbiddenException('Sellers only');
  }

  /** Seller dashboard; every figure is derived here from the database with an explicit formula. */
  async overview(user: AuthUser, dealerIdQuery?: string) {
    const dealerId = await this.requireSeller(user, dealerIdQuery);

    const [dealer, orders, ledgerGroups, payoutGroups, unitGroups, testDriveTotal, testDriveUpcoming] = await Promise.all([
      this.prisma.dealer.findUnique({ where: { id: dealerId }, select: { id: true, name: true, province: true, city: true, status: true } }),
      // One bounded read feeds every order-derived section, so the dashboard cannot disagree with itself.
      this.prisma.order.findMany({
        where: { dealerId },
        select: { id: true, status: true, amountVnd: true, discountVnd: true, commissionVnd: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 10_000,
      }),
      this.prisma.ledgerEntry.groupBy({ by: ['direction'], where: { dealerId }, _sum: { amountVnd: true } }),
      this.prisma.payout.groupBy({ by: ['status'], where: { dealerId, status: { in: ['PENDING', 'APPROVED'] } }, _sum: { amountVnd: true } }),
      this.prisma.vehicleUnit.groupBy({ by: ['status'], where: { dealerId }, _count: { _all: true } }),
      this.prisma.testDrive.count({ where: { dealerId } }),
      this.prisma.testDrive.count({ where: { dealerId, slot: { date: { gte: startOfTodayUtc() } } } }),
    ]);

    if (!dealer) throw new NotFoundException('Dealer not found');

    const byStatus: Record<string, number> = {};
    let gmvVnd = 0n;
    let netRevenueVnd = 0n;
    let commissionVnd = 0n;
    for (const order of orders) {
      byStatus[order.status] = (byStatus[order.status] ?? 0) + 1;
      if (order.status === 'CANCELLED') continue; // cancelled orders never count as revenue
      gmvVnd += order.amountVnd;
      netRevenueVnd += order.amountVnd - order.discountVnd;
      commissionVnd += order.commissionVnd;
    }

    const ledgerSum = (direction: string) =>
      ledgerGroups.filter((row) => row.direction === direction).reduce((sum, row) => sum + (row._sum.amountVnd ?? 0n), 0n);
    const unitCount = (status: string) =>
      unitGroups.filter((row) => row.status === status).reduce((sum, row) => sum + row._count._all, 0);

    return {
      dealer,
      orders: {
        total: orders.length,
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
      recentOrders: orders.slice(0, 5).map((order) => ({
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

    // Newest rows are kept when the window overflows this bounded read.
    const orders = await this.prisma.order.findMany({
      where: { dealerId, status: { not: 'CANCELLED' }, createdAt: { gte: windowStart } },
      select: { createdAt: true, amountVnd: true, discountVnd: true, commissionVnd: true },
      orderBy: { createdAt: 'desc' },
      take: 10_000,
    });

    const buckets = new Map<
      string,
      { month: string; orders: number; gmvVnd: bigint; netRevenueVnd: bigint; commissionVnd: bigint }
    >();
    for (let offset = 0; offset < window; offset++) {
      const key = monthKey(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (window - 1) + offset, 1)));
      buckets.set(key, { month: key, orders: 0, gmvVnd: 0n, netRevenueVnd: 0n, commissionVnd: 0n });
    }

    for (const order of orders) {
      const bucket = buckets.get(monthKey(order.createdAt));
      if (!bucket) continue; // outside the window; unreachable given the where clause
      bucket.orders += 1;
      bucket.gmvVnd += order.amountVnd;
      bucket.netRevenueVnd += order.amountVnd - order.discountVnd;
      bucket.commissionVnd += order.commissionVnd;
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
