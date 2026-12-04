// The workspace package ships ESM; existing specs never load it under jest CJS.
jest.mock('@autonova/pricing', () => ({
  calculateQuote: jest.fn(),
  calculateFinance: jest.fn(),
  ESTIMATION_DISCLAIMER_VI: 'Kết quả ước tính chỉ mang tính tham khảo, không cấu thành cam kết tín dụng.',
}));

import { calculateQuote } from '@autonova/pricing';

import { PrismaService } from '../prisma/prisma.service';
import { PromotionsService } from '../promotions/promotions.service';

import { ESTIMATION_DISCLAIMER_VI, PricingService } from './pricing.service';

const TRIM = {
  id: 'trim-1',
  name: 'Plus',
  basePriceVnd: 850_000_000n,
  model: { id: 'model-1', name: 'LV-Sport GT', category: 'SUV' },
  colors: [{ id: 'color-1', name: 'Đỏ Đậm', surchargeVnd: 8_000_000n }],
  options: [{ id: 'opt-1', name: 'Gói An Toàn', priceVnd: 15_000_000n }],
};

const FEE_RULES = [
  { feeType: 'REGISTRATION', amountVnd: 0n },
  { feeType: 'PLATE', amountVnd: 20_000_000n },
  { feeType: 'OTHER', amountVnd: 3_000_000n },
];

const BREAKDOWN = {
  vehicleBeforeDiscount: 873_000_000n,
  discount: 0n,
  vehicleAfterDiscount: 873_000_000n,
  registrationFee: 0n,
  plateFee: 20_000_000n,
  otherFees: 3_000_000n,
  onRoadTotal: 896_000_000n,
};

/**
 * Builds the service over fully mocked PrismaService/PromotionsService; every
 * delegate the service touches gets its own jest.fn so call assertions stay precise.
 */
function makeService() {
  const prisma = {
    vehicleTrim: { findUnique: jest.fn().mockResolvedValue(TRIM) },
    onRoadFeeRule: { findMany: jest.fn().mockResolvedValue(FEE_RULES) },
  } as unknown as PrismaService;
  const promotions = {
    resolveDiscounts: jest.fn().mockResolvedValue({ promotions: [], discountVnd: 0n }),
  } as unknown as PromotionsService;
  return { service: new PricingService(prisma, promotions), prisma, promotions };
}

async function simulate(service: PricingService) {
  return service.onRoad({ trimId: 'trim-1', colorId: 'color-1', optionIds: ['opt-1'], province: 'Ho Chi Minh' });
}

describe('PricingService.onRoad disclaimer', () => {
  beforeEach(() => {
    jest.mocked(calculateQuote).mockReturnValue(BREAKDOWN);
  });

  it('serves a non-empty Vietnamese disclaimer from the shared constant', async () => {
    const { service } = makeService();
    const result = await simulate(service);

    expect(typeof result.disclaimer).toBe('string');
    expect(result.disclaimer.length).toBeGreaterThan(0);
    expect(result.disclaimer).toBe(ESTIMATION_DISCLAIMER_VI);
    // Vietnamese copy carries tone-marked vowels that plain English never uses...
    expect(result.disclaimer).toMatch(/[ăâđêôơưáàảãạấầẩẫậắằẳẵặéèẻẽẹếềểễệíìỉĩịóòỏõọốồổỗộớờởỡợúùủũụứừửữựýỳỷỹỵ]/);
    // ...states the figures are reference-only...
    expect(result.disclaimer).toContain('tham khảo');
    // ...and none of the old English wording survives.
    expect(result.disclaimer).not.toMatch(/estimate|dealer|quotation|simulation|loan|credit|binding/i);
  });

  it('keeps the rest of the on-road response shape unchanged', async () => {
    const { service } = makeService();
    const result = await simulate(service);

    expect(Object.keys(result).sort()).toEqual(['breakdown', 'configuration', 'disclaimer', 'estimated', 'fees', 'promotions']);
    expect(result.estimated).toBe(true);

    expect(Object.keys(result.configuration).sort()).toEqual(['colorId', 'colorName', 'modelName', 'optionIds', 'trimId', 'trimName']);
    expect(result.configuration).toEqual({
      trimId: 'trim-1',
      trimName: 'Plus',
      modelName: 'LV-Sport GT',
      colorId: 'color-1',
      colorName: 'Đỏ Đậm',
      optionIds: ['opt-1'],
    });

    expect(Object.keys(result.fees).sort()).toEqual(['otherFeesVnd', 'plateFeeVnd', 'registrationFeeVnd', 'ruleCount']);
    expect(result.fees).toEqual({
      registrationFeeVnd: '0',
      plateFeeVnd: '20000000',
      otherFeesVnd: '3000000',
      ruleCount: 3,
    });

    expect(Object.keys(result.breakdown).sort()).toEqual([
      'discountVnd',
      'onRoadTotalVnd',
      'otherFeesVnd',
      'plateFeeVnd',
      'registrationFeeVnd',
      'vehicleAfterDiscountVnd',
      'vehicleBeforeDiscountVnd',
    ]);
    expect(result.breakdown).toEqual({
      vehicleBeforeDiscountVnd: '873000000',
      discountVnd: '0',
      vehicleAfterDiscountVnd: '873000000',
      registrationFeeVnd: '0',
      plateFeeVnd: '20000000',
      otherFeesVnd: '3000000',
      onRoadTotalVnd: '896000000',
    });

    expect(result.promotions).toEqual([]);
  });

  it('passes the resolved configuration and effective-dated fees into the quote calculation', async () => {
    const { service, promotions } = makeService();
    await simulate(service);

    expect(jest.mocked(promotions.resolveDiscounts)).toHaveBeenCalledWith({
      modelId: 'model-1',
      trimId: 'trim-1',
      vehiclePriceVnd: 873_000_000n,
      code: undefined,
    });
    expect(jest.mocked(calculateQuote)).toHaveBeenCalledWith({
      basePrice: 850_000_000n,
      colorSurcharge: 8_000_000n,
      optionsTotal: 15_000_000n,
      discount: 0n,
      registrationFee: 0n,
      plateFee: 20_000_000n,
      otherFees: 3_000_000n,
    });
  });
});

