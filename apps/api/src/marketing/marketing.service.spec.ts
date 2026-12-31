import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';

import { MarketingService } from './marketing.service';

const GROSS = 1_000_000n;

function coupon(overrides: Record<string, unknown> = {}) {
  return {
    id: 'cpn-1',
    code: 'SAVE10',
    name: 'Save 10%',
    description: null,
    discountType: 'PERCENTAGE',
    discountValue: 1000n, // 10% in basis points
    maxDiscountVnd: null,
    minOrderVnd: 0n,
    startsAt: new Date(Date.now() - 1_000),
    endsAt: new Date(Date.now() + 1_000),
    usageLimit: null,
    perUserLimit: 1,
    status: 'ACTIVE',
    createdById: null,
    assignedUserId: null,
    createdAt: new Date(),
    ...overrides,
  };
}

function campaign(overrides: Record<string, unknown> = {}) {
  return {
    id: 'camp-1',
    code: 'LAUNCH',
    name: 'Launch campaign',
    channel: 'EMAIL',
    objective: 'SALES',
    budgetVnd: 0n,
    status: 'RUNNING',
    startsAt: new Date(Date.now() - 1_000),
    endsAt: new Date(Date.now() + 1_000),
    createdAt: new Date(),
    ...overrides,
  };
}

function makeService(prisma: Record<string, unknown>) {
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  return { service: new MarketingService(prisma as unknown as PrismaService, audit as never), audit };
}

/** A transaction client whose redemption counts answer based on the where clause. */
function couponTx(row: unknown, redemptions: { total: number; byUser: number } = { total: 0, byUser: 0 }) {
  const count = jest.fn(async (args: { where: { userId?: string } }) => (args.where.userId ? redemptions.byUser : redemptions.total));
  return {
    tx: {
      // The coupon row lock taken by validateCoupon before probing the limits.
      $queryRaw: jest.fn().mockResolvedValue([]),
      coupon: { findUnique: jest.fn().mockResolvedValue(row) },
      couponRedemption: { count },
    } as unknown as Prisma.TransactionClient,
    count,
  };
}

function conversionTx(row: unknown) {
  return {
    marketingCampaign: { findUnique: jest.fn().mockResolvedValue(row) },
    marketingEvent: { create: jest.fn().mockResolvedValue({}) },
  } as unknown as Prisma.TransactionClient;
}

describe('MarketingService.validateCoupon', () => {
  const { service } = makeService({});

  it('computes a percentage discount from basis points', async () => {
    const row = coupon();
    const { tx } = couponTx(row);
    const result = await service.validateCoupon(tx, { code: 'SAVE10', userId: 'u1', grossAmountVnd: GROSS });
    expect(result.coupon).toBe(row);
    expect(result.discountVnd).toBe(100_000n);
  });

  it('caps a percentage discount at maxDiscountVnd', async () => {
    const { tx } = couponTx(coupon({ maxDiscountVnd: 50_000n }));
    const result = await service.validateCoupon(tx, { code: 'SAVE10', userId: 'u1', grossAmountVnd: GROSS });
    expect(result.discountVnd).toBe(50_000n);
  });

  it('caps a percentage discount at the gross amount', async () => {
    const { tx } = couponTx(coupon({ discountValue: 20_000n })); // 200% of the gross
    const result = await service.validateCoupon(tx, { code: 'SAVE10', userId: 'u1', grossAmountVnd: GROSS });
    expect(result.discountVnd).toBe(GROSS);
  });

  it('computes a fixed discount and caps it at the gross amount', async () => {
    const within = couponTx(coupon({ discountType: 'FIXED', discountValue: 20_000n }));
    const beyond = couponTx(coupon({ discountType: 'FIXED', discountValue: 5_000_000n }));
    const ok = await service.validateCoupon(within.tx, { code: 'SAVE10', userId: 'u1', grossAmountVnd: GROSS });
    const capped = await service.validateCoupon(beyond.tx, { code: 'SAVE10', userId: 'u1', grossAmountVnd: GROSS });
    expect(ok.discountVnd).toBe(20_000n);
    expect(capped.discountVnd).toBe(GROSS);
  });

  it('rejects unknown, disabled and out-of-window codes', async () => {
    const unknown = couponTx(null);
    const disabled = couponTx(coupon({ status: 'DISABLED' }));
    const notStarted = couponTx(coupon({ startsAt: new Date(Date.now() + 60_000) }));
    const expired = couponTx(coupon({ endsAt: new Date(Date.now() - 60_000) }));
    for (const tx of [unknown.tx, disabled.tx, notStarted.tx, expired.tx]) {
      await expect(service.validateCoupon(tx, { code: 'SAVE10', userId: 'u1', grossAmountVnd: GROSS })).rejects.toThrow(BadRequestException);
    }
  });

  it('rejects orders below minOrderVnd', async () => {
    const { tx } = couponTx(coupon({ minOrderVnd: 2_000_000n }));
    await expect(service.validateCoupon(tx, { code: 'SAVE10', userId: 'u1', grossAmountVnd: GROSS })).rejects.toThrow(BadRequestException);
  });

  it('rejects when the total usage limit is exhausted, but null means unlimited', async () => {
    const exhausted = couponTx(coupon({ usageLimit: 100 }), { total: 100, byUser: 0 });
    await expect(service.validateCoupon(exhausted.tx, { code: 'SAVE10', userId: 'u1', grossAmountVnd: GROSS })).rejects.toThrow(
      BadRequestException,
    );

    const unlimited = couponTx(coupon({ usageLimit: null }), { total: 5_000, byUser: 0 });
    const result = await service.validateCoupon(unlimited.tx, { code: 'SAVE10', userId: 'u1', grossAmountVnd: GROSS });
    expect(result.discountVnd).toBe(100_000n);
  });

  it('rejects when the per-user limit is reached', async () => {
    const exhausted = couponTx(coupon({ perUserLimit: 1 }), { total: 0, byUser: 1 });
    await expect(service.validateCoupon(exhausted.tx, { code: 'SAVE10', userId: 'u1', grossAmountVnd: GROSS })).rejects.toThrow(
      BadRequestException,
    );

    const allowed = couponTx(coupon({ perUserLimit: 2 }), { total: 0, byUser: 1 });
    const result = await service.validateCoupon(allowed.tx, { code: 'SAVE10', userId: 'u1', grossAmountVnd: GROSS });
    expect(result.discountVnd).toBe(100_000n);
  });

  it('rejects a personal voucher presented by another account and allows its assigned owner', async () => {
    const personal = coupon({
      code: 'LOYAL-1A2B3C4D',
      discountType: 'FIXED',
      discountValue: 500_000n,
      assignedUserId: 'owner-1',
    });
    const foreign = couponTx(personal);
    const error: unknown = await service
      .validateCoupon(foreign.tx, { code: 'LOYAL-1A2B3C4D', userId: 'u1', grossAmountVnd: GROSS })
      .then(
        () => null,
        (thrown: unknown) => thrown,
      );
    expect(error).toBeInstanceOf(BadRequestException);
    expect(JSON.stringify((error as BadRequestException).getResponse())).toContain('not available for this account');
    expect(foreign.count).not.toHaveBeenCalled();

    const owner = couponTx(personal);
    const result = await service.validateCoupon(owner.tx, { code: 'LOYAL-1A2B3C4D', userId: 'owner-1', grossAmountVnd: GROSS });
    expect(result.coupon).toBe(personal);
    expect(result.discountVnd).toBe(500_000n);
  });
});

describe('MarketingService.recordRedemption', () => {
  it('creates exactly one redemption row per order', async () => {
    const { service } = makeService({});
    const create = jest.fn().mockResolvedValue({ id: 'red-1' });
    const tx = { couponRedemption: { create } } as unknown as Prisma.TransactionClient;
    await service.recordRedemption(tx, { couponId: 'cpn-1', orderId: 'ord-1', userId: 'u1', discountVnd: 100_000n });
    expect(create).toHaveBeenCalledWith({ data: { couponId: 'cpn-1', orderId: 'ord-1', userId: 'u1', discountVnd: 100_000n } });
  });
});

