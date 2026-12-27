import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { convertBigInts } from '../common/bigint.interceptor';
import {
  generateReferralCode,
  maskReferralDisplayName,
  REFERRAL_ERRORS,
  REFERRAL_REWARD_VND,
  ReferralService,
} from './referral.service';

function makeService(prisma: Record<string, any>) {
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const notifications = { notify: jest.fn().mockResolvedValue({}) };
  const service = new ReferralService(prisma as never, audit as never, notifications as never);
  return { service, audit, notifications };
}

class FixedCodeReferralService extends ReferralService {
  constructor(
    prisma: never,
    audit: never,
    private readonly codes: string[],
  ) {
    super(prisma, audit, { notify: jest.fn().mockResolvedValue({}) } as never);
  }

  protected override generateCode(): string {
    return this.codes.shift() ?? 'LV-ZZZZZZ';
  }
}

function makeMinePrisma(userFindUnique: jest.Mock, updateMany?: jest.Mock) {
  return {
    user: {
      findUnique: userFindUnique,
      updateMany: updateMany ?? jest.fn().mockResolvedValue({ count: 1 }),
    },
    referral: {
      findMany: jest.fn().mockResolvedValue([]),
      groupBy: jest.fn().mockResolvedValue([]),
    },
  };
}

const p2002 = new Prisma.PrismaClientKnownRequestError('Unique constraint failed', { code: 'P2002', clientVersion: '6.19.0' });

