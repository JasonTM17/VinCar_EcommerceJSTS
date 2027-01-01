import { PrismaService } from '../prisma/prisma.service';

import { MyFinanceController } from './my-finance.controller';
import { MyFinanceModule } from './my-finance.module';
import { MyFinanceService, parseFinanceMonths } from './my-finance.service';

const BUYER = { sub: 'u-buyer', email: 'buyer@autonova.vn', role: 'CUSTOMER' };
const ADMIN = { sub: 'u-admin', email: 'admin@autonova.vn', role: 'ADMIN' };

function payment(id: string, orderId: string, amountVnd: bigint, status: string, createdAt: string, orderStatus: string) {
  return { id, orderId, amountVnd, status, createdAt: new Date(createdAt), order: { status: orderStatus } };
}

interface MockData {
  orderStatusGroups?: unknown[];
  orderTotals?: { _sum: { amountVnd: bigint | null; discountVnd: bigint | null } };
  paidOrderTotals?: {
    _sum: { amountVnd: bigint | null; discountVnd: bigint | null };
    _count?: { _all: number };
  };
  tradeInTotals?: { _sum: { tradeInCreditVnd: bigint | null }; _count?: { _all: number } };
  paymentGroups?: unknown[];
  refundGroups?: unknown[];
  recentPayments?: unknown[];
  monthRows?: unknown[];
  tradeInRequestGroups?: unknown[];
  testDriveGroups?: unknown[];
  reviewGroups?: unknown[];
  savedVehicles?: number;
  referralTotals?: { _sum: { rewardVnd: bigint | null }; _count?: { _all: number } };
  redemptionTotals?: { _sum: { pointsCost: number | null }; _count?: { _all: number } };
  vouchersAvailable?: number;
  recentRedemptions?: unknown[];
  recentRefunds?: unknown[];
  recentOrders?: unknown[];
  couponRedemptions?: number;
}

/**
 * Builds the service over a fully mocked PrismaService; every delegate method
 * the service touches gets its own jest.fn so call assertions stay precise.
 * Order totals still come only from groupBy/aggregate - order.findMany is
 * limited to the bounded recent-orders table.
 */
interface PrismaMock {
  order: { groupBy: jest.Mock; aggregate: jest.Mock; findMany: jest.Mock };
  payment: { groupBy: jest.Mock; findMany: jest.Mock };
  refund: { groupBy: jest.Mock; findMany: jest.Mock };
  tradeInRequest: { groupBy: jest.Mock };
  testDrive: { groupBy: jest.Mock };
  vehicleReview: { groupBy: jest.Mock };
  savedVehicle: { count: jest.Mock };
  referral: { aggregate: jest.Mock };
  loyaltyRedemption: { aggregate: jest.Mock; count: jest.Mock; findMany: jest.Mock };
  couponRedemption: { count: jest.Mock };
  $queryRaw: jest.Mock;
}

function makeService(data: MockData = {}) {
  const prismaMock: PrismaMock = {
    order: {
      groupBy: jest.fn().mockResolvedValue(data.orderStatusGroups ?? []),
      aggregate: jest.fn().mockImplementation((args: { where?: Record<string, unknown> }) => {
        const where = args?.where ?? {};
        if (where.tradeInCreditVnd) {
          return Promise.resolve(
            data.tradeInTotals ?? { _sum: { tradeInCreditVnd: null }, _count: { _all: 0 } },
          );
        }
        if (where.status && typeof where.status === 'object' && 'in' in (where.status as object)) {
          return Promise.resolve(
            data.paidOrderTotals ?? {
              _sum: { amountVnd: null, discountVnd: null },
              _count: { _all: 0 },
            },
          );
        }
        return Promise.resolve(
          data.orderTotals ?? { _sum: { amountVnd: null, discountVnd: null } },
        );
      }),
      findMany: jest.fn().mockResolvedValue(data.recentOrders ?? []),
    },
    payment: {
      groupBy: jest.fn().mockResolvedValue(data.paymentGroups ?? []),
      findMany: jest.fn().mockResolvedValue(data.recentPayments ?? []),
    },
    refund: {
      groupBy: jest.fn().mockResolvedValue(data.refundGroups ?? []),
      findMany: jest.fn().mockResolvedValue(data.recentRefunds ?? []),
    },
    tradeInRequest: { groupBy: jest.fn().mockResolvedValue(data.tradeInRequestGroups ?? []) },
    testDrive: { groupBy: jest.fn().mockResolvedValue(data.testDriveGroups ?? []) },
    vehicleReview: { groupBy: jest.fn().mockResolvedValue(data.reviewGroups ?? []) },
    savedVehicle: { count: jest.fn().mockResolvedValue(data.savedVehicles ?? 0) },
    referral: {
      aggregate: jest.fn().mockResolvedValue(
        data.referralTotals ?? { _sum: { rewardVnd: null }, _count: { _all: 0 } },
      ),
    },
    loyaltyRedemption: {
      aggregate: jest.fn().mockResolvedValue(
        data.redemptionTotals ?? { _sum: { pointsCost: null }, _count: { _all: 0 } },
      ),
      count: jest.fn().mockResolvedValue(data.vouchersAvailable ?? 0),
      findMany: jest.fn().mockResolvedValue(data.recentRedemptions ?? []),
    },
    couponRedemption: { count: jest.fn().mockResolvedValue(data.couponRedemptions ?? 0) },
    $queryRaw: jest.fn().mockResolvedValue(data.monthRows ?? []),
  };
  const prisma = prismaMock as unknown as PrismaService;
  return { service: new MyFinanceService(prisma), prisma: prismaMock };
}