describe('MarketingService.recordConversion', () => {
  const { service } = makeService({});

  it('records a CONVERTED event with the order value for a running, in-window campaign', async () => {
    const tx = conversionTx(campaign());
    await service.recordConversion(tx, 'LAUNCH', 'ord-1', 2_500_000n);
    expect(tx.marketingEvent.create).toHaveBeenCalledWith({
      data: { campaignId: 'camp-1', type: 'CONVERTED', orderId: 'ord-1', valueVnd: 2_500_000n },
    });
  });

  it('silently no-ops for an unknown campaign code', async () => {
    const tx = conversionTx(null);
    await service.recordConversion(tx, 'NOPE', 'ord-1', 2_500_000n);
    expect(tx.marketingEvent.create).not.toHaveBeenCalled();
  });

  it('silently no-ops for a campaign that is not RUNNING', async () => {
    const tx = conversionTx(campaign({ status: 'PAUSED' }));
    await service.recordConversion(tx, 'LAUNCH', 'ord-1', 2_500_000n);
    expect(tx.marketingEvent.create).not.toHaveBeenCalled();
  });

  it('silently no-ops for a campaign outside its window', async () => {
    const tx = conversionTx(campaign({ endsAt: new Date(Date.now() - 60_000) }));
    await service.recordConversion(tx, 'LAUNCH', 'ord-1', 2_500_000n);
    expect(tx.marketingEvent.create).not.toHaveBeenCalled();
  });

  it('normalises a lowercase UTM campaign code to the stored uppercase code', async () => {
    const tx = conversionTx(campaign());
    await service.recordConversion(tx, ' launch ', 'ord-1', 2_500_000n);
    expect(tx.marketingCampaign.findUnique).toHaveBeenCalledWith({ where: { code: 'LAUNCH' } });
    expect(tx.marketingEvent.create).toHaveBeenCalledWith({
      data: { campaignId: 'camp-1', type: 'CONVERTED', orderId: 'ord-1', valueVnd: 2_500_000n },
    });
  });

  it('does not even query when the order carries no campaign code', async () => {
    const tx = conversionTx(campaign());
    await service.recordConversion(tx, null, 'ord-1', 2_500_000n);
    expect(tx.marketingCampaign.findUnique).not.toHaveBeenCalled();
    expect(tx.marketingEvent.create).not.toHaveBeenCalled();
  });
});

describe('MarketingService.buildCampaignStats', () => {
  const { service } = makeService({});

  it('multiplies batched funnel rows by metadata.batchCount', () => {
    const stats = service.buildCampaignStats([
      { type: 'SENT', valueVnd: 0n, metadata: null },
      { type: 'SENT', valueVnd: 0n, metadata: { batchCount: 100 } },
      { type: 'OPENED', valueVnd: 0n, metadata: { batchCount: 40 } },
      { type: 'CLICKED', valueVnd: 0n, metadata: null },
      { type: 'CLICKED', valueVnd: 0n, metadata: { batchCount: 9 } },
      { type: 'SUBSCRIBED', valueVnd: 0n, metadata: null }, // not part of funnel rates
      { type: 'CONVERTED', valueVnd: 2_500_000n, metadata: null },
      { type: 'SPEND', valueVnd: 1_000_000n, metadata: null },
    ]);
    expect(stats).toEqual({
      sent: 101,
      opened: 40,
      clicked: 10,
      subscribed: 1,
      converted: 1,
      convertedValueVnd: '2500000',
      spendVnd: '1000000',
      ctr: 9.9, // 10 / 101 * 100
      cvr: 0.99, // 1 / 101 * 100
      roas: 2.5,
    });
  });

  it('counts a funnel row with a malformed batchCount as a single event', () => {
    const stats = service.buildCampaignStats([
      { type: 'SENT', valueVnd: 0n, metadata: { batchCount: 'many' } },
      { type: 'SENT', valueVnd: 0n, metadata: [1, 2] },
    ]);
    expect(stats.sent).toBe(2);
  });

  it('returns zero rates and a null roas when nothing was sent or spent', () => {
    const stats = service.buildCampaignStats([{ type: 'CLICKED', valueVnd: 0n }]);
    expect(stats.ctr).toBe(0);
    expect(stats.cvr).toBe(0);
    expect(stats.roas).toBeNull();
    expect(stats.convertedValueVnd).toBe('0');
    expect(stats.spendVnd).toBe('0');
  });

  it('keeps roas precision to two decimals across the bigint division', () => {
    const stats = service.buildCampaignStats([
      { type: 'CONVERTED', valueVnd: 1_000_000n },
      { type: 'SPEND', valueVnd: 300_000n },
    ]);
    expect(stats.roas).toBe(3.33);
  });
});

describe('MarketingService.recordCampaignEvents', () => {
  function eventPrisma(campaignRow: unknown) {
    return {
      marketingCampaign: { findUnique: jest.fn().mockResolvedValue(campaignRow) },
      marketingEvent: { create: jest.fn().mockResolvedValue({}), createMany: jest.fn().mockResolvedValue({ count: 1 }) },
      // The audit row is written in a transaction; the mock just runs the callback.
      $transaction: jest.fn(async (run: (tx: unknown) => Promise<unknown>) => run({})),
    };
  }

  it('creates one real row per event for counts up to 50', async () => {
    const prisma = eventPrisma(campaign());
    const { service } = makeService(prisma);
    const result = await service.recordCampaignEvents('camp-1', { type: 'SENT', count: 3 });
    expect(result).toEqual({ recorded: 3, batched: false });
    expect(prisma.marketingEvent.createMany).toHaveBeenCalledWith({
      data: [
        { campaignId: 'camp-1', type: 'SENT' },
        { campaignId: 'camp-1', type: 'SENT' },
        { campaignId: 'camp-1', type: 'SENT' },
      ],
    });
    expect(prisma.marketingEvent.create).not.toHaveBeenCalled();
  });

  it('defaults to a single event when count is omitted', async () => {
    const prisma = eventPrisma(campaign());
    const { service } = makeService(prisma);
    await service.recordCampaignEvents('camp-1', { type: 'OPENED' });
    expect(prisma.marketingEvent.createMany).toHaveBeenCalledWith({ data: [{ campaignId: 'camp-1', type: 'OPENED' }] });
  });

  it('collapses counts above 50 into one row with metadata.batchCount and no money', async () => {
    const prisma = eventPrisma(campaign());
    const { service } = makeService(prisma);
    const result = await service.recordCampaignEvents('camp-1', { type: 'SENT', count: 5000 });
    expect(result).toEqual({ recorded: 5000, batched: true });
    expect(prisma.marketingEvent.create).toHaveBeenCalledWith({
      data: { campaignId: 'camp-1', type: 'SENT', valueVnd: 0n, metadata: { batchCount: 5000 } },
    });
    expect(prisma.marketingEvent.createMany).not.toHaveBeenCalled();
  });

  it('rejects an unknown campaign', async () => {
    const { service } = makeService(eventPrisma(null));
    await expect(service.recordCampaignEvents('camp-404', { type: 'CLICKED', count: 10 })).rejects.toThrow(NotFoundException);
  });

  it('records a funnel batch above 50 and counts a malformed batch as one', async () => {
    const prisma = eventPrisma(campaign());
    const { service } = makeService(prisma);
    const recorded = await service.recordCampaignEvents('camp-1', { type: 'OPENED', count: 51 });
    expect(recorded).toEqual({ recorded: 51, batched: true });
    const created = prisma.marketingEvent.create.mock.calls[0][0].data as {
      type: string;
      valueVnd: bigint;
      metadata: { batchCount: number };
    };
    expect(created).toEqual({ campaignId: 'camp-1', type: 'OPENED', valueVnd: 0n, metadata: { batchCount: 51 } });
    const stats = service.buildCampaignStats([
      created,
      { type: 'OPENED', valueVnd: 0n, metadata: { batchCount: 'nope' } },
      { type: 'SPEND', valueVnd: 10n },
      { type: 'CONVERTED', valueVnd: 4n },
    ]);
    expect(stats.opened).toBe(52);
    expect(stats.spendVnd).toBe('10');
    expect(stats.convertedValueVnd).toBe('4');
    expect(stats.sent).toBe(0);
  });

  it('makes a replayed idempotency key a no-op instead of a second batch', async () => {
    const prisma = eventPrisma(campaign());
    const duplicate = new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
      code: 'P2002',
      clientVersion: '6.19.0',
    });
    prisma.marketingEvent.createMany.mockRejectedValue(duplicate);
    (prisma.marketingEvent as Record<string, unknown>).findUnique = jest.fn().mockResolvedValue({ id: 'evt-existing' });
    const { service, audit } = makeService(prisma);
    const result = await service.recordCampaignEvents('camp-1', {
      type: 'SENT',
      count: 3,
      idempotencyKey: 'blast-1',
    });
    expect(result).toEqual({ recorded: 0, batched: false, duplicate: true });
    expect(prisma.marketingEvent.createMany).toHaveBeenCalledWith({
      data: [
        { id: 'idem_EVENT_SENT_camp-1_blast-1:0', campaignId: 'camp-1', type: 'SENT', metadata: { idempotencyKey: 'blast-1' } },
        { id: 'idem_EVENT_SENT_camp-1_blast-1:1', campaignId: 'camp-1', type: 'SENT', metadata: { idempotencyKey: 'blast-1' } },
        { id: 'idem_EVENT_SENT_camp-1_blast-1:2', campaignId: 'camp-1', type: 'SENT', metadata: { idempotencyKey: 'blast-1' } },
      ],
    });
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('records CAMPAIGN_EVENTS_RECORDED with the calling admin as actor', async () => {
    const prisma = eventPrisma(campaign());
    const { service, audit } = makeService(prisma);
    await service.recordCampaignEvents('camp-1', { type: 'CLICKED', count: 2 }, 'admin-1');
    expect(audit.record).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      actorId: 'admin-1',
      action: 'CAMPAIGN_EVENTS_RECORDED',
      resourceId: 'camp-1',
      meta: expect.objectContaining({ type: 'CLICKED', count: 2, idempotencyKey: null }),
    }));
  });
});

