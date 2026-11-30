import { validate } from 'class-validator';

// The workspace package ships ESM; existing specs never load it under jest CJS.
jest.mock('@autonova/pricing', () => ({ calculateQuote: jest.fn(), calculateFinance: jest.fn() }));

import { PricingService } from './pricing.service';

import { OnRoadDto, PricingController } from './pricing.controller';

describe('PricingController on-road DTO', () => {
  const pricing = { resolve: jest.fn(), onRoad: jest.fn() } as unknown as PricingService;
  const controller = new PricingController(pricing);

  it('forwards the on-road simulation to the service', () => {
    const dto = { trimId: 't1', province: 'Ha Noi', promotionCode: 'BONUS' };
    controller.onRoad(dto);
    expect(pricing.onRoad).toHaveBeenCalledWith(dto);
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
});