describe('parseFinanceMonths', () => {
  it('defaults to 12 for absent/empty input and accepts 1..24', () => {
    expect(parseFinanceMonths(undefined)).toBe(12);
    expect(parseFinanceMonths(null)).toBe(12);
    expect(parseFinanceMonths('')).toBe(12);
    expect(parseFinanceMonths('  ')).toBe(12);
    expect(parseFinanceMonths('1')).toBe(1);
    expect(parseFinanceMonths('3')).toBe(3);
    expect(parseFinanceMonths('24')).toBe(24);
  });

  it.each(['0', '25', '-3', '1.5', 'abc', '1e2', ' 12a'])(
    'rejects out-of-range or non-integer value %p with a 400',
    (value) => {
      expect(() => parseFinanceMonths(value)).toThrow(/FINANCE_MONTHS_INVALID/);
      let caught: unknown;
      try {
        parseFinanceMonths(value);
      } catch (err) {
        caught = err;
      }
      expect(caught).toMatchObject({ status: 400 });
    },
  );

  it('rejects non-string input', () => {
    expect(() => parseFinanceMonths(['3'])).toThrow(/FINANCE_MONTHS_INVALID/);
  });
});

describe('MyFinanceService.summary aggregation', () => {
  it('splits order counts by status and sums value and coupon savings over non-cancelled orders only', async () => {
    const { service } = makeService({
      orderStatusGroups: [
        { status: 'PENDING_DEPOSIT', _count: { _all: 1 } },
        { status: 'DEPOSIT_PAID', _count: { _all: 1 } },
        { status: 'DELIVERED', _count: { _all: 1 } },
        { status: 'CANCELLED', _count: { _all: 1 } },
      ],
      orderTotals: { _sum: { amountVnd: 8_000n, discountVnd: 700n } },
    });

    const result = await service.summary('u-buyer');

    expect(result.totals).toEqual({
      orders: 4,
      activeOrders: 2,
      deliveredOrders: 1,
      cancelledOrders: 1,
      totalOrderValueVnd: '8000',
      totalDepositsPaidVnd: '0',
      pendingRefundsVnd: '0',
      couponSavingsVnd: '700',
    });
    expect(result.recentPayments).toEqual([]);
    expect(result.orderStatuses).toEqual([
      { status: 'PENDING_DEPOSIT', count: 1 },
      { status: 'DEPOSIT_PAID', count: 1 },
      { status: 'DELIVERED', count: 1 },
      { status: 'CANCELLED', count: 1 },
    ]);
  });

  it('returns zeroed totals for a buyer with no activity', async () => {
    const { service } = makeService();

    const result = await service.summary('u-buyer');

    expect(result.totals).toEqual({
      orders: 0,
      activeOrders: 0,
      deliveredOrders: 0,
      cancelledOrders: 0,
      totalOrderValueVnd: '0',
      totalDepositsPaidVnd: '0',
      pendingRefundsVnd: '0',
      couponSavingsVnd: '0',
    });
    expect(result.recentPayments).toEqual([]);
    expect(result.paymentStatuses).toEqual([]);
    expect(result.refunds).toEqual({
      pendingCount: 0,
      pendingVnd: '0',
      processedCount: 0,
      processedVnd: '0',
      rejectedCount: 0,
      rejectedVnd: '0',
      totalCount: 0,
      totalVnd: '0',
      byStatus: [],
    });
    expect(result.tradeIn).toEqual({ totalCreditVnd: '0', ordersWithCredit: 0, byStatus: [] });
    expect(result.ownership).toEqual({
      ownedVehicles: 0,
      activeOrders: 0,
      deliveredOrders: 0,
      cancelledOrders: 0,
      savedVehicles: 0,
      testDrives: { total: 0, byStatus: [] },
      reviews: { total: 0, published: 0, byStatus: [] },
    });
    expect(result.loyalty.tier).toBe('BRONZE');
    expect(result.loyalty.points).toBe(0);
    expect(result.loyalty.lifetimePoints).toBe(0);
    expect(result.loyalty.redeemedPoints).toBe(0);
    expect(result.loyalty.nextTier).toEqual({
      tier: 'SILVER',
      tierLabel: 'Bạc',
      requiredPoints: 300,
      remainingPoints: 300,
    });
    expect(result.loyalty.vouchersAvailable).toBe(0);
    expect(result.loyalty.recentRedemptions).toEqual([]);
    expect(result.recentRefunds).toEqual([]);
    expect(result.recentOrders).toEqual([]);
    expect(result.couponSavings).toEqual({ totalVnd: '0', redemptions: 0 });
    expect(result.months).toBe(12);
    expect(result.monthly).toHaveLength(12);
  });

  it('counts every order in full even past the old 10_000-row cap', async () => {
    // 12_345 grouped orders must all land in totals. order.findMany only feeds
    // the bounded recent-orders table and can never truncate the aggregates.
    const { service, prisma } = makeService({
      orderStatusGroups: [
        { status: 'DELIVERED', _count: { _all: 10_000 } },
        { status: 'CANCELLED', _count: { _all: 2_000 } },
        { status: 'DEPOSIT_PAID', _count: { _all: 345 } },
      ],
      orderTotals: { _sum: { amountVnd: 98_765_432_100n, discountVnd: 1_234_567n } },
    });

    const result = await service.summary('u-buyer');

    expect(prisma.order.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'u-buyer' }, take: 10 }),
    );
    expect(result.totals.orders).toBe(12_345);
    expect(result.totals.deliveredOrders).toBe(10_000);
    expect(result.totals.cancelledOrders).toBe(2_000);
    expect(result.totals.activeOrders).toBe(345);
    expect(result.totals.totalOrderValueVnd).toBe('98765432100');
    expect(result.totals.couponSavingsVnd).toBe('1234567');
  });
});