describe('MarketingService.listBanners', () => {
  it('omits a hidden banner and an out-of-window banner from the public list while an active in-window banner remains', async () => {
    const now = Date.now();
    const banners = [
      { id: 'hidden', title: 'Ẩn', status: 'HIDDEN', placement: 'HOME_HERO', priority: 100, startsAt: null, endsAt: null },
      {
        id: 'future',
        title: 'Chưa tới',
        status: 'ACTIVE',
        placement: 'HOME_HERO',
        priority: 90,
        startsAt: new Date(now + 86_400_000),
        endsAt: null,
      },
      {
        id: 'ended',
        title: 'Đã hết',
        status: 'ACTIVE',
        placement: 'HOME_HERO',
        priority: 80,
        startsAt: null,
        endsAt: new Date(now - 86_400_000),
      },
      { id: 'low', title: 'Thấp', status: 'ACTIVE', placement: 'HOME_HERO', priority: 1, startsAt: null, endsAt: null },
      {
        id: 'high',
        title: 'Cao',
        status: 'ACTIVE',
        placement: 'HOME_HERO',
        priority: 10,
        startsAt: new Date(now - 86_400_000),
        endsAt: new Date(now + 86_400_000),
      },
      { id: 'other', title: 'Khác vị trí', status: 'ACTIVE', placement: 'CHECKOUT', priority: 99, startsAt: null, endsAt: null },
    ];
    const prisma = { banner: { findMany: jest.fn().mockResolvedValue(banners) } };
    const { service } = makeService(prisma);

    const visible = await service.listBanners('HOME_HERO');

    expect(visible.map((banner) => banner.id)).toEqual(['high', 'low']);
  });
});

describe('MarketingService banner writes', () => {
  const stored = {
    id: 'banner-1',
    title: 'Cũ',
    subtitle: null,
    imageUrl: '/old.jpg',
    linkUrl: null,
    placement: 'HOME_HERO',
    status: 'ACTIVE',
    priority: 0,
    startsAt: null as Date | null,
    endsAt: null as Date | null,
  };

  function bannerTx() {
    const tx = {
      banner: {
        create: jest.fn().mockResolvedValue({
          id: 'banner-1',
          title: 'Ra mắt',
          placement: 'HOME_STRIP',
          priority: 4,
          startsAt: new Date('2026-12-01T00:00:00.000Z'),
          endsAt: new Date('2026-12-31T00:00:00.000Z'),
        }),
        findUnique: jest.fn().mockResolvedValue(stored),
        update: jest.fn().mockResolvedValue({ ...stored, status: 'HIDDEN' }),
      },
    };
    return tx;
  }

  it('creates a banner and updates its content, placement, priority, and window through an audited transaction', async () => {
    const tx = bannerTx();
    const prisma = {
      $transaction: jest.fn(async (cb: (t: unknown) => unknown) => cb(tx)),
    };
    const { service, audit } = makeService(prisma);
    await service.createBanner(
      {
        title: ' Ra mắt ',
        imageUrl: ' /hero.jpg ',
        placement: 'HOME_STRIP',
        priority: 4,
        startsAt: '2026-12-01T00:00:00.000Z',
        endsAt: '2026-12-31T00:00:00.000Z',
      },
      'admin-1',
    );
    expect(tx.banner.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        title: 'Ra mắt',
        imageUrl: '/hero.jpg',
        placement: 'HOME_STRIP',
        priority: 4,
        startsAt: new Date('2026-12-01T00:00:00.000Z'),
        endsAt: new Date('2026-12-31T00:00:00.000Z'),
      }),
    });

    tx.banner.update.mockResolvedValue({
      ...stored,
      title: 'Mới',
      placement: 'CHECKOUT',
      priority: 8,
      startsAt: new Date('2026-12-02T00:00:00.000Z'),
      endsAt: new Date('2026-12-20T00:00:00.000Z'),
    });
    await service.updateBanner(
      'banner-1',
      {
        title: 'Mới',
        placement: 'CHECKOUT',
        priority: 8,
        startsAt: '2026-12-02T00:00:00.000Z',
        endsAt: '2026-12-20T00:00:00.000Z',
      },
      'admin-1',
    );
    expect(tx.banner.update).toHaveBeenCalledWith({
      where: { id: 'banner-1' },
      data: expect.objectContaining({
        title: 'Mới',
        placement: 'CHECKOUT',
        priority: 8,
        startsAt: new Date('2026-12-02T00:00:00.000Z'),
        endsAt: new Date('2026-12-20T00:00:00.000Z'),
      }),
    });
    expect(audit.record).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        actorId: 'admin-1',
        action: 'BANNER_UPDATED',
        resource: 'Banner',
        resourceId: 'banner-1',
        meta: expect.objectContaining({ placement: 'CHECKOUT', priority: 8 }),
      }),
    );
  });

  it('rejects a blank banner title or imageUrl before any write', async () => {
    const tx = bannerTx();
    const prisma = { $transaction: jest.fn(async (cb: (t: unknown) => unknown) => cb(tx)) };
    const { service } = makeService(prisma);
    await expect(service.createBanner({ title: '   ', imageUrl: '/hero.jpg' })).rejects.toThrow(BadRequestException);
    await expect(service.updateBanner('banner-1', { imageUrl: '  ' })).rejects.toThrow(BadRequestException);
    expect(tx.banner.create).not.toHaveBeenCalled();
    expect(tx.banner.update).not.toHaveBeenCalled();
  });

  it('hides a banner by setting status HIDDEN', async () => {
    const tx = bannerTx();
    const prisma = { $transaction: jest.fn(async (cb: (t: unknown) => unknown) => cb(tx)) };
    const { service } = makeService(prisma);
    await service.setBannerStatus('banner-1', 'HIDDEN', 'admin-1');
    expect(tx.banner.update).toHaveBeenCalledWith({ where: { id: 'banner-1' }, data: { status: 'HIDDEN' } });
  });
});

