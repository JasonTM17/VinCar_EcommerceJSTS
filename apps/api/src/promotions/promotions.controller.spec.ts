import { BadRequestException, ConflictException, ForbiddenException, NotFoundException, ValidationPipe } from '@nestjs/common';

import { Prisma } from '@prisma/client';

import { validate } from 'class-validator';

import { PrismaService } from '../prisma/prisma.service';

import { CreatePromotionDto } from './dto';

import { PromotionsController, UpdatePromotionStatusDto } from './promotions.controller';

import { PromotionsService } from './promotions.service';

describe('PromotionsController', () => {
  const findMany = jest.fn().mockResolvedValue([]);
  const update = jest.fn().mockResolvedValue({});
  const create = jest.fn().mockResolvedValue({});
  const prisma = {
    promotion: { findMany, update, create },
    $transaction: jest.fn(async (cb: (tx: unknown) => unknown) =>
      cb({ promotion: { create, update }, auditLog: { create: jest.fn().mockResolvedValue({}) } }),
    ),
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

  beforeEach(() => {
    findMany.mockClear();
    update.mockClear();
    create.mockClear();
  });

  it('caps the public active-promotions list', () => {
    controller.listActive('m1');
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 100 }));
  });

  it('denies non-ADMIN on admin promotion endpoints', () => {
    expect(() => controller.listAll({ role: 'CUSTOMER' })).toThrow(ForbiddenException);
    expect(() => controller.create({ sub: 'x', role: 'DEALER_MANAGER' }, {} as never)).toThrow(ForbiddenException);
    expect(() => controller.setStatus({ sub: 'x', role: 'CUSTOMER' }, 'p1', { status: 'ACTIVE' })).toThrow(ForbiddenException);
    expect(findMany).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it('forwards a validated status change for ADMIN', () => {
    controller.setStatus({ sub: 'admin-1', role: 'ADMIN' }, 'p1', { status: 'DISABLED' });
    expect(update).toHaveBeenCalledWith({ where: { id: 'p1' }, data: { status: 'DISABLED' } });
  });

  it('maps a P2025 on status update to NotFoundException', async () => {
    update.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError('Record to update not found', { code: 'P2025', clientVersion: '6.19.0' }));
    await expect(controller.setStatus({ sub: 'admin-1', role: 'ADMIN' }, 'missing', { status: 'ACTIVE' })).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rejects a create whose endsAt is not after startsAt before touching the database', async () => {
    await expect(controller.create({ sub: 'admin-1', role: 'ADMIN' }, { ...createBody, endsAt: createBody.startsAt })).rejects.toBeInstanceOf(BadRequestException);
    expect(create).not.toHaveBeenCalled();
  });

  it('maps a duplicate code on create to ConflictException', async () => {
    create.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError('Unique constraint failed', { code: 'P2002', clientVersion: '6.19.0' }));
    await expect(controller.create({ sub: 'admin-1', role: 'ADMIN' }, createBody)).rejects.toBeInstanceOf(ConflictException);
  });

  it('UpdatePromotionStatusDto rejects arbitrary status strings and unknown fields', async () => {
    const pipe = new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true });
    await expect(pipe.transform({ status: 'ARCHIVED' }, { type: 'body', metatype: UpdatePromotionStatusDto })).rejects.toThrow();
    await expect(pipe.transform({ status: 'ACTIVE', evil: true }, { type: 'body', metatype: UpdatePromotionStatusDto })).rejects.toThrow();
    await expect(pipe.transform({ status: 42 }, { type: 'body', metatype: UpdatePromotionStatusDto })).rejects.toThrow();
    const ok = await pipe.transform({ status: 'DISABLED' }, { type: 'body', metatype: UpdatePromotionStatusDto });
    expect(ok).toEqual({ status: 'DISABLED' });
    expect(await validate(Object.assign(new UpdatePromotionStatusDto(), { status: 'ACTIVE' }))).toHaveLength(0);
  });

  it('writes PROMOTION_CREATED and PROMOTION_STATUS_UPDATED audits with the admin actor', async () => {
    create.mockResolvedValue({ id: 'p-new', code: 'TET2026', discountType: 'PERCENTAGE', discountValue: 1000n, maxDiscountVnd: null, minVehiclePriceVnd: 500_000_000n });
    update.mockResolvedValue({ id: 'p1', code: 'TET2026', status: 'DISABLED' });
    audit.record.mockClear();

    await controller.create({ sub: 'admin-1', role: 'ADMIN' }, createBody);
    expect(audit.record).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      actorId: 'admin-1', action: 'PROMOTION_CREATED', resource: 'Promotion',
    }));

    await controller.setStatus({ sub: 'admin-1', role: 'ADMIN' }, 'p1', { status: 'DISABLED' });
    expect(audit.record).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      actorId: 'admin-1', action: 'PROMOTION_STATUS_UPDATED', meta: expect.objectContaining({ status: 'DISABLED' }),
    }));
  });
});
