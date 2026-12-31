import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { enqueueCartDealsForCartItem, enqueueCartDealsForOwner } from '@autonova/outbox';
import { PrismaService } from '../prisma/prisma.service';
import { CART_ERRORS } from './cart.dto';
import {
  CartService,
  MAX_CART_ITEMS,
  parseCartDealEmail,
  parseCartItemInput,
  parsePreviewTrimIds,
} from './cart.service';

jest.mock('@autonova/outbox', () => ({
  enqueueCartDealsForCartItem: jest.fn(),
  enqueueCartDealsForOwner: jest.fn(),
}));

const enqueueItemMock = jest.mocked(enqueueCartDealsForCartItem);
const enqueueOwnerMock = jest.mocked(enqueueCartDealsForOwner);

function makeService(prisma: unknown) {
  return { service: new CartService(prisma as PrismaService) };
}

function promotion(overrides: Record<string, unknown> = {}) {
  return {
    id: 'p1',
    code: 'TET2026',
    name: 'Tết',
    discountType: 'FIXED',
    discountValue: 50_000_000n,
    maxDiscountVnd: null,
    minVehiclePriceVnd: 0n,
    stacking: 'EXCLUSIVE',
    models: [],
    excludedTrims: [],
    ...overrides,
  };
}

function modelRow(id: string, status = 'PUBLISHED') {
  return {
    id,
    slug: `model-${id}`,
    name: `Model ${id}`,
    status,
    category: 'SUV',
    segment: 'gia-dinh',
    bodyStyle: 'suv',
    powertrain: 'BEV',
    seats: 5,
    cardImage: `/${id}.png`,
    heroImage: null,
    brand: { name: 'Lạc Việt' },
  };
}

beforeEach(() => {
  enqueueItemMock.mockReset().mockResolvedValue(1);
  enqueueOwnerMock.mockReset().mockResolvedValue(1);
});

describe('cart DTO parsing', () => {
  it('accepts a strict trimId and rejects malformed payloads', () => {
    expect(parseCartItemInput({ trimId: 'trim_1' })).toEqual({ trimId: 'trim_1' });
    for (const input of [
      null,
      {},
      { trimId: '' },
      { trimId: 'bad id' },
      { trimId: 1 },
      { trimId: 'trim_1', extra: true },
      { trimId: 'trim_1', promotionId: 'p1' },
      { trimId: 'a'.repeat(65) },
    ]) {
      expect(() => parseCartItemInput(input)).toThrow(BadRequestException);
    }
  });

  it('accepts only a strict cartDealEmail boolean', () => {
    expect(parseCartDealEmail({ cartDealEmail: true })).toBe(true);
    expect(parseCartDealEmail({ cartDealEmail: false })).toBe(false);
    for (const input of [
      null,
      {},
      { cartDealEmail: 'true' },
      { cartDealEmail: 1 },
      { cartDealEmail: true, extra: true },
    ]) {
      expect(() => parseCartDealEmail(input)).toThrow(CART_ERRORS.preferenceInvalid);
    }
  });

  it('accepts a bounded, unique allowlist of guest trim ids', () => {
    expect(parsePreviewTrimIds({ trimIds: ['t1', 't2', 't1'] })).toEqual(['t1', 't2']);
    expect(parsePreviewTrimIds({ trimIds: [] })).toEqual([]);
    for (const input of [
      null,
      {},
      { trimIds: 't1' },
      { trimIds: ['bad id'] },
      { trimIds: [1] },
      { trimIds: ['t1'], extra: true },
      { trimIds: ['t1'], promotionCode: 'TET2026' },
      { trimIds: ['a'.repeat(65)] },
      { trimIds: Array.from({ length: MAX_CART_ITEMS + 1 }, (_, index) => `t${index}`) },
    ]) {
      expect(() => parsePreviewTrimIds(input)).toThrow(CART_ERRORS.previewInvalid);
    }
  });
});

