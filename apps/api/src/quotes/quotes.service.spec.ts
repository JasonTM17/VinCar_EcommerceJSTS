// The workspace package ships ESM; importing PricingService under jest CJS requires a mock.
jest.mock('@autonova/pricing', () => ({
  calculateQuote: jest.fn(),
  calculateFinance: jest.fn(),
  ESTIMATION_DISCLAIMER_VI: 'Kết quả ước tính chỉ mang tính tham khảo, không cấu thành cam kết tín dụng.',
}));

import { BadRequestException, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';
import { PricingService } from '../pricing/pricing.service';

import { QuotesService } from './quotes.service';

type CreateInput = Parameters<QuotesService['create']>[1];

const ESTIMATE = {
  configuration: {
    trimId: 'trim-1',
    trimName: 'Plus',
    modelName: 'LV-Sport GT',
    colorId: 'color-1',
    colorName: 'Đỏ Đậm',
    optionIds: ['opt-1'],
  },
  promotions: [{ code: 'TET2026', discountVnd: '5000000' }],
  fees: {
    registrationFeeVnd: '0',
    plateFeeVnd: '20000000',
    otherFeesVnd: '3000000',
    ruleCount: 3,
  },
  breakdown: {
    vehicleBeforeDiscountVnd: '873000000',
    discountVnd: '5000000',
    vehicleAfterDiscountVnd: '868000000',
    registrationFeeVnd: '0',
    plateFeeVnd: '20000000',
    otherFeesVnd: '3000000',
    onRoadTotalVnd: '891000000',
    options: [{ id: 'opt-1', name: 'Bảo hiểm thân xe cơ bản', category: 'INSURANCE', priceVnd: '15000000' }],
    optionsTotalVnd: '15000000',
  },
};

function makeService(estimate = ESTIMATE) {
  const create = jest.fn(async ({ data }: { data: Record<string, any> }) => ({
    id: 'quote-1',
    userId: data.userId,
    totalVnd: data.totalVnd,
    expiresAt: data.expiresAt,
  }));
  const findUnique = jest.fn();
  const prisma = { quote: { create, findUnique } };
  const pricing = { onRoad: jest.fn().mockResolvedValue(estimate) };
  const service = new QuotesService(prisma as unknown as PrismaService, pricing as unknown as PricingService);
  return { service, create, findUnique, onRoad: pricing.onRoad };
}

const input: CreateInput = {
  trimId: 'trim-1',
  colorId: 'color-1',
  optionIds: ['opt-1'],
  province: 'Ha Noi',
  promotionCode: 'TET2026',
};

describe('QuotesService.create', () => {
  it('derives and persists totalVnd from the server estimate, ignoring client-supplied money fields', async () => {
    const { service, create, onRoad } = makeService();
    const maliciousInput = {
      ...input,
      // A raw request body can carry fields outside the DTO type. The quote must
      // never persist or reprice from any of them; only the server estimate counts.
      totalVnd: '1',
      amountVnd: '1',
      breakdown: { onRoadTotalVnd: '1' },
      snapshot: { breakdown: { onRoadTotalVnd: '1' } },
    } as CreateInput & Record<string, unknown>;

    const result = await service.create('user-1', maliciousInput);

    expect(onRoad).toHaveBeenCalledWith({
      trimId: 'trim-1',
      colorId: 'color-1',
      optionIds: ['opt-1'],
      province: 'Ha Noi',
      promotionCode: 'TET2026',
    });
    expect(create).toHaveBeenCalledTimes(1);

    const persisted = create.mock.calls[0][0].data;
    expect(Object.keys(persisted).sort()).toEqual(['config', 'expiresAt', 'snapshot', 'totalVnd', 'userId']);
    expect(persisted.userId).toBe('user-1');
    expect(persisted.config).toEqual({
      trimId: 'trim-1',
      colorId: 'color-1',
      optionIds: ['opt-1'],
      province: 'Ha Noi',
      promotionCode: 'TET2026',
      batteryMode: 'PURCHASE',
      batteryRentalPlanId: null,
    });
    expect(persisted.snapshot).toEqual({
      configuration: ESTIMATE.configuration,
      promotions: ESTIMATE.promotions,
      fees: ESTIMATE.fees,
      breakdown: ESTIMATE.breakdown,
    });
    // Insurance is not flattened away: the exact catalog line and its decimal-string
    // amount survive inside the quote snapshot that orders later reference.
    expect(persisted.snapshot.breakdown.options).toEqual([
      { id: 'opt-1', name: 'Bảo hiểm thân xe cơ bản', category: 'INSURANCE', priceVnd: '15000000' },
    ]);
    expect(persisted.snapshot.breakdown.optionsTotalVnd).toBe('15000000');
    expect(typeof persisted.totalVnd).toBe('bigint');
    expect(persisted.totalVnd).toBe(891_000_000n);
    expect(persisted.totalVnd).not.toBe(1n);

    expect(typeof result.totalVnd).toBe('string');
    expect(result.totalVnd).toBe('891000000');
    expect(result.breakdown.onRoadTotalVnd).toBe('891000000');
  });

  it('normalizes absent optional input in the stored config and the pricing call', async () => {
    const { service, create, onRoad } = makeService();

    await service.create('user-1', { trimId: 'trim-1', province: 'Ha Noi' });

    expect(onRoad).toHaveBeenCalledWith({
      trimId: 'trim-1',
      colorId: undefined,
      optionIds: [],
      province: 'Ha Noi',
      promotionCode: undefined,
    });
    expect(create.mock.calls[0][0].data.config).toEqual({
      trimId: 'trim-1',
      colorId: null,
      optionIds: [],
      province: 'Ha Noi',
      promotionCode: null,
      batteryMode: 'PURCHASE',
      batteryRentalPlanId: null,
    });
  });

  it('passes the battery rental selection through pricing into the persisted config', async () => {
    const { service, create, onRoad } = makeService();

    await service.create('user-1', { ...input, batteryMode: 'RENTAL', batteryRentalPlanId: 'plan-1' });

    // The selection reaches the pricing engine verbatim: validity, the
    // deduction and the recurring fee are all re-derived from the plan row.
    expect(onRoad).toHaveBeenCalledWith({
      trimId: 'trim-1',
      colorId: 'color-1',
      optionIds: ['opt-1'],
      province: 'Ha Noi',
      promotionCode: 'TET2026',
      batteryMode: 'RENTAL',
      batteryRentalPlanId: 'plan-1',
    });
    // ...and it survives in the config Json, so the quote → order flow keeps
    // the rental choice without any schema change.
    expect(create.mock.calls[0][0].data.config).toEqual({
      trimId: 'trim-1',
      colorId: 'color-1',
      optionIds: ['opt-1'],
      province: 'Ha Noi',
      promotionCode: 'TET2026',
      batteryMode: 'RENTAL',
      batteryRentalPlanId: 'plan-1',
    });
  });

  it('persists the rental disclosure when the estimate carries one', async () => {
    const rentalEstimate = {
      ...ESTIMATE,
      breakdown: {
        ...ESTIMATE.breakdown,
        batteryRental: {
          planCode: 'THUEPIN-TIEU-CHUAN',
          planName: 'Thuê pin Tiêu chuẩn',
          monthlyFeeVnd: '1900000',
          deductedVnd: '120000000',
        },
      },
    };
    const { service, create } = makeService(rentalEstimate);

    await service.create('user-1', { ...input, batteryMode: 'RENTAL', batteryRentalPlanId: 'plan-1' });

    // The snapshot rides breakdown-as-returned, so the recurring-fee disclosure
    // is still visible when the order is placed long after the plan row changes.
    const snapshot = create.mock.calls[0][0].data.snapshot;
    expect(snapshot.breakdown.batteryRental).toEqual(rentalEstimate.breakdown.batteryRental);
    // ...while totalVnd still derives from the one-time on-road total only.
    expect(create.mock.calls[0][0].data.totalVnd).toBe(891_000_000n);
  });

  it('propagates the pricing 400 for an unknown trim and never writes a quote', async () => {
    const { service, create, onRoad } = makeService();
    onRoad.mockReset().mockRejectedValue(new BadRequestException('Unknown trimId'));

    let thrown: unknown;
    try {
      await service.create('user-1', { ...input, trimId: 'missing-trim' });
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(BadRequestException);
    expect((thrown as BadRequestException).getStatus()).toBe(400);
    expect((thrown as BadRequestException).message).toBe('Unknown trimId');
    expect(create).not.toHaveBeenCalled();
  });

  it('sets expiresAt exactly seven days after creation', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-03-04T05:06:07.890Z'));
    try {
      const { service, create } = makeService();

      const result = await service.create('user-1', input);

      const expected = new Date(Date.parse('2026-03-11T05:06:07.890Z'));
      expect(create.mock.calls[0][0].data.expiresAt).toEqual(expected);
      expect((create.mock.calls[0][0].data.expiresAt as Date).getTime() - Date.parse('2026-03-04T05:06:07.890Z')).toBe(7 * 24 * 60 * 60 * 1000);
      expect(result.expiresAt).toEqual(expected);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('QuotesService.findOwned', () => {
  it('returns the quote to its owner', async () => {
    const { service, findUnique } = makeService();
    const quote = { id: 'quote-1', userId: 'user-1', totalVnd: 891_000_000n };
    findUnique.mockResolvedValue(quote);

    await expect(service.findOwned('quote-1', 'user-1')).resolves.toBe(quote);
    expect(findUnique).toHaveBeenCalledWith({ where: { id: 'quote-1' } });
  });

  it.each([
    ['a missing quote', null],
    ['another user\'s quote', { id: 'quote-1', userId: 'user-2', totalVnd: 891_000_000n }],
  ])('fails closed with 404 for %s', async (_case, stored) => {
    const { service, findUnique } = makeService();
    findUnique.mockResolvedValue(stored);

    let thrown: unknown;
    try {
      await service.findOwned('quote-1', 'user-1');
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(NotFoundException);
    expect((thrown as NotFoundException).getStatus()).toBe(404);
    expect((thrown as NotFoundException).message).toBe('Quote not found');
  });
});
