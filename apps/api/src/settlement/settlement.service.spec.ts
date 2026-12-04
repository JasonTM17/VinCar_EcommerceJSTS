import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';

import { SettlementService } from './settlement.service';

type Tx = Prisma.TransactionClient;

function rule(id: string, dealerId: string | null, category: string, rateBps: number) {
  return { id, dealerId, category, rateBps, status: 'ACTIVE', createdAt: new Date() };
}

describe('SettlementService.resolveRateBps specificity', () => {
  const all = [
    rule('r-global-all', null, 'ALL', 100),
    rule('r-global-cat', null, 'SUV', 200),
    rule('r-dealer-all', 'd1', 'ALL', 300),
    rule('r-dealer-cat', 'd1', 'SUV', 400),
  ];

  function serviceWith(rules: unknown[]) {
    const findMany = jest.fn().mockResolvedValue(rules);
    const tx = { commissionRule: { findMany } } as never as Tx;
    return { service: new SettlementService({} as unknown as PrismaService, { record: jest.fn().mockResolvedValue(undefined) } as never), tx, findMany };
  }

  it('prefers dealer+category over dealer+ALL over global+category over global+ALL', async () => {
    const { service, tx } = serviceWith(all);
    await expect(service.resolveRateBps(tx, 'd1', 'SUV')).resolves.toBe(400);
  });

  it('falls back one specificity level at a time', async () => {
    const { service, tx } = serviceWith(all.filter((r) => r.id !== 'r-dealer-cat'));
    await expect(service.resolveRateBps(tx, 'd1', 'SUV')).resolves.toBe(300);

    const noDealer = serviceWith(all.filter((r) => r.dealerId !== 'd1'));
    await expect(noDealer.service.resolveRateBps(noDealer.tx, 'd1', 'SUV')).resolves.toBe(200);

    const globalOnly = serviceWith([all[0]]);
    await expect(globalOnly.service.resolveRateBps(globalOnly.tx, 'd1', 'SUV')).resolves.toBe(100);
  });

  it('returns 0 when no rule matches', async () => {
    const { service, tx } = serviceWith([]);
    await expect(service.resolveRateBps(tx, 'd1', 'SUV')).resolves.toBe(0);
  });

  it('only ever considers ACTIVE rules', async () => {
    const { service, tx, findMany } = serviceWith([]);
    await service.resolveRateBps(tx, 'd1', 'SUV');
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ status: 'ACTIVE' }) }));
  });
});