describe('PricingService.onRoad color selection (F-42)', () => {
  // Re-implementing the package's pure arithmetic here (it is unit-tested inside
  // @autonova/pricing itself) makes the response breakdown genuinely computed from
  // whatever inputs the service passes — a canned fixture could never catch a
  // surcharge leaking into those inputs.
  beforeEach(() => {
    jest.mocked(calculateQuote).mockImplementation((input) => {
      const vehicleBeforeDiscount = input.basePrice + input.colorSurcharge + input.optionsTotal;
      const discount = input.discount < 0n ? 0n : input.discount > vehicleBeforeDiscount ? vehicleBeforeDiscount : input.discount;
      const vehicleAfterDiscount = vehicleBeforeDiscount - discount;
      return {
        vehicleBeforeDiscount,
        discount,
        vehicleAfterDiscount,
        registrationFee: input.registrationFee,
        plateFee: input.plateFee,
        otherFees: input.otherFees,
        onRoadTotal: vehicleAfterDiscount + input.registrationFee + input.plateFee + input.otherFees,
      };
    });
  });

  it('resolves no color and adds no surcharge when colorId is absent — even though colors[0] carries one', async () => {
    const { service, promotions } = makeService();
    // TRIM.colors[0].surchargeVnd is 8_000_000n > 0, mirroring seeded trims whose first
    // color is surcharge-bearing (e.g. Graphite Black at 15_000_000n in prisma/seed.ts).
    const result = await service.onRoad({ trimId: 'trim-1', optionIds: ['opt-1'], province: 'Ho Chi Minh' });

    expect(result.configuration.colorId).toBeNull();
    expect(result.configuration.colorName).toBeNull();

    // vehicleBeforeDiscountVnd === basePriceVnd + optionsTotal: 850M + 15M, no 8M color surcharge.
    expect(result.breakdown.vehicleBeforeDiscountVnd).toBe('865000000');
    // The same figure the service itself computed and handed to the promotion engine.
    expect(jest.mocked(promotions.resolveDiscounts)).toHaveBeenCalledWith({
      modelId: 'model-1',
      trimId: 'trim-1',
      vehiclePriceVnd: 865_000_000n,
      code: undefined,
    });
    expect(jest.mocked(calculateQuote)).toHaveBeenCalledWith(
      expect.objectContaining({ basePrice: 850_000_000n, colorSurcharge: 0n, optionsTotal: 15_000_000n }),
    );
  });

  it('still adds exactly the chosen color surcharge when colorId is explicit', async () => {
    const { service, promotions } = makeService();
    const result = await simulate(service);

    expect(result.configuration.colorId).toBe('color-1');
    expect(result.configuration.colorName).toBe('Đỏ Đậm');
    // 850M base + 8M explicit color surcharge + 15M options — byte-identical explicit-color behavior.
    expect(result.breakdown.vehicleBeforeDiscountVnd).toBe('873000000');
    expect(jest.mocked(promotions.resolveDiscounts)).toHaveBeenCalledWith({
      modelId: 'model-1',
      trimId: 'trim-1',
      vehiclePriceVnd: 873_000_000n,
      code: undefined,
    });
    expect(jest.mocked(calculateQuote)).toHaveBeenCalledWith(
      expect.objectContaining({ basePrice: 850_000_000n, colorSurcharge: 8_000_000n, optionsTotal: 15_000_000n }),
    );
  });
});
