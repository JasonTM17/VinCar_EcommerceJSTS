import { validate } from 'class-validator';

// The workspace package ships ESM; existing specs never load it under jest CJS.
jest.mock('@autonova/pricing', () => ({ calculateQuote: jest.fn(), calculateFinance: jest.fn() }));

import { PricingService } from './pricing.service';

import { ConfigurationDto, OnRoadDto, PricingController } from './pricing.controller';

describe('PricingController on-road DTO', () => {
  const pricing = { resolve: jest.fn(), onRoad: jest.fn(), listProvinces: jest.fn() } as unknown as PricingService;
  const controller = new PricingController(pricing);

  it('forwards the on-road simulation to the service', () => {
    const dto = { trimId: 't1', province: 'Ha Noi', promotionCode: 'BONUS' };
    controller.onRoad(dto);
    expect(pricing.onRoad).toHaveBeenCalledWith(dto);
  });

  it('forwards the public province fee catalog to the service', () => {
    controller.provinces();
    expect(pricing.listProvinces).toHaveBeenCalledTimes(1);
  });

  it('requires a bounded province string (the old intersection type was not validated at all)', async () => {
    const missing = Object.assign(new OnRoadDto(), { trimId: 't1' });
    expect(await validate(missing)).not.toHaveLength(0);

    const tooLong = Object.assign(new OnRoadDto(), { trimId: 't1', province: 'x'.repeat(65) });
    expect(await validate(tooLong)).not.toHaveLength(0);

    const notString = Object.assign(new OnRoadDto(), { trimId: 't1', province: 123 });
    expect(await validate(notString)).not.toHaveLength(0);

    const ok = Object.assign(new OnRoadDto(), { trimId: 't1', province: 'Ha Noi', promotionCode: 'BONUS', optionIds: ['o1'] });
    expect(await validate(ok)).toHaveLength(0);
  });

  it('bounds configuration ids and option entries', async () => {
    for (const field of ['trimId', 'colorId'] as const) {
      const tooLong = Object.assign(new ConfigurationDto(), { trimId: 't1', [field]: 'x'.repeat(65) });
      const errors = await validate(tooLong);
      expect(errors.map((error) => error.property)).toContain(field);
    }

    const longOption = Object.assign(new ConfigurationDto(), { trimId: 't1', optionIds: ['x'.repeat(65)] });
    expect((await validate(longOption)).map((error) => error.property)).toContain('optionIds');

    const numericOption = Object.assign(new ConfigurationDto(), { trimId: 't1', optionIds: ['o1', 42] });
    expect((await validate(numericOption)).map((error) => error.property)).toContain('optionIds');

    const tooManyOptions = Object.assign(new ConfigurationDto(), {
      trimId: 't1',
      optionIds: Array.from({ length: 51 }, (_, index) => `opt-${index}`),
    });
    expect((await validate(tooManyOptions)).map((error) => error.property)).toContain('optionIds');

    const valid = Object.assign(new ConfigurationDto(), { trimId: 't1', colorId: 'c1', optionIds: ['o1'] });
    expect(await validate(valid)).toHaveLength(0);
  });

  it('bounds the battery rental fields at the trust boundary', async () => {
    const badMode = Object.assign(new OnRoadDto(), { trimId: 't1', province: 'Ha Noi', batteryMode: 'LEASE' });
    expect((await validate(badMode)).map((error) => error.property)).toContain('batteryMode');

    const numericMode = Object.assign(new OnRoadDto(), { trimId: 't1', province: 'Ha Noi', batteryMode: 1 });
    expect((await validate(numericMode)).map((error) => error.property)).toContain('batteryMode');

    const longPlan = Object.assign(new OnRoadDto(), { trimId: 't1', province: 'Ha Noi', batteryRentalPlanId: 'x'.repeat(65) });
    expect((await validate(longPlan)).map((error) => error.property)).toContain('batteryRentalPlanId');

    const rental = Object.assign(new OnRoadDto(), {
      trimId: 't1',
      province: 'Ha Noi',
      batteryMode: 'RENTAL',
      batteryRentalPlanId: 'plan-1',
    });
    expect(await validate(rental)).toHaveLength(0);

    // PURCHASE and absent both stay valid — backward-compatible defaults.
    const purchase = Object.assign(new OnRoadDto(), { trimId: 't1', province: 'Ha Noi', batteryMode: 'PURCHASE' });
    expect(await validate(purchase)).toHaveLength(0);
    const absent = Object.assign(new OnRoadDto(), { trimId: 't1', province: 'Ha Noi' });
    expect(await validate(absent)).toHaveLength(0);
  });
});
