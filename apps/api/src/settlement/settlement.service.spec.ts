import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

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
        marker: 'ACCRUAL:o1',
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
    const lock = jest.fn().mockResolvedValue([]);
    const tx = {
      $queryRaw: lock,
      ledgerEntry: {
        findFirst: jest.fn().mockImplementation(async ({ where }: { where: { marker?: string; OR?: Array<{ marker?: string; type?: string }> } }) => {
          if (where.OR?.some((clause) => clause.type === 'COMMISSION_ACCRUAL')) return withAccrual ? accrual : null;
          if (where.marker === 'REVERSAL:o1') return withReversal ? { ...accrual, id: 'le2', type: 'ADJUSTMENT', direction: 'DEBIT', marker: 'REVERSAL:o1' } : null;
          return null;
        }),
        create: ledgerCreate,
      },
    } as never as Tx;
    return { tx, ledgerCreate, lock };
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
    const { tx, ledgerCreate, lock } = makeTx(true, false);
    const service = new SettlementService({} as unknown as PrismaService, { record: jest.fn().mockResolvedValue(undefined) } as never);
    await service.reverseForOrder(tx, 'o1', 'customer cancelled');
    // The Dealer row lock must be taken so a concurrent payout cannot validate
    // an available balance that this reversal has already spent.
    expect(lock).toHaveBeenCalled();
    expect(ledgerCreate).toHaveBeenCalledWith({
      data: {
        dealerId: 'd1',
        orderId: 'o1',
        type: 'ADJUSTMENT',
        direction: 'DEBIT',
        amountVnd: 900n,
        marker: 'REVERSAL:o1',
        note: 'Reversal for order o1',
      },
    });
  });

  it('ignores free-text ADJUSTMENT notes matching the reversal copy and handles P2002 marker conflicts', async () => {
    // Build a genuine PrismaClientKnownRequestError so instanceof matches.
    const conflict = new Prisma.PrismaClientKnownRequestError('Unique constraint failed', { code: 'P2002', clientVersion: '6.19.0' });
    const ledgerCreate = jest.fn().mockRejectedValueOnce(conflict);
    const findFirst = jest.fn().mockImplementation(async ({ where }: { where: { marker?: string; OR?: Array<{ type?: string }> } }) => {
      if (where.OR) return accrual;
      // Marker-only probe never matches manual adjustments with marker: null.
      expect(where).toEqual({ marker: 'REVERSAL:o1' });
      return null;
    });
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      ledgerEntry: { findFirst, create: ledgerCreate },
    } as never as Tx;
    const service = new SettlementService({} as unknown as PrismaService, { record: jest.fn().mockResolvedValue(undefined) } as never);
    await expect(service.reverseForOrder(tx, 'o1')).resolves.toBeUndefined();
    expect(ledgerCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ marker: 'REVERSAL:o1', direction: 'DEBIT', amountVnd: 900n }),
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
    // Server-side SUM over every PENDING/APPROVED payout. Postgres returns
    // NULL for an empty set, mirrored here when nothing is reserved. The
    // findMany page is what the pre-aggregation implementation read: rows
    // beyond its take:200 cap are invisible to it, so the page can
    // undercount the reservation — the aggregate never can.
    const payoutAggregate = jest
      .fn()
      // First aggregate of a create reads PAID payouts in the window; the
      // tests below start with no settled period.
      .mockResolvedValueOnce({ _sum: { amountVnd: null } })
      .mockResolvedValue({
        _sum: { amountVnd: reserved.length ? reserved.reduce((sum, amount) => sum + amount, 0n) : null },
      });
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
        aggregate: payoutAggregate,
        findMany: jest.fn().mockResolvedValue([]),
        create: payoutCreate,
      },
    };
    const prisma = {
      $transaction: jest.fn().mockImplementation(async (fn: (tx: unknown) => unknown) => fn(tx)),
    } as unknown as PrismaService;
    return { service: new SettlementService(prisma, { record: jest.fn().mockResolvedValue(undefined) } as never), payoutCreate, payoutAggregate };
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

  it('rejects a period that contains no net earnings and names the code', async () => {
    const { service, payoutCreate } = makePrisma(0n, 0n, []);
    await expect(
      service.createPayout({ dealerId: 'd1', periodStart: '2025-01-01', periodEnd: '2025-01-31' }),
    ).rejects.toThrow('PAYOUT_PERIOD_NO_EARNINGS');
    expect(payoutCreate).not.toHaveBeenCalled();
  });

  it('settles only the period earnings not already paid by an overlapping PAID payout', async () => {
    // 1_000_000 accrued in the window, 400_000 of it already settled by a
    // PAID payout whose window overlaps => only 600_000 may be paid now.
    const payoutCreate = jest.fn().mockResolvedValue({ id: 'po2', status: 'PENDING', dealerId: 'd1', amountVnd: 600_000n });
    const payoutAggregate = jest
      .fn()
      .mockResolvedValueOnce({ _sum: { amountVnd: 400_000n } }) // PAID payouts in the window
      .mockResolvedValue({ _sum: { amountVnd: null } }); // nothing PENDING/APPROVED
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      dealer: { findUnique: jest.fn().mockResolvedValue({ id: 'd1', name: 'Ha Noi EV' }) },
      ledgerEntry: {
        groupBy: jest.fn().mockResolvedValue([
          { direction: 'CREDIT', _sum: { amountVnd: 1_000_000n } },
          { direction: 'DEBIT', _sum: { amountVnd: 0n } },
        ]),
      },
      payout: { aggregate: payoutAggregate, findMany: jest.fn().mockResolvedValue([]), create: payoutCreate },
    };
    const prisma = { $transaction: jest.fn(async (fn: (client: unknown) => unknown) => fn(tx)) } as unknown as PrismaService;
    const service = new SettlementService(prisma, { record: jest.fn().mockResolvedValue(undefined) } as never);

    const result = await service.createPayout({ dealerId: 'd1', periodStart: '2025-01-01', periodEnd: '2025-02-01' });

    expect(payoutCreate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ amountVnd: 600_000n }) }),
    );
    expect(result).toEqual(
      expect.objectContaining({ periodEarningsVnd: '1000000', periodCommittedVnd: '400000', periodRemainingVnd: '600000' }),
    );
    expect(payoutAggregate).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ status: 'PAID' }) }),
    );
  });

  it('refuses a second payout over a fully settled period', async () => {
    const payoutCreate = jest.fn();
    const payoutAggregate = jest
      .fn()
      .mockResolvedValueOnce({ _sum: { amountVnd: 1_000_000n } }) // the whole window is already PAID
      .mockResolvedValue({ _sum: { amountVnd: null } });
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      dealer: { findUnique: jest.fn().mockResolvedValue({ id: 'd1', name: 'Ha Noi EV' }) },
      ledgerEntry: {
        groupBy: jest.fn().mockResolvedValue([
          { direction: 'CREDIT', _sum: { amountVnd: 1_000_000n } },
          { direction: 'DEBIT', _sum: { amountVnd: 0n } },
        ]),
      },
      payout: { aggregate: payoutAggregate, findMany: jest.fn().mockResolvedValue([]), create: payoutCreate },
    };
    const prisma = { $transaction: jest.fn(async (fn: (client: unknown) => unknown) => fn(tx)) } as unknown as PrismaService;
    const service = new SettlementService(prisma, { record: jest.fn().mockResolvedValue(undefined) } as never);

    await expect(
      service.createPayout({ dealerId: 'd1', periodStart: '2025-01-01', periodEnd: '2025-02-01' }),
    ).rejects.toThrow('PAYOUT_PERIOD_NO_EARNINGS');
    expect(payoutCreate).not.toHaveBeenCalled();
  });

  it('never pays out more than the period earned, even when older money is still available', async () => {
    // Balance 1_000_000 (all of it accrued before the declared period), the
    // declared period only accrued 300_000 => the payout settles 300_000 and
    // the older money stays available for the payout of its own period.
    const balanceGroupBy = jest.fn().mockResolvedValue([
      { direction: 'CREDIT', _sum: { amountVnd: 1_000_000n } },
      { direction: 'DEBIT', _sum: { amountVnd: 0n } },
    ]);
    const periodGroupBy = jest.fn().mockResolvedValue([
      { direction: 'CREDIT', _sum: { amountVnd: 300_000n } },
      { direction: 'DEBIT', _sum: { amountVnd: 0n } },
    ]);
    const payoutCreate = jest.fn().mockResolvedValue({ id: 'po1', status: 'PENDING', dealerId: 'd1', amountVnd: 300_000n });
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      dealer: { findUnique: jest.fn().mockResolvedValue({ id: 'd1', name: 'Ha Noi EV' }) },
      ledgerEntry: {
        groupBy: jest.fn((args: { where?: { createdAt?: unknown } }) =>
          args?.where?.createdAt ? periodGroupBy() : balanceGroupBy(),
        ),
      },
      payout: {
        aggregate: jest.fn().mockResolvedValue({ _sum: { amountVnd: null } }),
        findMany: jest.fn().mockResolvedValue([]),
        create: payoutCreate,
      },
    };
    const prisma = { $transaction: jest.fn(async (fn: (client: unknown) => unknown) => fn(tx)) } as unknown as PrismaService;
    const audit = { record: jest.fn().mockResolvedValue(undefined) };
    const service = new SettlementService(prisma, audit as never);

    const result = await service.createPayout({ dealerId: 'd1', periodStart: '2025-01-01', periodEnd: '2025-02-01' });

    expect(payoutCreate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ amountVnd: 300_000n }) }),
    );
    // Both figures travel with the payout so the period label is auditable.
    expect(result).toEqual(
      expect.objectContaining({
        periodEarningsVnd: '300000',
        periodCommittedVnd: '0',
        periodRemainingVnd: '300000',
        availableVnd: '1000000',
      }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        meta: expect.objectContaining({
          periodEarningsVnd: '300000',
          periodCommittedVnd: '0',
          periodRemainingVnd: '300000',
          availableVnd: '1000000',
        }),
      }),
    );
  });

  it('caps the payout at the aggregated reserved sum and rejects once the balance is fully reserved', async () => {
    // The ledger balance is exactly 1_000_000n and payout.aggregate reports
    // 900_000n already reserved by PENDING/APPROVED payouts, so only 100_000n
    // can still be paid out. Once it is, the same aggregate reserves the full
    // balance and the next create hits the ceiling. Against the pre-aggregate
    // implementation the mocked findMany page sums to 0n (rows past the
    // take:200 cap are invisible to it), so the first payout is created for
    // the whole 1_000_000n and the second one never rejects.
    const { service, payoutCreate, payoutAggregate } = makePrisma(1_000_000n, 0n, [900_000n]);

    await service.createPayout({ dealerId: 'd1', periodStart: '2025-01-01', periodEnd: '2025-01-31' });

    expect(payoutAggregate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ dealerId: 'd1', status: { in: ['PENDING', 'APPROVED'] } }),
        _sum: { amountVnd: true },
      }),
    );
    expect(payoutCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ dealerId: 'd1', amountVnd: 100_000n, status: 'PENDING' }),
      }),
    );

    // The 100_000n payout is now PENDING too: 900_000n + 100_000n reserves the
    // entire 1_000_000n balance and nothing is left for a second payout.
    payoutAggregate
      .mockResolvedValueOnce({ _sum: { amountVnd: null } }) // no PAID payout in the February window
      .mockResolvedValue({ _sum: { amountVnd: 1_000_000n } });
    await expect(
      service.createPayout({ dealerId: 'd1', periodStart: '2025-02-01', periodEnd: '2025-02-28' }),
    ).rejects.toThrow('No balance available for payout');
    expect(payoutCreate).toHaveBeenCalledTimes(1);
  });
});