describe('SettlementService.accrueForOrder', () => {
  function makeTx(input: { rules?: unknown[]; config?: unknown; trim?: unknown }) {
    const ledgerCreate = jest.fn().mockResolvedValue({});
    const orderUpdate = jest.fn().mockResolvedValue({});
    const trimFindUnique = jest.fn().mockResolvedValue(input.trim ?? null);
    const tx = {
      ledgerEntry: { findFirst: jest.fn().mockResolvedValue(null), create: ledgerCreate },
      order: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'o1',
          dealerId: 'd1',
          quote: { config: input.config ?? {} },
        }),
        update: orderUpdate,
      },
      vehicleTrim: { findUnique: trimFindUnique },
      commissionRule: { findMany: jest.fn().mockResolvedValue(input.rules ?? []) },
    } as never as Tx;
    return { tx, ledgerCreate, orderUpdate, trimFindUnique };
  }

  it('computes commission with truncating BigInt division (999 VND at 1000 bps = 99, not 100)', async () => {
    // 999 * 1000 / 10_000 = 99.9 VND. BigInt division truncates toward zero, so
    // the platform charges 99 and the dealer keeps the sub-dong remainder.
    const { tx, ledgerCreate, orderUpdate } = makeTx({
      rules: [rule('r1', 'd1', 'SUV', 1000)],
      config: { trimId: 't1' },
      trim: { model: { category: 'SUV' } },
    });
    const service = new SettlementService({} as unknown as PrismaService, { record: jest.fn().mockResolvedValue(undefined) } as never);

    const result = await service.accrueForOrder(tx, { orderId: 'o1', dealerId: 'd1', netAmountVnd: 999n });

    expect(result).toEqual({ commissionRateBps: 1000, commissionVnd: 99n, dealerEarningVnd: 900n });
    expect(orderUpdate).toHaveBeenCalledWith({ where: { id: 'o1' }, data: { commissionRateBps: 1000, commissionVnd: 99n } });
    expect(ledgerCreate).toHaveBeenCalledWith({
      data: {
        dealerId: 'd1',
        orderId: 'o1',
        type: 'COMMISSION_ACCRUAL',
        direction: 'CREDIT',
        amountVnd: 900n,
        note: 'Commission accrual for order o1',
      },
    });
  });

  it('resolves the category through quote.config -> trim -> model.category', async () => {
    const { tx, trimFindUnique } = makeTx({
      rules: [rule('r1', 'd1', 'SUV', 1000)],
      config: { trimId: 't1' },
      trim: { model: { category: 'SUV' } },
    });
    const service = new SettlementService({} as unknown as PrismaService, { record: jest.fn().mockResolvedValue(undefined) } as never);

    const result = await service.accrueForOrder(tx, { orderId: 'o1', dealerId: 'd1', netAmountVnd: 10_000n });

    expect(trimFindUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 't1' } }));
    expect(result.commissionRateBps).toBe(1000);
  });

  it('falls back to category ALL when the quote has no trimId', async () => {
    const { tx, trimFindUnique } = makeTx({
      rules: [rule('r1', 'd1', 'ALL', 500)],
      config: {},
    });
    const service = new SettlementService({} as unknown as PrismaService, { record: jest.fn().mockResolvedValue(undefined) } as never);

    const result = await service.accrueForOrder(tx, { orderId: 'o1', dealerId: 'd1', netAmountVnd: 10_000n });

    expect(trimFindUnique).not.toHaveBeenCalled();
    expect(result).toEqual({ commissionRateBps: 500, commissionVnd: 500n, dealerEarningVnd: 9_500n });
  });

  it('is idempotent: an existing COMMISSION_ACCRUAL returns the stored snapshot without writing', async () => {
    const ledgerCreate = jest.fn();
    const orderUpdate = jest.fn();
    const tx = {
      ledgerEntry: {
        findFirst: jest.fn().mockResolvedValue({
          dealerId: 'd1',
          orderId: 'o1',
          type: 'COMMISSION_ACCRUAL',
          direction: 'CREDIT',
          amountVnd: 900n,
        }),
        create: ledgerCreate,
      },
      order: {
        findUnique: jest.fn().mockResolvedValue({ id: 'o1', commissionRateBps: 1000, commissionVnd: 99n }),
        update: orderUpdate,
      },
    } as never as Tx;
    const service = new SettlementService({} as unknown as PrismaService, { record: jest.fn().mockResolvedValue(undefined) } as never);

    const result = await service.accrueForOrder(tx, { orderId: 'o1', dealerId: 'd1', netAmountVnd: 999n });

    expect(result).toEqual({ commissionRateBps: 1000, commissionVnd: 99n, dealerEarningVnd: 900n });
    expect(ledgerCreate).not.toHaveBeenCalled();
    expect(orderUpdate).not.toHaveBeenCalled();
  });
});

describe('SettlementService.reverseForOrder', () => {
  const accrual = { id: 'le1', dealerId: 'd1', orderId: 'o1', type: 'COMMISSION_ACCRUAL', direction: 'CREDIT', amountVnd: 900n };

  function makeTx(withAccrual: boolean, withReversal: boolean) {
    const ledgerCreate = jest.fn().mockResolvedValue({});
    const tx = {
      ledgerEntry: {
        findFirst: jest.fn().mockImplementation(async ({ where }: { where: { type?: string; note?: string } }) => {
          if (where.type === 'COMMISSION_ACCRUAL') return withAccrual ? accrual : null;
          if (where.type === 'ADJUSTMENT') return withReversal ? { ...accrual, id: 'le2', type: 'ADJUSTMENT', direction: 'DEBIT' } : null;
          return null;
        }),
        create: ledgerCreate,
      },
    } as never as Tx;
    return { tx, ledgerCreate };
  }

  it('is a no-op when the order has no accrual to reverse', async () => {
    const { tx, ledgerCreate } = makeTx(false, false);
    const service = new SettlementService({} as unknown as PrismaService, { record: jest.fn().mockResolvedValue(undefined) } as never);
    await service.reverseForOrder(tx, 'o1');
    expect(ledgerCreate).not.toHaveBeenCalled();
  });

  it('is idempotent: an existing reversal marker prevents a second debit', async () => {
    const { tx, ledgerCreate } = makeTx(true, true);
    const service = new SettlementService({} as unknown as PrismaService, { record: jest.fn().mockResolvedValue(undefined) } as never);
    await service.reverseForOrder(tx, 'o1');
    expect(ledgerCreate).not.toHaveBeenCalled();
  });

  it('debits back the exact accrual amount with the canonical marker note', async () => {
    const { tx, ledgerCreate } = makeTx(true, false);
    const service = new SettlementService({} as unknown as PrismaService, { record: jest.fn().mockResolvedValue(undefined) } as never);
    await service.reverseForOrder(tx, 'o1', 'customer cancelled');
    expect(ledgerCreate).toHaveBeenCalledWith({
      data: {
        dealerId: 'd1',
        orderId: 'o1',
        type: 'ADJUSTMENT',
        direction: 'DEBIT',
        amountVnd: 900n,
        note: 'Reversal for order o1',
      },
    });
  });
});

