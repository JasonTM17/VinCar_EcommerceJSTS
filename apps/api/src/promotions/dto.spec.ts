import { BadRequestException, ValidationPipe } from '@nestjs/common';

import { CreatePromotionDto } from './dto';

describe('CreatePromotionDto validation pipe', () => {
  const pipe = new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true });
  const transform = (body: unknown) => pipe.transform(body, { type: 'body', metatype: CreatePromotionDto });

  const validBody = {
    code: 'TET2026',
    name: 'Tet Sale',
    description: 'Tet holiday promotion',
    discountType: 'PERCENTAGE',
    discountValue: 1000,
    minVehiclePriceVnd: 500_000_000,
    startsAt: '2026-01-01T00:00:00.000Z',
    endsAt: '2026-02-01T00:00:00.000Z',
    stacking: 'EXCLUSIVE',
    modelIds: ['m1', 'm2'],
    excludedTrimIds: ['t1'],
  };

  it('accepts a valid body under the real global pipe', async () => {
    const result = (await transform({ ...validBody })) as CreatePromotionDto;
    expect(result).toBeInstanceOf(CreatePromotionDto);
    expect(result.discountValue).toBe(1000);
    expect(result.minVehiclePriceVnd).toBe(500_000_000);
  });

  it('accepts a valid body with maxDiscountVnd set', async () => {
    await expect(transform({ ...validBody, maxDiscountVnd: 50_000_000 })).resolves.toMatchObject({ maxDiscountVnd: 50_000_000 });
  });

  it('rejects a non-integer discountValue', async () => {
    await expect(transform({ ...validBody, discountValue: 1.5 })).rejects.toThrow(BadRequestException);
  });

  it('rejects negative money values', async () => {
    await expect(transform({ ...validBody, discountValue: -1 })).rejects.toThrow(BadRequestException);
    await expect(transform({ ...validBody, minVehiclePriceVnd: -1 })).rejects.toThrow(BadRequestException);
    await expect(transform({ ...validBody, maxDiscountVnd: -1 })).rejects.toThrow(BadRequestException);
  });

  it('rejects money beyond the safe-integer range', async () => {
    await expect(transform({ ...validBody, discountValue: Number.MAX_SAFE_INTEGER + 1 })).rejects.toThrow(BadRequestException);
    await expect(transform({ ...validBody, minVehiclePriceVnd: Number.MAX_SAFE_INTEGER + 1 })).rejects.toThrow(BadRequestException);
  });

  it('rejects a non-ISO startsAt', async () => {
    await expect(transform({ ...validBody, startsAt: 'nope' })).rejects.toThrow(BadRequestException);
  });

  it('rejects a non-ISO endsAt', async () => {
    await expect(transform({ ...validBody, endsAt: 'nope' })).rejects.toThrow(BadRequestException);
  });

  it('rejects duplicate modelIds', async () => {
    await expect(transform({ ...validBody, modelIds: ['m1', 'm1'] })).rejects.toThrow(BadRequestException);
  });

  it('rejects duplicate excludedTrimIds', async () => {
    await expect(transform({ ...validBody, excludedTrimIds: ['t1', 't1'] })).rejects.toThrow(BadRequestException);
  });

  it('rejects id arrays larger than 50 entries', async () => {
    await expect(transform({ ...validBody, modelIds: Array.from({ length: 51 }, (_, i) => `m${i}`) })).rejects.toThrow(BadRequestException);
  });

  it('rejects unknown fields', async () => {
    await expect(transform({ ...validBody, evil: true })).rejects.toThrow(BadRequestException);
  });
});