describe('MyFinanceService zero-filled monthly timeline', () => {
  it('pre-seeds every month in the requested window and aggregates Postgres month rows', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2025-06-15T08:00:00.000Z'));
    try {
      const { service, prisma } = makeService({
        monthRows: [
          {
            month: '2025-05',
            orders: 2,
            spendVnd: 50_000_000n,
            couponSavingsVnd: 2_000_000n,
            depositsPaidVnd: 30_000_000n,
            succeededPayments: 2,
            pendingRefundsVnd: 500_000n,
            refunds: 1,
          },
          // A row outside the 3-month window must never appear in the result.
          {
            month: '2024-12',
            orders: 9,
            spendVnd: 1n,
            couponSavingsVnd: 0n,
            depositsPaidVnd: 1n,
            succeededPayments: 1,
            pendingRefundsVnd: 0n,
            refunds: 0,
          },
        ],
      });

      const result = await service.summary('u-buyer', '3');

      expect(result.months).toBe(3);
      expect(result.period).toEqual({ months: 3, from: '2025-04', to: '2025-06' });
      expect(result.monthly).toEqual([
        {
          month: '2025-04',
          orders: 0,
          spendVnd: '0',
          netSpendVnd: '0',
          couponSavingsVnd: '0',
          depositsPaidVnd: '0',
          succeededPayments: 0,
          pendingRefundsVnd: '0',
          refunds: 0,
        },
        {
          month: '2025-05',
          orders: 2,
          spendVnd: '50000000',
          netSpendVnd: '48000000',
          couponSavingsVnd: '2000000',
          depositsPaidVnd: '30000000',
          succeededPayments: 2,
          pendingRefundsVnd: '500000',
          refunds: 1,
        },
        {
          month: '2025-06',
          orders: 0,
          spendVnd: '0',
          netSpendVnd: '0',
          couponSavingsVnd: '0',
          depositsPaidVnd: '0',
          succeededPayments: 0,
          pendingRefundsVnd: '0',
          refunds: 0,
        },
      ]);

      const rawCalls = (prisma.$queryRaw as jest.Mock).mock.calls;
      expect(rawCalls).toHaveLength(1);
      const [strings, ...params] = rawCalls[0] as [TemplateStringsArray, ...unknown[]];
      const sql = strings.join(' ');
      expect(sql).toContain("date_trunc('month'");
      expect(sql).toContain('"userId" =');
      expect(sql).toContain('INNER JOIN "Order"');
      // Every scoped CTE receives the caller id plus the window bounds.
      expect(params).toEqual([
        'u-buyer',
        new Date('2025-04-01T00:00:00.000Z'),
        new Date('2025-07-01T00:00:00.000Z'),
        'u-buyer',
        new Date('2025-04-01T00:00:00.000Z'),
        new Date('2025-07-01T00:00:00.000Z'),
        'u-buyer',
        new Date('2025-04-01T00:00:00.000Z'),
        new Date('2025-07-01T00:00:00.000Z'),
      ]);
    } finally {
      jest.useRealTimers();
    }
  });

  it('accepts stringified bigint month aggregates and clamps net spend at zero', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2025-06-15T08:00:00.000Z'));
    try {
      const { service } = makeService({
        monthRows: [
          {
            month: '2025-06',
            orders: '1',
            spendVnd: '1000',
            couponSavingsVnd: '1500',
            depositsPaidVnd: '700',
            succeededPayments: '1',
            pendingRefundsVnd: '0',
            refunds: '0',
          },
        ],
      });

      const result = await service.summary('u-buyer', '1');

      expect(result.monthly).toEqual([
        {
          month: '2025-06',
          orders: 1,
          spendVnd: '1000',
          netSpendVnd: '0',
          couponSavingsVnd: '1500',
          depositsPaidVnd: '700',
          succeededPayments: 1,
          pendingRefundsVnd: '0',
          refunds: 0,
        },
      ]);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('MyFinanceService scoping', () => {
  it('carries the caller userId in every where clause before any sum runs', async () => {
    const { service, prisma } = makeService();

    await service.summary('u-buyer');

    expect(prisma.order.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({ by: ['status'], where: { userId: 'u-buyer' } }),
    );
    expect(prisma.order.aggregate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'u-buyer', status: { not: 'CANCELLED' } },
        _sum: { amountVnd: true, discountVnd: true },
      }),
    );
    expect(prisma.payment.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        by: ['status'],
        where: { order: { userId: 'u-buyer' } },
        _sum: { amountVnd: true },
        _count: { _all: true },
      }),
    );
    expect(prisma.refund.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        by: ['status'],
        where: { order: { userId: 'u-buyer' } },
        _sum: { amountVnd: true },
        _count: { _all: true },
      }),
    );
    expect(prisma.payment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { order: { userId: 'u-buyer' } }, take: 10 }),
    );
    // New customer-owned aggregates are all scoped to the same caller id.
    expect(prisma.order.aggregate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'u-buyer', status: { not: 'CANCELLED' }, tradeInCreditVnd: { not: null } },
      }),
    );
    expect(prisma.order.aggregate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'u-buyer', status: { in: ['DEPOSIT_PAID', 'ALLOCATED', 'DELIVERED'] } },
      }),
    );
    expect(prisma.tradeInRequest.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({ by: ['status'], where: { userId: 'u-buyer' } }),
    );
    expect(prisma.testDrive.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({ by: ['status'], where: { userId: 'u-buyer' } }),
    );
    expect(prisma.vehicleReview.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({ by: ['status'], where: { userId: 'u-buyer' } }),
    );
    expect(prisma.savedVehicle.count).toHaveBeenCalledWith({ where: { userId: 'u-buyer' } });
    expect(prisma.referral.aggregate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { referrerUserId: 'u-buyer', status: { in: ['QUALIFIED', 'REWARDED'] } },
      }),
    );
    expect(prisma.loyaltyRedemption.aggregate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'u-buyer' } }),
    );
    expect(prisma.loyaltyRedemption.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'u-buyer' }, take: 10 }),
    );
    expect(prisma.loyaltyRedemption.count).toHaveBeenCalledWith({
      where: expect.objectContaining({
        userId: 'u-buyer',
        coupon: {
          is: expect.objectContaining({
            status: 'ACTIVE',
            redemptions: { none: {} },
          }),
        },
        OR: [{ expiresAt: null }, { expiresAt: { gte: expect.any(Date) } }],
      }),
    });
    expect(prisma.refund.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { order: { userId: 'u-buyer' } }, take: 10 }),
    );
    expect(prisma.order.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'u-buyer' }, take: 10 }),
    );
    expect(prisma.couponRedemption.count).toHaveBeenCalledWith({ where: { userId: 'u-buyer' } });
  });
});