describe('referral code generation and masking', () => {
  it('generates strict LV-XXXXXX codes from the unambiguous alphabet', () => {
    expect(generateReferralCode(() => 0)).toBe('LV-AAAAAA');
    expect(generateReferralCode()).toMatch(/^LV-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
  });

  it('masks Vietnamese names as family name + initials + masked given name', () => {
    expect(maskReferralDisplayName('Nguyễn Văn An')).toBe('Nguyễn V. A***');
    expect(maskReferralDisplayName('Trần Thị Bích Ngọc')).toBe('Trần T. B. N***');
    expect(maskReferralDisplayName('Nguyễn An')).toBe('Nguyễn A***');
    expect(maskReferralDisplayName('An')).toBe('A***');
    expect(maskReferralDisplayName('Nguyễn Văn An')).not.toContain('Văn');
  });

  it('retries a generated-code unique collision instead of overwriting another user', async () => {
    const userFindUnique = jest.fn().mockResolvedValueOnce({ id: 'u1', referralCode: null });
    const updateMany = jest.fn().mockRejectedValueOnce(p2002).mockResolvedValueOnce({ count: 1 });
    const prisma = makeMinePrisma(userFindUnique, updateMany);
    const audit = { record: jest.fn() };
    const service = new FixedCodeReferralService(prisma as never, audit as never, ['LV-AAAAAA', 'LV-BBBBBB']);

    const result = await service.mine('u1');

    expect(result.referralCode).toBe('LV-BBBBBB');
    expect(updateMany).toHaveBeenNthCalledWith(1, { where: { id: 'u1', referralCode: null }, data: { referralCode: 'LV-AAAAAA' } });
    expect(updateMany).toHaveBeenNthCalledWith(2, { where: { id: 'u1', referralCode: null }, data: { referralCode: 'LV-BBBBBB' } });
  });

  it('reuses the code a concurrent first read minted for the same user', async () => {
    const userFindUnique = jest
      .fn()
      .mockResolvedValueOnce({ id: 'u1', referralCode: null })
      .mockResolvedValueOnce({ referralCode: 'LV-EXIST1' });
    const updateMany = jest.fn().mockResolvedValue({ count: 0 });
    const prisma = makeMinePrisma(userFindUnique, updateMany);
    const audit = { record: jest.fn() };
    const service = new FixedCodeReferralService(prisma as never, audit as never, ['LV-NEW001']);

    const result = await service.mine('u1');

    expect(result.referralCode).toBe('LV-EXIST1');
    expect(updateMany).toHaveBeenCalledTimes(1);
  });
});

describe('ReferralService.validate', () => {
  it('canonicalizes lowercase input and returns only a masked referrer display name', async () => {
    const findUnique = jest.fn().mockResolvedValue({ id: 'secret-user-id', email: 'secret@example.com', name: 'Nguyễn Văn An' });
    const { service } = makeService({ user: { findUnique } });

    const result = await service.validate('lv-abc123');

    expect(findUnique).toHaveBeenCalledWith({ where: { referralCode: 'LV-ABC123' }, select: { name: true } });
    expect(result).toEqual({ valid: true, referrerDisplayName: 'Nguyễn V. A***' });
    expect(JSON.stringify(result)).not.toContain('secret-user-id');
    expect(JSON.stringify(result)).not.toContain('secret@example.com');
    expect(JSON.stringify(result)).not.toContain('Văn');
  });

  it('answers invalid:false for an unknown code without exposing whether a similar user exists', async () => {
    const findUnique = jest.fn().mockResolvedValue(null);
    const { service } = makeService({ user: { findUnique } });

    await expect(service.validate('LV-NOPE42')).resolves.toEqual({ valid: false });
  });

  it('rejects malformed codes with the Vietnamese machine-prefixed error', async () => {
    const { service } = makeService({ user: { findUnique: jest.fn() } });

    await expect(service.validate('HELLO')).rejects.toThrow(REFERRAL_ERRORS.invalidFormat);
  });
});

describe('ReferralService.createForOrder', () => {
  function makeCreateTx(overrides: Record<string, any> = {}) {
    return {
      user: { findUnique: jest.fn().mockResolvedValue({ id: 'referrer-1' }) },
      referral: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 'ref-1' }),
      },
      ...overrides,
    };
  }

  it('creates a normalized PENDING credit referral linked to the referee order', async () => {
    const tx = makeCreateTx();
    const { service, audit } = makeService({});

    await service.createForOrder(tx as never, { code: 'lv-abc123', orderId: 'ord-1', refereeUserId: 'referee-1' });

    expect(tx.user.findUnique).toHaveBeenCalledWith({ where: { referralCode: 'LV-ABC123' }, select: { id: true } });
    expect(tx.referral.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        referrerUserId: 'referrer-1',
        refereeUserId: 'referee-1',
        orderId: 'ord-1',
        code: 'LV-ABC123',
        status: 'PENDING',
        rewardType: 'CREDIT',
        rewardVnd: 0n,
      }),
    });
    expect(audit.record).toHaveBeenCalledWith(tx, expect.objectContaining({ action: 'REFERRAL_CREATED', resource: 'Referral', resourceId: 'ref-1' }));
  });

  it('rejects self-referral with a 400 before creating anything', async () => {
    const tx = makeCreateTx({ user: { findUnique: jest.fn().mockResolvedValue({ id: 'same-user' }) } });
    const { service } = makeService({});

    const error = await service.createForOrder(tx as never, { code: 'LV-ABC123', orderId: 'ord-1', refereeUserId: 'same-user' }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as BadRequestException).getStatus()).toBe(400);
    expect((error as BadRequestException).message).toBe(REFERRAL_ERRORS.selfReferral);
    expect(tx.referral.create).not.toHaveBeenCalled();
  });

  it('rejects a second referral for the same referee even with a different code', async () => {
    const tx = makeCreateTx({ referral: { findUnique: jest.fn().mockResolvedValue({ id: 'existing-ref' }), create: jest.fn() } });
    const { service } = makeService({});

    await expect(service.createForOrder(tx as never, { code: 'LV-ABC123', orderId: 'ord-2', refereeUserId: 'referee-1' })).rejects.toThrow(REFERRAL_ERRORS.alreadyReferred);
    expect(tx.referral.create).not.toHaveBeenCalled();
  });

  it('translates the referee unique-key race into the same duplicate-code-domain conflict', async () => {
    const tx = makeCreateTx({
      referral: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockRejectedValue(p2002),
      },
    });
    const { service } = makeService({});

    const error = await service.createForOrder(tx as never, { code: 'LV-ABC123', orderId: 'ord-1', refereeUserId: 'referee-1' }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ConflictException);
    expect((error as ConflictException).message).toBe(REFERRAL_ERRORS.alreadyReferred);
  });
});

