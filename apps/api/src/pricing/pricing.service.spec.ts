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
  model: { id: 'model-1', name: 'VF 7', category: 'SUV' },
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
      modelName: 'VF 7',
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