describe('CartService.list', () => {
  it('returns live pricing, promotions, totals and cart-based recommendations', async () => {
    const rows = [
      {
        id: 'cart-1',
        modelId: 'm1',
        trimId: 't1',
        createdAt: new Date('2026-12-31T00:00:00Z'),
        model: modelRow('m1'),
        trim: { id: 't1', name: 'Plus', basePriceVnd: 900_000_000n, rangeKm: 450, modelId: 'm1' },
      },
      {
        id: 'cart-2',
        modelId: 'm2',
        trimId: 't2',
        createdAt: new Date('2026-12-30T00:00:00Z'),
        model: modelRow('m2', 'HIDDEN'),
        trim: { id: 't2', name: 'Base', basePriceVnd: 500_000_000n, rangeKm: 300, modelId: 'm2' },
      },
    ];
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue({ cartDealEmail: true }) },
      cartItem: { findMany: jest.fn().mockResolvedValue(rows) },
      promotion: { findMany: jest.fn().mockResolvedValue([promotion()]) },
      vehicleModel: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'm3',
            slug: 'lv-6-suv',
            name: 'LV 6',
            category: 'SUV',
            segment: 'gia-dinh',
            bodyStyle: 'suv',
            powertrain: 'BEV',
            seats: 5,
            cardImage: '/lv6.png',
            heroImage: null,
            brand: { name: 'Lạc Việt' },
            trims: [{ id: 't3', name: 'Plus', basePriceVnd: 950_000_000n, rangeKm: 480 }],
          },
        ]),
      },
    };
    const { service } = makeService(prisma);

    const result = await service.list('u1');
    expect(prisma.promotion.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.promotion.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: 'ACTIVE',
          startsAt: { lte: expect.any(Date) },
          endsAt: { gte: expect.any(Date) },
        }),
        include: { excludedTrims: true, models: true },
      }),
    );
    expect(result.emailOptIn).toBe(true);
    expect(result.count).toBe(2);
    expect(result.items[0]).toMatchObject({
      trimId: 't1',
      basePriceVnd: '900000000',
      discountVnd: '50000000',
      finalPriceVnd: '850000000',
      available: true,
      reason: null,
    });
    expect(result.items[0].promotions[0]).toMatchObject({
      code: 'TET2026',
      discountVnd: '50000000',
    });
    // Unavailable rows stay visible with their reason, but never enter totals.
    expect(result.items[1]).toMatchObject({
      available: false,
      reason: 'MODEL_UNAVAILABLE',
      discountVnd: '0',
      finalPriceVnd: '500000000',
      promotions: [],
    });
    expect(result.totals).toEqual({
      baseTotalVnd: '900000000',
      discountTotalVnd: '50000000',
      finalTotalVnd: '850000000',
    });
    expect(result.recommendations).toHaveLength(1);
    expect(result.recommendations[0]).toMatchObject({ slug: 'lv-6-suv', trimId: 't3' });
  });

  it('excludes unpriced trims from totals and resolves promotions once for multiple available items', async () => {
    const rows = [
      {
        id: 'cart-1',
        modelId: 'm1',
        trimId: 't1',
        createdAt: new Date('2026-12-31T00:00:00Z'),
        model: modelRow('m1'),
        trim: { id: 't1', name: 'Plus', basePriceVnd: 900_000_000n, rangeKm: 450, modelId: 'm1' },
      },
      {
        id: 'cart-2',
        modelId: 'm2',
        trimId: 't2',
        createdAt: new Date('2026-12-30T00:00:00Z'),
        model: modelRow('m2'),
        trim: { id: 't2', name: 'Unpriced', basePriceVnd: 0n, rangeKm: 300, modelId: 'm2' },
      },
      {
        id: 'cart-3',
        modelId: 'm3',
        trimId: 't3',
        createdAt: new Date('2026-12-29T00:00:00Z'),
        model: modelRow('m3'),
        trim: { id: 't3', name: 'Base', basePriceVnd: 500_000_000n, rangeKm: 300, modelId: 'm3' },
      },
    ];
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue({ cartDealEmail: false }) },
      cartItem: { findMany: jest.fn().mockResolvedValue(rows) },
      promotion: {
        findMany: jest.fn().mockResolvedValue([
          promotion({ id: 'p-exclusive', code: 'MODEL1', discountValue: 20_000_000n, stacking: 'EXCLUSIVE', models: [{ modelId: 'm1' }] }),
          promotion({ id: 'p-global', code: 'BONUS', discountValue: 10_000_000n, stacking: 'STACKABLE', models: [] }),
        ]),
      },
      vehicleModel: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const { service } = makeService(prisma);

    const result = await service.list('u1');
    expect(prisma.promotion.findMany).toHaveBeenCalledTimes(1);
    expect(result.items[0]).toMatchObject({
      available: true,
      basePriceVnd: '900000000',
      discountVnd: '30000000',
      finalPriceVnd: '870000000',
    });
    expect(result.items[0].promotions.map((entry) => entry.code)).toEqual(['MODEL1', 'BONUS']);
    expect(result.items[1]).toMatchObject({
      available: false,
      reason: 'PRICE_UNAVAILABLE',
      basePriceVnd: '0',
      discountVnd: '0',
      promotions: [],
    });
    expect(result.items[2]).toMatchObject({
      available: true,
      basePriceVnd: '500000000',
      discountVnd: '10000000',
      finalPriceVnd: '490000000',
    });
    expect(result.items[2].promotions.map((entry) => entry.code)).toEqual(['BONUS']);
    expect(result.totals).toEqual({
      baseTotalVnd: '1400000000',
      discountTotalVnd: '40000000',
      finalTotalVnd: '1360000000',
    });
  });

  it('serves cart-seeded recommendations through the dedicated read', async () => {
    const prisma = {
      cartItem: {
        findMany: jest.fn().mockResolvedValue([
          {
            model: { id: 'm1', category: 'SUV', segment: 'gia-dinh', bodyStyle: 'suv', powertrain: 'BEV', seats: 5 },
            trim: { basePriceVnd: 900_000_000n },
          },
        ]),
      },
      vehicleModel: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'm3',
            slug: 'lv-6-suv',
            name: 'LV 6',
            category: 'SUV',
            segment: 'gia-dinh',
            bodyStyle: 'suv',
            powertrain: 'BEV',
            seats: 5,
            cardImage: null,
            heroImage: null,
            brand: { name: 'Lạc Việt' },
            trims: [{ id: 't3', name: 'Plus', basePriceVnd: 950_000_000n, rangeKm: 480 }],
          },
        ]),
      },
    };
    const { service } = makeService(prisma);
    const result = await service.recommendations('u1');
    expect(prisma.vehicleModel.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: 'PUBLISHED', id: { notIn: ['m1'] } },
        select: expect.objectContaining({
          trims: expect.objectContaining({ where: { basePriceVnd: { gt: 0n } } }),
        }),
      }),
    );
    expect(result.basedOnItems).toBe(1);
    expect(result.recommendations).toHaveLength(1);
    expect(result.recommendations[0]).toMatchObject({ slug: 'lv-6-suv', trimId: 't3' });
  });

  it('returns no recommendations and zero totals for an empty cart', async () => {
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue({ cartDealEmail: false }) },
      cartItem: { findMany: jest.fn().mockResolvedValue([]) },
      vehicleModel: { findMany: jest.fn() },
      promotion: { findMany: jest.fn() },
    };
    const { service } = makeService(prisma);
    const result = await service.list('u1');
    expect(prisma.vehicleModel.findMany).not.toHaveBeenCalled();
    expect(prisma.promotion.findMany).not.toHaveBeenCalled();
    expect(result).toMatchObject({ items: [], recommendations: [], emailOptIn: false, count: 0 });
  });
});

