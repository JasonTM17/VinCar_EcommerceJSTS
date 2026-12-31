import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { enqueueCartDealsForCartItem, enqueueCartDealsForOwner } from '@autonova/outbox';
import { PrismaService } from '../prisma/prisma.service';
import { PromotionsService } from '../promotions/promotions.service';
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

function makeService(prisma: unknown, resolveDiscounts = jest.fn()) {
  const promotions = { resolveDiscounts } as unknown as PromotionsService;
  return { service: new CartService(prisma as PrismaService, promotions), resolveDiscounts };
}

beforeEach(() => {
  enqueueItemMock.mockReset().mockResolvedValue(1);
  enqueueOwnerMock.mockReset().mockResolvedValue(1);
});

describe('cart DTO parsing', () => {
  it('accepts a strict trimId and rejects malformed payloads', () => {
    expect(parseCartItemInput({ trimId: 'trim_1' })).toEqual({ trimId: 'trim_1' });
    for (const input of [null, {}, { trimId: '' }, { trimId: 'bad id' }, { trimId: 1 }]) {
      expect(() => parseCartItemInput(input)).toThrow(BadRequestException);
    }
  });

  it('accepts only a strict cartDealEmail boolean', () => {
    expect(parseCartDealEmail({ cartDealEmail: true })).toBe(true);
    expect(parseCartDealEmail({ cartDealEmail: false })).toBe(false);
    for (const input of [null, {}, { cartDealEmail: 'true' }, { cartDealEmail: 1 }]) {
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
        model: {
          id: 'm1',
          slug: 'lv-5-suv',
          name: 'LV 5',
          status: 'PUBLISHED',
          category: 'SUV',
          segment: 'gia-dinh',
          bodyStyle: 'suv',
          powertrain: 'BEV',
          seats: 5,
          cardImage: '/lv5.png',
          heroImage: null,
          brand: { name: 'Lạc Việt' },
        },
        trim: { id: 't1', name: 'Plus', basePriceVnd: 900_000_000n, rangeKm: 450, modelId: 'm1' },
      },
      {
        id: 'cart-2',
        modelId: 'm2',
        trimId: 't2',
        createdAt: new Date('2026-12-30T00:00:00Z'),
        model: {
          id: 'm2',
          slug: 'hidden',
          name: 'Hidden',
          status: 'HIDDEN',
          category: 'SEDAN',
          segment: null,
          bodyStyle: null,
          powertrain: 'BEV',
          seats: 5,
          cardImage: null,
          heroImage: null,
          brand: { name: 'Lạc Việt' },
        },
        trim: { id: 't2', name: 'Base', basePriceVnd: 500_000_000n, rangeKm: 300, modelId: 'm2' },
      },
    ];
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue({ cartDealEmail: true }) },
      cartItem: { findMany: jest.fn().mockResolvedValue(rows) },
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
    const resolveDiscounts = jest.fn().mockResolvedValue({
      discountVnd: 50_000_000n,
      promotions: [{ id: 'p1', code: 'TET2026', name: 'Tết', discountType: 'FIXED', stacking: 'EXCLUSIVE', discountVnd: '50000000' }],
    });
    const { service } = makeService(prisma, resolveDiscounts);

    const result = await service.list('u1');
    expect(resolveDiscounts).toHaveBeenCalledTimes(1);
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
    expect(result.items[0].promotions[0].code).toBe('TET2026');
    expect(result.items[1]).toMatchObject({ available: false, reason: 'MODEL_UNAVAILABLE', discountVnd: '0' });
    expect(result.totals).toEqual({
      baseTotalVnd: '1400000000',
      discountTotalVnd: '50000000',
      finalTotalVnd: '1350000000',
    });
    expect(result.recommendations).toHaveLength(1);
    expect(result.recommendations[0]).toMatchObject({ slug: 'lv-6-suv', trimId: 't3' });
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
    };
    const { service } = makeService(prisma);
    const result = await service.list('u1');
    expect(prisma.vehicleModel.findMany).not.toHaveBeenCalled();
    expect(result).toMatchObject({ items: [], recommendations: [], emailOptIn: false, count: 0 });
  });
});

describe('CartService.preview', () => {
  it('resolves guest localStorage trim ids with live pricing, promotions, recommendations and stale ids', async () => {
    const prisma = {
      vehicleTrim: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 't1',
            name: 'Plus',
            basePriceVnd: 900_000_000n,
            rangeKm: 450,
            modelId: 'm1',
            model: {
              id: 'm1',
              slug: 'lv-5-suv',
              name: 'LV 5',
              status: 'PUBLISHED',
              category: 'SUV',
              segment: 'gia-dinh',
              bodyStyle: 'suv',
              powertrain: 'BEV',
              seats: 5,
              cardImage: '/lv5.png',
              heroImage: null,
              brand: { name: 'Lạc Việt' },
            },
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
    const resolveDiscounts = jest.fn().mockResolvedValue({
      discountVnd: 50_000_000n,
      promotions: [{ id: 'p1', code: 'TET2026', name: 'Tết', discountType: 'FIXED', stacking: 'EXCLUSIVE', discountVnd: '50000000' }],
    });
    const { service } = makeService(prisma, resolveDiscounts);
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
    expect(result.totals).toEqual({
      baseTotalVnd: '900000000',
      discountTotalVnd: '50000000',
      finalTotalVnd: '850000000',
    });
    expect(result.recommendations).toHaveLength(1);
    expect(result.recommendations[0]).toMatchObject({ slug: 'lv-6-suv', trimId: 't3' });
  });

  it('returns an empty preview without querying for an empty guest cart', async () => {
    const prisma = { vehicleTrim: { findMany: jest.fn() }, vehicleModel: { findMany: jest.fn() } };
    const { service } = makeService(prisma);
    await expect(service.preview({ trimIds: [] })).resolves.toMatchObject({
      items: [],
      recommendations: [],
      unavailableIds: [],
      count: 0,
      emailOptIn: false,
    });
    expect(prisma.vehicleTrim.findMany).not.toHaveBeenCalled();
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