describe('MarketingService.overview', () => {
  it('keeps marketing overview spend and attributed value all-time', async () => {
    const prisma = {
      coupon: { count: jest.fn().mockResolvedValue(0) },
      couponRedemption: {
        count: jest.fn().mockResolvedValue(0),
        aggregate: jest.fn().mockResolvedValue({ _sum: { discountVnd: 0n } }),
      },
      marketingCampaign: {
        count: jest.fn().mockResolvedValue(1),
        findMany: jest.fn().mockResolvedValue([]),
      },
      marketingEvent: {
        aggregate: jest.fn().mockResolvedValue({ _sum: { valueVnd: 80n } }),
        // No findMany: campaign stats aggregate server-side now, and the empty
        // campaign list short-circuits before even the groupBy is needed.
      },
      newsletterSubscriber: { count: jest.fn().mockResolvedValue(2) },
    };
    const { service } = makeService(prisma);

    const overview = await service.overview();

    expect(prisma.marketingEvent.aggregate.mock.calls.map((call) => call[0].where)).toEqual([{ type: 'SPEND' }, { type: 'CONVERTED' }]);
    expect(overview.campaigns.totalSpendVnd).toBe('80');
    expect(overview.campaigns.attributedValueVnd).toBe('80');
    expect(prisma.coupon.count).toHaveBeenCalledWith({
      where: {
        status: 'ACTIVE',
        startsAt: { lte: expect.any(Date) },
        endsAt: { gte: expect.any(Date) },
        assignedUserId: null,
      },
    });
  });
});

describe('MarketingService.listCoupons', () => {
  it('marks personal vouchers and never exposes the assigned user id', async () => {
    const started = new Date(Date.now() - 1_000);
    const ended = new Date(Date.now() + 1_000);
    const findMany = jest.fn().mockResolvedValue([
      {
        id: 'c-public',
        code: 'PUBLIC10',
        name: 'Public',
        description: null,
        discountType: 'PERCENTAGE',
        discountValue: 1000n,
        maxDiscountVnd: null,
        minOrderVnd: 0n,
        startsAt: started,
        endsAt: ended,
        usageLimit: null,
        perUserLimit: 1,
        status: 'ACTIVE',
        createdById: 'admin-1',
        assignedUserId: null,
        createdAt: started,
        _count: { redemptions: 2 },
      },
      {
        id: 'c-personal',
        code: 'LOYAL-1A2B3C4D',
        name: 'Voucher 1 triệu',
        description: 'Giảm trực tiếp 1.000.000đ cho đơn hàng tiếp theo; dùng một lần, không quy đổi tiền mặt.',
        discountType: 'FIXED',
        discountValue: 1_000_000n,
        maxDiscountVnd: null,
        minOrderVnd: 0n,
        startsAt: started,
        endsAt: ended,
        usageLimit: 1,
        perUserLimit: 1,
        status: 'ACTIVE',
        createdById: null,
        assignedUserId: 'u-secret',
        createdAt: ended,
        _count: { redemptions: 0 },
      },
    ]);
    const { service } = makeService({ coupon: { findMany } });

    const result = await service.listCoupons();
    expect(result).toEqual([
      expect.objectContaining({ id: 'c-public', assigned: false, _count: { redemptions: 2 } }),
      expect.objectContaining({ id: 'c-personal', assigned: true, _count: { redemptions: 0 } }),
    ]);
    expect(result[0]).not.toHaveProperty('assignedUserId');
    expect(result[1]).not.toHaveProperty('assignedUserId');
    expect(JSON.stringify(result, (_key, value) => (typeof value === 'bigint' ? value.toString() : value))).not.toContain('u-secret');
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: { createdAt: 'desc' },
        take: 200,
        select: expect.objectContaining({
          assignedUserId: true,
          _count: { select: { redemptions: true } },
        }),
      }),
    );
  });
});

describe('MarketingService.previewCoupon', () => {
  function quote(overrides: Record<string, unknown> = {}) {
    return {
      id: 'q-1',
      userId: 'u1',
      config: {},
      snapshot: {},
      totalVnd: GROSS,
      expiresAt: new Date(Date.now() + 60_000),
      status: 'ACTIVE',
      createdAt: new Date(),
      ...overrides,
    };
  }

  function prismaFor(quoteRow: unknown, couponRow: unknown = coupon()) {
    return {
      // validateCoupon locks the coupon row before probing usage limits.
      $queryRaw: jest.fn().mockResolvedValue([]),
      quote: { findUnique: jest.fn().mockResolvedValue(quoteRow) },
      coupon: { findUnique: jest.fn().mockResolvedValue(couponRow) },
      couponRedemption: { count: jest.fn().mockResolvedValue(0) },
    };
  }

  it('returns every money amount as a string without recording a redemption', async () => {
    const prisma = prismaFor(quote());
    const { service } = makeService(prisma);
    const result = await service.previewCoupon('u1', { code: 'SAVE10', quoteId: 'q-1' });
    expect(result).toEqual({
      code: 'SAVE10',
      name: 'Save 10%',
      discountType: 'PERCENTAGE',
      discountValueVnd: '1000',
      discountVnd: '100000',
      grossAmountVnd: '1000000',
      netAmountVnd: '900000',
    });
  });

  it('rejects a quote that belongs to another user or has expired', async () => {
    const { service: foreign } = makeService(prismaFor(quote({ userId: 'someone-else' })));
    const { service: expired } = makeService(prismaFor(quote({ expiresAt: new Date(Date.now() - 60_000) })));
    await expect(foreign.previewCoupon('u1', { code: 'SAVE10', quoteId: 'q-1' })).rejects.toThrow(BadRequestException);
    await expect(expired.previewCoupon('u1', { code: 'SAVE10', quoteId: 'q-1' })).rejects.toThrow(BadRequestException);
  });

  it('rejects an unknown quote', async () => {
    const { service } = makeService(prismaFor(null));
    await expect(service.previewCoupon('u1', { code: 'SAVE10', quoteId: 'q-404' })).rejects.toThrow(NotFoundException);
  });

  it('rejects another account personal voucher and allows the owner to preview it', async () => {
    const personal = coupon({
      code: 'LOYAL-1A2B3C4D',
      discountType: 'FIXED',
      discountValue: 500_000n,
      assignedUserId: 'owner-1',
    });
    const { service: foreign } = makeService(prismaFor(quote(), personal));
    const error: unknown = await foreign.previewCoupon('u1', { code: 'LOYAL-1A2B3C4D', quoteId: 'q-1' }).then(
      () => null,
      (thrown: unknown) => thrown,
    );
    expect(error).toBeInstanceOf(BadRequestException);
    expect(JSON.stringify((error as BadRequestException).getResponse())).toContain('not available for this account');

    const { service: owner } = makeService(prismaFor(quote({ userId: 'owner-1' }), personal));
    const result = await owner.previewCoupon('owner-1', { code: 'LOYAL-1A2B3C4D', quoteId: 'q-1' });
    expect(result).toEqual({
      code: 'LOYAL-1A2B3C4D',
      name: 'Save 10%',
      discountType: 'FIXED',
      discountValueVnd: '500000',
      discountVnd: '500000',
      grossAmountVnd: '1000000',
      netAmountVnd: '500000',
    });
  });
});