describe('ReferralService qualification and cancellation', () => {
  it('marks a PENDING referral QUALIFIED with the fixed per-side credit promise', async () => {
    const tx = {
      referral: {
        findUnique: jest.fn().mockResolvedValue({ id: 'ref-1', status: 'PENDING', code: 'LV-ABC123', referrerUserId: 'referrer-1', refereeUserId: 'referee-1' }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const { service, audit, notifications } = makeService({});

    const result = await service.qualifyForOrder(tx as never, 'ord-1');

    expect(result).toEqual({ qualified: true, referralId: 'ref-1' });
    expect(tx.referral.updateMany).toHaveBeenCalledWith({
      where: { id: 'ref-1', status: 'PENDING' },
      data: expect.objectContaining({ status: 'QUALIFIED', rewardType: 'CREDIT', rewardVnd: REFERRAL_REWARD_VND }),
    });
    expect(audit.record).toHaveBeenCalledWith(tx, expect.objectContaining({
      action: 'REFERRAL_QUALIFIED',
      meta: expect.objectContaining({ rewardVnd: REFERRAL_REWARD_VND.toString(), rewardVndPerSide: true, manualFulfilmentRequired: true }),
    }));
    expect(notifications.notify).toHaveBeenCalledWith('referrer-1', 'REFERRAL_QUALIFIED', 'Giới thiệu đủ điều kiện', expect.stringContaining('LV-ABC123'), '/me?tab=referral', tx);
    expect(notifications.notify).toHaveBeenCalledWith('referee-1', 'REFERRAL_QUALIFIED', 'Mã giới thiệu đủ điều kiện', expect.stringContaining('LV-ABC123'), '/me?tab=referral', tx);
  });

  it.each(['QUALIFIED', 'REWARDED', 'CANCELLED'])('is idempotent/non-resurrecting for status %s', async (status) => {
    const tx = {
      referral: {
        findUnique: jest.fn().mockResolvedValue({ id: 'ref-1', status, code: 'LV-ABC123', referrerUserId: 'referrer-1', refereeUserId: 'referee-1' }),
        updateMany: jest.fn(),
      },
    };
    const { service, audit } = makeService({});

    await expect(service.qualifyForOrder(tx as never, 'ord-1')).resolves.toEqual({ qualified: false });
    expect(tx.referral.updateMany).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('cancels a qualified referral and preserves the previous status in the audit trail', async () => {
    const tx = {
      referral: {
        findUnique: jest.fn().mockResolvedValue({ id: 'ref-1', status: 'QUALIFIED', code: 'LV-ABC123', refereeUserId: 'referee-1' }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const { service, audit } = makeService({});

    const result = await service.cancelForOrder(tx as never, 'ord-1', 'Khách hủy đơn');

    expect(result).toEqual({ cancelled: true, referralId: 'ref-1' });
    expect(tx.referral.updateMany).toHaveBeenCalledWith({
      where: { id: 'ref-1', status: { not: 'CANCELLED' } },
      data: expect.objectContaining({ status: 'CANCELLED' }),
    });
    expect(audit.record).toHaveBeenCalledWith(tx, expect.objectContaining({
      action: 'REFERRAL_CANCELLED',
      meta: expect.objectContaining({ previousStatus: 'QUALIFIED', reason: 'Khách hủy đơn', rewardClawbackRequired: false }),
    }));
  });

  it('flags a clawback when a already-rewarded referral is cancelled by the order', async () => {
    // The credit left the system by hand, so cancelling the order must not just
    // say "CANCELLED": finance needs the two-sided amount to reverse.
    const tx = {
      referral: {
        findUnique: jest.fn().mockResolvedValue({ id: 'ref-1', status: 'REWARDED', code: 'LV-ABC123', rewardVnd: 5_000_000n, refereeUserId: 'referee-1' }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const { service, audit } = makeService({});

    await service.cancelForOrder(tx as never, 'ord-1', 'Khách hủy đơn');

    expect(audit.record).toHaveBeenCalledWith(tx, expect.objectContaining({
      action: 'REFERRAL_CANCELLED',
      meta: expect.objectContaining({ previousStatus: 'REWARDED', rewardClawbackRequired: true, clawbackVnd: '10000000' }),
    }));
  });
});

describe('ReferralService.mine ownership and stats', () => {
  it('scopes every read to the caller and strips referee ids/order ids from the list', async () => {
    const createdAt = new Date('2026-12-05T10:00:00.000Z');
    const row = {
      id: 'ref-1',
      status: 'QUALIFIED',
      code: 'LV-ABC123',
      rewardType: 'CREDIT',
      rewardVnd: REFERRAL_REWARD_VND,
      refereeUserId: 'secret-referee-id',
      orderId: 'secret-order-id',
      referee: { name: 'Trần Văn Bé' },
      createdAt,
      qualifiedAt: createdAt,
      rewardedAt: null,
      cancelledAt: null,
    };
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue({ id: 'u1', referralCode: 'LV-MINE1' }) },
      referral: {
        findMany: jest.fn().mockResolvedValue([row]),
        groupBy: jest.fn().mockResolvedValue([
          { status: 'PENDING', _count: { _all: 2 } },
          { status: 'QUALIFIED', _count: { _all: 3 } },
          { status: 'REWARDED', _count: { _all: 1 } },
          { status: 'CANCELLED', _count: { _all: 4 } },
        ]),
      },
    };
    const { service } = makeService(prisma);

    const result = await service.mine('u1');

    expect(prisma.referral.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { referrerUserId: 'u1' }, take: 100 }));
    expect(prisma.referral.groupBy).toHaveBeenCalledWith({ by: ['status'], where: { referrerUserId: 'u1' }, _count: { _all: true } });
    expect(result.stats).toEqual({ invited: 10, pending: 2, qualified: 3, rewarded: 1, cancelled: 4 });
    expect(result.referrals).toHaveLength(1);
    expect(result.referrals[0]).toMatchObject({ id: 'ref-1', status: 'QUALIFIED', refereeDisplayName: 'Trần V. B***' });
    expect(result.referrals[0]).not.toHaveProperty('refereeUserId');
    expect(result.referrals[0]).not.toHaveProperty('orderId');
    expect(JSON.stringify(convertBigInts(result))).not.toContain('Trần Văn Bé');
  });
});

describe('ReferralService admin operations', () => {
  function adminRow(overrides: Record<string, unknown> = {}) {
    return {
      id: 'ref-1',
      code: 'LV-ABC123',
      status: 'QUALIFIED',
      rewardType: 'CREDIT',
      rewardVnd: 5_000_000n,
      orderId: 'ord-1',
      referrerUserId: 'u1',
      refereeUserId: 'u2',
      createdAt: new Date('2026-12-01T00:00:00.000Z'),
      qualifiedAt: new Date('2026-12-02T00:00:00.000Z'),
      rewardedAt: null,
      cancelledAt: null,
      referrer: { id: 'u1', name: 'Nguyễn Văn An', email: 'an@example.test' },
      referee: { id: 'u2', name: 'Trần Thị Bình', email: 'binh@example.test' },
      order: { id: 'ord-1', status: 'DEPOSIT_PAID', amountVnd: 100_000_000n, dealerId: 'd1', createdAt: new Date('2026-12-01T00:00:00.000Z') },
      ...overrides,
    };
  }

  it('lists referrals with bounded pagination, status validation and a zero-filled summary', async () => {
    const findMany = jest.fn().mockResolvedValue([adminRow()]);
    const count = jest.fn().mockResolvedValue(1);
    const groupBy = jest.fn().mockResolvedValue([
      { status: 'QUALIFIED', _count: { _all: 1 }, _sum: { rewardVnd: 5_000_000n } },
    ]);
    const { service } = makeService({ referral: { findMany, count, groupBy } });

    const result = await service.adminList({ status: 'qualified', page: '2', limit: '500' });

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: 'QUALIFIED' },
        skip: 100,
        take: 100,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      }),
    );
    expect(result.data[0]).toMatchObject({
      id: 'ref-1',
      rewardVnd: '5000000',
      rewardTotalVnd: '10000000',
      referrer: { email: 'an@example.test' },
      referee: { email: 'binh@example.test' },
      order: { id: 'ord-1', amountVnd: '100000000' },
    });
    expect(result.summary).toEqual({
      total: 1,
      statuses: {
        PENDING: { count: 0, rewardVnd: '0' },
        QUALIFIED: { count: 1, rewardVnd: '5000000' },
        REWARDED: { count: 0, rewardVnd: '0' },
        CANCELLED: { count: 0, rewardVnd: '0' },
      },
    });
    expect(result.meta).toEqual({ page: 2, limit: 100, total: 1, pages: 1 });

    await expect(service.adminList({ status: 'NOPE' })).rejects.toThrow(BadRequestException);
    const defaults = await service.adminList({});
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: {}, skip: 0, take: 20 }));
    expect(defaults.meta).toEqual({ page: 1, limit: 20, total: 1, pages: 1 });
  });

  it('marks a QUALIFIED referral REWARDED atomically with audit and both notifications', async () => {
    const tx = {
      referral: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'ref-1',
          code: 'LV-ABC123',
          status: 'QUALIFIED',
          rewardVnd: 5_000_000n,
          referrerUserId: 'u1',
          refereeUserId: 'u2',
          orderId: 'ord-1',
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          id: 'ref-1',
          code: 'LV-ABC123',
          status: 'REWARDED',
          rewardVnd: 5_000_000n,
          rewardedAt: new Date('2026-12-10T00:00:00.000Z'),
        }),
      },
    };
    const prisma = { $transaction: jest.fn(async (cb: (t: unknown) => unknown) => cb(tx)) };
    const { service, audit, notifications } = makeService(prisma);

    const result = await service.markRewarded('admin-1', 'ref-1', 'TXN-2026-0001');

    expect(result).toEqual({
      id: 'ref-1',
      code: 'LV-ABC123',
      status: 'REWARDED',
      rewardVnd: '5000000',
      rewardedAt: new Date('2026-12-10T00:00:00.000Z'),
      fulfilmentRef: 'TXN-2026-0001',
    });
    expect(tx.referral.updateMany).toHaveBeenCalledWith({
      where: { id: 'ref-1', status: 'QUALIFIED' },
      data: expect.objectContaining({ status: 'REWARDED', rewardVnd: 5_000_000n, rewardType: 'CREDIT' }),
    });
    expect(audit.record).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        actorId: 'admin-1',
        action: 'REFERRAL_REWARDED',
        resource: 'Referral',
        resourceId: 'ref-1',
        // The transaction reference is what finance reconciles the credit against.
        meta: expect.objectContaining({ rewardVnd: '5000000', totalRewardVnd: '10000000', fulfilmentRef: 'TXN-2026-0001' }),
      }),
    );
    expect(notifications.notify).toHaveBeenCalledTimes(2);
    expect(notifications.notify).toHaveBeenCalledWith('u1', 'REFERRAL_REWARDED', expect.any(String), expect.stringContaining('LV-ABC123'), '/me?tab=referral', tx);
    expect(notifications.notify).toHaveBeenCalledWith('u2', 'REFERRAL_REWARDED', expect.any(String), expect.stringContaining('LV-ABC123'), '/me?tab=referral', tx);
  });

  it('refuses a reward without a usable fulfilment reference', async () => {
    const { service } = makeService({ $transaction: jest.fn() });
    for (const ref of ['', '   ', 'ab']) {
      await expect(service.markRewarded('admin-1', 'ref-1', ref)).rejects.toThrow('REFERRAL_FULFILMENT_REF_INVALID');
    }
  });

  it('rejects missing, non-qualified and racing reward transitions without writing audit rows', async () => {
    const baseTx = () => ({
      referral: {
        findUnique: jest.fn(),
        updateMany: jest.fn(),
        findUniqueOrThrow: jest.fn(),
      },
    });
    const makeTxService = (existing: unknown, claimed = 1) => {
      const tx = baseTx();
      tx.referral.findUnique.mockResolvedValue(existing);
      tx.referral.updateMany.mockResolvedValue({ count: claimed });
      const { service, audit } = makeService({ $transaction: jest.fn(async (cb: (t: unknown) => unknown) => cb(tx)) });
      return { service, audit, tx };
    };

    const missing = makeTxService(null);
    await expect(missing.service.markRewarded('admin-1', 'nope', 'TXN-1')).rejects.toThrow(NotFoundException);

    const rewarded = makeTxService({ id: 'ref-1', status: 'REWARDED', rewardVnd: 5_000_000n });
    await expect(rewarded.service.markRewarded('admin-1', 'ref-1', 'TXN-1')).rejects.toThrow(BadRequestException);

    const racing = makeTxService({ id: 'ref-1', status: 'QUALIFIED', rewardVnd: 5_000_000n }, 0);
    await expect(racing.service.markRewarded('admin-1', 'ref-1', 'TXN-1')).rejects.toThrow(BadRequestException);

    expect(missing.audit.record).not.toHaveBeenCalled();
    expect(rewarded.audit.record).not.toHaveBeenCalled();
    expect(racing.audit.record).not.toHaveBeenCalled();
  });
});
