import { BadRequestException, NotFoundException } from '@nestjs/common';
import { LoyaltyService, parseLoyaltyAdminQuery } from './loyalty.service';
import { LOYALTY_BENEFITS } from './loyalty.constants';

function makePrisma() {
  return {
    user: { findUnique: jest.fn(), findMany: jest.fn() },
    order: { aggregate: jest.fn(), groupBy: jest.fn() },
    vehicleReview: { count: jest.fn(), groupBy: jest.fn() },
    referral: { aggregate: jest.fn(), groupBy: jest.fn() },
  };
}

describe('LoyaltyService.mine', () => {
  it('computes tier, points, stats and next tier without minting a referral code', async () => {
    const prisma = makePrisma();
    const service = new LoyaltyService(prisma as never);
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
    expect(result).toEqual({
      tier: 'SILVER',
      tierLabel: 'Bạc',
      points: 240 + 50 + 100,
      nextTier: { tier: 'GOLD', tierLabel: 'Vàng', requiredPoints: 1000, remainingPoints: 610 },
      spendVnd: '24000000',
      stats: { orders: 2, reviews: 1, referrals: 1, referralRewardsVnd: '5000000' },
      benefits: [...LOYALTY_BENEFITS.SILVER],
      referralCode: null,
    });
  });

  it('keeps an existing referralCode and clamps negative net spend to zero', async () => {
    const prisma = makePrisma();
    const service = new LoyaltyService(prisma as never);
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
    const service = new LoyaltyService(prisma as never);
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
    const service = new LoyaltyService(prisma as never);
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
    const service = new LoyaltyService(prisma as never);
    mockDataset(prisma);
    const page2 = await service.adminList({ tier: 'SILVER', page: '2', limit: '1' });
    expect(page2.data.map((row) => row.userId)).toEqual(['c1']);
    const page3 = await service.adminList({ tier: 'SILVER', page: '3', limit: '1' });
    expect(page3.data.map((row) => row.userId)).toEqual(['c5']);
  });

  it('passes trimmed q to Prisma contains-insensitive on name/email and filters in memory too', async () => {
    const prisma = makePrisma();
    const service = new LoyaltyService(prisma as never);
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
    const service = new LoyaltyService(prisma as never);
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
    const service = new LoyaltyService(prisma as never);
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