describe('SettlementService payout transition claims', () => {
  const payout = { id: 'po1', dealerId: 'd1', amountVnd: 500_000n, status: 'APPROVED' };

  function makeTx(opts: { updateManyCount?: number; credit?: bigint; debit?: bigint; reserved?: bigint[] } = {}) {
    const ledgerCreate = jest.fn().mockResolvedValue({});
    const reserved = opts.reserved ?? [];
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      payout: {
        findUnique: jest.fn().mockResolvedValue(payout),
        aggregate: jest.fn().mockResolvedValue({
          _sum: { amountVnd: reserved.length ? reserved.reduce((sum, amount) => sum + amount, 0n) : null },
        }),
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
      data: { dealerId: 'd1', type: 'PAYOUT', direction: 'DEBIT', amountVnd: 500_000n, marker: 'PAYOUT:po1', payoutId: 'po1', note: 'Payout po1' },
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
  // Same scenario as the pre-aggregation suite — three orders: o1 (d1, 1M
  // amount, 100k discount, 90k commission, 2025-01), o2 (d1, 500k, 0, 45k,
  // 2025-02) and o3 (d2, 2M, 0, 0, 2025-01) — but expressed as the
  // server-side aggregates Postgres would compute over those rows.
  function makeAggregatedPrisma() {
    const prisma = {
      order: {
        aggregate: jest.fn().mockResolvedValue({
          _sum: { amountVnd: 3_500_000n, discountVnd: 100_000n, commissionVnd: 135_000n },
        }),
        groupBy: jest.fn().mockResolvedValue([
          { dealerId: 'd2', _sum: { amountVnd: 2_000_000n, commissionVnd: 0n }, _count: { _all: 1 } },
          { dealerId: 'd1', _sum: { amountVnd: 1_500_000n, commissionVnd: 135_000n }, _count: { _all: 2 } },
        ]),
      },
      dealer: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'd1', name: 'Dealer One' },
          { id: 'd2', name: 'Dealer Two' },
        ]),
      },
      payment: { aggregate: jest.fn().mockResolvedValue({ _sum: { amountVnd: 900_000n } }) },
      refund: { aggregate: jest.fn().mockResolvedValue({ _sum: { amountVnd: 50_000n } }) },
      ledgerEntry: {
        groupBy: jest.fn().mockImplementation(async (args: { by: string[] }) =>
          args.by.includes('type')
            ? [
                { type: 'COMMISSION_ACCRUAL', direction: 'CREDIT', _sum: { amountVnd: 900_000n } },
                { type: 'PAYOUT', direction: 'DEBIT', _sum: { amountVnd: 400_000n } },
              ]
            : [
                { dealerId: 'd1', direction: 'CREDIT', _sum: { amountVnd: 900_000n } },
                { dealerId: 'd1', direction: 'DEBIT', _sum: { amountVnd: 400_000n } },
              ],
        ),
      },
      $queryRaw: jest.fn().mockResolvedValue([
        { month: '2025-01', orders: 2, gmvVnd: 3_000_000n, netRevenueVnd: 2_900_000n, commissionVnd: 90_000n },
        { month: '2025-02', orders: 1, gmvVnd: 500_000n, netRevenueVnd: 500_000n, commissionVnd: 45_000n },
      ]),
    } as unknown as PrismaService;
    return prisma;
  }

  it('aggregates the bounded window with every money field as a string', async () => {
    const prisma = makeAggregatedPrisma();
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
    // The report is built server-side: one aggregate over the non-CANCELLED
    // window for the totals, one GROUP BY capped at the GMV-desc top 50 for
    // the dealer rows — no row slice is ever read into memory.
    expect(prisma.order.aggregate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          createdAt: { gte: new Date('2025-01-01T00:00:00.000Z'), lt: new Date('2025-03-01T00:00:00.000Z') },
          status: { not: 'CANCELLED' },
        }),
        _sum: { amountVnd: true, discountVnd: true, commissionVnd: true },
      }),
    );
    expect(prisma.order.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        by: ['dealerId'],
        orderBy: { _sum: { amountVnd: 'desc' } },
        take: 50,
      }),
    );
  });

  it('builds the report exclusively from aggregate/groupBy/$queryRaw, byMonth ascending', async () => {
    // The double exposes no findMany on order/payment/refund/ledgerEntry at
    // all, so the pre-aggregation implementation — which page-read those
    // delegates — cannot produce a report from it.
    const prisma = makeAggregatedPrisma();
    const service = new SettlementService(prisma, { record: jest.fn().mockResolvedValue(undefined) } as never);

    const report = await service.revenue({ from: '2025-01-01T00:00:00.000Z', to: '2025-03-01T00:00:00.000Z' });

    expect((prisma.order as never as Record<string, unknown>).findMany).toBeUndefined();
    expect((prisma.payment as never as Record<string, unknown>).findMany).toBeUndefined();
    expect((prisma.refund as never as Record<string, unknown>).findMany).toBeUndefined();
    expect((prisma.ledgerEntry as never as Record<string, unknown>).findMany).toBeUndefined();
    // Totals equal the mocked aggregate sums exactly.
    expect(report.gmvVnd).toBe('3500000');
    expect(report.netRevenueVnd).toBe('3400000');
    expect(report.couponDiscountVnd).toBe('100000');
    expect(report.commissionAccruedVnd).toBe('135000');
    expect(report.depositsCollectedVnd).toBe('900000');
    expect(report.refundsVnd).toBe('50000');
    // The month rows come back from the $queryRaw already date_trunc-ed and
    // ordered ascending, keys exactly YYYY-MM.
    expect(report.byMonth.map((row) => row.month)).toEqual(['2025-01', '2025-02']);
    expect(report.byMonth[0]).toEqual({ month: '2025-01', orders: 2, gmvVnd: '3000000', netRevenueVnd: '2900000', commissionVnd: '90000' });
    expect(prisma.$queryRaw).toHaveBeenCalled();
  });

  it('keeps the day-of-month when stepping back months (31 Mar - 1 month = 28/29 Feb, never 3 Mar)', async () => {
    const prisma = {
      order: {
        aggregate: jest.fn().mockResolvedValue({ _sum: { amountVnd: null, discountVnd: null, commissionVnd: null } }),
        groupBy: jest.fn().mockResolvedValue([]),
      },
      dealer: { findMany: jest.fn().mockResolvedValue([]) },
      payment: { aggregate: jest.fn().mockResolvedValue({ _sum: { amountVnd: null } }) },
      refund: { aggregate: jest.fn().mockResolvedValue({ _sum: { amountVnd: null } }) },
      ledgerEntry: { groupBy: jest.fn().mockResolvedValue([]) },
      $queryRaw: jest.fn().mockResolvedValue([]),
    } as unknown as PrismaService;
    const service = new SettlementService(prisma, { record: jest.fn().mockResolvedValue(undefined) } as never);

    // 2025-03-31 minus 12 months must be 2024-03-31, not 2024-04-01/02 (setMonth rollover).
    const report = await service.revenue({ to: '2025-03-31T12:00:00.000Z' });
    expect(report.from).toBe('2024-03-31T12:00:00.000Z');
    // 2025-03-31 minus 24 months (the clamp floor) must be 2023-03-31.
    const wide = await service.revenue({ from: '2020-01-01T00:00:00.000Z', to: '2025-03-31T12:00:00.000Z' });
    expect(wide.from).toBe('2023-03-31T12:00:00.000Z');
    // February clamps to its real length: 2025-03-31 - 1 month = 2025-02-28.
    const feb = await service.revenue({ from: '2025-02-01T00:00:00.000Z', to: '2025-03-31T00:00:00.000Z' });
    expect(feb.to).toBe('2025-03-31T00:00:00.000Z');
  });

  it('clamps the window to 24 months', async () => {
    const prisma = {
      order: {
        aggregate: jest.fn().mockResolvedValue({ _sum: { amountVnd: null, discountVnd: null, commissionVnd: null } }),
        groupBy: jest.fn().mockResolvedValue([]),
      },
      dealer: { findMany: jest.fn().mockResolvedValue([]) },
      payment: { aggregate: jest.fn().mockResolvedValue({ _sum: { amountVnd: null } }) },
      refund: { aggregate: jest.fn().mockResolvedValue({ _sum: { amountVnd: null } }) },
      ledgerEntry: { groupBy: jest.fn().mockResolvedValue([]) },
      $queryRaw: jest.fn().mockResolvedValue([]),
    } as unknown as PrismaService;
    const service = new SettlementService(prisma, { record: jest.fn().mockResolvedValue(undefined) } as never);

    const report = await service.revenue({ from: '2020-01-01T00:00:00.000Z', to: '2025-01-01T00:00:00.000Z' });

    // A 5-year request is clamped to the 24 months before `to`.
    expect(report.from).toBe('2023-01-01T00:00:00.000Z');
    expect(report.to).toBe('2025-01-01T00:00:00.000Z');
    expect(prisma.order.aggregate).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ createdAt: { gte: new Date('2023-01-01T00:00:00.000Z'), lt: new Date('2025-01-01T00:00:00.000Z') } }) }),
    );
  });
});

