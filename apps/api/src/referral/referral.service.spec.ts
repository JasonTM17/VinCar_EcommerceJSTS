import { BadRequestException, ConflictException } from '@nestjs/common';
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
      meta: expect.objectContaining({ previousStatus: 'QUALIFIED', reason: 'Khách hủy đơn' }),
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
