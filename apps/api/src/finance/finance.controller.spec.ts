import { BadRequestException, ValidationPipe } from '@nestjs/common';

// The workspace package ships ESM; existing specs never load it under jest CJS.
jest.mock('@autonova/pricing', () => ({
  calculateQuote: jest.fn(),
  calculateFinance: jest.fn(),
  calculateFinanceWithPrepayment: jest.fn(),
  ESTIMATION_DISCLAIMER_VI: 'Kết quả ước tính chỉ mang tính tham khảo, không cấu thành cam kết tín dụng.',
}));

import { FinanceService } from './finance.service';
import { FinanceController, SimulateFinanceDto } from './finance.controller';

describe('SimulateFinanceDto validation pipe', () => {
  // Same options as the global pipe in main.ts, so a rejection here is the real 400.
  const pipe = new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true });
  const transform = (body: unknown) => pipe.transform(body, { type: 'body', metatype: SimulateFinanceDto });

  const validBody = {
    principalVnd: '479000000',
    annualRateBps: 750,
    termMonths: 36,
    method: 'EQUAL_PAYMENT',
  };

  const expect400 = async (body: unknown) => {
    try {
      await transform(body);
      throw new Error('expected a BadRequestException');
    } catch (err) {
      expect(err).toBeInstanceOf(BadRequestException);
      expect((err as BadRequestException).getStatus()).toBe(400);
    }
  };

  it('accepts a valid body under the real global pipe', async () => {
    const result = (await transform({ ...validBody })) as SimulateFinanceDto;
    expect(result).toBeInstanceOf(SimulateFinanceDto);
    expect(result.principalVnd).toBe('479000000');
  });

  it('accepts the floor and ceiling amounts exactly', async () => {
    await expect(transform({ ...validBody, principalVnd: '10000000' })).resolves.toMatchObject({ principalVnd: '10000000' });
    await expect(transform({ ...validBody, principalVnd: '100000000000' })).resolves.toMatchObject({ principalVnd: '100000000000' });
  });

  it('rejects an oversized principal with 400', async () => {
    await expect400({ ...validBody, principalVnd: '100000000001' });
    await expect400({ ...validBody, principalVnd: '1000000000000' });
  });

  it('rejects a principal below the floor with 400', async () => {
    await expect400({ ...validBody, principalVnd: '9999999' });
    await expect400({ ...validBody, principalVnd: '0' });
  });

  it('rejects a fractional principal with 400', async () => {
    await expect400({ ...validBody, principalVnd: '479000000.5' });
    await expect400({ ...validBody, principalVnd: 479000000.5 });
  });

  it('rejects non-integer and negative principal strings with 400', async () => {
    await expect400({ ...validBody, principalVnd: 'not-a-number' });
    await expect400({ ...validBody, principalVnd: '-479000000' });
    await expect400({ ...validBody, principalVnd: '' });
  });

  it('rejects a fractional rate or term with 400', async () => {
    await expect400({ ...validBody, annualRateBps: 750.5 });
    await expect400({ ...validBody, termMonths: 36.5 });
  });

  it('accepts optional prepayment fields and rejects malformed money/fee/month values', async () => {
    await expect(
      transform({
        ...validBody,
        extraMonthlyVnd: '2000000',
        lumpSumVnd: '50000000',
        lumpSumMonth: 12,
        earlyRepaymentFeeBps: 150,
      }),
    ).resolves.toMatchObject({ extraMonthlyVnd: '2000000', lumpSumMonth: 12, earlyRepaymentFeeBps: 150 });
    await expect400({ ...validBody, extraMonthlyVnd: '-1' });
    await expect400({ ...validBody, extraMonthlyVnd: '1.5' });
    await expect400({ ...validBody, lumpSumVnd: 'abc' });
    await expect400({ ...validBody, lumpSumMonth: 0 });
    await expect400({ ...validBody, lumpSumMonth: 121 });
    await expect400({ ...validBody, earlyRepaymentFeeBps: -1 });
    await expect400({ ...validBody, earlyRepaymentFeeBps: 10001 });
  });
});

describe('FinanceController', () => {
  const finance = { simulate: jest.fn() } as unknown as FinanceService;
  const controller = new FinanceController(finance);

  it('forwards the simulation to the service', () => {
    const dto = Object.assign(new SimulateFinanceDto(), {
      principalVnd: '479000000',
      annualRateBps: 750,
      termMonths: 36,
      method: 'EQUAL_PAYMENT' as const,
    });
    controller.simulate(dto);
    expect(finance.simulate).toHaveBeenCalledWith(dto);
  });
});