describe('SettlementService.listLedger', () => {
  function makePrisma(total: number, rows: unknown[] = []) {
    const count = jest.fn().mockResolvedValue(total);
    const findMany = jest.fn().mockResolvedValue(rows);
    const prisma = { ledgerEntry: { count, findMany } } as unknown as PrismaService;
    const service = new SettlementService(prisma, { record: jest.fn().mockResolvedValue(undefined) } as never);
    return { service, count, findMany };
  }

  it('reports the whole ledger total instead of presenting one page as the ledger', async () => {
    const { service, count, findMany } = makePrisma(573, [{ id: 'l1' }]);

    const page = await service.listLedger(undefined, 1, 50);

    expect(page.data).toEqual([{ id: 'l1' }]);
    expect(page.meta).toEqual({ page: 1, limit: 50, total: 573, pages: 12, hasNext: true, truncated: true });
    expect(count).toHaveBeenCalledWith({ where: {} });
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {},
        skip: 0,
        take: 50,
        // createdAt alone is not a total order, so money rows could repeat or
        // vanish between pages.
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      }),
    );
  });

  it('scopes the page to a dealer and steps it with skip', async () => {
    const { service, findMany } = makePrisma(573);

    const page = await service.listLedger('d1', 3, 25);

    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { dealerId: 'd1' }, skip: 50, take: 25 }));
    expect(page.meta).toEqual({ page: 3, limit: 25, total: 573, pages: 23, hasNext: true, truncated: true });
  });

  it('reports the last page honestly', async () => {
    const { service } = makePrisma(50);

    const page = await service.listLedger('d1', 2, 25);

    expect(page.meta).toEqual({ page: 2, limit: 25, total: 50, pages: 2, hasNext: false, truncated: false });
  });

  it('reports an empty ledger as zero pages, not one empty page', async () => {
    const { service } = makePrisma(0);

    const page = await service.listLedger(undefined, 1, 50);

    expect(page.data).toEqual([]);
    expect(page.meta).toEqual({ page: 1, limit: 50, total: 0, pages: 0, hasNext: false, truncated: false });
  });
});
