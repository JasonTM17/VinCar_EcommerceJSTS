import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { LoyaltyService, parseLoyaltyAdminQuery } from './loyalty.service';
import { LOYALTY_BENEFITS } from './loyalty.constants';

function makePrisma() {
  return {
    user: { findUnique: jest.fn(), findMany: jest.fn() },
    order: { aggregate: jest.fn(), groupBy: jest.fn() },
    vehicleReview: { count: jest.fn(), groupBy: jest.fn() },
    referral: { aggregate: jest.fn(), groupBy: jest.fn() },
    loyaltyRedemption: {
      aggregate: jest.fn().mockResolvedValue({ _sum: { pointsCost: null } }),
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn(),
    },
    coupon: { create: jest.fn() },
    $transaction: jest.fn(),
  };
}

function makeService(prisma = makePrisma()) {
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const notifications = { notify: jest.fn().mockResolvedValue({ id: 'notif-1' }) };
  const service = new LoyaltyService(prisma as never, notifications as never, audit as never);
  return { prisma, service, audit, notifications };
}

describe('LoyaltyService.mine', () => {
  it('computes tier, points, stats and next tier without minting a referral code', async () => {
    const prisma = makePrisma();
    const service = makeService(prisma).service;
    prisma.user.findUnique.mockResolvedValue({ id: 'u-1', referralCode: null });
    prisma.order.aggregate.mockResolvedValue({
      _sum: { amountVnd: 25_000_000n, discountVnd: 1_000_000n },
      _count: { _all: 2 },
    });
    prisma.vehicleReview.count.mockResolvedValue(1);
    prisma.referral.aggregate.mockResolvedValue({
      _sum: { rewardVnd: 5_000_000n },
      _count: { _all: 1 },
    });

    const result = await service.mine('u-1');
    expect(prisma.user.findUnique).toHaveBeenCalledWith({ where: { id: 'u-1' }, select: { id: true, referralCode: true } });
    expect(prisma.user).not.toHaveProperty('update');
    expect(prisma.order.aggregate).toHaveBeenCalledWith({
      where: { userId: 'u-1', status: { in: ['DEPOSIT_PAID', 'ALLOCATED', 'DELIVERED'] } },
      _sum: { amountVnd: true, discountVnd: true },
      _count: { _all: true },
    });
    expect(prisma.vehicleReview.count).toHaveBeenCalledWith({ where: { userId: 'u-1', status: 'PUBLISHED' } });
    expect(prisma.referral.aggregate).toHaveBeenCalledWith({
      where: { referrerUserId: 'u-1', status: { in: ['QUALIFIED', 'REWARDED'] } },
      _sum: { rewardVnd: true },
      _count: { _all: true },
    });
    expect(prisma.loyaltyRedemption.aggregate).toHaveBeenCalledWith({ where: { userId: 'u-1' }, _sum: { pointsCost: true } });
    expect(prisma.loyaltyRedemption.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'u-1' },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 20,
        select: expect.objectContaining({
          coupon: { select: { status: true, endsAt: true, redemptions: { take: 1, select: { id: true } } } },
        }),
      }),
    );
    expect(result).toEqual({
      tier: 'SILVER',
      tierLabel: 'Bạc',
      points: 240 + 50 + 100,
      lifetimePoints: 240 + 50 + 100,
      redeemedPoints: 0,
      nextTier: { tier: 'GOLD', tierLabel: 'Vàng', requiredPoints: 1000, remainingPoints: 610 },
      spendVnd: '24000000',
      stats: { orders: 2, reviews: 1, referrals: 1, referralRewardsVnd: '5000000' },
      benefits: [...LOYALTY_BENEFITS.SILVER],
      referralCode: null,
      rewards: [
        {
          key: 'VOUCHER_1M',
          label: 'Voucher 1 triệu',
          description: 'Giảm trực tiếp 1.000.000đ cho đơn hàng tiếp theo; dùng một lần, không quy đổi tiền mặt.',
          pointsCost: 300,
          discountVnd: '1000000',
          expiresInDays: 30,
          canRedeem: true,
        },
        {
          key: 'VOUCHER_3M',
          label: 'Voucher 3 triệu',
          description: 'Giảm trực tiếp 3.000.000đ cho đơn hàng tiếp theo; dùng một lần, không quy đổi tiền mặt.',
          pointsCost: 800,
          discountVnd: '3000000',
          expiresInDays: 45,
          canRedeem: false,
        },
        {
          key: 'VOUCHER_6M',
          label: 'Voucher 6 triệu',
          description: 'Giảm trực tiếp 6.000.000đ cho đơn hàng tiếp theo; dùng một lần, không quy đổi tiền mặt.',
          pointsCost: 1500,
          discountVnd: '6000000',
          expiresInDays: 60,
          canRedeem: false,
        },
      ],
      redemptions: [],
    });
  });

  it('keeps an existing referralCode and clamps negative net spend to zero', async () => {
    const prisma = makePrisma();
    const service = makeService(prisma).service;
    prisma.user.findUnique.mockResolvedValue({ id: 'u-2', referralCode: 'LV-ABC123' });
    prisma.order.aggregate.mockResolvedValue({
      _sum: { amountVnd: 1_000n, discountVnd: 5_000n },
      _count: { _all: 1 },
    });
    prisma.vehicleReview.count.mockResolvedValue(0);
    prisma.referral.aggregate.mockResolvedValue({ _sum: { rewardVnd: null }, _count: { _all: 0 } });

    const result = await service.mine('u-2');
    expect(result.spendVnd).toBe('0');
    expect(result.points).toBe(0);
    expect(result.tier).toBe('BRONZE');
    expect(result.referralCode).toBe('LV-ABC123');
    expect(result.stats.referralRewardsVnd).toBe('0');
  });

  it('throws 404 LOYALTY_USER_NOT_FOUND when the account is missing', async () => {
    const prisma = makePrisma();
    const service = makeService(prisma).service;
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.order.aggregate.mockResolvedValue({ _sum: { amountVnd: null, discountVnd: null }, _count: { _all: 0 } });
    prisma.vehicleReview.count.mockResolvedValue(0);
    prisma.referral.aggregate.mockResolvedValue({ _sum: { rewardVnd: null }, _count: { _all: 0 } });
    const error: unknown = await service.mine('missing').then(
      () => null,
      (thrown: unknown) => thrown,
    );
    expect(error).toBeInstanceOf(NotFoundException);
    expect(JSON.stringify((error as NotFoundException).getResponse())).toContain('LOYALTY_USER_NOT_FOUND');
  });

  it('derives USED/EXPIRED/AVAILABLE redemptions and computes available vs lifetime points', async () => {
    const prisma = makePrisma();
    const { service } = makeService(prisma);
    const future = new Date(Date.now() + 86_400_000);
    const past = new Date(Date.now() - 86_400_000);
    const created = new Date('2026-12-01T10:00:00.000Z');
    prisma.user.findUnique.mockResolvedValue({ id: 'u-1', referralCode: 'LV-1' });
    prisma.order.aggregate.mockResolvedValue({
      _sum: { amountVnd: 100_000_000n, discountVnd: 0n },
      _count: { _all: 1 },
    });
    prisma.vehicleReview.count.mockResolvedValue(0);
    prisma.referral.aggregate.mockResolvedValue({ _sum: { rewardVnd: null }, _count: { _all: 0 } });
    prisma.loyaltyRedemption.aggregate.mockResolvedValue({ _sum: { pointsCost: 300 } });
    prisma.loyaltyRedemption.findMany.mockResolvedValue([
      {
        id: 'r-used',
        rewardKey: 'VOUCHER_1M',
        rewardLabel: 'Voucher 1 triệu',
        pointsCost: 300,
        couponCode: 'LOYAL-AAAAAAAA',
        discountVnd: 1_000_000n,
        expiresAt: future,
        createdAt: created,
        coupon: { status: 'ACTIVE', endsAt: future, redemptions: [{ id: 'cr-1' }] },
      },
      {
        id: 'r-disabled',
        rewardKey: 'VOUCHER_1M',
        rewardLabel: 'Voucher 1 triệu',
        pointsCost: 300,
        couponCode: 'LOYAL-BBBBBBBB',
        discountVnd: 1_000_000n,
        expiresAt: future,
        createdAt: created,
        coupon: { status: 'DISABLED', endsAt: future, redemptions: [] },
      },
      {
        id: 'r-missing',
        rewardKey: 'VOUCHER_1M',
        rewardLabel: 'Voucher 1 triệu',
        pointsCost: 300,
        couponCode: null,
        discountVnd: 1_000_000n,
        expiresAt: null,
        createdAt: created,
        coupon: null,
      },
      {
        id: 'r-past',
        rewardKey: 'VOUCHER_1M',
        rewardLabel: 'Voucher 1 triệu',
        pointsCost: 300,
        couponCode: 'LOYAL-CCCCCCCC',
        discountVnd: 1_000_000n,
        expiresAt: past,
        createdAt: created,
        coupon: { status: 'ACTIVE', endsAt: past, redemptions: [] },
      },
      {
        id: 'r-available',
        rewardKey: 'VOUCHER_3M',
        rewardLabel: 'Voucher 3 triệu',
        pointsCost: 800,
        couponCode: 'LOYAL-DDDDDDDD',
        discountVnd: 3_000_000n,
        expiresAt: future,
        createdAt: created,
        coupon: { status: 'ACTIVE', endsAt: future, redemptions: [] },
      },
    ]);

    const result = await service.mine('u-1');
    expect(result.points).toBe(700);
    expect(result.lifetimePoints).toBe(1000);
    expect(result.redeemedPoints).toBe(300);
    expect(result.tier).toBe('GOLD');
    expect(result.nextTier).toEqual({ tier: 'PLATINUM', tierLabel: 'Bạch kim', requiredPoints: 3000, remainingPoints: 2000 });
    expect(result.rewards.find((reward) => reward.key === 'VOUCHER_1M')?.canRedeem).toBe(true);
    expect(result.rewards.find((reward) => reward.key === 'VOUCHER_3M')?.canRedeem).toBe(false);
    expect(result.rewards.find((reward) => reward.key === 'VOUCHER_6M')?.canRedeem).toBe(false);
    expect(result.redemptions).toEqual([
      {
        id: 'r-used',
        rewardKey: 'VOUCHER_1M',
        rewardLabel: 'Voucher 1 triệu',
        pointsCost: 300,
        discountVnd: '1000000',
        couponCode: 'LOYAL-AAAAAAAA',
        expiresAt: future.toISOString(),
        status: 'USED',
        createdAt: created.toISOString(),
      },
      {
        id: 'r-disabled',
        rewardKey: 'VOUCHER_1M',
        rewardLabel: 'Voucher 1 triệu',
        pointsCost: 300,
        discountVnd: '1000000',
        couponCode: 'LOYAL-BBBBBBBB',
        expiresAt: future.toISOString(),
        status: 'EXPIRED',
        createdAt: created.toISOString(),
      },
      {
        id: 'r-missing',
        rewardKey: 'VOUCHER_1M',
        rewardLabel: 'Voucher 1 triệu',
        pointsCost: 300,
        discountVnd: '1000000',
        couponCode: null,
        expiresAt: null,
        status: 'EXPIRED',
        createdAt: created.toISOString(),
      },
      {
        id: 'r-past',
        rewardKey: 'VOUCHER_1M',
        rewardLabel: 'Voucher 1 triệu',
        pointsCost: 300,
        discountVnd: '1000000',
        couponCode: 'LOYAL-CCCCCCCC',
        expiresAt: past.toISOString(),
        status: 'EXPIRED',
        createdAt: created.toISOString(),
      },
      {
        id: 'r-available',
        rewardKey: 'VOUCHER_3M',
        rewardLabel: 'Voucher 3 triệu',
        pointsCost: 800,
        discountVnd: '3000000',
        couponCode: 'LOYAL-DDDDDDDD',
        expiresAt: future.toISOString(),
        status: 'AVAILABLE',
        createdAt: created.toISOString(),
      },
    ]);
    expect(prisma.loyaltyRedemption.findMany).toHaveBeenCalledTimes(1);
  });

  it('clamps spendable points to zero when redeemed points exceed lifetime points', async () => {
    const prisma = makePrisma();
    const { service } = makeService(prisma);
    prisma.user.findUnique.mockResolvedValue({ id: 'u-1', referralCode: null });
    prisma.order.aggregate.mockResolvedValue({
      _sum: { amountVnd: 100_000_000n, discountVnd: 0n },
      _count: { _all: 1 },
    });
    prisma.vehicleReview.count.mockResolvedValue(0);
    prisma.referral.aggregate.mockResolvedValue({ _sum: { rewardVnd: null }, _count: { _all: 0 } });
    prisma.loyaltyRedemption.aggregate.mockResolvedValue({ _sum: { pointsCost: 1500 } });

    const result = await service.mine('u-1');
    expect(result.points).toBe(0);
    expect(result.lifetimePoints).toBe(1000);
    expect(result.redeemedPoints).toBe(1500);
    expect(result.tier).toBe('GOLD');
    expect(result.rewards.every((reward) => reward.canRedeem === false)).toBe(true);
  });
});

