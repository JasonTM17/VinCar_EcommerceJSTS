import { BadRequestException, ValidationPipe } from '@nestjs/common';

import { CreatePromotionDto, UpdatePromotionDto } from './dto';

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

describe('UpdatePromotionDto validation pipe', () => {
  const pipe = new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true });
  const transform = (body: unknown) => pipe.transform(body, { type: 'body', metatype: UpdatePromotionDto });

  it('accepts the legacy status-only patch unchanged', async () => {
    const result = (await transform({ status: 'DISABLED' })) as UpdatePromotionDto;
    expect(result).toBeInstanceOf(UpdatePromotionDto);
    expect(result.status).toBe('DISABLED');
  });

  it('accepts a full edit payload and coerces numeric strings like the create DTO', async () => {
    const result = (await transform({
      code: 'TET2026',
      name: 'Tet Sale',
      description: 'Tet holiday promotion',
      discountType: 'PERCENTAGE',
      discountValue: '1000',
      maxDiscountVnd: 50_000_000,
      minVehiclePriceVnd: 500_000_000,
      startsAt: '2026-01-01T00:00:00.000Z',
      endsAt: '2026-02-01T00:00:00.000Z',
      stacking: 'EXCLUSIVE',
      status: 'ACTIVE',
      modelIds: ['m1'],
      excludedTrimIds: ['t1'],
    })) as UpdatePromotionDto;
    expect(result.discountValue).toBe(1000);
    expect(result.minVehiclePriceVnd).toBe(500_000_000);
    expect(result.modelIds).toEqual(['m1']);
  });

  it('accepts an empty object at DTO level so the service can answer PROMOTION_NOTHING_TO_UPDATE', async () => {
    const result = (await transform({})) as UpdatePromotionDto;
    expect(result).toBeInstanceOf(UpdatePromotionDto);
    expect(result.status).toBeUndefined();
    expect(result.name).toBeUndefined();
  });

  it('accepts explicit null only for the nullable description and maxDiscountVnd', async () => {
    const result = (await transform({ description: null, maxDiscountVnd: null })) as UpdatePromotionDto;
    expect(result.description).toBeNull();
    expect(result.maxDiscountVnd).toBeNull();
  });

  it.each(['name', 'code', 'discountType', 'discountValue', 'minVehiclePriceVnd', 'startsAt', 'endsAt', 'stacking', 'status'])(
    'rejects explicit null for non-nullable field %s',
    async (field) => {
      await expect(transform({ [field]: null })).rejects.toThrow(BadRequestException);
    },
  );

  it.each([{ status: 'ARCHIVED' }, { status: 'RUNNING' }, { status: 42 }])('rejects invalid status %j with PROMOTION_STATUS_INVALID', async (body) => {
    const error: unknown = await transform(body).then(() => null, (thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(BadRequestException);
    expect(JSON.stringify((error as BadRequestException).getResponse())).toContain('PROMOTION_STATUS_INVALID');
  });

  it('rejects invalid enum and money values with machine-prefixed vi-VN messages', async () => {
    const typeError: unknown = await transform({ discountType: 'PERCENT' }).then(() => null, (thrown: unknown) => thrown);
    expect(JSON.stringify((typeError as BadRequestException).getResponse())).toContain('PROMOTION_DISCOUNT_TYPE_INVALID');
    const valueError: unknown = await transform({ discountValue: -5 }).then(() => null, (thrown: unknown) => thrown);
    expect(JSON.stringify((valueError as BadRequestException).getResponse())).toContain('PROMOTION_DISCOUNT_VALUE_INVALID');
    const fractional: unknown = await transform({ minVehiclePriceVnd: 1.5 }).then(() => null, (thrown: unknown) => thrown);
    expect(JSON.stringify((fractional as BadRequestException).getResponse())).toContain('PROMOTION_MIN_VEHICLE_PRICE_INVALID');
  });

  it('rejects money beyond the safe-integer range', async () => {
    await expect(transform({ discountValue: Number.MAX_SAFE_INTEGER + 1 })).rejects.toThrow(BadRequestException);
    await expect(transform({ maxDiscountVnd: Number.MAX_SAFE_INTEGER + 1 })).rejects.toThrow(BadRequestException);
  });

  it('rejects non-ISO date strings with machine-prefixed vi-VN messages', async () => {
    const error: unknown = await transform({ startsAt: 'nope' }).then(() => null, (thrown: unknown) => thrown);
    expect(JSON.stringify((error as BadRequestException).getResponse())).toContain('PROMOTION_STARTS_AT_INVALID');
    const endError: unknown = await transform({ endsAt: '32/13/2026' }).then(() => null, (thrown: unknown) => thrown);
    expect(JSON.stringify((endError as BadRequestException).getResponse())).toContain('PROMOTION_ENDS_AT_INVALID');
  });

  it('rejects duplicate and oversized relation arrays like the create DTO', async () => {
    await expect(transform({ modelIds: ['m1', 'm1'] })).rejects.toThrow(BadRequestException);
    await expect(transform({ excludedTrimIds: ['t1', 't1'] })).rejects.toThrow(BadRequestException);
    await expect(transform({ modelIds: Array.from({ length: 51 }, (_, i) => `m${i}`) })).rejects.toThrow(BadRequestException);
    await expect(transform({ modelIds: 'm1' })).rejects.toThrow(BadRequestException);
  });

  it('rejects forged or unknown fields as non-whitelisted input', async () => {
    await expect(transform({ status: 'ACTIVE', evil: true })).rejects.toThrow(BadRequestException);
    await expect(transform({ id: 'self-assigned', createdAt: '2020-01-01' })).rejects.toThrow(BadRequestException);
  });
});
