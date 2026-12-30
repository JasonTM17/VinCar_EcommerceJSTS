// The workspace package ships ESM; existing specs never load it under jest CJS.
jest.mock('@autonova/pricing', () => ({
  calculateQuote: jest.fn(),
  calculateFinance: jest.fn(),
  ESTIMATION_DISCLAIMER_VI: 'Kết quả ước tính chỉ mang tính tham khảo, không cấu thành cam kết tín dụng.',
}));

import { calculateQuote } from '@autonova/pricing';

import { PrismaService } from '../prisma/prisma.service';
import { PromotionsService } from '../promotions/promotions.service';

import { PRICING_ERRORS } from './pricing.constants';
import { ESTIMATION_DISCLAIMER_VI, PricingService } from './pricing.service';

const TRIM = {
  id: 'trim-1',
  name: 'Plus',
  basePriceVnd: 850_000_000n,
  model: { id: 'model-1', name: 'LV-Sport GT', slug: 'lv-sport-gt', category: 'SUV' },
  colors: [{ id: 'color-1', name: 'Đỏ Đậm', surchargeVnd: 8_000_000n }],
  options: [{ id: 'opt-1', name: 'Gói An Toàn', priceVnd: 15_000_000n, category: 'ACCESSORY' }],
};

const FEE_RULES = [
  { feeType: 'REGISTRATION', category: 'ALL', amountVnd: 0n },
  { feeType: 'PLATE', category: 'ALL', amountVnd: 20_000_000n },
  { feeType: 'OTHER', category: 'ALL', amountVnd: 3_000_000n },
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
    batteryRentalPlan: { findUnique: jest.fn().mockResolvedValue(null) },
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

    expect(Object.keys(result.configuration).sort()).toEqual(['colorId', 'colorName', 'modelName', 'modelSlug', 'optionIds', 'trimId', 'trimName']);
    expect(result.configuration).toEqual({
      trimId: 'trim-1',
      trimName: 'Plus',
      modelSlug: 'lv-sport-gt',
      modelName: 'LV-Sport GT',
      colorId: 'color-1',
      colorName: 'Đỏ Đậm',
      optionIds: ['opt-1'],
    });

    expect(Object.keys(result.fees).sort()).toEqual(['lines', 'otherFeesVnd', 'plateFeeVnd', 'registrationFeeVnd', 'ruleCount', 'totalFeeVnd']);
    expect(result.fees).toEqual({
      registrationFeeVnd: '0',
      plateFeeVnd: '20000000',
      otherFeesVnd: '3000000',
      totalFeeVnd: '23000000',
      ruleCount: 3,
      lines: [
        { feeType: 'OTHER', category: 'ALL', amountVnd: '3000000' },
        { feeType: 'PLATE', category: 'ALL', amountVnd: '20000000' },
        { feeType: 'REGISTRATION', category: 'ALL', amountVnd: '0' },
      ],
    });

    expect(Object.keys(result.breakdown).sort()).toEqual([
      'discountVnd',
      'onRoadTotalVnd',
      'options',
      'optionsTotalVnd',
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
      options: [{ id: 'opt-1', name: 'Gói An Toàn', category: 'ACCESSORY', priceVnd: '15000000' }],
      optionsTotalVnd: '15000000',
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

describe('PricingService insurance mutual exclusion', () => {
  const BASIC_INSURANCE = {
    id: 'insurance-basic',
    name: 'Bảo hiểm thân xe cơ bản',
    priceVnd: 12_750_000n,
    category: 'INSURANCE',
  };
  const COMPREHENSIVE_INSURANCE = {
    id: 'insurance-comprehensive',
    name: 'Bảo hiểm toàn diện',
    priceVnd: 17_850_000n,
    category: 'INSURANCE',
  };

  beforeEach(() => {
    jest.mocked(calculateQuote).mockClear();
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

  function makeInsurancePairService() {
    const built = makeService();
    jest.mocked(built.prisma.vehicleTrim.findUnique as jest.Mock).mockResolvedValue({
      ...TRIM,
      options: [...TRIM.options, BASIC_INSURANCE, COMPREHENSIVE_INSURANCE],
    });
    return built;
  }

  it('marks two different INSURANCE-category options invalid by category, not by hardcoded seed ids', async () => {
    const { service } = makeInsurancePairService();

    const { errors } = await service.resolve('trim-1', 'color-1', [BASIC_INSURANCE.id, COMPREHENSIVE_INSURANCE.id]);

    expect(errors).toEqual([PRICING_ERRORS.insuranceOptionsMutuallyExclusive]);
    expect(PRICING_ERRORS.insuranceOptionsMutuallyExclusive).toMatch(/^INSURANCE_OPTIONS_MUTUALLY_EXCLUSIVE: /);
    expect(PRICING_ERRORS.insuranceOptionsMutuallyExclusive).toContain('Mỗi cấu hình xe chỉ được chọn tối đa một gói bảo hiểm');
    expect(PRICING_ERRORS.insuranceOptionsMutuallyExclusive).toMatch(/[ăâđêôơưáàảãạấầẩẫậắằẳẵặéèẻẽẹếềểễệíìỉĩịóòỏõọốồổỗộớờởỡợúùủũụứừửữựýỳỷỹỵ]/);
  });

  it('rejects the on-road pricing path with a machine-prefixed vi-VN 400 before fees, promotions, or quote math', async () => {
    const { service, prisma, promotions } = makeInsurancePairService();

    await expect(
      service.onRoad({
        trimId: 'trim-1',
        colorId: 'color-1',
        optionIds: [BASIC_INSURANCE.id, COMPREHENSIVE_INSURANCE.id],
        province: 'Ho Chi Minh',
      }),
    ).rejects.toMatchObject({ message: PRICING_ERRORS.insuranceOptionsMutuallyExclusive, status: 400 });

    expect(prisma.onRoadFeeRule.findMany).not.toHaveBeenCalled();
    expect(promotions.resolveDiscounts).not.toHaveBeenCalled();
    expect(jest.mocked(calculateQuote)).not.toHaveBeenCalled();
  });

  it('accepts a single insurance option and prices it normally', async () => {
    const { service } = makeInsurancePairService();

    const result = await service.onRoad({
      trimId: 'trim-1',
      colorId: 'color-1',
      optionIds: [COMPREHENSIVE_INSURANCE.id],
      province: 'Ho Chi Minh',
    });

    expect(result.configuration.optionIds).toEqual([COMPREHENSIVE_INSURANCE.id]);
    expect(result.breakdown.options).toEqual([
      {
        id: COMPREHENSIVE_INSURANCE.id,
        name: COMPREHENSIVE_INSURANCE.name,
        category: 'INSURANCE',
        priceVnd: '17850000',
      },
    ]);
    expect(result.breakdown.optionsTotalVnd).toBe('17850000');
    expect(result.breakdown.vehicleBeforeDiscountVnd).toBe('875850000');
  });

  it('does not treat a repeated id for the same insurance option as two different packages', async () => {
    const { service } = makeInsurancePairService();

    const result = await service.onRoad({
      trimId: 'trim-1',
      optionIds: [BASIC_INSURANCE.id, BASIC_INSURANCE.id],
      province: 'Ho Chi Minh',
    });

    expect(result.configuration.optionIds).toEqual([BASIC_INSURANCE.id]);
    expect(result.breakdown.optionsTotalVnd).toBe('12750000');
  });
});

describe('PricingService.onRoad insurance option lines', () => {
  const INSURANCE_OPTION = {
    id: 'ins-1',
    name: 'Bảo hiểm thân xe cơ bản',
    priceVnd: 12_750_000n,
    category: 'INSURANCE',
  };

  beforeEach(() => {
    // Re-implement the package's pure arithmetic here so the expected money
    // strings are genuinely derived from the service inputs, not a canned total.
    jest.mocked(calculateQuote).mockClear();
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

  function makeInsuranceService() {
    const built = makeService();
    jest.mocked(built.prisma.vehicleTrim.findUnique as jest.Mock).mockResolvedValue({
      ...TRIM,
      options: [...TRIM.options, INSURANCE_OPTION],
    });
    return built;
  }

  it('exposes insurance as an explicit line item and sums mixed options with exact BigInt math', async () => {
    const { service } = makeInsuranceService();

    const result = await service.onRoad({
      trimId: 'trim-1',
      colorId: 'color-1',
      optionIds: ['opt-1', 'ins-1'],
      province: 'Ho Chi Minh',
    });

    expect(result.breakdown.options).toEqual([
      { id: 'opt-1', name: 'Gói An Toàn', category: 'ACCESSORY', priceVnd: '15000000' },
      { id: 'ins-1', name: 'Bảo hiểm thân xe cơ bản', category: 'INSURANCE', priceVnd: '12750000' },
    ]);
    const lineSum = result.breakdown.options.reduce((sum, line) => sum + BigInt(line.priceVnd), 0n);
    expect(lineSum.toString()).toBe(result.breakdown.optionsTotalVnd);
    expect(result.breakdown.optionsTotalVnd).toBe('27750000');
    expect(result.breakdown.optionsTotalVnd).toMatch(/^\d+$/);

    // 850M base + 8M paint + (15M accessory + 12.75M insurance) = 885.75M;
    // plus exactly 20M plate + 3M other fees. No float or rounded display value
    // participates anywhere in the chain.
    expect(result.breakdown.vehicleBeforeDiscountVnd).toBe('885750000');
    expect(result.breakdown.onRoadTotalVnd).toBe('908750000');
    expect(BigInt(result.breakdown.onRoadTotalVnd)).toBe(908_750_000n);

    const quoteInput = jest.mocked(calculateQuote).mock.calls[0][0];
    expect(typeof quoteInput.optionsTotal).toBe('bigint');
    expect(quoteInput.optionsTotal).toBe(27_750_000n);
  });

  it('keeps an empty explicit line list and zero option total when no option is selected', async () => {
    const { service } = makeInsuranceService();

    const result = await service.onRoad({ trimId: 'trim-1', optionIds: [], province: 'Ho Chi Minh' });

    expect(result.breakdown.options).toEqual([]);
    expect(result.breakdown.optionsTotalVnd).toBe('0');
    expect(result.breakdown.vehicleBeforeDiscountVnd).toBe('850000000');
    expect(result.breakdown.onRoadTotalVnd).toBe('873000000');
  });
});

describe('PricingService.onRoad battery rental (thuê pin)', () => {
  // Same re-implemented arithmetic as the color-selection block above: the
  // breakdown is genuinely computed from whatever the service passes in, so a
  // deduction that leaks into the wrong line (or the monthly fee leaking into
  // the one-time total) cannot hide behind a canned fixture.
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

  const PLAN = {
    id: 'plan-1',
    code: 'THUEPIN-TIEU-CHUAN',
    name: 'Thuê pin Tiêu chuẩn',
    monthlyFeeVnd: 1_900_000n,
    batteryValueVnd: 120_000_000n,
    status: 'ACTIVE',
  };

  function withPlan(plan: unknown) {
    const built = makeService();
    jest.mocked(built.prisma.batteryRentalPlan.findUnique as jest.Mock).mockResolvedValue(plan);
    return built;
  }

  function rent(service: PricingService, planId = 'plan-1') {
    return service.onRoad({
      trimId: 'trim-1',
      colorId: 'color-1',
      optionIds: ['opt-1'],
      province: 'Ho Chi Minh',
      batteryMode: 'RENTAL',
      batteryRentalPlanId: planId,
    });
  }

  it('deducts the battery value from the vehicle total and exposes the rental breakdown', async () => {
    const { service, promotions } = withPlan(PLAN);
    const result = await rent(service);

    // 850M base + 8M color + 15M options = 873M; minus 120M battery value = 753M.
    expect(result.breakdown.vehicleBeforeDiscountVnd).toBe('753000000');
    expect(result.breakdown.vehicleAfterDiscountVnd).toBe('753000000');
    // One-time total = reduced vehicle price + 20M plate + 3M other + 0 registration.
    expect(result.breakdown.onRoadTotalVnd).toBe('776000000');

    expect(result.breakdown.batteryRental).toEqual({
      planCode: 'THUEPIN-TIEU-CHUAN',
      planName: 'Thuê pin Tiêu chuẩn',
      monthlyFeeVnd: '1900000',
      deductedVnd: '120000000',
    });

    // The batteryless vehicle genuinely costs less, so promotions resolve
    // against the reduced price, and the deduction enters the quote math.
    expect(jest.mocked(promotions.resolveDiscounts)).toHaveBeenCalledWith({
      modelId: 'model-1',
      trimId: 'trim-1',
      vehiclePriceVnd: 753_000_000n,
      code: undefined,
    });
    expect(jest.mocked(calculateQuote)).toHaveBeenCalledWith(
      expect.objectContaining({ basePrice: 730_000_000n, colorSurcharge: 8_000_000n, optionsTotal: 15_000_000n }),
    );
  });

  it('never adds the recurring monthly fee to any one-time figure', async () => {
    const { service } = withPlan(PLAN);
    const result = await rent(service);

    // Every one-time figure is exact integer arithmetic of vehicle price and
    // fees only: 753M + 20M + 3M = 776M. If even one month of the 1.9M fee
    // leaked in, these strings would differ.
    expect(result.breakdown.onRoadTotalVnd).toBe('776000000');
    expect(result.breakdown.vehicleAfterDiscountVnd).toBe('753000000');
    // The fee is visible exactly once: inside the disclosure object.
    const asStrings = JSON.stringify(result.breakdown);
    expect(asStrings).toContain('1900000');
    expect(result.breakdown.batteryRental?.monthlyFeeVnd).toBe('1900000');
    for (const key of ['vehicleBeforeDiscountVnd', 'vehicleAfterDiscountVnd', 'discountVnd', 'registrationFeeVnd', 'plateFeeVnd', 'otherFeesVnd', 'onRoadTotalVnd'] as const) {
      expect(result.breakdown[key]).not.toBe('1900000');
    }
  });

  it('clamps the deduction at the vehicle price so the total never goes negative', async () => {
    const { service } = withPlan({ ...PLAN, batteryValueVnd: 900_000_000n });
    const result = await rent(service);

    // 900M battery value against a 873M vehicle: the deduction is the full
    // vehicle price — the vehicle is free, never negative, fees still apply.
    expect(result.breakdown.batteryRental?.deductedVnd).toBe('873000000');
    expect(result.breakdown.vehicleBeforeDiscountVnd).toBe('0');
    expect(result.breakdown.vehicleAfterDiscountVnd).toBe('0');
    expect(result.breakdown.onRoadTotalVnd).toBe('23000000');
    expect(BigInt(result.breakdown.onRoadTotalVnd)).toBeGreaterThanOrEqual(0n);
  });

  it('ignores a negative battery value instead of inflating the price', async () => {
    const { service } = withPlan({ ...PLAN, batteryValueVnd: -5n });
    const result = await rent(service);

    expect(result.breakdown.batteryRental?.deductedVnd).toBe('0');
    expect(result.breakdown.vehicleBeforeDiscountVnd).toBe('873000000');
    expect(result.breakdown.onRoadTotalVnd).toBe('896000000');
  });

  it('rejects an unknown plan id with a 400 carrying the ASCII error code', async () => {
    const { service } = withPlan(null);
    jest.mocked(calculateQuote).mockClear();

    await expect(rent(service, 'plan-missing')).rejects.toMatchObject({
      message: expect.stringContaining('BATTERY_RENTAL_PLAN_INVALID'),
    });
    await expect(rent(service, 'plan-missing')).rejects.toMatchObject({ status: 400 });
    expect(jest.mocked(calculateQuote)).not.toHaveBeenCalled();
  });

  it('rejects a DISABLED plan with the same error code', async () => {
    const { service } = withPlan({ ...PLAN, status: 'DISABLED' });

    await expect(rent(service)).rejects.toMatchObject({
      message: expect.stringContaining('BATTERY_RENTAL_PLAN_INVALID'),
      status: 400,
    });
  });

  it('rejects RENTAL mode without a plan id before any plan lookup', async () => {
    const { service, prisma } = makeService();

    await expect(
      service.onRoad({ trimId: 'trim-1', province: 'Ho Chi Minh', batteryMode: 'RENTAL' }),
    ).rejects.toMatchObject({ message: expect.stringContaining('BATTERY_RENTAL_PLAN_REQUIRED'), status: 400 });
    expect(prisma.batteryRentalPlan.findUnique).not.toHaveBeenCalled();
  });

  it('rejects a plan id sent without RENTAL mode — money semantics never ambiguous', async () => {
    const { service } = makeService();

    await expect(
      service.onRoad({ trimId: 'trim-1', province: 'Ho Chi Minh', batteryRentalPlanId: 'plan-1' }),
    ).rejects.toMatchObject({ message: expect.stringContaining('BATTERY_RENTAL_MODE_MISMATCH'), status: 400 });
    await expect(
      service.onRoad({ trimId: 'trim-1', province: 'Ho Chi Minh', batteryMode: 'PURCHASE', batteryRentalPlanId: 'plan-1' }),
    ).rejects.toMatchObject({ message: expect.stringContaining('BATTERY_RENTAL_MODE_MISMATCH'), status: 400 });
  });

  it('omits the batteryRental disclosure in PURCHASE mode', async () => {
    const { service, prisma } = makeService();
    const result = await simulate(service);

    expect(result.breakdown).not.toHaveProperty('batteryRental');
    expect(Object.keys(result.breakdown).sort()).toEqual([
      'discountVnd',
      'onRoadTotalVnd',
      'options',
      'optionsTotalVnd',
      'otherFeesVnd',
      'plateFeeVnd',
      'registrationFeeVnd',
      'vehicleAfterDiscountVnd',
      'vehicleBeforeDiscountVnd',
    ]);
    expect(result.breakdown.onRoadTotalVnd).toBe('896000000');
    // The plan table is never even consulted when the customer buys the battery.
    expect(prisma.batteryRentalPlan.findUnique).not.toHaveBeenCalled();
  });

  it('applies the deduction before promotions, so percentage discounts shrink with the vehicle price', async () => {
    const built = withPlan(PLAN);
    jest.mocked(built.promotions.resolveDiscounts as jest.Mock).mockResolvedValue({
      promotions: [{ code: 'LACVIET5', discountVnd: '37650000' }],
      discountVnd: 37_650_000n, // 5% of the reduced 753M, not of 873M
    });
    const result = await rent(built.service);

    expect(result.breakdown.discountVnd).toBe('37650000');
    expect(result.breakdown.vehicleAfterDiscountVnd).toBe('715350000');
    expect(result.breakdown.onRoadTotalVnd).toBe('738350000');
  });
});

describe("PricingService.onRoad fee precedence", () => {
  beforeEach(() => {
    jest.mocked(calculateQuote).mockReturnValue(BREAKDOWN);
  });

  it("charges one winner per fee type: a model rule replaces ALL instead of stacking", async () => {
    const { service, prisma } = makeService();
    (prisma.onRoadFeeRule.findMany as jest.Mock).mockResolvedValue([
      { feeType: "REGISTRATION", category: "ALL", amountVnd: 10_000_000n, effectiveFrom: new Date("2026-01-01T00:00:00.000Z") },
      { feeType: "REGISTRATION", category: "SUV", amountVnd: 12_000_000n, effectiveFrom: new Date("2026-02-01T00:00:00.000Z") },
      { feeType: "PLATE", category: "ALL", amountVnd: 20_000_000n, effectiveFrom: new Date("2026-01-01T00:00:00.000Z") },
    ]);
    const result = await simulate(service);

    expect(result.fees.registrationFeeVnd).toBe("12000000");
    expect(result.fees.plateFeeVnd).toBe("20000000");
    expect(result.fees.ruleCount).toBe(2);
    expect(result.fees.lines).toEqual([
      { feeType: "PLATE", category: "ALL", amountVnd: "20000000" },
      { feeType: "REGISTRATION", category: "SUV", amountVnd: "12000000" },
    ]);
  });

  it("keeps the ALL rule when no model-specific rule exists", async () => {
    const { service } = makeService();
    const result = await simulate(service);
    expect(result.fees.registrationFeeVnd).toBe("0");
    expect(result.fees.ruleCount).toBe(3);
  });
});