describe('LoyaltyService.redeem', () => {
  const MS_PER_DAY = 24 * 60 * 60 * 1000;
  const redemptionCreatedAt = new Date('2026-12-30T00:00:00.000Z');

  function makeRedeemHarness(
    options: {
      user?: unknown;
      spendVnd?: bigint;
      redeemedBefore?: number | null;
      redeemedAfter?: number;
    } = {},
  ) {
    const prisma = makePrisma();
    const createdCoupon: Record<string, unknown> = {};
    const createdRedemption: Record<string, unknown> = {};
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      user: {
        findUnique: jest.fn().mockResolvedValue(
          options.user === undefined ? { id: 'u-1', referralCode: null } : options.user,
        ),
      },
      order: {
        aggregate: jest.fn().mockResolvedValue({
          _sum: { amountVnd: options.spendVnd ?? 100_000_000n, discountVnd: 0n },
          _count: { _all: 1 },
        }),
      },
      vehicleReview: { count: jest.fn().mockResolvedValue(0) },
      referral: {
        aggregate: jest.fn().mockResolvedValue({ _sum: { rewardVnd: null }, _count: { _all: 0 } }),
      },
      loyaltyRedemption: {
        aggregate: jest
          .fn()
          .mockResolvedValueOnce({ _sum: { pointsCost: options.redeemedBefore ?? null } })
          .mockResolvedValue({ _sum: { pointsCost: options.redeemedAfter ?? 300 } }),
        create: jest.fn(),
        findMany: jest.fn(),
      },
      coupon: { create: jest.fn() },
    };
    tx.coupon.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
      Object.assign(createdCoupon, { id: 'cpn-loyal', ...data });
      return { ...createdCoupon };
    });
    tx.loyaltyRedemption.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
      Object.assign(createdRedemption, { id: 'red-1', ...data, createdAt: redemptionCreatedAt });
      return { ...createdRedemption };
    });
    tx.loyaltyRedemption.findMany.mockImplementation(async () =>
      createdRedemption.id && createdCoupon.id
        ? [
            {
              id: createdRedemption.id,
              rewardKey: createdRedemption.rewardKey,
              rewardLabel: createdRedemption.rewardLabel,
              pointsCost: createdRedemption.pointsCost,
              couponCode: createdRedemption.couponCode,
              discountVnd: createdRedemption.discountVnd,
              expiresAt: createdRedemption.expiresAt,
              createdAt: createdRedemption.createdAt,
              coupon: {
                status: createdCoupon.status,
                endsAt: createdCoupon.endsAt,
                redemptions: [],
              },
            },
          ]
        : [],
    );
    prisma.$transaction.mockImplementation(async (cb: (client: unknown) => unknown) => cb(tx));
    const { service, audit, notifications } = makeService(prisma);
    return { prisma, tx, service, audit, notifications, createdCoupon, createdRedemption };
  }

  it('rejects an unknown or malformed reward key with 400 LOYALTY_REWARD_INVALID before any transaction', async () => {
    const prisma = makePrisma();
    const { service } = makeService(prisma);
    for (const input of [{ rewardKey: 'UNKNOWN' }, { rewardKey: 'voucher_1m' }, { rewardKey: '' }]) {
      const error: unknown = await service.redeem('u-1', input).then(
        () => null,
        (thrown: unknown) => thrown,
      );
      expect(error).toBeInstanceOf(BadRequestException);
      expect(JSON.stringify((error as BadRequestException).getResponse())).toContain('LOYALTY_REWARD_INVALID');
    }
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects with 404 LOYALTY_USER_NOT_FOUND when the locked user row does not exist', async () => {
    const { tx, service, audit, notifications } = makeRedeemHarness({ user: null });
    const error: unknown = await service.redeem('u-1', { rewardKey: 'VOUCHER_1M' }).then(
      () => null,
      (thrown: unknown) => thrown,
    );
    expect(error).toBeInstanceOf(NotFoundException);
    expect(JSON.stringify((error as NotFoundException).getResponse())).toContain('LOYALTY_USER_NOT_FOUND');
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(tx.coupon.create).not.toHaveBeenCalled();
    expect(notifications.notify).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('rejects when available points are below the reward cost without writing anything', async () => {
    const { tx, service, audit, notifications } = makeRedeemHarness({ redeemedBefore: 800 });
    const error: unknown = await service.redeem('u-1', { rewardKey: 'VOUCHER_1M' }).then(
      () => null,
      (thrown: unknown) => thrown,
    );
    expect(error).toBeInstanceOf(BadRequestException);
    expect(JSON.stringify((error as BadRequestException).getResponse())).toContain('LOYALTY_INSUFFICIENT_POINTS');
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(tx.order.aggregate).toHaveBeenCalledTimes(1);
    expect(tx.loyaltyRedemption.aggregate).toHaveBeenCalledWith({ where: { userId: 'u-1' }, _sum: { pointsCost: true } });
    expect(tx.coupon.create).not.toHaveBeenCalled();
    expect(tx.loyaltyRedemption.create).not.toHaveBeenCalled();
    expect(notifications.notify).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('locks the user row, issues the personal coupon, notifies, audits and returns the fresh snapshot', async () => {
    const { prisma, tx, service, audit, notifications } = makeRedeemHarness();
    const result = await service.redeem('u-1', { rewardKey: 'VOUCHER_1M' });

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    const sqlParts = tx.$queryRaw.mock.calls[0][0] as unknown as string[];
    expect(sqlParts.join('?')).toContain('SELECT "id" FROM "User" WHERE "id" = ? FOR UPDATE');
    expect(tx.$queryRaw.mock.calls[0][1]).toBe('u-1');
    expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(tx.user.findUnique.mock.invocationCallOrder[0]);
    expect(tx.user.findUnique.mock.invocationCallOrder[0]).toBeLessThan(tx.coupon.create.mock.invocationCallOrder[0]);
    expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(tx.loyaltyRedemption.create.mock.invocationCallOrder[0]);

    const couponData = tx.coupon.create.mock.calls[0][0].data as Record<string, unknown>;
    expect(couponData).toEqual({
      code: expect.stringMatching(/^LOYAL-[0-9A-F]{8}$/),
      name: 'Voucher 1 triệu',
      description: 'Giảm trực tiếp 1.000.000đ cho đơn hàng tiếp theo; dùng một lần, không quy đổi tiền mặt.',
      discountType: 'FIXED',
      discountValue: 1_000_000n,
      minOrderVnd: 0n,
      maxDiscountVnd: null,
      startsAt: expect.any(Date),
      endsAt: expect.any(Date),
      usageLimit: 1,
      perUserLimit: 1,
      status: 'ACTIVE',
      assignedUserId: 'u-1',
      createdById: null,
    });
    const startsAt = couponData.startsAt as Date;
    const endsAt = couponData.endsAt as Date;
    expect(endsAt.getTime() - startsAt.getTime()).toBe(30 * MS_PER_DAY);
    expect(couponData.code).toMatch(/^LOYAL-[0-9A-F]{8}$/);

    expect(tx.loyaltyRedemption.create).toHaveBeenCalledWith({
      data: {
        userId: 'u-1',
        rewardKey: 'VOUCHER_1M',
        rewardLabel: 'Voucher 1 triệu',
        pointsCost: 300,
        couponId: 'cpn-loyal',
        couponCode: couponData.code,
        discountVnd: 1_000_000n,
        expiresAt: endsAt,
      },
    });

    expect(notifications.notify).toHaveBeenCalledWith(
      'u-1',
      'LOYALTY_VOUCHER_ISSUED',
      'Bạn đã đổi voucher thành công',
      expect.any(String),
      '/me?tab=club',
      tx,
    );
    const body = notifications.notify.mock.calls[0][3] as string;
    expect(body).toContain('Voucher 1 triệu');
    expect(body).toContain(couponData.code);
    expect(body).toContain('tài khoản này');
    expect(body).toContain('dùng một lần');
    expect(body).toMatch(/\d{2}\/\d{2}\/\d{4}/);
    expect(body.toLowerCase()).not.toContain('email');

    expect(audit.record).toHaveBeenCalledWith(tx, {
      actorId: 'u-1',
      action: 'LOYALTY_REDEEMED',
      resource: 'LoyaltyRedemption',
      resourceId: 'red-1',
      meta: { rewardKey: 'VOUCHER_1M', pointsCost: 300, discountVnd: '1000000' },
    });

    expect(result.redemption).toEqual({
      id: 'red-1',
      rewardKey: 'VOUCHER_1M',
      rewardLabel: 'Voucher 1 triệu',
      pointsCost: 300,
      discountVnd: '1000000',
      couponCode: couponData.code,
      expiresAt: endsAt.toISOString(),
      status: 'AVAILABLE',
      createdAt: redemptionCreatedAt.toISOString(),
    });
    expect(result.loyalty).toEqual(
      expect.objectContaining({
        tier: 'GOLD',
        tierLabel: 'Vàng',
        points: 700,
        lifetimePoints: 1000,
        redeemedPoints: 300,
        nextTier: { tier: 'PLATINUM', tierLabel: 'Bạch kim', requiredPoints: 3000, remainingPoints: 2000 },
        rewards: expect.arrayContaining([
          expect.objectContaining({ key: 'VOUCHER_1M', discountVnd: '1000000', canRedeem: true }),
          expect.objectContaining({ key: 'VOUCHER_3M', discountVnd: '3000000', canRedeem: false }),
          expect.objectContaining({ key: 'VOUCHER_6M', discountVnd: '6000000', canRedeem: false }),
        ]),
      }),
    );
    expect(result.loyalty.redemptions).toEqual([
      expect.objectContaining({
        id: 'red-1',
        rewardKey: 'VOUCHER_1M',
        pointsCost: 300,
        discountVnd: '1000000',
        couponCode: couponData.code,
        status: 'AVAILABLE',
      }),
    ]);
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(tx.loyaltyRedemption.findMany).toHaveBeenCalledTimes(1);
  });

  it('retries the transaction on a rare coupon code P2002 collision and succeeds with a fresh code', async () => {
    const harness = makeRedeemHarness();
    const { prisma, tx, service, audit, notifications } = harness;
    const originalCouponCreate = tx.coupon.create.getMockImplementation() as (
      args: { data: Record<string, unknown> },
    ) => Promise<unknown>;
    let attempts = 0;
    tx.coupon.create.mockImplementation(async (args: { data: Record<string, unknown> }) => {
      attempts += 1;
      if (attempts === 1) {
        throw new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
          code: 'P2002',
          clientVersion: '6.19.0',
        });
      }
      return originalCouponCreate(args);
    });

    const result = await service.redeem('u-1', { rewardKey: 'VOUCHER_1M' });
    expect(attempts).toBe(2);
    expect(prisma.$transaction).toHaveBeenCalledTimes(2);
    expect(result.redemption.status).toBe('AVAILABLE');
    expect(result.redemption.couponCode).toMatch(/^LOYAL-[0-9A-F]{8}$/);
    expect(notifications.notify).toHaveBeenCalledTimes(1);
    expect(audit.record).toHaveBeenCalledTimes(1);
  });

  it('returns a safe conflict after exhausting coupon code collision retries', async () => {
    const { prisma, tx, service, audit, notifications } = makeRedeemHarness();
    tx.coupon.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
        code: 'P2002',
        clientVersion: '6.19.0',
      }),
    );
    const error: unknown = await service.redeem('u-1', { rewardKey: 'VOUCHER_1M' }).then(
      () => null,
      (thrown: unknown) => thrown,
    );
    expect(error).toBeInstanceOf(ConflictException);
    expect(JSON.stringify((error as ConflictException).getResponse())).toContain('LOYALTY_CODE_CONFLICT');
    expect(prisma.$transaction).toHaveBeenCalledTimes(3);
    expect(notifications.notify).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });
});

