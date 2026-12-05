import 'reflect-metadata';

// The workspace package ships ESM; importing the controller reaches PricingService under jest CJS.
jest.mock('@autonova/pricing', () => ({
  calculateQuote: jest.fn(),
  calculateFinance: jest.fn(),
  ESTIMATION_DISCLAIMER_VI: 'Kết quả ước tính chỉ mang tính tham khảo, không cấu thành cam kết tín dụng.',
}));

import { Test } from '@nestjs/testing';
import { GUARDS_METADATA } from '@nestjs/common/constants';

import { validate } from 'class-validator';

import { AuthGuard } from '../auth/auth.guard';

import { QuotesController } from './quotes.controller';
import { QuotesService } from './quotes.service';

type DtoConstructor = new () => object;

/** QuoteDto is local to the controller file; recover the exact runtime metatype Nest uses. */
function quoteDtoConstructor(): DtoConstructor {
  const paramtypes = Reflect.getMetadata('design:paramtypes', QuotesController.prototype, 'create') as unknown[];
  const candidate = paramtypes?.[1];
  if (typeof candidate !== 'function' || candidate.name !== 'QuoteDto') {
    throw new Error('QuotesController.create no longer receives QuoteDto as its body metatype');
  }
  return candidate as DtoConstructor;
}

function dtoWith(payload: Record<string, unknown>) {
  const QuoteDtoType = quoteDtoConstructor();
  return Object.assign(new QuoteDtoType(), payload);
}

describe('QuotesController', () => {
  const quotes = { create: jest.fn() };
  let controller: QuotesController;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [QuotesController],
      providers: [{ provide: QuotesService, useValue: quotes }],
    })
      // Handlers are invoked directly so the guard never runs, but Nest still
      // instantiates it at compile time and JwtService is not in this module.
      .overrideGuard(AuthGuard)
      .useValue({ canActivate: () => true })
      .compile();
    controller = module.get(QuotesController);
  });

  beforeEach(() => jest.clearAllMocks());

  it('protects POST /quotes with AuthGuard', () => {
    const guards = (Reflect.getMetadata(GUARDS_METADATA, QuotesController.prototype.create) ?? []) as unknown[];
    expect(guards).toContain(AuthGuard);
  });

  it('forwards the authenticated user subject and body without applying a role gate', () => {
    const created = { id: 'quote-1', totalVnd: '891000000' };
    quotes.create.mockReturnValue(created);
    const user = { sub: 'user-1', email: 'customer@example.test', role: 'CUSTOMER' };
    const dto = { trimId: 'trim-1', province: 'Ha Noi' };

    expect(controller.create(user, dto)).toBe(created);
    expect(quotes.create).toHaveBeenCalledWith('user-1', dto);
  });
});

describe('QuoteDto validation', () => {
  const validationOptions = { whitelist: true, forbidNonWhitelisted: true };

  it('requires trimId and province to be strings', async () => {
    const missingTrim = await validate(dtoWith({ province: 'Ha Noi' }), validationOptions);
    expect(missingTrim.map((error) => error.property)).toContain('trimId');

    const missingProvince = await validate(dtoWith({ trimId: 'trim-1' }), validationOptions);
    expect(missingProvince.map((error) => error.property)).toContain('province');

    const numericTrim = await validate(dtoWith({ trimId: 42, province: 'Ha Noi' }), validationOptions);
    expect(numericTrim.map((error) => error.property)).toContain('trimId');

    const numericProvince = await validate(dtoWith({ trimId: 'trim-1', province: 42 }), validationOptions);
    expect(numericProvince.map((error) => error.property)).toContain('province');
  });

  it('accepts a valid create-quote payload', async () => {
    const errors = await validate(
      dtoWith({
        trimId: 'trim-1',
        colorId: 'color-1',
        optionIds: ['opt-1'],
        province: 'Ha Noi',
        promotionCode: 'TET2026',
      }),
      validationOptions,
    );

    expect(errors).toEqual([]);
  });

  it('rejects non-string and oversize optionIds entries', async () => {
    const numeric = await validate(dtoWith({ trimId: 'trim-1', province: 'Ha Noi', optionIds: ['opt-1', 42] }), validationOptions);
    expect(numeric.map((error) => error.property)).toContain('optionIds');

    const tooLong = await validate(
      dtoWith({ trimId: 'trim-1', province: 'Ha Noi', optionIds: ['x'.repeat(65)] }),
      validationOptions,
    );
    expect(tooLong.map((error) => error.property)).toContain('optionIds');
  });

  it('rejects oversize scalar strings and an unbounded option list', async () => {
    for (const [field, length] of [
      ['trimId', 65],
      ['colorId', 65],
      ['province', 65],
      ['promotionCode', 33],
    ] as const) {
      const errors = await validate(
        dtoWith({ trimId: 'trim-1', province: 'Ha Noi', [field]: 'x'.repeat(length) }),
        validationOptions,
      );
      expect(errors.map((error) => error.property)).toContain(field);
    }

    const tooManyOptions = await validate(
      dtoWith({ trimId: 'trim-1', province: 'Ha Noi', optionIds: Array.from({ length: 51 }, (_, index) => `opt-${index}`) }),
      validationOptions,
    );
    expect(tooManyOptions.map((error) => error.property)).toContain('optionIds');
  });

  it('rejects client-supplied money and snapshot fields as non-whitelisted input', async () => {
    const errors = await validate(
      dtoWith({
        trimId: 'trim-1',
        province: 'Ha Noi',
        totalVnd: '1',
        amountVnd: '1',
        breakdown: { onRoadTotalVnd: '1' },
        snapshot: { breakdown: { onRoadTotalVnd: '1' } },
      }),
      validationOptions,
    );

    expect(errors.map((error) => error.property)).toEqual(expect.arrayContaining(['totalVnd', 'amountVnd', 'breakdown', 'snapshot']));
  });

  it('bounds the battery rental fields at the trust boundary', async () => {
    const badMode = await validate(
      dtoWith({ trimId: 'trim-1', province: 'Ha Noi', batteryMode: 'LEASE' }),
      validationOptions,
    );
    expect(badMode.map((error) => error.property)).toContain('batteryMode');

    const longPlan = await validate(
      dtoWith({ trimId: 'trim-1', province: 'Ha Noi', batteryRentalPlanId: 'x'.repeat(65) }),
      validationOptions,
    );
    expect(longPlan.map((error) => error.property)).toContain('batteryRentalPlanId');

    const rental = await validate(
      dtoWith({ trimId: 'trim-1', province: 'Ha Noi', batteryMode: 'RENTAL', batteryRentalPlanId: 'plan-1' }),
      validationOptions,
    );
    expect(rental).toEqual([]);
  });
});
