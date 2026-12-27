import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';

import { Prisma } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';

import { CreatePromotionDto, UpdatePromotionDto } from './dto';

import { PromotionsController } from './promotions.controller';

import { PromotionsService } from './promotions.service';

describe('PromotionsController', () => {
  const findMany = jest.fn().mockResolvedValue([]);
  const update = jest.fn().mockResolvedValue({});
  const create = jest.fn().mockResolvedValue({});
  const findUnique = jest.fn();
  const findUniqueOrThrow = jest.fn();
  const modelCount = jest.fn().mockResolvedValue(0);
  const trimCount = jest.fn().mockResolvedValue(0);
  const modelDeleteMany = jest.fn().mockResolvedValue({ count: 0 });
  const modelCreateMany = jest.fn().mockResolvedValue({ count: 0 });
  const trimDeleteMany = jest.fn().mockResolvedValue({ count: 0 });
  const trimCreateMany = jest.fn().mockResolvedValue({ count: 0 });
  const tx = {
    promotion: { create, update, findUnique, findUniqueOrThrow },
    vehicleModel: { count: modelCount },
    vehicleTrim: { count: trimCount },
    promotionModel: { deleteMany: modelDeleteMany, createMany: modelCreateMany },
    promotionExcludedTrim: { deleteMany: trimDeleteMany, createMany: trimCreateMany },
    auditLog: { create: jest.fn().mockResolvedValue({}) },
  };
  const prisma = {
    promotion: { findMany, update, create },
    $transaction: jest.fn(async (cb: (txArg: unknown) => unknown) => cb(tx)),
  } as unknown as PrismaService;
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const promotions = new PromotionsService(prisma, audit as never);
  const controller = new PromotionsController(promotions, prisma);

  const createBody: CreatePromotionDto = {
    code: 'TET2026',
    name: 'Tet Sale',
    description: 'Tet holiday promotion',
    discountType: 'PERCENTAGE',
    discountValue: 1000,
    minVehiclePriceVnd: 500_000_000,
    startsAt: '2026-01-01T00:00:00.000Z',
    endsAt: '2026-02-01T00:00:00.000Z',
    stacking: 'EXCLUSIVE',
    modelIds: ['m1'],
    excludedTrimIds: [],
  };

  const existingRow = {
    id: 'p1',
    code: 'TET2026',
    name: 'Tet Sale',
    description: 'Tet holiday promotion',
    discountType: 'PERCENTAGE',
    discountValue: 1000n,
    maxDiscountVnd: null,
    minVehiclePriceVnd: 500_000_000n,
    startsAt: new Date('2026-01-01T00:00:00.000Z'),
    endsAt: new Date('2026-02-01T00:00:00.000Z'),
    status: 'ACTIVE',
    stacking: 'EXCLUSIVE',
    models: [{ promotionId: 'p1', modelId: 'm1' }],
    excludedTrims: [] as Array<{ promotionId: string; trimId: string }>,
  };

  beforeEach(() => {
    findMany.mockClear();
    update.mockClear();
    create.mockClear();
    findUnique.mockReset().mockResolvedValue({ ...existingRow });
    findUniqueOrThrow.mockReset().mockResolvedValue({ ...existingRow });
    modelCount.mockClear().mockResolvedValue(1);
    trimCount.mockClear().mockResolvedValue(0);
    modelDeleteMany.mockClear();
    modelCreateMany.mockClear();
    trimDeleteMany.mockClear();
    trimCreateMany.mockClear();
    audit.record.mockClear();
  });

  it('caps the public active-promotions list', () => {
    controller.listActive('m1');
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 100 }));
  });

  it('public list selects storefront fields only and requires a PUBLISHED model', () => {
    controller.listActive('m1');
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: [
            { models: { some: { modelId: 'm1', model: { status: 'PUBLISHED' } } } },
            { models: { none: {} } },
          ],
        }),
        select: expect.objectContaining({ id: true, code: true, discountType: true, endsAt: true }),
      }),
    );
    // no join rows leak to the public payload
    const call = findMany.mock.calls[0][0] as Record<string, unknown>;
    expect(call.include).toBeUndefined();
    expect(call.select).not.toHaveProperty('models');
    expect(call.select).not.toHaveProperty('excludedTrims');
  });

  it('public list without modelId does not filter by model', () => {
    controller.listActive();
    const call = findMany.mock.calls[0][0] as Record<string, unknown>;
    expect(call.where).not.toHaveProperty('models');
  });

  it('denies non-ADMIN on admin promotion endpoints', () => {
    expect(() => controller.listAll({ role: 'CUSTOMER' })).toThrow(ForbiddenException);
    expect(() => controller.create({ sub: 'x', role: 'DEALER_MANAGER' }, {} as never)).toThrow(ForbiddenException);
    expect(() => controller.update({ sub: 'x', role: 'CUSTOMER' }, 'p1', { status: 'ACTIVE' })).toThrow(ForbiddenException);
    expect(findMany).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it('forwards a validated status change for ADMIN', async () => {
    await controller.update({ sub: 'admin-1', role: 'ADMIN' }, 'p1', { status: 'DISABLED' });
    expect(update).toHaveBeenCalledWith({ where: { id: 'p1' }, data: { status: 'DISABLED' } });
  });

  it('maps a P2025 on update to NotFoundException', async () => {
    update.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError('Record to update not found', { code: 'P2025', clientVersion: '6.19.0' }));
    await expect(controller.update({ sub: 'admin-1', role: 'ADMIN' }, 'missing', { status: 'ACTIVE' })).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rejects a create whose endsAt is not after startsAt before touching the database', async () => {
    await expect(controller.create({ sub: 'admin-1', role: 'ADMIN' }, { ...createBody, endsAt: createBody.startsAt })).rejects.toBeInstanceOf(BadRequestException);
    expect(create).not.toHaveBeenCalled();
  });

  it('maps a duplicate code on create to ConflictException', async () => {
    create.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError('Unique constraint failed', { code: 'P2002', clientVersion: '6.19.0' }));
    await expect(controller.create({ sub: 'admin-1', role: 'ADMIN' }, createBody)).rejects.toBeInstanceOf(ConflictException);
  });

  it('writes PROMOTION_CREATED and PROMOTION_STATUS_UPDATED audits with the admin actor', async () => {
    create.mockResolvedValue({ id: 'p-new', code: 'TET2026', discountType: 'PERCENTAGE', discountValue: 1000n, maxDiscountVnd: null, minVehiclePriceVnd: 500_000_000n });
    findUniqueOrThrow.mockResolvedValue({ ...existingRow, status: 'DISABLED' });
    audit.record.mockClear();

    await controller.create({ sub: 'admin-1', role: 'ADMIN' }, createBody);
    expect(audit.record).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      actorId: 'admin-1', action: 'PROMOTION_CREATED', resource: 'Promotion',
    }));

    await controller.update({ sub: 'admin-1', role: 'ADMIN' }, 'p1', { status: 'DISABLED' });
    expect(audit.record).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      actorId: 'admin-1', action: 'PROMOTION_STATUS_UPDATED', meta: expect.objectContaining({ status: 'DISABLED' }),
    }));
  });

  it('rejects an empty patch with PROMOTION_NOTHING_TO_UPDATE before touching the database', async () => {
    await expect(controller.update({ sub: 'admin-1', role: 'ADMIN' }, 'p1', {} as UpdatePromotionDto)).rejects.toBeInstanceOf(BadRequestException);
    await expect(controller.update({ sub: 'admin-1', role: 'ADMIN' }, 'p1', {} as UpdatePromotionDto)).rejects.toThrow(/PROMOTION_NOTHING_TO_UPDATE/);
    expect(findUnique).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it('returns NotFoundException when the row does not exist', async () => {
    findUnique.mockResolvedValueOnce(null);
    await expect(controller.update({ sub: 'admin-1', role: 'ADMIN' }, 'missing', { name: 'X' })).rejects.toBeInstanceOf(NotFoundException);
    expect(update).not.toHaveBeenCalled();
  });

  it('validates the date window on merged values when only endsAt is patched', async () => {
    // existing.startsAt is 2026-01-01: a patch moving only endsAt before it must fail.
    await expect(
      controller.update({ sub: 'admin-1', role: 'ADMIN' }, 'p1', { endsAt: '2025-12-31T00:00:00.000Z' }),
    ).rejects.toThrow(/PROMOTION_WINDOW_INVALID/);
    expect(update).not.toHaveBeenCalled();

    // …while the same endsAt paired with an earlier startsAt is legal.
    await controller.update({ sub: 'admin-1', role: 'ADMIN' }, 'p1', { startsAt: '2025-12-01T00:00:00.000Z', endsAt: '2025-12-31T00:00:00.000Z' });
    expect(update).toHaveBeenCalledWith({
      where: { id: 'p1' },
      data: { startsAt: new Date('2025-12-01T00:00:00.000Z'), endsAt: new Date('2025-12-31T00:00:00.000Z') },
    });
  });

  it('rejects relation ids missing from the catalog with machine-prefixed vi-VN errors', async () => {
    modelCount.mockResolvedValueOnce(0);
    await expect(controller.update({ sub: 'admin-1', role: 'ADMIN' }, 'p1', { modelIds: ['ghost'] })).rejects.toThrow(/PROMOTION_MODELS_INVALID/);
    trimCount.mockResolvedValueOnce(0);
    await expect(controller.update({ sub: 'admin-1', role: 'ADMIN' }, 'p1', { excludedTrimIds: ['ghost'] })).rejects.toThrow(/PROMOTION_TRIMS_INVALID/);
    expect(modelDeleteMany).not.toHaveBeenCalled();
    expect(trimDeleteMany).not.toHaveBeenCalled();
  });

  it('replaces relation sets only when the patch carries them', async () => {
    await controller.update({ sub: 'admin-1', role: 'ADMIN' }, 'p1', { name: 'Tết 2026' });
    expect(modelDeleteMany).not.toHaveBeenCalled();
    expect(trimDeleteMany).not.toHaveBeenCalled();

    modelCount.mockResolvedValueOnce(2);
    await controller.update({ sub: 'admin-1', role: 'ADMIN' }, 'p1', { modelIds: ['m1', 'm2'], excludedTrimIds: [] });
    expect(modelDeleteMany).toHaveBeenCalledWith({ where: { promotionId: 'p1' } });
    expect(modelCreateMany).toHaveBeenCalledWith({ data: [{ promotionId: 'p1', modelId: 'm1' }, { promotionId: 'p1', modelId: 'm2' }] });
    expect(trimDeleteMany).toHaveBeenCalledWith({ where: { promotionId: 'p1' } });
    expect(trimCreateMany).not.toHaveBeenCalled();
  });

  it('maps a duplicate code on edit to ConflictException with PROMOTION_CODE_CONFLICT', async () => {
    update.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError('Unique constraint failed', { code: 'P2002', clientVersion: '6.19.0' }));
    await expect(controller.update({ sub: 'admin-1', role: 'ADMIN' }, 'p1', { code: 'TAKEN' })).rejects.toThrow(/PROMOTION_CODE_CONFLICT/);
  });

  it('writes a PROMOTION_UPDATED audit with the honest before/after diff for rich patches', async () => {
    await controller.update({ sub: 'admin-1', role: 'ADMIN' }, 'p1', {
      name: 'Tet Sale 2026',
      discountValue: 1500,
      maxDiscountVnd: null,
      modelIds: ['m1'],
    });
    expect(audit.record).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      actorId: 'admin-1',
      action: 'PROMOTION_UPDATED',
      resource: 'Promotion',
      resourceId: 'p1',
    }));
    const meta = audit.record.mock.calls[0][1].meta as { fields: string[]; changes: Record<string, { from: unknown; to: unknown }> };
    // discountValue 1000 -> 1500 and the name really changed; the unchanged model
    // set and the already-null maxDiscountVnd must NOT appear in the diff.
    expect(meta.fields.sort()).toEqual(['discountValue', 'name']);
    expect(meta.changes.discountValue).toEqual({ from: '1000', to: '1500' });
    expect(meta.changes.name).toEqual({ from: 'Tet Sale', to: 'Tet Sale 2026' });
  });

  it('clears the max discount cap when the patch carries an explicit null', async () => {
    findUnique.mockResolvedValueOnce({ ...existingRow, maxDiscountVnd: 30_000_000n });
    await controller.update({ sub: 'admin-1', role: 'ADMIN' }, 'p1', { maxDiscountVnd: null });
    expect(update).toHaveBeenCalledWith({ where: { id: 'p1' }, data: { maxDiscountVnd: null } });
  });

  it('applies a full-field edit in one transaction', async () => {
    trimCount.mockResolvedValue(1);
    await controller.update({ sub: 'admin-1', role: 'ADMIN' }, 'p1', {
      code: 'TET2026PLUS',
      name: 'Tet Sale Plus',
      description: 'Extended tet promotion',
      discountType: 'FIXED',
      discountValue: 25_000_000,
      maxDiscountVnd: 25_000_000,
      minVehiclePriceVnd: 400_000_000,
      startsAt: '2026-01-05T00:00:00.000Z',
      endsAt: '2026-03-01T00:00:00.000Z',
      stacking: 'STACKABLE',
      status: 'DISABLED',
      modelIds: ['m1'],
      excludedTrimIds: ['t1'],
    });
    expect(update).toHaveBeenCalledWith({
      where: { id: 'p1' },
      data: {
        code: 'TET2026PLUS',
        name: 'Tet Sale Plus',
        description: 'Extended tet promotion',
        discountType: 'FIXED',
        discountValue: 25_000_000n,
        maxDiscountVnd: 25_000_000n,
        minVehiclePriceVnd: 400_000_000n,
        startsAt: new Date('2026-01-05T00:00:00.000Z'),
        endsAt: new Date('2026-03-01T00:00:00.000Z'),
        stacking: 'STACKABLE',
        status: 'DISABLED',
      },
    });
    expect(trimCreateMany).toHaveBeenCalledWith({ data: [{ promotionId: 'p1', trimId: 't1' }] });
  });

  it('returns the updated row with relations for honest client echo', async () => {
    const result = await controller.update({ sub: 'admin-1', role: 'ADMIN' }, 'p1', { name: 'Tet Sale 2026' });
    expect(result).toEqual(expect.objectContaining({ id: 'p1', models: expect.any(Array), excludedTrims: expect.any(Array) }));
    expect(findUniqueOrThrow).toHaveBeenCalledWith({ where: { id: 'p1' }, include: { models: true, excludedTrims: true } });
  });
});