describe('CartService.preview', () => {
  function trimRow(id: string, modelId: string, basePriceVnd: bigint, status = 'PUBLISHED') {
    return {
      id,
      name: 'Plus',
      basePriceVnd,
      rangeKm: 450,
      modelId,
      model: modelRow(modelId, status),
    };
  }

  it('resolves guest localStorage trim ids with live pricing, promotions, recommendations and stale ids', async () => {
    const prisma = {
      vehicleTrim: {
        findMany: jest.fn().mockResolvedValue([trimRow('t1', 'm1', 900_000_000n)]),
      },
      promotion: { findMany: jest.fn().mockResolvedValue([promotion()]) },
      vehicleModel: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'm3',
            slug: 'lv-6-suv',
            name: 'LV 6',
            category: 'SUV',
            segment: 'gia-dinh',
            bodyStyle: 'suv',
            powertrain: 'BEV',
            seats: 5,
            cardImage: null,
            heroImage: null,
            brand: { name: 'Lạc Việt' },
            trims: [{ id: 't3', name: 'Plus', basePriceVnd: 950_000_000n, rangeKm: 480 }],
          },
        ]),
      },
    };
    const { service } = makeService(prisma);
    const result = await service.preview({ trimIds: ['t1', 'missing', 't1'] });
    expect(prisma.vehicleTrim.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: { in: ['t1', 'missing'] },
          basePriceVnd: { gt: 0n },
          model: { status: 'PUBLISHED' },
        },
      }),
    );
    expect(prisma.promotion.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.promotion.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: 'ACTIVE',
          startsAt: { lte: expect.any(Date) },
          endsAt: { gte: expect.any(Date) },
        }),
        include: { excludedTrims: true, models: true },
      }),
    );
    expect(result.emailOptIn).toBe(false);
    expect(result.unavailableIds).toEqual(['missing']);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      trimId: 't1',
      basePriceVnd: '900000000',
      discountVnd: '50000000',
      finalPriceVnd: '850000000',
      available: true,
    });
    expect(result.items[0].promotions[0]).toMatchObject({
      code: 'TET2026',
      discountVnd: '50000000',
    });
    expect(result.totals).toEqual({
      baseTotalVnd: '900000000',
      discountTotalVnd: '50000000',
      finalTotalVnd: '850000000',
    });
    expect(result.recommendations).toHaveLength(1);
    expect(result.recommendations[0]).toMatchObject({ slug: 'lv-6-suv', trimId: 't3' });
  });

  it('loads promotions once for multiple preview items and sums only available lines', async () => {
    const prisma = {
      vehicleTrim: {
        findMany: jest.fn().mockResolvedValue([
          trimRow('t1', 'm1', 900_000_000n),
          trimRow('t2', 'm2', 0n),
          trimRow('t3', 'm3', 500_000_000n),
        ]),
      },
      promotion: {
        findMany: jest.fn().mockResolvedValue([
          promotion({ id: 'p1', code: 'GLOBAL10', discountType: 'PERCENTAGE', discountValue: 1000n, maxDiscountVnd: 60_000_000n, stacking: 'EXCLUSIVE', models: [] }),
          promotion({ id: 'p2', code: 'BONUS5M', discountValue: 5_000_000n, stacking: 'STACKABLE', models: [{ modelId: 'm1' }] }),
        ]),
      },
      vehicleModel: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const { service } = makeService(prisma);
    const result = await service.preview({ trimIds: ['t1', 't2', 't3'] });

    expect(prisma.promotion.findMany).toHaveBeenCalledTimes(1);
    expect(result.items).toHaveLength(3);
    // Percentage 10% of 900m = 90m, capped at maxDiscountVnd 60m, plus 5m stackable.
    expect(result.items[0]).toMatchObject({
      available: true,
      discountVnd: '65000000',
      finalPriceVnd: '835000000',
    });
    expect(result.items[0].promotions.map((entry) => entry.code)).toEqual(['GLOBAL10', 'BONUS5M']);
    expect(result.items[1]).toMatchObject({
      available: false,
      reason: 'PRICE_UNAVAILABLE',
      discountVnd: '0',
      promotions: [],
    });
    expect(result.items[2]).toMatchObject({
      available: true,
      discountVnd: '50000000',
      finalPriceVnd: '450000000',
    });
    expect(result.totals).toEqual({
      baseTotalVnd: '1400000000',
      discountTotalVnd: '115000000',
      finalTotalVnd: '1285000000',
    });
  });

  it('returns an empty preview without querying for an empty guest cart', async () => {
    const prisma = {
      vehicleTrim: { findMany: jest.fn() },
      vehicleModel: { findMany: jest.fn() },
      promotion: { findMany: jest.fn() },
    };
    const { service } = makeService(prisma);
    await expect(service.preview({ trimIds: [] })).resolves.toMatchObject({
      items: [],
      recommendations: [],
      unavailableIds: [],
      count: 0,
      emailOptIn: false,
    });
    expect(prisma.vehicleTrim.findMany).not.toHaveBeenCalled();
    expect(prisma.promotion.findMany).not.toHaveBeenCalled();
  });
});

