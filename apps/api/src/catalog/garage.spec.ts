import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { GarageController, selection } from './garage.controller';

const base = { model: 'lv-5-suv', trimId: 'trim-1', optionIds: [], batteryMode: 'PURCHASE' };

describe('garage selection validation', () => {
  it('keeps only allowlisted selections and strips client price/token fields', () => {
    expect(selection({ ...base, price: 9, token: 'fake' })).toEqual({
      ...base,
      colorId: null,
      rentalPlanKey: null,
    });
  });

  it('retains a valid color, rental plan and bounded loan assumption', () => {
    expect(
      selection({
        ...base,
        colorId: 'color-1',
        batteryMode: 'RENTAL',
        rentalPlanKey: 'THUEPIN-MO-RONG',
        loan: { months: 60, downPercent: 30, extra: 'drop' },
      }),
    ).toEqual({
      ...base,
      colorId: 'color-1',
      batteryMode: 'RENTAL',
      rentalPlanKey: 'THUEPIN-MO-RONG',
      loan: { months: 60, downPercent: 30 },
    });
  });

  it.each([
    { optionIds: ['a', 'a'] },
    { optionIds: ['bad id'] },
    { loan: { months: -1 } },
    { loan: { months: 1.5 } },
    { loan: { months: 60, downPercent: 101 } },
    { batteryMode: 'RENTAL' },
    { batteryMode: 'UNKNOWN' },
    { model: '?' },
    { colorId: 'bad color' },
  ])('rejects malformed selection %j', (bad) => {
    expect(() => selection({ ...base, ...bad })).toThrow(BadRequestException);
  });

  it('rejects non-object bodies and overlong names at the controller edge', async () => {
    expect(() => selection(null)).toThrow(BadRequestException);
    const db = { featureFlag: { findUnique: async () => ({ enabled: true }) } };
    const api = new GarageController(db as never);
    await expect(api.save({ sub: 'A' }, { ...base, name: 'x'.repeat(61) })).rejects.toMatchObject({
      status: 400,
      message: expect.stringContaining('GARAGE_NAME_INVALID'),
    });
    await expect(api.edit({ sub: 'A' }, 'id', { ...base, name: 'ok', version: '1' })).rejects.toMatchObject({
      status: 400,
    });
  });
});

