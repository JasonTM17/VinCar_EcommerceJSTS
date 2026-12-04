import { BadRequestException } from '@nestjs/common';
import { calculateFinance, type FinanceMethod } from '@autonova/pricing';
import { ESTIMATION_DISCLAIMER_VI } from '../pricing/pricing.service';

export type FinanceSimulationInput = {
  principalVnd: string;
  annualRateBps: number;
  termMonths: number;
  method: FinanceMethod;
};

/** Installment figures come from the shared pricing schedule, never a second float formula. */
export function simulateFinance(dto: FinanceSimulationInput) {
  const principal = parseMoney(dto.principalVnd, 'principalVnd');
  if (principal <= 0n) throw new BadRequestException('principalVnd must be positive');
  const result = calculateFinance({
    principal,
    annualRateBps: dto.annualRateBps,
    termMonths: dto.termMonths,
    method: dto.method,
  });
  return {
    principalVnd: principal.toString(),
    annualRateBps: dto.annualRateBps,
    termMonths: dto.termMonths,
    method: dto.method,
    monthlyPaymentVnd: result.schedule[0]?.payment.toString() ?? '0',
    totalInterestVnd: result.totalInterest.toString(),
    totalPaymentVnd: result.totalPayment.toString(),
    schedule: result.schedule.map((row) => ({
      month: row.month,
      paymentVnd: row.payment.toString(),
      interestVnd: row.interest.toString(),
      principalVnd: row.principal.toString(),
      balanceAfterVnd: row.balanceAfter.toString(),
    })),
    disclaimer: ESTIMATION_DISCLAIMER_VI,
  };
}

function parseMoney(value: string, field: string): bigint {
  if (!/^\d+$/.test(value)) throw new BadRequestException(`${field} must be a non-negative integer string`);
  return BigInt(value);
}
