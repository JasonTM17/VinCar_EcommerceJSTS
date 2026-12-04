import { PrismaService } from '../prisma/prisma.service';

import { MyFinanceController } from './my-finance.controller';
import { MyFinanceModule } from './my-finance.module';
import { MyFinanceService } from './my-finance.service';

const BUYER = { sub: 'u-buyer', email: 'buyer@autonova.vn', role: 'CUSTOMER' };
const ADMIN = { sub: 'u-admin', email: 'admin@autonova.vn', role: 'ADMIN' };

function payment(id: string, orderId: string, amountVnd: bigint, status: string, createdAt: string, orderStatus: string) {
  return { id, orderId, amountVnd, status, createdAt: new Date(createdAt), order: { status: orderStatus } };
}

interface MockData {
  orderStatusGroups?: unknown[];
  orderTotals?: { _sum: { amountVnd: bigint | null; discountVnd: bigint | null } };
  paymentGroups?: unknown[];
  refundGroups?: unknown[];
  recentPayments?: unknown[];
}

/**
 * Builds the service over a fully mocked PrismaService; every delegate method
 * the service touches gets its own jest.fn so call assertions stay precise.
 * The order delegate deliberately exposes only groupBy/aggregate — the
 * pre-aggregation implementation page-read order.findMany through a 10_000
 * row cap, so it cannot produce a summary from this double at all.
 */
function makeService(data: MockData = {}) {
  const prisma = {
    order: {
      groupBy: jest.fn().mockResolvedValue(data.orderStatusGroups ?? []),
      aggregate: jest.fn().mockResolvedValue(data.orderTotals ?? { _sum: { amountVnd: null, discountVnd: null } }),
    },
    payment: {
      groupBy: jest.fn().mockResolvedValue(data.paymentGroups ?? []),
      findMany: jest.fn().mockResolvedValue(data.recentPayments ?? []),
    },
    refund: { groupBy: jest.fn().mockResolvedValue(data.refundGroups ?? []) },
  } as unknown as PrismaService;
  return { service: new MyFinanceService(prisma), prisma };
}

describe('MyFinanceService.summary aggregation', () => {
  it('splits order counts by status and sums value and coupon savings over non-cancelled orders only', async () => {
    const { service } = makeService({
      orderStatusGroups: [
        { status: 'PENDING_DEPOSIT', _count: { _all: 1 } },
        { status: 'DEPOSIT_PAID', _count: { _all: 1 } },
        { status: 'DELIVERED', _count: { _all: 1 } },
        { status: 'CANCELLED', _count: { _all: 1 } },
      ],
      // Postgres sums over the non-CANCELLED rows only (the aggregate where
      // excludes them): 3000 + 1000 + 4000 value, 200 + 100 + 400 savings —
      // the cancelled 5000/999 never counts.
      orderTotals: { _sum: { amountVnd: 8_000n, discountVnd: 700n } },
    });

    const result = await service.summary('u-buyer');

    expect(result.totals).toEqual({
      orders: 4,
      activeOrders: 2, // PENDING_DEPOSIT + DEPOSIT_PAID; DELIVERED and CANCELLED are closed
      deliveredOrders: 1,
      cancelledOrders: 1,
      totalOrderValueVnd: '8000',
      totalDepositsPaidVnd: '0',
      pendingRefundsVnd: '0',
      couponSavingsVnd: '700',
    });
    expect(result.recentPayments).toEqual([]);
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
  });

  it('counts every order in full even past the old 10_000-row cap', async () => {
    // Fail-before proof: 12_345 grouped orders must all land in totals.orders.
    // The row slice used to stop at the newest 10_000, undercounting every
    // order-derived figure — and this double has no order.findMany to read at all.
    const { service, prisma } = makeService({
      orderStatusGroups: [
        { status: 'DELIVERED', _count: { _all: 10_000 } },
        { status: 'CANCELLED', _count: { _all: 2_000 } },
        { status: 'DEPOSIT_PAID', _count: { _all: 345 } },
      ],
      orderTotals: { _sum: { amountVnd: 98_765_432_100n, discountVnd: 1_234_567n } },
    });

    const result = await service.summary('u-buyer');

    expect((prisma.order as never as Record<string, unknown>).findMany).toBeUndefined();
    expect(result.totals.orders).toBe(12_345);
    expect(result.totals.deliveredOrders).toBe(10_000);
    expect(result.totals.cancelledOrders).toBe(2_000);
    expect(result.totals.activeOrders).toBe(345);
    expect(result.totals.totalOrderValueVnd).toBe('98765432100');
    expect(result.totals.couponSavingsVnd).toBe('1234567');
  });
});