describe('MyFinanceService money status filters', () => {
  it('counts only SUCCEEDED payments toward deposits paid', async () => {
    const { service } = makeService({
      paymentGroups: [
        { status: 'SUCCEEDED', _sum: { amountVnd: 1500n }, _count: { _all: 2 } },
        { status: 'CREATED', _sum: { amountVnd: 700n }, _count: { _all: 1 } },
        { status: 'FAILED', _sum: { amountVnd: 900n }, _count: { _all: 1 } },
        { status: 'REFUND_PENDING', _sum: { amountVnd: null } },
      ],
    });

    const result = await service.summary('u-buyer');

    expect(result.totals.totalDepositsPaidVnd).toBe('1500');
    expect(result.paymentStatuses).toEqual([
      { status: 'SUCCEEDED', count: 2, amountVnd: '1500' },
      { status: 'CREATED', count: 1, amountVnd: '700' },
      { status: 'FAILED', count: 1, amountVnd: '900' },
      { status: 'REFUND_PENDING', count: 0, amountVnd: '0' },
    ]);
  });

  it('counts only REQUESTED refunds as pending and splits refund status totals', async () => {
    const { service } = makeService({
      refundGroups: [
        { status: 'REQUESTED', _sum: { amountVnd: 800n }, _count: { _all: 1 } },
        { status: 'PROCESSED', _sum: { amountVnd: 600n }, _count: { _all: 1 } },
        { status: 'REJECTED', _sum: { amountVnd: 100n }, _count: { _all: 1 } },
      ],
    });

    const result = await service.summary('u-buyer');

    expect(result.totals.pendingRefundsVnd).toBe('800');
    expect(result.refunds).toEqual({
      pendingCount: 1,
      pendingVnd: '800',
      processedCount: 1,
      processedVnd: '600',
      rejectedCount: 1,
      rejectedVnd: '100',
      totalCount: 3,
      totalVnd: '1500',
      byStatus: [
        { status: 'REQUESTED', count: 1, amountVnd: '800' },
        { status: 'PROCESSED', count: 1, amountVnd: '600' },
        { status: 'REJECTED', count: 1, amountVnd: '100' },
      ],
    });
  });
});