describe('MarketingService.trackEvent', () => {
  it('records an anonymous OPENED/CLICKED event for a running campaign', async () => {
    const create = jest.fn().mockResolvedValue({});
    const findUnique = jest.fn().mockResolvedValue(campaign());
    const { service } = makeService({
      marketingCampaign: { findUnique },
      marketingEvent: { create },
    });
    const result = await service.trackEvent({ campaignCode: ' launch ', type: 'OPENED' });
    expect(result).toEqual({ ok: true });
    expect(findUnique).toHaveBeenCalledWith({ where: { code: 'LAUNCH' } });
    expect(create).toHaveBeenCalledWith({ data: { campaignId: 'camp-1', type: 'OPENED' } });
  });

  it('rejects unknown, non-running or out-of-window campaigns', async () => {
    const { service: unknown } = makeService({ marketingCampaign: { findUnique: jest.fn().mockResolvedValue(null) }, marketingEvent: { create: jest.fn() } });
    const { service: draft } = makeService({
      marketingCampaign: { findUnique: jest.fn().mockResolvedValue(campaign({ status: 'DRAFT' })) },
      marketingEvent: { create: jest.fn() },
    });
    const { service: ended } = makeService({
      marketingCampaign: { findUnique: jest.fn().mockResolvedValue(campaign({ endsAt: new Date(Date.now() - 60_000) })) },
      marketingEvent: { create: jest.fn() },
    });
    await expect(unknown.trackEvent({ campaignCode: 'NOPE', type: 'CLICKED' })).rejects.toThrow(BadRequestException);
    await expect(draft.trackEvent({ campaignCode: 'LAUNCH', type: 'CLICKED' })).rejects.toThrow(BadRequestException);
    await expect(ended.trackEvent({ campaignCode: 'LAUNCH', type: 'CLICKED' })).rejects.toThrow(BadRequestException);
  });
});

describe('MarketingService.subscribeNewsletter', () => {
  function subscriptionPrisma(existing: { status: string } | null, campaignRow: unknown = campaign({ id: 'camp-9' })) {
    const upsert = jest.fn().mockResolvedValue({ email: 'a@b.com', status: 'SUBSCRIBED' });
    const eventCreate = jest.fn().mockResolvedValue({});
    const tx = {
      newsletterSubscriber: {
        findUnique: jest.fn().mockResolvedValue(existing),
        upsert,
      },
      marketingEvent: { create: eventCreate },
    };
    const findCampaign = jest.fn().mockResolvedValue(campaignRow);
    const prisma = {
      marketingCampaign: { findUnique: findCampaign },
      $transaction: jest.fn(async (cb: (t: unknown) => unknown) => cb(tx)),
    };
    return { prisma, upsert, eventCreate, findCampaign };
  }

  it('normalizes the email, attributes the campaign, re-subscribes and records a SUBSCRIBED event', async () => {
    const { prisma, upsert, eventCreate, findCampaign } = subscriptionPrisma(null);
    const { service } = makeService(prisma);
    const result = await service.subscribeNewsletter({ email: '  A@B.com ', campaignCode: ' launch ' });
    expect(result).toEqual({ email: 'a@b.com', status: 'SUBSCRIBED' });
    expect(findCampaign).toHaveBeenCalledWith({ where: { code: 'LAUNCH' } });
    expect(upsert).toHaveBeenCalledWith({
      where: { email: 'a@b.com' },
      create: { email: 'a@b.com', status: 'SUBSCRIBED', source: 'storefront', campaignId: 'camp-9' },
      update: { status: 'SUBSCRIBED', campaignId: 'camp-9' },
    });
    expect(eventCreate).toHaveBeenCalledWith({ data: { campaignId: 'camp-9', type: 'SUBSCRIBED' } });
  });

  it('does not double-count an idempotent repeat submit or an unattributed signup', async () => {
    const subscribed = subscriptionPrisma({ status: 'SUBSCRIBED' });
    const { service: repeat } = makeService(subscribed.prisma);
    await repeat.subscribeNewsletter({ email: 'a@b.com', campaignCode: 'LAUNCH' });
    expect(subscribed.eventCreate).not.toHaveBeenCalled();

    const unattributed = subscriptionPrisma(null, null);
    const { service: plain } = makeService(unattributed.prisma);
    await plain.subscribeNewsletter({ email: 'a@b.com' });
    expect(unattributed.eventCreate).not.toHaveBeenCalled();
  });

  it('counts a resubscribe after opt-out as a new SUBSCRIBED event', async () => {
    const { prisma, eventCreate } = subscriptionPrisma({ status: 'UNSUBSCRIBED' });
    const { service } = makeService(prisma);
    await service.subscribeNewsletter({ email: 'a@b.com', campaignCode: 'LAUNCH' });
    expect(eventCreate).toHaveBeenCalledWith({ data: { campaignId: 'camp-9', type: 'SUBSCRIBED' } });
  });

  it('unsubscribes idempotently for a normalized address and clears marketing consent', async () => {
    const updateMany = jest.fn().mockResolvedValue({ count: 1 });
    const userUpdateMany = jest.fn().mockResolvedValue({ count: 1 });
    const { service } = makeService({
      newsletterSubscriber: { updateMany },
      user: { updateMany: userUpdateMany },
    });
    expect(await service.unsubscribeNewsletter({ email: '  A@B.com ' })).toEqual({ ok: true });
    expect(updateMany).toHaveBeenCalledWith({
      where: { email: 'a@b.com', status: 'SUBSCRIBED' },
      data: { status: 'UNSUBSCRIBED' },
    });
    expect(userUpdateMany).toHaveBeenCalledWith({
      where: { email: 'a@b.com', OR: [{ marketingEmail: true }, { cartDealEmail: true }] },
      data: { marketingEmail: false, cartDealEmail: false },
    });
  });
});

