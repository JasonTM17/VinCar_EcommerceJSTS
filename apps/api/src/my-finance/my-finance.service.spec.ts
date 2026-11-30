import { PrismaService } from '../prisma/prisma.service';

import { MyFinanceController } from './my-finance.controller';
import { MyFinanceModule } from './my-finance.module';
import { MyFinanceService } from './my-finance.service';

const BUYER = { sub: 'u-buyer', email: 'buyer@autonova.vn', role: 'CUSTOMER' };
const ADMIN = { sub: 'u-admin', email: 'admin@autonova.vn', role: 'ADMIN' };

function order(status: string, amountVnd: bigint, discountVnd = 0n) {
  return { status, amountVnd, discountVnd };
}

function payment(id: string, orderId: string, amountVnd: bigint, status: string, createdAt: string, orderStatus: string) {
  return { id, orderId, amountVnd, status, createdAt: new Date(createdAt), order: { status: orderStatus } };
}

interface MockData {
  orders?: unknown[];
  paymentGroups?: unknown[];
  refundGroups?: unknown[];
  recentPayments?: unknown[];
}

/**
 * Builds the service over a fully mocked PrismaService; every delegate method
 * the service touches gets its own jest.fn so call assertions stay precise.
 */
function makeService(data: MockData = {}) {
  const prisma = {
    order: { findMany: jest.fn().mockResolvedValue(data.orders ?? []) },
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
      orders: [
        order('PENDING_DEPOSIT', 3000n, 200n),
        order('DEPOSIT_PAID', 1000n, 100n),
        order('DELIVERED', 4000n, 400n),
        order('CANCELLED', 5000n, 999n), // counted as cancelled, never as spend
      ],
    });

    const result = await service.summary('u-buyer');

    expect(result.totals).toEqual({
      orders: 4,
      activeOrders: 2, // PENDING_DEPOSIT + DEPOSIT_PAID; DELIVERED and CANCELLED are closed
      deliveredOrders: 1,
      cancelledOrders: 1,
      totalOrderValueVnd: '8000', // 3000 + 1000 + 4000; the cancelled 5000 never counts
      totalDepositsPaidVnd: '0',
      pendingRefundsVnd: '0',
      couponSavingsVnd: '700', // 200 + 100 + 400; the cancelled 999 never counts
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
});

describe('MyFinanceService scoping', () => {
  it('carries the caller userId in every where clause before any sum runs', async () => {
    const { service, prisma } = makeService();

    await service.summary('u-buyer');

    expect(prisma.order.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'u-buyer' }, take: 10_000 }),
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

    expect(prisma.order.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'u-admin' }, take: 10_000 }),
    );
    expect(prisma.payment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { order: { userId: 'u-admin' } }, take: 10 }),
    );

    await controller.summary(BUYER);
    expect(prisma.order.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: { userId: 'u-buyer' } }),
    );
  });
});
