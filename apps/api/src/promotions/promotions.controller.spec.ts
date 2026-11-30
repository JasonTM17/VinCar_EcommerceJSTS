import { ForbiddenException, ValidationPipe } from '@nestjs/common';

import { validate } from 'class-validator';

import { PrismaService } from '../prisma/prisma.service';

import { PromotionsController, UpdatePromotionStatusDto } from './promotions.controller';

import { PromotionsService } from './promotions.service';

describe('PromotionsController', () => {
  const findMany = jest.fn().mockResolvedValue([]);
  const update = jest.fn().mockResolvedValue({});
  const prisma = { promotion: { findMany, update } } as unknown as PrismaService;
  const promotions = { create: jest.fn() } as unknown as PromotionsService;
  const controller = new PromotionsController(promotions, prisma);

  beforeEach(() => {
    findMany.mockClear();
    update.mockClear();
  });

  it('caps the public active-promotions list', () => {
    controller.listActive('m1');
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 100 }));
  });

  it('denies non-ADMIN on admin promotion endpoints', () => {
    expect(() => controller.listAll({ role: 'CUSTOMER' })).toThrow(ForbiddenException);
    expect(() => controller.create({ role: 'DEALER_MANAGER' }, {} as never)).toThrow(ForbiddenException);
    expect(() => controller.setStatus({ role: 'CUSTOMER' }, 'p1', { status: 'ACTIVE' })).toThrow(ForbiddenException);
    expect(findMany).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it('forwards a validated status change for ADMIN', () => {
    controller.setStatus({ role: 'ADMIN' }, 'p1', { status: 'DISABLED' });
    expect(update).toHaveBeenCalledWith({ where: { id: 'p1' }, data: { status: 'DISABLED' } });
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
});