describe('SettlementService.dealerBalance', () => {
  it('is credits minus debits', async () => {
    const groupBy = jest.fn().mockResolvedValue([
      { direction: 'CREDIT', _sum: { amountVnd: 1_000_000n } },
      { direction: 'DEBIT', _sum: { amountVnd: 100_000n } },
    ]);
    const prisma = { ledgerEntry: { groupBy } } as unknown as PrismaService;
    const service = new SettlementService(prisma, { record: jest.fn().mockResolvedValue(undefined) } as never);
    await expect(service.dealerBalance('d1')).resolves.toBe(900_000n);
  });
});

describe('SettlementService.createPayout', () => {
  function makePrisma(creditVnd: bigint, debitVnd: bigint, reserved: bigint[]) {
    const payoutCreate = jest.fn().mockResolvedValue({ id: 'po1', status: 'PENDING', dealerId: 'd1', amountVnd: 500_000n });
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      dealer: { findUnique: jest.fn().mockResolvedValue({ id: 'd1', name: 'Ha Noi EV' }) },
      ledgerEntry: {
        groupBy: jest.fn().mockResolvedValue([
          { direction: 'CREDIT', _sum: { amountVnd: creditVnd } },
          { direction: 'DEBIT', _sum: { amountVnd: debitVnd } },
        ]),
      },
      payout: {
        findMany: jest.fn().mockResolvedValue(reserved.map((amountVnd) => ({ amountVnd }))),
        create: payoutCreate,
      },
    };
    const prisma = {
      $transaction: jest.fn().mockImplementation(async (fn: (tx: unknown) => unknown) => fn(tx)),
    } as unknown as PrismaService;
    return { service: new SettlementService(prisma, { record: jest.fn().mockResolvedValue(undefined) } as never), payoutCreate };
  }

  it('pays out the ledger balance minus payouts already PENDING or APPROVED', async () => {
    // balance 900_000, two reserved payouts totalling 400_000 => 500_000 left
    const { service, payoutCreate } = makePrisma(1_000_000n, 100_000n, [300_000n, 100_000n]);
    await service.createPayout({ dealerId: 'd1', periodStart: '2025-01-01', periodEnd: '2025-01-31' });
    expect(payoutCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ dealerId: 'd1', amountVnd: 500_000n, status: 'PENDING' }),
      }),
    );
  });

  it('refuses when nothing is left after reserved payouts', async () => {
    // balance 100_000 but 300_000 already reserved => would overpay
    const { service, payoutCreate } = makePrisma(200_000n, 100_000n, [300_000n]);
    await expect(
      service.createPayout({ dealerId: 'd1', periodStart: '2025-01-01', periodEnd: '2025-01-31' }),
    ).rejects.toThrow('No balance available for payout');
    expect(payoutCreate).not.toHaveBeenCalled();
  });
});