describe('LoyaltyService.adminList', () => {
  const customers = [
    { id: 'c1', name: 'Nguyễn An', email: 'an.nguyen@example.test' },
    { id: 'c2', name: 'Trần Bình', email: 'binh.tran@example.test' },
    { id: 'c3', name: 'Lê Chi', email: 'chi.le@example.test' },
    { id: 'c4', name: 'Phạm Dũng', email: 'dung.pham@example.test' },
    { id: 'c5', name: 'Võ An', email: 'an.vo@example.test' },
  ];

  function mockDataset(prisma: ReturnType<typeof makePrisma>) {
    prisma.user.findMany.mockResolvedValue(customers);
    prisma.order.groupBy.mockResolvedValue([
      { userId: 'c1', _sum: { amountVnd: 30_000_000n, discountVnd: 5_000_000n }, _count: { _all: 1 } },
      { userId: 'c2', _sum: { amountVnd: 50_000_000n, discountVnd: 0n }, _count: { _all: 1 } },
      { userId: 'c3', _sum: { amountVnd: 120_000_000n, discountVnd: 20_000_000n }, _count: { _all: 1 } },
      { userId: 'c4', _sum: { amountVnd: 10_000_000n, discountVnd: 0n }, _count: { _all: 1 } },
      { userId: 'c5', _sum: { amountVnd: 10_000_000n, discountVnd: 0n }, _count: { _all: 1 } },
    ]);
    prisma.vehicleReview.groupBy.mockResolvedValue([
      { userId: 'c1', _count: { _all: 1 } },
      { userId: 'c2', _count: { _all: 2 } },
      { userId: 'c5', _count: { _all: 8 } },
    ]);
    prisma.referral.groupBy.mockResolvedValue([
      { referrerUserId: 'c1', status: 'QUALIFIED', _sum: { rewardVnd: 5_000_000n }, _count: { _all: 1 } },
      { referrerUserId: 'c1', status: 'REWARDED', _sum: { rewardVnd: 5_000_000n }, _count: { _all: 1 } },
      { referrerUserId: 'c3', status: 'QUALIFIED', _sum: { rewardVnd: 5_000_000n }, _count: { _all: 1 } },
    ]);
  }

  it('computes from grouped queries, filters tier, sorts and paginates with summary over the universe', async () => {
    const prisma = makePrisma();
    const service = makeService(prisma).service;
    mockDataset(prisma);

    const result = await service.adminList({ tier: 'SILVER', page: '1', limit: '2' });
    expect(prisma.user.findMany).toHaveBeenCalledWith({
      where: { role: 'CUSTOMER' },
      select: { id: true, name: true, email: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: 5001,
    });
    expect(prisma.order.groupBy).toHaveBeenCalledWith({
      by: ['userId'],
      where: { userId: { in: ['c1', 'c2', 'c3', 'c4', 'c5'] }, status: { in: ['DEPOSIT_PAID', 'ALLOCATED', 'DELIVERED'] } },
      _sum: { amountVnd: true, discountVnd: true },
      _count: { _all: true },
    });
    expect(prisma.referral.groupBy).toHaveBeenCalledWith({
      by: ['referrerUserId', 'status'],
      where: { referrerUserId: { in: ['c1', 'c2', 'c3', 'c4', 'c5'] }, status: { in: ['QUALIFIED', 'REWARDED'] } },
      _sum: { rewardVnd: true },
      _count: { _all: true },
    });

    // SILVER: c2 600 > c1 500 (spend 25m) > c5 500 (spend 10m); page 1 limit 2 => c2, c1
    expect(result.data).toEqual([
      {
        userId: 'c2',
        name: 'Trần Bình',
        maskedEmail: 'bi***@example.test',
        tier: 'SILVER',
        tierLabel: 'Bạc',
        points: 600,
        spendVnd: '50000000',
        orders: 1,
        reviews: 2,
        referrals: 0,
        referralRewardsVnd: '0',
      },
      {
        userId: 'c1',
        name: 'Nguyễn An',
        maskedEmail: 'an***@example.test',
        tier: 'SILVER',
        tierLabel: 'Bạc',
        points: 500,
        spendVnd: '25000000',
        orders: 1,
        reviews: 1,
        referrals: 2,
        referralRewardsVnd: '10000000',
      },
    ]);
    expect(result.meta).toEqual({ page: 1, limit: 2, total: 3, pages: 2 });
    expect(result.summary).toEqual({
      customers: 5,
      totalPoints: 500 + 600 + 1100 + 100 + 500,
      tiers: [
        { tier: 'BRONZE', label: 'Đồng', count: 1 },
        { tier: 'SILVER', label: 'Bạc', count: 3 },
        { tier: 'GOLD', label: 'Vàng', count: 1 },
        { tier: 'PLATINUM', label: 'Bạch kim', count: 0 },
      ],
      topReferrers: [
        {
          userId: 'c1',
          name: 'Nguyễn An',
          maskedEmail: 'an***@example.test',
          qualified: 1,
          rewarded: 1,
          rewardVndTotal: '10000000',
        },
        {
          userId: 'c3',
          name: 'Lê Chi',
          maskedEmail: 'ch***@example.test',
          qualified: 1,
          rewarded: 0,
          rewardVndTotal: '5000000',
        },
      ],
    });
    expect(result.truncated).toBe(false);
    expect(JSON.stringify(result)).not.toContain('binh.tran@example.test');
    expect(result.data[0].maskedEmail).toBe('bi***@example.test');
  });

  it('paginates the full SILVER ordering across pages', async () => {
    const prisma = makePrisma();
    const service = makeService(prisma).service;
    mockDataset(prisma);
    const page2 = await service.adminList({ tier: 'SILVER', page: '2', limit: '1' });
    expect(page2.data.map((row) => row.userId)).toEqual(['c1']);
    const page3 = await service.adminList({ tier: 'SILVER', page: '3', limit: '1' });
    expect(page3.data.map((row) => row.userId)).toEqual(['c5']);
  });

  it('passes trimmed q to Prisma contains-insensitive on name/email and filters in memory too', async () => {
    const prisma = makePrisma();
    const service = makeService(prisma).service;
    mockDataset(prisma);
    const result = await service.adminList({ q: '  chi  ' });
    expect(prisma.user.findMany).toHaveBeenCalledWith({
      where: {
        role: 'CUSTOMER',
        OR: [
          { name: { contains: 'chi', mode: 'insensitive' } },
          { email: { contains: 'chi', mode: 'insensitive' } },
        ],
      },
      select: { id: true, name: true, email: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: 5001,
    });
    expect(result.data.map((row) => row.userId)).toEqual(['c3']);
    expect(result.meta.total).toBe(1);
    expect(result.summary.customers).toBe(1);
  });

  it('returns empty aggregates without querying groups when there are no customers', async () => {
    const prisma = makePrisma();
    const service = makeService(prisma).service;
    prisma.user.findMany.mockResolvedValue([]);
    const result = await service.adminList({});
    expect(prisma.order.groupBy).not.toHaveBeenCalled();
    expect(prisma.vehicleReview.groupBy).not.toHaveBeenCalled();
    expect(prisma.referral.groupBy).not.toHaveBeenCalled();
    expect(result).toEqual({
      data: [],
      meta: { page: 1, limit: 25, total: 0, pages: 0 },
      summary: {
        customers: 0,
        totalPoints: 0,
        tiers: [
          { tier: 'BRONZE', label: 'Đồng', count: 0 },
          { tier: 'SILVER', label: 'Bạc', count: 0 },
          { tier: 'GOLD', label: 'Vàng', count: 0 },
          { tier: 'PLATINUM', label: 'Bạch kim', count: 0 },
        ],
        topReferrers: [],
      },
      truncated: false,
    });
  });

  it('flags truncation when more than 5000 CUSTOMER users exist', async () => {
    const prisma = makePrisma();
    const service = makeService(prisma).service;
    const many = Array.from({ length: 5001 }, (_value, index) => ({
      id: `u${index}`,
      name: `User ${index}`,
      email: `user${index}@example.test`,
    }));
    prisma.user.findMany.mockResolvedValue(many);
    prisma.order.groupBy.mockResolvedValue([]);
    prisma.vehicleReview.groupBy.mockResolvedValue([]);
    prisma.referral.groupBy.mockResolvedValue([]);
    const result = await service.adminList({ limit: '1' });
    expect(result.truncated).toBe(true);
    expect(result.summary.customers).toBe(5000);
    expect(result.meta.total).toBe(5000);
    expect(result.data).toHaveLength(1);
  });

  it('rejects invalid tier, q length and pagination strictly with 400', () => {
    expect(() => parseLoyaltyAdminQuery({ tier: 'DIAMOND' })).toThrow('LOYALTY_TIER_INVALID');
    expect(() => parseLoyaltyAdminQuery({ tier: 'silver' })).toThrow('LOYALTY_TIER_INVALID');
    expect(() => parseLoyaltyAdminQuery({ q: 'q'.repeat(81) })).toThrow('LOYALTY_QUERY_INVALID');
    expect(() => parseLoyaltyAdminQuery({ page: '0' })).toThrow('LOYALTY_PAGINATION_INVALID');
    expect(() => parseLoyaltyAdminQuery({ limit: '101' })).toThrow('LOYALTY_PAGINATION_INVALID');
    expect(() => parseLoyaltyAdminQuery({ limit: '1.5' })).toThrow('LOYALTY_PAGINATION_INVALID');
    expect(() => parseLoyaltyAdminQuery({ tier: ['GOLD'] as unknown as string })).toThrow('LOYALTY_TIER_INVALID');
  });

  it('accepts empty optional filters as defaults', () => {
    expect(parseLoyaltyAdminQuery({ tier: '', q: '   ' })).toEqual({
      tier: undefined,
      q: undefined,
      page: 1,
      limit: 25,
    });
    const error: unknown = (() => {
      try {
        parseLoyaltyAdminQuery({ limit: '0' });
        return null;
      } catch (thrown) {
        return thrown;
      }
    })();
    expect(error).toBeInstanceOf(BadRequestException);
  });
});