describe('MyFinanceService scoping', () => {
  it('carries the caller userId in every where clause before any sum runs', async () => {
    const { service, prisma } = makeService();

    await service.summary('u-buyer');

    expect(prisma.order.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({ by: ['status'], where: { userId: 'u-buyer' } }),
    );
    // The spend sums exclude cancelled orders inside the aggregate where —
    // never by post-hoc JS filtering of a row slice.
    expect(prisma.order.aggregate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'u-buyer', status: { not: 'CANCELLED' } },
        _sum: { amountVnd: true, discountVnd: true },
      }),
    );
    // Payment/refund scope rides the order relation, never a post-hoc JS filter.
    expect(prisma.payment.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({ by: ['status'], where: { order: { userId: 'u-buyer' } }, _sum: { amountVnd: true } }),
    );
    expect(prisma.refund.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({ by: ['status'], where: { order: { userId: 'u-buyer' } }, _sum: { amountVnd: true } }),
    );
    expect(prisma.payment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { order: { userId: 'u-buyer' } }, take: 10 }),
    );
  });
});

describe('MyFinanceService money status filters', () => {
  it('counts only SUCCEEDED payments toward deposits paid', async () => {
    const { service } = makeService({
      paymentGroups: [
        { status: 'SUCCEEDED', _sum: { amountVnd: 1500n } },
        { status: 'CREATED', _sum: { amountVnd: 700n } }, // authorized but never captured
        { status: 'FAILED', _sum: { amountVnd: 900n } },
        { status: 'REFUND_PENDING', _sum: { amountVnd: null } }, // empty group must not break the sum
      ],
    });

    const result = await service.summary('u-buyer');

    expect(result.totals.totalDepositsPaidVnd).toBe('1500');
  });

  it('counts only REQUESTED refunds as pending', async () => {
    const { service } = makeService({
      refundGroups: [
        { status: 'REQUESTED', _sum: { amountVnd: 800n } },
        { status: 'APPROVED', _sum: { amountVnd: 600n } }, // already settled, no longer pending
        { status: 'REJECTED', _sum: { amountVnd: 100n } },
      ],
    });

    const result = await service.summary('u-buyer');

    expect(result.totals.pendingRefundsVnd).toBe('800');
  });
});

describe('MyFinanceService recentPayments', () => {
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
    // The mapping preserves the query order and every amount leaves as a string.
    expect(result.recentPayments.map((row) => row.id)).toEqual(recentPayments.map((row) => row.id));
    expect(result.recentPayments.every((row) => typeof row.amountVnd === 'string')).toBe(true);
  });
});

describe('MyFinance module and controller wiring', () => {
  it('registers in MyFinanceModule and forwards the token sub as the scope — role never widens it', async () => {
    expect(MyFinanceModule).toBeDefined();

    const { service, prisma } = makeService();
    const controller = new MyFinanceController(service);

    // An ADMIN calling me/finance is scoped to their own rows exactly like anyone else.
    await controller.summary(ADMIN);

    expect(prisma.order.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'u-admin' } }),
    );
    expect(prisma.order.aggregate).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ userId: 'u-admin' }) }),
    );
    expect(prisma.payment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { order: { userId: 'u-admin' } }, take: 10 }),
    );

    await controller.summary(BUYER);
    expect(prisma.order.groupBy).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: { userId: 'u-buyer' } }),
    );
  });
});