describe('garage isolation and versioning', () => {
  it('scopes destructive writes to the authenticated owner', async () => {
    const db = {
      featureFlag: { findUnique: async () => ({ enabled: true }) },
      garageDraft: { deleteMany: jest.fn().mockResolvedValue({ count: 1 }) },
      priceWatch: { updateMany: jest.fn() },
    };
    const api = new GarageController(db as never);
    db.garageDraft.deleteMany.mockResolvedValue({ count: 1 });
    await api.remove({ sub: 'A' }, 'B', '1');
    await api.stop({ sub: 'A' }, 'trim');
    expect(db.garageDraft.deleteMany).toHaveBeenCalledWith({ where: { ownerId: 'A', id: 'B', version: 1 } });
    expect(db.priceWatch.updateMany).toHaveBeenCalledWith({
      where: { ownerId: 'A', trimId: 'trim', enabled: true },
      data: { enabled: false, version: { increment: 1 } },
    });
  });

  it('requires a matching optimistic version to delete a draft', async () => {
    const db = {
      featureFlag: { findUnique: async () => ({ enabled: true }) },
      garageDraft: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
    };
    const api = new GarageController(db as never);
    await expect(api.remove({ sub: 'A' }, 'draft-1', '1')).rejects.toBeInstanceOf(ConflictException);
    await expect(api.remove({ sub: 'A' }, 'draft-1')).rejects.toBeInstanceOf(BadRequestException);
    await expect(api.remove({ sub: 'A' }, 'draft-1', 'abc')).rejects.toBeInstanceOf(BadRequestException);
    expect(db.garageDraft.deleteMany).toHaveBeenCalledWith({ where: { id: 'draft-1', ownerId: 'A', version: 1 } });
  });

  it('rejects partial selection edits instead of silently dropping supplied fields', async () => {
    const db = { featureFlag: { findUnique: async () => ({ enabled: true }) } };
    const api = new GarageController(db as never);
    await expect(
      api.edit({ sub: 'A' }, 'draft-1', { name: 'ok', version: 1, colorId: 'color-1' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      api.edit({ sub: 'A' }, 'draft-1', { name: 'ok', version: 1, model: 'lv-5-suv' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects draft selections that stack two distinct insurance options', async () => {
    const db = {
      featureFlag: { findUnique: async () => ({ enabled: true }) },
      vehicleTrim: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'trim-1',
            modelId: 'm1',
            basePriceVnd: 500_000_000n,
            rangeKm: 400,
            model: { slug: 'lv-5-suv', status: 'PUBLISHED' },
            colors: [],
            options: [
              { id: 'ins-a', category: 'INSURANCE' },
              { id: 'ins-b', category: 'INSURANCE' },
            ],
          },
        ]),
      },
      batteryRentalPlan: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const api = new GarageController(db as never);
    await expect(
      api.save({ sub: 'A' }, { ...base, optionIds: ['ins-a', 'ins-b'], name: 'Two insurance' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('reports version conflicts without leaking another owner draft', async () => {
    const db = {
      featureFlag: { findUnique: async () => ({ enabled: true }) },
      garageDraft: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
    };
    const api = new GarageController(db as never);
    await expect(api.edit({ sub: 'A' }, 'other-owner-draft', { name: 'New', version: 1 })).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(db.garageDraft.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'other-owner-draft', ownerId: 'A', version: 1 } }),
    );
  });

  it('returns draft availability reasons with batched reads and never 500s on corrupt JSON', async () => {
    const draftRows = [
      { id: 'd1', name: 'Ok', version: 1, updatedAt: new Date(1), selections: { ...base } },
      {
        id: 'd2',
        name: 'Hidden',
        version: 1,
        updatedAt: new Date(2),
        selections: { ...base, model: 'lv-hidden', trimId: 'trim-2' },
      },
      {
        id: 'd3',
        name: 'Lost color',
        version: 1,
        updatedAt: new Date(3),
        selections: { ...base, colorId: 'lost' },
      },
      { id: 'd4', name: 'Corrupt', version: 1, updatedAt: new Date(4), selections: { nope: true } },
    ];
    const db = {
      featureFlag: { findUnique: async () => ({ enabled: true }) },
      garageDraft: { findMany: jest.fn().mockResolvedValue(draftRows) },
      vehicleTrim: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'trim-1',
            modelId: 'm1',
            basePriceVnd: 500_000_000n,
            rangeKm: 400,
            model: { slug: 'lv-5-suv', status: 'PUBLISHED' },
            colors: [],
            options: [],
          },
          {
            id: 'trim-2',
            modelId: 'm2',
            basePriceVnd: 400_000_000n,
            rangeKm: 300,
            model: { slug: 'lv-hidden', status: 'HIDDEN' },
            colors: [],
            options: [],
          },
        ]),
      },
      batteryRentalPlan: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const api = new GarageController(db as never);
    const result = await api.drafts({ sub: 'A' });
    expect(db.garageDraft.findMany).toHaveBeenCalledWith({
      where: { ownerId: 'A' },
      orderBy: { updatedAt: 'desc' },
      take: 20,
    });
    expect(db.vehicleTrim.findMany).toHaveBeenCalledTimes(1);
    expect(result.map((row) => [row.id, row.available, row.reason, row.basePriceVnd])).toEqual([
      ['d1', true, null, '500000000'],
      ['d2', false, 'MODEL_UNAVAILABLE', undefined],
      ['d3', false, 'COLOR_UNAVAILABLE', undefined],
      ['d4', false, 'INVALID', undefined],
    ]);
  });
});

describe('garage quota and price watches', () => {
  it('stops at the 20-draft quota inside the owner-locked transaction', async () => {
    const tx = {
      $queryRaw: jest.fn(),
      garageDraft: { count: jest.fn().mockResolvedValue(20), create: jest.fn() },
    };
    const db = {
      featureFlag: { findUnique: async () => ({ enabled: true }) },
      vehicleTrim: {
        findFirst: jest.fn(),
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'trim-1',
            modelId: 'm1',
            basePriceVnd: 500_000_000n,
            rangeKm: 400,
            model: { slug: 'lv-5-suv', status: 'PUBLISHED' },
            colors: [],
            options: [],
          },
        ]),
      },
      batteryRentalPlan: { findMany: jest.fn().mockResolvedValue([]) },
      $transaction: jest.fn(async (fn: (client: unknown) => Promise<unknown>) => fn(tx)),
    };
    const api = new GarageController(db as never);
    await expect(api.save({ sub: 'A' }, { ...base, name: 'My EV' })).rejects.toBeInstanceOf(ConflictException);
    expect(tx.garageDraft.create).not.toHaveBeenCalled();
  });

  it('treats repeated PUT as idempotent and re-enables disabled watches with a fresh baseline', async () => {
    const make = (existing: { id: string; enabled: boolean } | null, activeCount = 0) => {
      const tx = {
        $queryRaw: jest.fn(),
        priceWatch: {
          findUnique: jest.fn().mockResolvedValue(existing),
          update: jest.fn(),
          create: jest.fn().mockResolvedValue({ id: 'w-new' }),
          count: jest.fn().mockResolvedValue(activeCount),
        },
      };
      const db = {
        featureFlag: { findUnique: async () => ({ enabled: true }) },
        vehicleTrim: { findFirst: jest.fn().mockResolvedValue({ id: 'trim-1', basePriceVnd: 500_000_000n }) },
        $transaction: jest.fn(async (fn: (client: unknown) => Promise<unknown>) => fn(tx)),
      };
      return { api: new GarageController(db as never), tx };
    };

    const active = make({ id: 'w1', enabled: true });
    await expect(active.api.watch({ sub: 'A' }, 'trim-1')).resolves.toEqual({ id: 'w1', already: true });
    expect(active.tx.priceWatch.update).not.toHaveBeenCalled();
    expect(active.tx.priceWatch.create).not.toHaveBeenCalled();

    const paused = make({ id: 'w1', enabled: false });
    await expect(paused.api.watch({ sub: 'A' }, 'trim-1')).resolves.toEqual({ id: 'w1', already: false });
    expect(paused.tx.priceWatch.update).toHaveBeenCalledWith({
      where: { id: 'w1' },
      data: {
        enabled: true,
        baselineVnd: 500_000_000n,
        lastObservedVnd: 500_000_000n,
        version: { increment: 1 },
      },
    });

    const fullPaused = make({ id: 'w1', enabled: false }, 100);
    await expect(fullPaused.api.watch({ sub: 'A' }, 'trim-1')).rejects.toBeInstanceOf(ConflictException);
    expect(fullPaused.tx.priceWatch.update).not.toHaveBeenCalled();

    const fullFresh = make(null, 100);
    await expect(fullFresh.api.watch({ sub: 'A' }, 'trim-1')).rejects.toBeInstanceOf(ConflictException);
    expect(fullFresh.tx.priceWatch.create).not.toHaveBeenCalled();

    const fresh = make(null);
    await expect(fresh.api.watch({ sub: 'A' }, 'trim-1')).resolves.toEqual({ id: 'w-new', already: false });
    expect(fresh.tx.priceWatch.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          ownerId: 'A',
          trimId: 'trim-1',
          baselineVnd: 500_000_000n,
          lastObservedVnd: 500_000_000n,
        }),
      }),
    );
  });

  it('rejects hidden/unpriced trims and returns owner-scoped watch lists', async () => {
    const db = {
      featureFlag: { findUnique: async () => ({ enabled: true }) },
      vehicleTrim: { findFirst: jest.fn().mockResolvedValue(null) },
      priceWatch: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const api = new GarageController(db as never);
    await expect(api.watch({ sub: 'A' }, 'bad id')).rejects.toBeInstanceOf(NotFoundException);
    await expect(api.watch({ sub: 'A' }, 'trim-1')).rejects.toBeInstanceOf(NotFoundException);
    await api.watches({ sub: 'A' });
    expect(db.priceWatch.findMany).toHaveBeenCalledWith({
      where: { ownerId: 'A', enabled: true },
      include: { trim: { include: { model: true } } },
      orderBy: { updatedAt: 'desc' },
      take: 100,
    });
  });
});
