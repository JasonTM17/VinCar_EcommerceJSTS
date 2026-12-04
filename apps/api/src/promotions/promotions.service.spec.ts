import { BadRequestException } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';

import { PromotionsService } from './promotions.service';

const PRICE = 1_000_000n;

function promo(id: string, code: string, stacking: string, discountType: string, discountValue: bigint, maxDiscountVnd: bigint | null = null) {
  return {
    id,
    code,
    name: code,
    discountType,
    discountValue,
    maxDiscountVnd,
    minVehiclePriceVnd: 0n,
    status: 'ACTIVE',
    startsAt: new Date(Date.now() - 1000),
    endsAt: new Date(Date.now() + 1000),
    stacking,
    excludedTrims: [] as { trimId: string }[],
  };
}

function makeService(promotions: unknown[]) {
  const findMany = jest.fn().mockResolvedValue(promotions);
  const prisma = { promotion: { findMany } } as unknown as PrismaService;
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  return { service: new PromotionsService(prisma, audit as never), findMany, audit };
}

describe('PromotionsService.resolveDiscounts stacking rules', () => {
  const exclusiveBig = promo('p1', 'BIG10', 'EXCLUSIVE', 'PERCENTAGE', 1000n); // 10% = 100_000
  const exclusiveSmall = promo('p2', 'SMALL5', 'EXCLUSIVE', 'PERCENTAGE', 500n); // 5% = 50_000
  const stackable = promo('p3', 'BONUS', 'STACKABLE', 'FIXED', 20_000n);

  it('never combines multiple EXCLUSIVE promotions, even behind an explicit STACKABLE code', async () => {
    const { service } = makeService([exclusiveBig, exclusiveSmall, stackable]);
    const result = await service.resolveDiscounts({ modelId: 'm1', trimId: 't1', vehiclePriceVnd: PRICE, code: 'BONUS' });

    // Only the BEST exclusive (BIG10) may stack with the requested STACKABLE code.
    expect(result.promotions.map((p) => p.code).sort()).toEqual(['BIG10', 'BONUS']);
    expect(result.discountVnd).toBe(120_000n);
  });

  it('without a code, applies the best EXCLUSIVE plus all STACKABLE', async () => {
    const { service } = makeService([exclusiveBig, exclusiveSmall, stackable]);
    const result = await service.resolveDiscounts({ modelId: 'm1', trimId: 't1', vehiclePriceVnd: PRICE });
    expect(result.promotions.map((p) => p.code).sort()).toEqual(['BIG10', 'BONUS']);
    expect(result.discountVnd).toBe(120_000n);
  });

  it('applies only the requested EXCLUSIVE code when given', async () => {
    const { service } = makeService([exclusiveBig, exclusiveSmall, stackable]);
    const result = await service.resolveDiscounts({ modelId: 'm1', trimId: 't1', vehiclePriceVnd: PRICE, code: 'SMALL5' });
    expect(result.promotions.map((p) => p.code)).toEqual(['SMALL5']);
    expect(result.discountVnd).toBe(50_000n);
  });

  it('rejects an unknown explicit code loudly', async () => {
    const { service } = makeService([exclusiveBig]);
    await expect(service.resolveDiscounts({ modelId: 'm1', trimId: 't1', vehiclePriceVnd: PRICE, code: 'NOPE' })).rejects.toThrow(BadRequestException);
  });

  it('rejects a code whose promotion excludes the chosen trim', async () => {
    const excluded = { ...stackable, excludedTrims: [{ trimId: 't1' }] };
    const { service } = makeService([excluded]);
    await expect(service.resolveDiscounts({ modelId: 'm1', trimId: 't1', vehiclePriceVnd: PRICE, code: 'BONUS' })).rejects.toThrow(BadRequestException);
  });

  it('caps the total discount at the vehicle price', async () => {
    const huge = promo('p9', 'HUGE', 'STACKABLE', 'FIXED', 5_000_000n);
    const { service } = makeService([huge]);
    const result = await service.resolveDiscounts({ modelId: 'm1', trimId: 't1', vehiclePriceVnd: PRICE, code: 'HUGE' });
    expect(result.discountVnd).toBe(PRICE);
  });
});