describe('CartService mutations', () => {
  function txFor(overrides: Record<string, unknown> = {}) {
    return {
      $queryRaw: jest.fn().mockResolvedValue([{ id: 'u1' }]),
      cartItem: {
        findUnique: jest.fn().mockResolvedValue(null),
        count: jest.fn().mockResolvedValue(0),
        create: jest.fn().mockResolvedValue({ id: 'cart-new' }),
        update: jest.fn().mockResolvedValue({ id: 'cart-existing' }),
        ...((overrides.cartItem as object) ?? {}),
      },
      user: {
        update: jest.fn().mockResolvedValue({ cartDealEmail: true }),
        ...((overrides.user as object) ?? {}),
      },
    };
  }

  it('adds a published trim idempotently and queues an immediate deal check', async () => {
    const tx = txFor();
    const prisma = {
      vehicleTrim: { findFirst: jest.fn().mockResolvedValue({ id: 't1', modelId: 'm1', basePriceVnd: 900_000_000n }) },
      $transaction: jest.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
    };
    const { service } = makeService(prisma);
    await expect(service.add('u1', { trimId: 't1' })).resolves.toEqual({
      id: 'cart-new',
      trimId: 't1',
      already: false,
      priceVnd: '900000000',
    });
    expect(tx.cartItem.create).toHaveBeenCalledWith({
      data: { ownerId: 'u1', modelId: 'm1', trimId: 't1' },
      select: { id: true },
    });
    expect(enqueueItemMock).toHaveBeenCalledWith(tx, 'cart-new');
  });

  it('rejects unavailable trims and the 50-item quota', async () => {
    const prismaMissing = {
      vehicleTrim: { findFirst: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn(),
    };
    await expect(makeService(prismaMissing).service.add('u1', { trimId: 't1' })).rejects.toBeInstanceOf(NotFoundException);

    const tx = txFor({ cartItem: { count: jest.fn().mockResolvedValue(MAX_CART_ITEMS) } });
    const prismaFull = {
      vehicleTrim: { findFirst: jest.fn().mockResolvedValue({ id: 't1', modelId: 'm1', basePriceVnd: 900_000_000n }) },
      $transaction: jest.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
    };
    await expect(makeService(prismaFull).service.add('u1', { trimId: 't1' })).rejects.toBeInstanceOf(ConflictException);
    expect(enqueueItemMock).not.toHaveBeenCalled();
  });

  it('removes only an owner-scoped item and reports missing rows', async () => {
    const prisma = {
      cartItem: {
        deleteMany: jest.fn().mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 }),
      },
    };
    const { service } = makeService(prisma);
    await expect(service.remove('u1', 't1')).resolves.toEqual({ removed: true, trimId: 't1' });
    expect(prisma.cartItem.deleteMany).toHaveBeenCalledWith({ where: { ownerId: 'u1', trimId: 't1' } });
    await expect(service.remove('u1', 'missing')).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.remove('u1', 'bad id')).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.cartItem.deleteMany).toHaveBeenCalledTimes(2);
  });

  it('opt-in queues deals for existing cart items, opt-out never queues', async () => {
    const tx = txFor({ user: { update: jest.fn().mockResolvedValue({ cartDealEmail: true }) } });
    const prisma = {
      $transaction: jest.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
    };
    const { service } = makeService(prisma);
    await expect(service.updatePreferences('u1', { cartDealEmail: true })).resolves.toEqual({ cartDealEmail: true });
    expect(tx.user.update).toHaveBeenCalledWith({
      where: { id: 'u1' },
      data: { cartDealEmail: true },
      select: { cartDealEmail: true },
    });
    expect(enqueueOwnerMock).toHaveBeenCalledWith(tx, 'u1');
    expect(enqueueItemMock).not.toHaveBeenCalled();

    enqueueOwnerMock.mockClear();
    const txOff = txFor({ user: { update: jest.fn().mockResolvedValue({ cartDealEmail: false }) } });
    const prismaOff = {
      $transaction: jest.fn(async (callback: (client: typeof txOff) => Promise<unknown>) => callback(txOff)),
    };
    await expect(makeService(prismaOff).service.updatePreferences('u1', { cartDealEmail: false })).resolves.toEqual({
      cartDealEmail: false,
    });
    expect(enqueueOwnerMock).not.toHaveBeenCalled();
  });
});