describe('SettlementService payout transition claims', () => {
  const payout = { id: 'po1', dealerId: 'd1', amountVnd: 500_000n, status: 'APPROVED' };

  function makeTx(opts: { updateManyCount?: number; credit?: bigint; debit?: bigint; reserved?: bigint[] } = {}) {
    const ledgerCreate = jest.fn().mockResolvedValue({});
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      payout: {
        findUnique: jest.fn().mockResolvedValue(payout),
        findMany: jest.fn().mockResolvedValue((opts.reserved ?? []).map((amountVnd) => ({ amountVnd }))),
        updateMany: jest.fn().mockResolvedValue({ count: opts.updateManyCount ?? 1 }),
      },
      ledgerEntry: {
        groupBy: jest.fn().mockResolvedValue([
          { direction: 'CREDIT', _sum: { amountVnd: opts.credit ?? 600_000n } },
          { direction: 'DEBIT', _sum: { amountVnd: opts.debit ?? 0n } },
        ]),
        create: ledgerCreate,
      },
    };
    return { tx, ledgerCreate };
  }

  function makeService(tx: Record<string, unknown>) {
    const prisma = {
      $transaction: jest.fn().mockImplementation(async (fn: (tx: unknown) => unknown) => fn(tx)),
    } as unknown as PrismaService;
    return new SettlementService(prisma, { record: jest.fn().mockResolvedValue(undefined) } as never);
  }

  it('approve claims PENDING -> APPROVED and stamps the reviewer', async () => {
    const { tx } = makeTx();
    const service = makeService(tx);

    await service.approvePayout('admin-1', 'po1');

    expect(tx.payout.updateMany).toHaveBeenCalledWith({
      where: { id: 'po1', status: 'PENDING' },
      data: expect.objectContaining({ status: 'APPROVED', reviewedById: 'admin-1', reviewedAt: expect.any(Date) }),
    });
  });

  it('refuses to approve a payout that is not PENDING', async () => {
    const { tx } = makeTx({ updateManyCount: 0 });
    const service = makeService(tx);

    await expect(service.approvePayout('admin-1', 'po1')).rejects.toThrow('Payout is not PENDING');
  });

  it('refuses to approve a payout whose balance was reversed away after creation', async () => {
    // Cancellation reversal drained the ledger to 100_000; the 500_000 payout
    // can no longer be approved against money the dealer does not have.
    const { tx } = makeTx({ credit: 100_000n });
    const service = makeService(tx);

    await expect(service.approvePayout('admin-1', 'po1')).rejects.toThrow('exceeds available balance');
    expect(tx.payout.updateMany).not.toHaveBeenCalled();
  });

  it('pay claims APPROVED -> PAID and writes the debit ledger entry in the same transaction', async () => {
    const { tx, ledgerCreate } = makeTx();
    const service = makeService(tx);

    await service.payPayout('admin-1', 'po1');

    expect(ledgerCreate).toHaveBeenCalledWith({
      data: { dealerId: 'd1', type: 'PAYOUT', direction: 'DEBIT', amountVnd: 500_000n, payoutId: 'po1', note: 'Payout po1' },
    });
  });

  it('refuses to pay a payout that is not APPROVED and never writes a ledger entry', async () => {
    const { tx, ledgerCreate } = makeTx({ updateManyCount: 0 });
    const service = makeService(tx);

    await expect(service.payPayout('admin-1', 'po1')).rejects.toThrow('Payout is not APPROVED');
    expect(ledgerCreate).not.toHaveBeenCalled();
  });

  it('refuses to pay out money a reversal took away, even while still APPROVED', async () => {
    const { tx, ledgerCreate } = makeTx({ credit: 100_000n });
    const service = makeService(tx);

    await expect(service.payPayout('admin-1', 'po1')).rejects.toThrow('exceeds available balance');
    expect(ledgerCreate).not.toHaveBeenCalled();
    expect(tx.payout.updateMany).not.toHaveBeenCalled();
  });

  it('reject claims PENDING or APPROVED -> REJECTED and never creates a ledger entry', async () => {
    const updateMany = jest.fn().mockResolvedValue({ count: 1 });
    const payoutApi = { updateMany, findUnique: jest.fn().mockResolvedValue({ ...payout, status: 'REJECTED' }) };
    const prisma = { payout: payoutApi, $transaction: jest.fn(async (fn: (tx: unknown) => unknown) => fn({ payout: payoutApi })) } as unknown as PrismaService;
    const service = new SettlementService(prisma, { record: jest.fn().mockResolvedValue(undefined) } as never);

    await service.rejectPayout('admin-1', 'po1', 'duplicate request');

    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 'po1', status: { in: ['PENDING', 'APPROVED'] } },
      data: expect.objectContaining({ status: 'REJECTED', reviewedById: 'admin-1', note: 'duplicate request' }),
    });
  });

  it('refuses to reject a payout that is already PAID or REJECTED', async () => {
    const updateMany = jest.fn().mockResolvedValue({ count: 0 });
    const payoutApi = { updateMany, findUnique: jest.fn() };
    const prisma = { payout: payoutApi, $transaction: jest.fn(async (fn: (tx: unknown) => unknown) => fn({ payout: payoutApi })) } as unknown as PrismaService;
    const service = new SettlementService(prisma, { record: jest.fn().mockResolvedValue(undefined) } as never);

    await expect(service.rejectPayout('admin-1', 'po1')).rejects.toThrow(BadRequestException);
    await expect(service.rejectPayout('admin-1', 'po1')).rejects.toThrow('Payout cannot be rejected');
  });
});

