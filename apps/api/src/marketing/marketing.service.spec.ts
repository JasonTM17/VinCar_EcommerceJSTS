import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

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
  return new MarketingService(prisma as unknown as PrismaService);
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
  const service = makeService({});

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
});

describe('MarketingService.recordRedemption', () => {
  it('creates exactly one redemption row per order', async () => {
    const service = makeService({});
    const create = jest.fn().mockResolvedValue({ id: 'red-1' });
    const tx = { couponRedemption: { create } } as unknown as Prisma.TransactionClient;
    await service.recordRedemption(tx, { couponId: 'cpn-1', orderId: 'ord-1', userId: 'u1', discountVnd: 100_000n });
    expect(create).toHaveBeenCalledWith({ data: { couponId: 'cpn-1', orderId: 'ord-1', userId: 'u1', discountVnd: 100_000n } });
  });
});

describe('MarketingService.recordConversion', () => {
  const service = makeService({});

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

  it('does not even query when the order carries no campaign code', async () => {
    const tx = conversionTx(campaign());
    await service.recordConversion(tx, null, 'ord-1', 2_500_000n);
    expect(tx.marketingCampaign.findUnique).not.toHaveBeenCalled();
    expect(tx.marketingEvent.create).not.toHaveBeenCalled();
  });
});

describe('MarketingService.buildCampaignStats', () => {
  const service = makeService({});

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
    };
  }

  it('creates one real row per event for counts up to 50', async () => {
    const prisma = eventPrisma(campaign());
    const service = makeService(prisma);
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
    const service = makeService(prisma);
    await service.recordCampaignEvents('camp-1', { type: 'OPENED' });
    expect(prisma.marketingEvent.createMany).toHaveBeenCalledWith({ data: [{ campaignId: 'camp-1', type: 'OPENED' }] });
  });

  it('collapses counts above 50 into one row with metadata.batchCount and no money', async () => {
    const prisma = eventPrisma(campaign());
    const service = makeService(prisma);
    const result = await service.recordCampaignEvents('camp-1', { type: 'SENT', count: 5000 });
    expect(result).toEqual({ recorded: 5000, batched: true });
    expect(prisma.marketingEvent.create).toHaveBeenCalledWith({
      data: { campaignId: 'camp-1', type: 'SENT', valueVnd: 0n, metadata: { batchCount: 5000 } },
    });
    expect(prisma.marketingEvent.createMany).not.toHaveBeenCalled();
  });

  it('rejects an unknown campaign', async () => {
    const service = makeService(eventPrisma(null));
    await expect(service.recordCampaignEvents('camp-404', { type: 'CLICKED', count: 10 })).rejects.toThrow(NotFoundException);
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
    const service = makeService(prisma);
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
    const foreign = makeService(prismaFor(quote({ userId: 'someone-else' })));
    const expired = makeService(prismaFor(quote({ expiresAt: new Date(Date.now() - 60_000) })));
    await expect(foreign.previewCoupon('u1', { code: 'SAVE10', quoteId: 'q-1' })).rejects.toThrow(BadRequestException);
    await expect(expired.previewCoupon('u1', { code: 'SAVE10', quoteId: 'q-1' })).rejects.toThrow(BadRequestException);
  });

  it('rejects an unknown quote', async () => {
    const service = makeService(prismaFor(null));
    await expect(service.previewCoupon('u1', { code: 'SAVE10', quoteId: 'q-404' })).rejects.toThrow(NotFoundException);
  });
});

describe('MarketingService.trackEvent', () => {
  it('records an anonymous OPENED/CLICKED event for a running campaign', async () => {
    const create = jest.fn().mockResolvedValue({});
    const service = makeService({
      marketingCampaign: { findUnique: jest.fn().mockResolvedValue(campaign()) },
      marketingEvent: { create },
    });
    const result = await service.trackEvent({ campaignCode: 'LAUNCH', type: 'OPENED' });
    expect(result).toEqual({ ok: true });
    expect(create).toHaveBeenCalledWith({ data: { campaignId: 'camp-1', type: 'OPENED' } });
  });

  it('rejects unknown or non-running campaigns', async () => {
    const unknown = makeService({ marketingCampaign: { findUnique: jest.fn().mockResolvedValue(null) }, marketingEvent: { create: jest.fn() } });
    const draft = makeService({
      marketingCampaign: { findUnique: jest.fn().mockResolvedValue(campaign({ status: 'DRAFT' })) },
      marketingEvent: { create: jest.fn() },
    });
    await expect(unknown.trackEvent({ campaignCode: 'NOPE', type: 'CLICKED' })).rejects.toThrow(BadRequestException);
    await expect(draft.trackEvent({ campaignCode: 'LAUNCH', type: 'CLICKED' })).rejects.toThrow(BadRequestException);
  });
});

describe('MarketingService.subscribeNewsletter', () => {
  it('normalizes the email, attributes the campaign and re-subscribes', async () => {
    const upsert = jest.fn().mockResolvedValue({ email: 'a@b.com', status: 'SUBSCRIBED' });
    const service = makeService({
      marketingCampaign: { findUnique: jest.fn().mockResolvedValue(campaign({ id: 'camp-9' })) },
      newsletterSubscriber: { upsert },
    });
    const result = await service.subscribeNewsletter({ email: '  A@B.com ', campaignCode: 'LAUNCH' });
    expect(result).toEqual({ email: 'a@b.com', status: 'SUBSCRIBED' });
    expect(upsert).toHaveBeenCalledWith({
      where: { email: 'a@b.com' },
      create: { email: 'a@b.com', status: 'SUBSCRIBED', source: 'storefront', campaignId: 'camp-9' },
      update: { status: 'SUBSCRIBED', campaignId: 'camp-9' },
    });
  });
});