describe('MyFinanceService rich customer statistics', () => {
  it('summarizes ownership, trade-in, coupon savings and loyalty from scoped aggregates', async () => {
    const { service } = makeService({
      orderStatusGroups: [
        { status: 'DELIVERED', _count: { _all: 2 } },
        { status: 'DEPOSIT_PAID', _count: { _all: 1 } },
        { status: 'CANCELLED', _count: { _all: 1 } },
      ],
      tradeInTotals: { _sum: { tradeInCreditVnd: 45_000_000n }, _count: { _all: 1 } },
      tradeInRequestGroups: [
        { status: 'ACCEPTED', _count: { _all: 1 } },
        { status: 'SUBMITTED', _count: { _all: 2 } },
      ],
      testDriveGroups: [
        { status: 'COMPLETED', _count: { _all: 2 } },
        { status: 'CONFIRMED', _count: { _all: 1 } },
      ],
      reviewGroups: [
        { status: 'PUBLISHED', _count: { _all: 2 } },
        { status: 'HIDDEN', _count: { _all: 1 } },
      ],
      savedVehicles: 3,
      couponRedemptions: 4,
      paidOrderTotals: {
        _sum: { amountVnd: 150_000_000n, discountVnd: 5_000_000n },
        _count: { _all: 2 },
      },
      referralTotals: { _sum: { rewardVnd: 500_000n }, _count: { _all: 1 } },
      redemptionTotals: { _sum: { pointsCost: 300 }, _count: { _all: 1 } },
      vouchersAvailable: 12,
    });

    const result = await service.summary('u-buyer');

    expect(result.tradeIn).toEqual({
      totalCreditVnd: '45000000',
      ordersWithCredit: 1,
      byStatus: [
        { status: 'ACCEPTED', count: 1 },
        { status: 'SUBMITTED', count: 2 },
      ],
    });
    expect(result.ownership).toEqual({
      ownedVehicles: 2,
      activeOrders: 1,
      deliveredOrders: 2,
      cancelledOrders: 1,
      savedVehicles: 3,
      testDrives: {
        total: 3,
        byStatus: [
          { status: 'COMPLETED', count: 2 },
          { status: 'CONFIRMED', count: 1 },
        ],
      },
      reviews: {
        total: 3,
        published: 2,
        byStatus: [
          { status: 'PUBLISHED', count: 2 },
          { status: 'HIDDEN', count: 1 },
        ],
      },
    });
    expect(result.couponSavings).toEqual({ totalVnd: '0', redemptions: 4 });
    // Net paid spend 145_000_000 -> 1450 points; +2 published reviews * 50 = 100;
    // +1 qualified referral * 100 = 100 => lifetime 1650, tier GOLD, minus 300 redeemed.
    expect(result.loyalty).toMatchObject({
      tier: 'GOLD',
      tierLabel: 'Vàng',
      lifetimePoints: 1650,
      redeemedPoints: 300,
      points: 1350,
      spendVnd: '145000000',
      referralRewardsVnd: '500000',
      vouchersRedeemed: 1,
      vouchersAvailable: 12,
    });
    expect(result.loyalty.nextTier).toEqual({
      tier: 'PLATINUM',
      tierLabel: 'Bạch kim',
      requiredPoints: 3000,
      remainingPoints: 1350,
    });
    expect(result.loyalty.recentRedemptions).toEqual([]);
  });

  it('returns the 10 latest payments as money strings with the order status folded in', async () => {
    const recentPayments = Array.from({ length: 10 }, (_, i) =>
      payment(
        `p-${i + 1}`,
        `o-${i + 1}`,
        BigInt((i + 1) * 100),
        i % 2 === 0 ? 'SUCCEEDED' : 'CREATED',
        `2025-06-${String(10 + i).padStart(2, '0')}T09:00:00Z`,
        i % 3 === 0 ? 'DELIVERED' : 'DEPOSIT_PAID',
      ),
    );
    const { service, prisma } = makeService({ recentPayments });

    const result = await service.summary('u-buyer');

    expect(prisma.payment.findMany).toHaveBeenCalledWith({
      where: { order: { userId: 'u-buyer' } },
      select: {
        id: true,
        orderId: true,
        amountVnd: true,
        status: true,
        createdAt: true,
        order: { select: { status: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 10,
    });
    expect(result.recentPayments).toHaveLength(10);
    expect(result.recentPayments[0]).toEqual({
      id: 'p-1',
      orderId: 'o-1',
      orderStatus: 'DELIVERED',
      amountVnd: '100',
      status: 'SUCCEEDED',
      createdAt: new Date('2025-06-10T09:00:00Z'),
    });
    expect(result.recentPayments.map((row) => row.id)).toEqual(recentPayments.map((row) => row.id));
    expect(result.recentPayments.every((row) => typeof row.amountVnd === 'string')).toBe(true);
  });

  it('maps bounded recent refunds, orders and loyalty redemptions as BigInt-safe customer rows', async () => {
    const recentRefunds = [
      {
        id: 'r-1',
        orderId: 'o-1',
        amountVnd: 2_000_000n,
        status: 'REQUESTED',
        reason: 'Doi ke hoach',
        createdAt: new Date('2025-06-12T10:00:00Z'),
        order: { status: 'CANCELLED' },
      },
    ];
    const recentOrders = [
      {
        id: 'o-1',
        status: 'CANCELLED',
        amountVnd: 800_000_000n,
        discountVnd: 10_000_000n,
        depositVnd: 20_000_000n,
        tradeInCreditVnd: null,
        createdAt: new Date('2025-06-01T10:00:00Z'),
      },
    ];
    const recentRedemptions = [
      {
        id: 'lr-1',
        rewardKey: 'VOUCHER_1M',
        rewardLabel: 'Voucher 1 trieu',
        pointsCost: 300,
        couponCode: 'LV-ABC123',
        discountVnd: 1_000_000n,
        expiresAt: new Date('2099-01-01T00:00:00Z'),
        createdAt: new Date('2025-06-05T10:00:00Z'),
        coupon: {
          status: 'ACTIVE',
          endsAt: new Date('2099-01-01T00:00:00Z'),
          redemptions: [],
        },
      },
      {
        id: 'lr-2',
        rewardKey: 'VOUCHER_3M',
        rewardLabel: 'Voucher 3 trieu',
        pointsCost: 800,
        couponCode: 'LV-USED01',
        discountVnd: 3_000_000n,
        expiresAt: null,
        createdAt: new Date('2025-05-01T10:00:00Z'),
        coupon: {
          status: 'ACTIVE',
          endsAt: new Date('2099-01-01T00:00:00Z'),
          redemptions: [{ id: 'cr-1' }],
        },
      },
      {
        id: 'lr-3',
        rewardKey: 'VOUCHER_6M',
        rewardLabel: 'Voucher 6 trieu',
        pointsCost: 1500,
        couponCode: null,
        discountVnd: 6_000_000n,
        expiresAt: null,
        createdAt: new Date('2025-01-01T10:00:00Z'),
        coupon: null,
      },
    ];
    const { service, prisma } = makeService({ recentRefunds, recentOrders, recentRedemptions });

    const result = await service.summary('u-buyer');

    expect(prisma.refund.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { order: { userId: 'u-buyer' } },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
    );
    expect(prisma.order.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'u-buyer' },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
    );
    expect(result.recentRefunds).toEqual([
      {
        id: 'r-1',
        orderId: 'o-1',
        orderStatus: 'CANCELLED',
        amountVnd: '2000000',
        status: 'REQUESTED',
        reason: 'Doi ke hoach',
        createdAt: new Date('2025-06-12T10:00:00Z'),
      },
    ]);
    expect(result.recentOrders).toEqual([
      {
        id: 'o-1',
        status: 'CANCELLED',
        amountVnd: '800000000',
        discountVnd: '10000000',
        depositVnd: '20000000',
        tradeInCreditVnd: null,
        createdAt: new Date('2025-06-01T10:00:00Z'),
      },
    ]);
    expect(result.loyalty.recentRedemptions).toEqual([
      expect.objectContaining({ id: 'lr-1', status: 'AVAILABLE', discountVnd: '1000000' }),
      expect.objectContaining({ id: 'lr-2', status: 'USED', discountVnd: '3000000' }),
      expect.objectContaining({ id: 'lr-3', status: 'EXPIRED', discountVnd: '6000000' }),
    ]);
    // No PII or cross-user identifiers appear in the payload.
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain('buyer@autonova.vn');
    expect(serialized).not.toContain('passwordHash');
  });
});

describe('MyFinance module and controller wiring', () => {
  it('registers in MyFinanceModule and forwards the token sub as the scope - role never widens it', async () => {
    expect(MyFinanceModule).toBeDefined();

    const { service, prisma } = makeService();
    const controller = new MyFinanceController(service);

    await controller.summary(ADMIN, undefined);

    expect(prisma.order.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'u-admin' } }),
    );
    expect(prisma.order.aggregate).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ userId: 'u-admin' }) }),
    );
    expect(prisma.payment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { order: { userId: 'u-admin' } }, take: 10 }),
    );

    await controller.summary(BUYER, '6');
    expect(prisma.order.groupBy).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: { userId: 'u-buyer' } }),
    );
    expect(prisma.savedVehicle.count).toHaveBeenLastCalledWith({ where: { userId: 'u-buyer' } });
  });

  it('forwards the months query parameter and rejects invalid periods before querying', async () => {
    const { service, prisma } = makeService();
    const controller = new MyFinanceController(service);

    const result = await controller.summary(BUYER, '3');
    expect(result.months).toBe(3);
    expect(result.monthly).toHaveLength(3);

    prisma.order.groupBy.mockClear();
    await expect(controller.summary(BUYER, '25')).rejects.toMatchObject({ status: 400 });
    expect(prisma.order.groupBy).not.toHaveBeenCalled();
  });
});