describe('SettlementService.revenue', () => {
  it('aggregates the bounded window with every money field as a string', async () => {
    const order = (id: string, dealerId: string, dealerName: string, amountVnd: bigint, discountVnd: bigint, commissionVnd: bigint, createdAt: Date) => ({
      id,
      dealerId,
      dealer: { id: dealerId, name: dealerName },
      amountVnd,
      discountVnd,
      commissionVnd,
      createdAt,
    });
    const prisma = {
      order: {
        findMany: jest.fn().mockResolvedValue([
          order('o1', 'd1', 'Dealer One', 1_000_000n, 100_000n, 90_000n, new Date('2025-01-15T10:00:00Z')),
          order('o2', 'd1', 'Dealer One', 500_000n, 0n, 45_000n, new Date('2025-02-20T10:00:00Z')),
          order('o3', 'd2', 'Dealer Two', 2_000_000n, 0n, 0n, new Date('2025-01-05T10:00:00Z')),
        ]),
      },
      payment: { findMany: jest.fn().mockResolvedValue([{ amountVnd: 900_000n }]) },
      refund: { findMany: jest.fn().mockResolvedValue([{ amountVnd: 50_000n }]) },
      ledgerEntry: {
        findMany: jest.fn().mockResolvedValue([
          { type: 'COMMISSION_ACCRUAL', direction: 'CREDIT', amountVnd: 900_000n },
          { type: 'PAYOUT', direction: 'DEBIT', amountVnd: 400_000n },
        ]),
        groupBy: jest.fn().mockResolvedValue([
          { dealerId: 'd1', direction: 'CREDIT', _sum: { amountVnd: 900_000n } },
          { dealerId: 'd1', direction: 'DEBIT', _sum: { amountVnd: 400_000n } },
        ]),
      },
    } as unknown as PrismaService;
    const service = new SettlementService(prisma, { record: jest.fn().mockResolvedValue(undefined) } as never);

    const report = await service.revenue({ from: '2025-01-01T00:00:00.000Z', to: '2025-03-01T00:00:00.000Z' });

    expect(report.gmvVnd).toBe('3500000');
    expect(report.netRevenueVnd).toBe('3400000');
    expect(report.couponDiscountVnd).toBe('100000');
    expect(report.depositsCollectedVnd).toBe('900000');
    expect(report.refundsVnd).toBe('50000');
    // Platform commission comes from the order snapshots, NOT from the ledger
    // (a COMMISSION_ACCRUAL row stores the dealer's earning, not the commission).
    expect(report.commissionAccruedVnd).toBe('135000');
    // Dealer-side ledger flow in the window: accrual credits minus reversals.
    expect(report.dealerEarningsAccruedVnd).toBe('900000');
    expect(report.paidOutVnd).toBe('400000');
    expect(report.byMonth).toEqual([
      { month: '2025-01', orders: 2, gmvVnd: '3000000', netRevenueVnd: '2900000', commissionVnd: '90000' },
      { month: '2025-02', orders: 1, gmvVnd: '500000', netRevenueVnd: '500000', commissionVnd: '45000' },
    ]);
    // Top 50 by gmv, descending: Dealer Two (2M) before Dealer One (1.5M).
    expect(report.byDealer).toEqual([
      { dealerId: 'd2', dealerName: 'Dealer Two', orders: 1, gmvVnd: '2000000', commissionVnd: '0', balanceVnd: '0' },
      { dealerId: 'd1', dealerName: 'Dealer One', orders: 2, gmvVnd: '1500000', commissionVnd: '135000', balanceVnd: '500000' },
    ]);
    expect(prisma.order.findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 10_000 }));
  });

  it('clamps the window to 24 months', async () => {
    const prisma = {
      order: { findMany: jest.fn().mockResolvedValue([]) },
      payment: { findMany: jest.fn().mockResolvedValue([]) },
      refund: { findMany: jest.fn().mockResolvedValue([]) },
      ledgerEntry: { findMany: jest.fn().mockResolvedValue([]), groupBy: jest.fn().mockResolvedValue([]) },
    } as unknown as PrismaService;
    const service = new SettlementService(prisma, { record: jest.fn().mockResolvedValue(undefined) } as never);

    const report = await service.revenue({ from: '2020-01-01T00:00:00.000Z', to: '2025-01-01T00:00:00.000Z' });

    // A 5-year request is clamped to the 24 months before `to`.
    expect(report.from).toBe('2023-01-01T00:00:00.000Z');
    expect(report.to).toBe('2025-01-01T00:00:00.000Z');
    expect(prisma.order.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ createdAt: { gte: new Date('2023-01-01T00:00:00.000Z'), lte: new Date('2025-01-01T00:00:00.000Z') } }) }),
    );
  });
});