describe('MarketingService.campaignStats', () => {
  const MS_PER_DAY = 24 * 60 * 60 * 1000;
  const daysAgo = (days: number) => new Date(Date.now() - days * MS_PER_DAY);

  function statsPrisma(overrides: Record<string, unknown> = {}) {
    return {
      marketingCampaign: { findUnique: jest.fn().mockResolvedValue(campaign()) },
      marketingEvent: {
        // Totals come from the server-side GROUP BY; batch rows contribute their
        // extra events through the $queryRaw correction (99+1 rows+1 single = 101 sent).
        groupBy: jest.fn().mockResolvedValue([
          { campaignId: 'camp-1', type: 'SENT', _count: { _all: 2 }, _sum: { valueVnd: 0n } },
          { campaignId: 'camp-1', type: 'OPENED', _count: { _all: 1 }, _sum: { valueVnd: 0n } },
          { campaignId: 'camp-1', type: 'CLICKED', _count: { _all: 1 }, _sum: { valueVnd: 0n } },
          { campaignId: 'camp-1', type: 'SUBSCRIBED', _count: { _all: 1 }, _sum: { valueVnd: 0n } },
          { campaignId: 'camp-1', type: 'CONVERTED', _count: { _all: 1 }, _sum: { valueVnd: 2_500_000n } },
          { campaignId: 'camp-1', type: 'SPEND', _count: { _all: 1 }, _sum: { valueVnd: 1_000_000n } },
        ]),
        count: jest.fn().mockResolvedValue(4),
        // Only the zero-filled 30d daily series still reads rows (ascending).
        findMany: jest.fn().mockResolvedValue([
          { type: 'SENT', valueVnd: 0n, metadata: { batchCount: 10 }, createdAt: daysAgo(0) },
          { type: 'CONVERTED', valueVnd: 500_000n, metadata: null, createdAt: daysAgo(0) },
          { type: 'SPEND', valueVnd: 200_000n, metadata: null, createdAt: daysAgo(1) },
          { type: 'CLICKED', valueVnd: 0n, metadata: null, createdAt: daysAgo(40) }, // out of the 30d window
        ]),
      },
      $queryRaw: jest.fn().mockResolvedValue([
        { campaignId: 'camp-1', type: 'SENT', extraEvents: 99 },
        { campaignId: 'camp-1', type: 'OPENED', extraEvents: 39 },
      ]),
      couponRedemption: {
        aggregate: jest.fn().mockResolvedValue({ _count: { _all: 3 }, _sum: { discountVnd: 150_000n } }),
      },
      ...overrides,
    };
  }

  it('returns the funnel, money as strings, ROAS and coupon redemptions for the campaign', async () => {
    const prisma = statsPrisma();
    const { service } = makeService(prisma);

    const stats = await service.campaignStats('camp-1');

    expect(stats.campaignId).toBe('camp-1');
    expect(stats.code).toBe('LAUNCH');
    expect(stats.funnel).toEqual({ sent: 101, opened: 40, clicked: 1, subscribed: 1, converted: 1 });
    expect(stats.spendVnd).toBe('1000000');
    expect(stats.attributedValueVnd).toBe('2500000');
    expect(stats.roas).toBe(2.5);
    expect(stats.couponRedemptions).toBe(3);
    expect(stats.couponDiscountVnd).toBe('150000');
    // Redemptions attribute through the order's campaignCode, not a coupon FK;
    // personal loyalty vouchers are excluded from marketing ROI.
    expect(prisma.couponRedemption.aggregate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { order: { campaignCode: 'LAUNCH' }, coupon: { assignedUserId: null } },
      }),
    );
  });

  it('computes the totals from the groupBy aggregation, never from a capped row slice', async () => {
    const prisma = statsPrisma();
    const { service } = makeService(prisma);

    const stats = await service.campaignStats('camp-1');

    // The all-time funnel/money totals aggregate in Postgres over every event…
    expect(prisma.marketingEvent.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        by: ['campaignId', 'type'],
        where: { campaignId: { in: ['camp-1'] } },
      }),
    );
    // …and no findMany without the 30-day window feeds the response: the only
    // row scan left is the bounded daily-series read.
    for (const call of prisma.marketingEvent.findMany.mock.calls) {
      expect(call[0].where.createdAt).toBeDefined();
      expect(call[0].take).toBe(10_000);
      // Newest-first guarantees a truncated scan still keeps recent days.
      expect(call[0].orderBy).toEqual({ createdAt: 'desc' });
    }
    // Batch extras multiply beyond the row count: 2 SENT rows + 99 extra = 101.
    expect(stats.funnel.sent).toBe(101);
    expect(stats.funnel.opened).toBe(40);
  });

  it('produces full totals above the old 10_000-row cap', async () => {
    const prisma = statsPrisma({
      marketingEvent: {
        groupBy: jest.fn().mockResolvedValue([
          { campaignId: 'camp-1', type: 'SENT', _count: { _all: 15_000 }, _sum: { valueVnd: 0n } },
          { campaignId: 'camp-1', type: 'CONVERTED', _count: { _all: 12_345 }, _sum: { valueVnd: 99_000_000n } },
          { campaignId: 'camp-1', type: 'SPEND', _count: { _all: 400 }, _sum: { valueVnd: 33_000_000n } },
        ]),
        count: jest.fn().mockResolvedValue(0),
        findMany: jest.fn().mockResolvedValue([]),
      },
      $queryRaw: jest.fn().mockResolvedValue([
        // One bulk blast of 5_000 recipients collapses to one row: 4_999 extra events.
        { campaignId: 'camp-1', type: 'SENT', extraEvents: 4_999 },
      ]),
    });
    const { service } = makeService(prisma);

    const stats = await service.campaignStats('camp-1');

    expect(stats.funnel.sent).toBe(19_999); // 15_000 rows + 4_999 batch extras, no truncation
    expect(stats.funnel.converted).toBe(12_345);
    expect(stats.attributedValueVnd).toBe('99000000');
    expect(stats.spendVnd).toBe('33000000');
    expect(stats.roas).toBe(3);
  });

  it('zero-fills a 30-day daily series and buckets batched funnel rows per day', async () => {
    const prisma = statsPrisma();
    const { service } = makeService(prisma);

    const stats = await service.campaignStats('camp-1');

    expect(stats.series30d).toHaveLength(30);
    expect(stats.truncated).toBe(false);
    const today = stats.series30d[29];
    expect(today.sent).toBe(10);
    expect(today.converted).toBe(1);
    expect(today.spendVnd).toBe('0');
    expect(today.attributedValueVnd).toBe('500000');
    const yesterday = stats.series30d[28];
    expect(yesterday.spendVnd).toBe('200000');
    // The CLICKED row 40 days ago is outside the 30d window and never bucketed.
    expect(stats.series30d.reduce((sum, day) => sum + day.clicked, 0)).toBe(0);
    expect(stats.series30d[0].date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('flags the series as truncated when the window holds more rows than the scan cap', async () => {
    const prisma = statsPrisma({
      marketingEvent: {
        groupBy: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(10_001),
        findMany: jest.fn().mockResolvedValue([{ type: 'SENT', valueVnd: 0n, metadata: null, createdAt: daysAgo(0) }]),
      },
    });
    const { service } = makeService(prisma);

    const stats = await service.campaignStats('camp-1');

    expect(stats.truncated).toBe(true);
    expect(stats.series30d).toHaveLength(30);
  });

  it('returns a null ROAS and zeroed coupon totals when the campaign has no money events', async () => {
    const prisma = statsPrisma({
      marketingEvent: {
        groupBy: jest.fn().mockResolvedValue([{ campaignId: 'camp-1', type: 'SENT', _count: { _all: 1 }, _sum: { valueVnd: 0n } }]),
        count: jest.fn().mockResolvedValue(0),
        findMany: jest.fn().mockResolvedValue([]),
      },
      $queryRaw: jest.fn().mockResolvedValue([]),
      couponRedemption: { aggregate: jest.fn().mockResolvedValue({ _count: { _all: 0 }, _sum: { discountVnd: null } }) },
    });
    const { service } = makeService(prisma);

    const stats = await service.campaignStats('camp-1');

    expect(stats.funnel).toEqual({ sent: 1, opened: 0, clicked: 0, subscribed: 0, converted: 0 });
    expect(stats.spendVnd).toBe('0');
    expect(stats.attributedValueVnd).toBe('0');
    expect(stats.roas).toBeNull();
    expect(stats.couponRedemptions).toBe(0);
    expect(stats.couponDiscountVnd).toBe('0');
  });

  it('rejects an unknown campaign before reading events', async () => {
    const prisma = statsPrisma({ marketingCampaign: { findUnique: jest.fn().mockResolvedValue(null) } });
    const { service } = makeService(prisma);

    await expect(service.campaignStats('camp-404')).rejects.toThrow(NotFoundException);
    expect(prisma.marketingEvent.groupBy).not.toHaveBeenCalled();
    expect(prisma.marketingEvent.findMany).not.toHaveBeenCalled();
  });
});

describe('MarketingService.listCampaigns aggregation', () => {
  it('attaches exact per-campaign stats from the groupBy aggregation without any event row read', async () => {
    // Fail-before double: marketingEvent exposes no findMany at all — the old
    // capped slice implementation throws `findMany is not a function` here.
    const prisma = {
      marketingCampaign: {
        findMany: jest.fn().mockResolvedValue([campaign(), campaign({ id: 'camp-2', code: 'TET' })]),
      },
      marketingEvent: {
        groupBy: jest.fn().mockResolvedValue([
          { campaignId: 'camp-1', type: 'SENT', _count: { _all: 12_000 }, _sum: { valueVnd: 0n } },
          { campaignId: 'camp-1', type: 'CLICKED', _count: { _all: 600 }, _sum: { valueVnd: 0n } },
          { campaignId: 'camp-1', type: 'CONVERTED', _count: { _all: 30 }, _sum: { valueVnd: 75_000_000n } },
          { campaignId: 'camp-1', type: 'SPEND', _count: { _all: 5 }, _sum: { valueVnd: 25_000_000n } },
          { campaignId: 'camp-2', type: 'SENT', _count: { _all: 3 }, _sum: { valueVnd: 0n } },
        ]),
      },
      $queryRaw: jest.fn(async (strings: TemplateStringsArray) => {
        if (strings.join('').includes('CouponRedemption')) {
          return [{ campaignCode: 'LAUNCH', redemptions: 2, discountVnd: 300_000n }];
        }
        return [
          { campaignId: 'camp-1', type: 'SENT', extraEvents: 9_999 },
          { campaignId: 'camp-1', type: 'CLICKED', extraEvents: 49 },
        ];
      }),
    };
    const { service } = makeService(prisma);

    const campaigns = await service.listCampaigns();

    expect(campaigns).toHaveLength(2);
    // Coupon attribution joins the order's campaignCode in one grouped query.
    expect(campaigns[0].couponRedemptions).toBe(2);
    expect(campaigns[0].couponDiscountVnd).toBe('300000');
    expect(campaigns[1].couponRedemptions).toBe(0);
    expect(campaigns[1].couponDiscountVnd).toBe('0');
    const first = campaigns[0].stats;
    // 12_000 rows + 9_999 batch extras — exact beyond the old 10_000-row cap.
    expect(first.sent).toBe(21_999);
    expect(first.clicked).toBe(649);
    expect(first.converted).toBe(30);
    expect(first.convertedValueVnd).toBe('75000000');
    expect(first.spendVnd).toBe('25000000');
    expect(first.roas).toBe(3);
    const second = campaigns[1].stats;
    expect(second.sent).toBe(3);
    expect(second.roas).toBeNull();
    // Both campaigns aggregate in one pair of queries over the id set.
    expect(prisma.marketingEvent.groupBy).toHaveBeenCalledTimes(1);
    expect(prisma.marketingEvent.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({ where: { campaignId: { in: ['camp-1', 'camp-2'] } } }),
    );
  });

  it('returns an empty list without touching the event store when no campaigns exist', async () => {
    const prisma = {
      marketingCampaign: { findMany: jest.fn().mockResolvedValue([]) },
      marketingEvent: { groupBy: jest.fn() },
    };
    const { service } = makeService(prisma);
    expect(await service.listCampaigns()).toEqual([]);
    expect(prisma.marketingEvent.groupBy).not.toHaveBeenCalled();
  });
});

describe('MarketingService duplicate-code conflicts and coupon bounds', () => {
  const duplicate = () =>
    new Prisma.PrismaClientKnownRequestError('Unique constraint failed', { code: 'P2002', clientVersion: '6.19.0' });

  it('turns a duplicate coupon code into a 409 conflict instead of a 500', async () => {
    const prisma = { $transaction: jest.fn().mockRejectedValue(duplicate()) };
    const { service } = makeService(prisma);
    await expect(
      service.createCoupon({
        code: 'DUP2026',
        name: 'Dup',
        discountType: 'FIXED',
        discountValue: '1000',
        startsAt: new Date().toISOString(),
        endsAt: new Date(Date.now() + 86_400_000).toISOString(),
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('turns a duplicate campaign code into a 409 conflict instead of a 500', async () => {
    const prisma = { $transaction: jest.fn().mockRejectedValue(duplicate()) };
    const { service } = makeService(prisma);
    await expect(
      service.createCampaign({
        code: 'DUP2026',
        name: 'Dup',
        channel: 'EMAIL',
        budgetVnd: '0',
        startsAt: new Date().toISOString(),
        endsAt: new Date(Date.now() + 86_400_000).toISOString(),
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('rejects percentage and fixed coupons whose discount value is zero', async () => {
    const { service } = makeService({ $transaction: jest.fn() });
    for (const discountType of ['PERCENTAGE', 'FIXED'] as const) {
      await expect(
        service.createCoupon({
          code: 'ZERO2026',
          name: 'Zero',
          discountType,
          discountValue: '0',
          startsAt: new Date().toISOString(),
          endsAt: new Date(Date.now() + 86_400_000).toISOString(),
        }),
      ).rejects.toThrow(BadRequestException);
    }
  });
});

describe('MarketingService coupon audit + normalisation', () => {
  const validDto = {
    code: 'SUMMER2026',
    name: 'Summer',
    discountType: 'PERCENTAGE' as const,
    discountValue: '1000',
    startsAt: new Date().toISOString(),
    endsAt: new Date(Date.now() + 86_400_000).toISOString(),
  };

  function txCapture() {
    const auditLogCreate = jest.fn().mockResolvedValue({});
    const tx = {
      coupon: {
        create: jest.fn().mockResolvedValue({
          id: 'cpn-new', code: 'SUMMER2026', discountType: 'PERCENTAGE', discountValue: 1000n,
          maxDiscountVnd: null, minOrderVnd: 0n, startsAt: new Date(), endsAt: new Date(),
        }),
        update: jest.fn().mockResolvedValue({ id: 'cpn-1', code: 'SUMMER2026', status: 'DISABLED' }),
        findUnique: jest.fn().mockResolvedValue({ id: 'cpn-1' }),
      },
      marketingCampaign: { findUnique: jest.fn().mockResolvedValue({ id: 'camp-1', code: 'LAUNCH' }) },
      marketingEvent: { create: jest.fn().mockResolvedValue({ id: 'evt-1' }) },
      auditLog: { create: auditLogCreate },
    };
    return tx;
  }

  it('createCoupon writes COUPON_CREATED inside one transaction with the creator as actor', async () => {
    const tx = txCapture();
    const prisma = { $transaction: jest.fn(async (cb: (t: unknown) => unknown) => cb(tx)) };
    const { service, audit } = makeService(prisma);
    await service.createCoupon(validDto, 'admin-1');
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(audit.record).toHaveBeenCalledWith(tx, expect.objectContaining({
      actorId: 'admin-1', action: 'COUPON_CREATED', resource: 'Coupon', resourceId: 'cpn-new',
    }));
  });

  it('setCouponStatus writes COUPON_STATUS_UPDATED with the admin actor and 404s unknown ids', async () => {
    const tx = txCapture();
    const prisma = { $transaction: jest.fn(async (cb: (t: unknown) => unknown) => cb(tx)) };
    const { service, audit } = makeService(prisma);
    await service.setCouponStatus('cpn-1', 'DISABLED', 'admin-1');
    expect(audit.record).toHaveBeenCalledWith(tx, expect.objectContaining({
      actorId: 'admin-1', action: 'COUPON_STATUS_UPDATED', meta: expect.objectContaining({ status: 'DISABLED' }),
    }));

    tx.coupon.findUnique.mockResolvedValue(null);
    await expect(service.setCouponStatus('missing', 'DISABLED', 'admin-1')).rejects.toThrow(NotFoundException);
  });

  it('addCampaignSpend writes CAMPAIGN_SPEND_RECORDED inside the same transaction', async () => {
    const tx = txCapture();
    const prisma = { $transaction: jest.fn(async (cb: (t: unknown) => unknown) => cb(tx)) };
    const { service, audit } = makeService(prisma);
    await service.addCampaignSpend('camp-1', { amountVnd: '5000' }, 'admin-1');
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(audit.record).toHaveBeenCalledWith(tx, expect.objectContaining({
      actorId: 'admin-1', action: 'CAMPAIGN_SPEND_RECORDED', resourceId: 'camp-1',
    }));
  });

  it('addCampaignSpend resolves a replayed idempotency key to the row it already wrote', async () => {
    const existing = { id: 'idem_SPEND_camp-1_invoice-7', type: 'SPEND' };
    const tx = {
      marketingCampaign: { findUnique: jest.fn().mockResolvedValue({ id: 'camp-1', code: 'LAUNCH' }) },
      marketingEvent: {
        create: jest.fn().mockRejectedValue(
          new Prisma.PrismaClientKnownRequestError('Unique constraint failed', { code: 'P2002', clientVersion: '6.19.0' }),
        ),
        findUnique: jest.fn().mockResolvedValue(existing),
      },
    };
    const prisma = { $transaction: jest.fn(async (cb: (t: unknown) => unknown) => cb(tx)) };
    const { service, audit } = makeService(prisma);
    const result = await service.addCampaignSpend('camp-1', { amountVnd: '5000', idempotencyKey: 'invoice-7' }, 'admin-1');
    expect(result).toBe(existing);
    expect(tx.marketingEvent.create).toHaveBeenCalledWith({
      data: { id: 'idem_SPEND_camp-1_invoice-7', campaignId: 'camp-1', type: 'SPEND', valueVnd: 5000n, metadata: { idempotencyKey: 'invoice-7' } },
    });
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('updateCampaign edits the budget in one audited transaction and rejects a reversed window', async () => {
    const existing = {
      id: 'camp-1',
      code: 'LAUNCH',
      startsAt: new Date('2026-01-01T00:00:00.000Z'),
      endsAt: new Date('2026-02-01T00:00:00.000Z'),
    };
    const tx = {
      marketingCampaign: {
        findUnique: jest.fn().mockResolvedValue(existing),
        update: jest.fn().mockResolvedValue({ ...existing, budgetVnd: 100n }),
      },
    };
    const prisma = { $transaction: jest.fn(async (cb: (t: unknown) => unknown) => cb(tx)) };
    const { service, audit } = makeService(prisma);
    const updated = await service.updateCampaign('camp-1', { budgetVnd: '100' }, 'admin-1');
    expect(updated.budgetVnd).toBe(100n);
    expect(audit.record).toHaveBeenCalledWith(tx, expect.objectContaining({
      actorId: 'admin-1', action: 'CAMPAIGN_UPDATED', resourceId: 'camp-1',
      meta: expect.objectContaining({ budgetVnd: '100' }),
    }));

    await expect(
      service.updateCampaign('camp-1', { startsAt: '2026-03-01T00:00:00.000Z', endsAt: '2026-02-01T00:00:00.000Z' }, 'admin-1'),
    ).rejects.toThrow(BadRequestException);

    tx.marketingCampaign.findUnique.mockResolvedValue(null);
    await expect(service.updateCampaign('missing', { budgetVnd: '100' }, 'admin-1')).rejects.toThrow(NotFoundException);
  });

  it('validateCoupon resolves a lowercase input against the uppercase canonical row', async () => {
    const { tx } = couponTx(coupon({ code: 'SAVE10' }));
    const { service } = makeService({});
    const result = await service.validateCoupon(tx, { code: 'save10', userId: 'u1', grossAmountVnd: GROSS });
    expect(result.coupon.code).toBe('SAVE10');
    expect(tx.coupon.findUnique).toHaveBeenCalledWith({ where: { code: 'SAVE10' } });
  });

  it('validateCoupon falls back to the raw form for a legacy lowercase row', async () => {
    const legacyRow = coupon({ code: 'legacy25' });
    const findUnique = jest.fn(async (args: { where: { code: string } }) => (args.where.code === 'legacy25' ? legacyRow : null));
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      coupon: { findUnique },
      couponRedemption: { count: jest.fn().mockResolvedValue(0) },
    } as never;
    const { service } = makeService({});
    const result = await service.validateCoupon(tx, { code: 'legacy25', userId: 'u1', grossAmountVnd: GROSS });
    expect(result.coupon.code).toBe('legacy25');
    expect(findUnique).toHaveBeenCalledWith({ where: { code: 'LEGACY25' } });
    expect(findUnique).toHaveBeenLastCalledWith({ where: { code: 'legacy25' } });
  });
});

describe('MarketingService campaign + banner audits', () => {
  const campaignDto = {
    code: 'TET2026',
    name: 'Tết campaign',
    channel: 'EMAIL' as const,
    objective: 'SALES' as const,
    budgetVnd: '5000000',
    startsAt: '2026-01-01T00:00:00.000Z',
    endsAt: '2026-02-01T00:00:00.000Z',
  };

  function campaignTx() {
    return {
      marketingCampaign: {
        create: jest.fn().mockResolvedValue({
          id: 'camp-new',
          code: 'TET2026',
          name: 'Tết campaign',
          channel: 'EMAIL',
          objective: 'SALES',
          budgetVnd: 5_000_000n,
          startsAt: new Date('2026-01-01T00:00:00.000Z'),
          endsAt: new Date('2026-02-01T00:00:00.000Z'),
        }),
        findUnique: jest.fn().mockResolvedValue({ id: 'camp-1', code: 'LAUNCH' }),
        update: jest.fn().mockResolvedValue({ id: 'camp-1', code: 'LAUNCH', status: 'PAUSED' }),
      },
      banner: {
        create: jest.fn().mockResolvedValue({
          id: 'banner-new',
          title: 'Ra mắt',
          placement: 'HOME_HERO',
          priority: 0,
          startsAt: null,
          endsAt: null,
        }),
        findUnique: jest.fn().mockResolvedValue({ id: 'banner-1', title: 'Cũ' }),
        update: jest.fn().mockResolvedValue({ id: 'banner-1', title: 'Cũ', status: 'HIDDEN' }),
      },
    };
  }

  function txPrisma(tx: unknown) {
    return { $transaction: jest.fn(async (cb: (t: unknown) => unknown) => cb(tx)) };
  }

  it('createCampaign writes CAMPAIGN_CREATED inside one transaction with the admin as actor', async () => {
    const tx = campaignTx();
    const prisma = txPrisma(tx);
    const { service, audit } = makeService(prisma);

    const created = await service.createCampaign(campaignDto, 'admin-1');

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(created.id).toBe('camp-new');
    expect(audit.record).toHaveBeenCalledTimes(1);
    expect(audit.record).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        actorId: 'admin-1',
        action: 'CAMPAIGN_CREATED',
        resource: 'MarketingCampaign',
        resourceId: 'camp-new',
        meta: expect.objectContaining({ code: 'TET2026', budgetVnd: '5000000' }),
      }),
    );
  });

  it('setCampaignStatus writes CAMPAIGN_STATUS inside one transaction and 404s unknown ids without auditing', async () => {
    const tx = campaignTx();
    const prisma = txPrisma(tx);
    const { service, audit } = makeService(prisma);

    await service.setCampaignStatus('camp-1', 'PAUSED', 'admin-1');

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(audit.record).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        actorId: 'admin-1',
        action: 'CAMPAIGN_STATUS',
        resource: 'MarketingCampaign',
        resourceId: 'camp-1',
        meta: expect.objectContaining({ code: 'LAUNCH', status: 'PAUSED' }),
      }),
    );

    audit.record.mockClear();
    tx.marketingCampaign.findUnique.mockResolvedValue(null);
    await expect(service.setCampaignStatus('missing', 'PAUSED', 'admin-1')).rejects.toThrow(NotFoundException);
    expect(audit.record).not.toHaveBeenCalled();
    expect(tx.marketingCampaign.update).toHaveBeenCalledTimes(1);
  });

  it('createBanner writes BANNER_CREATED inside one transaction with the admin as actor', async () => {
    const tx = campaignTx();
    const prisma = txPrisma(tx);
    const { service, audit } = makeService(prisma);

    await service.createBanner({ title: 'Ra mắt', imageUrl: '/hero.jpg' }, 'admin-1');

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(audit.record).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        actorId: 'admin-1',
        action: 'BANNER_CREATED',
        resource: 'Banner',
        resourceId: 'banner-new',
        meta: expect.objectContaining({ title: 'Ra mắt', placement: 'HOME_HERO' }),
      }),
    );
  });

  it('setBannerStatus writes BANNER_STATUS inside one transaction and 404s unknown ids without auditing', async () => {
    const tx = campaignTx();
    const prisma = txPrisma(tx);
    const { service, audit } = makeService(prisma);

    await service.setBannerStatus('banner-1', 'HIDDEN', 'admin-1');

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(audit.record).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        actorId: 'admin-1',
        action: 'BANNER_STATUS',
        resource: 'Banner',
        resourceId: 'banner-1',
        meta: expect.objectContaining({ status: 'HIDDEN' }),
      }),
    );

    audit.record.mockClear();
    tx.banner.findUnique.mockResolvedValue(null);
    await expect(service.setBannerStatus('missing', 'HIDDEN', 'admin-1')).rejects.toThrow(NotFoundException);
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('falls back to a null actor when no admin id is passed, matching the coupon audit contract', async () => {
    const tx = campaignTx();
    const prisma = txPrisma(tx);
    const { service, audit } = makeService(prisma);

    await service.createCampaign(campaignDto);

    expect(audit.record).toHaveBeenCalledWith(tx, expect.objectContaining({ actorId: null }));
  });
});
