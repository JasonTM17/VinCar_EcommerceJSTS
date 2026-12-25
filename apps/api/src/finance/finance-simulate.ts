import { BadRequestException } from '@nestjs/common';
import {
  calculateFinance,
  calculateFinanceWithPrepayment,
  ESTIMATION_DISCLAIMER_VI,
  type FinanceMethod,
  type FinanceResult,
} from '@autonova/pricing';

export type FinanceSimulationInput = {
  principalVnd: string;
  annualRateBps: number;
  termMonths: number;
  method: FinanceMethod;
  extraMonthlyVnd?: string;
  lumpSumVnd?: string;
  lumpSumMonth?: number;
  earlyRepaymentFeeBps?: number;
};

const MAX_PREPAYMENT_VND = 100_000_000_000n;

function summarize(result: FinanceResult) {
  return {
    monthlyPaymentVnd: result.schedule[0]?.payment.toString() ?? '0',
    finalPaymentVnd: result.schedule[result.schedule.length - 1]?.payment.toString() ?? '0',
    totalInterestVnd: result.totalInterest.toString(),
    totalPaymentVnd: result.totalPayment.toString(),
  };
}

/**
 * Installment figures come from the shared pricing schedule (never a second
 * float formula), enriched with optional prepayment/early-payoff simulation and
 * a same-input comparison of the two repayment methods.
 */
export function simulateFinance(dto: FinanceSimulationInput) {
  const principal = parseMoney(dto.principalVnd, 'principalVnd');
  if (principal <= 0n) throw new BadRequestException('principalVnd must be positive');
  const extraMonthlyVnd = parseOptionalMoney(dto.extraMonthlyVnd, 'extraMonthlyVnd');
  const lumpSumVnd = parseOptionalMoney(dto.lumpSumVnd, 'lumpSumVnd');
  if (extraMonthlyVnd > MAX_PREPAYMENT_VND) {
    throw new BadRequestException(`extraMonthlyVnd must be at most ${MAX_PREPAYMENT_VND.toString()}`);
  }
  if (lumpSumVnd > MAX_PREPAYMENT_VND) {
    throw new BadRequestException(`lumpSumVnd must be at most ${MAX_PREPAYMENT_VND.toString()}`);
  }
  if (lumpSumVnd > 0n) {
    if (dto.lumpSumMonth === undefined) {
      throw new BadRequestException('lumpSumMonth is required when lumpSumVnd is positive');
    }
    if (!Number.isInteger(dto.lumpSumMonth) || dto.lumpSumMonth < 1 || dto.lumpSumMonth > dto.termMonths) {
      throw new BadRequestException('lumpSumMonth must be within the loan term');
    }
  } else if (dto.lumpSumMonth !== undefined) {
    if (!Number.isInteger(dto.lumpSumMonth) || dto.lumpSumMonth < 1 || dto.lumpSumMonth > dto.termMonths) {
      throw new BadRequestException('lumpSumMonth must be within the loan term');
    }
  }
  const earlyRepaymentFeeBps = dto.earlyRepaymentFeeBps ?? 0;
  if (!Number.isInteger(earlyRepaymentFeeBps) || earlyRepaymentFeeBps < 0 || earlyRepaymentFeeBps > 10_000) {
    throw new BadRequestException('earlyRepaymentFeeBps must be an integer between 0 and 10000');
  }

  const result = calculateFinanceWithPrepayment({
    principal,
    annualRateBps: dto.annualRateBps,
    termMonths: dto.termMonths,
    method: dto.method,
    prepayment: {
      extraMonthlyVnd,
      lumpSumVnd,
      ...(dto.lumpSumMonth !== undefined ? { lumpSumMonth: dto.lumpSumMonth } : {}),
      earlyRepaymentFeeBps,
    },
  });

  const equalPayment = calculateFinance({
    principal,
    annualRateBps: dto.annualRateBps,
    termMonths: dto.termMonths,
    method: 'EQUAL_PAYMENT',
  });
  const equalPrincipal = calculateFinance({
    principal,
    annualRateBps: dto.annualRateBps,
    termMonths: dto.termMonths,
    method: 'EQUAL_PRINCIPAL',
  });

  return {
    principalVnd: principal.toString(),
    annualRateBps: dto.annualRateBps,
    termMonths: dto.termMonths,
    method: dto.method,
    monthlyPaymentVnd: result.schedule[0]?.payment.toString() ?? '0',
    scheduledMonthlyPaymentVnd: result.prepayment.scheduledFirstPaymentVnd.toString(),
    totalInterestVnd: result.totalInterest.toString(),
    totalPaymentVnd: result.totalPayment.toString(),
    schedule: result.schedule.map((row) => ({
      month: row.month,
      paymentVnd: row.payment.toString(),
      interestVnd: row.interest.toString(),
      principalVnd: row.principal.toString(),
      feeVnd: (row.fee ?? 0n).toString(),
      balanceAfterVnd: row.balanceAfter.toString(),
    })),
    prepayment: {
      scheduledMonths: result.prepayment.scheduledMonths,
      actualMonths: result.prepayment.actualMonths,
      monthsSaved: result.prepayment.monthsSaved,
      scheduledFirstPaymentVnd: result.prepayment.scheduledFirstPaymentVnd.toString(),
      extraMonthlyVnd: result.prepayment.extraMonthlyVnd.toString(),
      lumpSumVnd: result.prepayment.lumpSumVnd.toString(),
      lumpSumMonth: result.prepayment.lumpSumMonth,
      earlyRepaymentFeeBps: result.prepayment.earlyRepaymentFeeBps,
      earlyRepaymentFeeVnd: result.prepayment.earlyRepaymentFeeVnd.toString(),
      interestSavedVnd: result.prepayment.interestSavedVnd.toString(),
      totalPaymentSavedVnd: result.prepayment.totalPaymentSavedVnd.toString(),
    },
    comparison: {
      EQUAL_PAYMENT: summarize(equalPayment),
      EQUAL_PRINCIPAL: summarize(equalPrincipal),
    },
    disclaimer: ESTIMATION_DISCLAIMER_VI,
  };
}

function parseMoney(value: string, field: string): bigint {
  if (!/^\d+$/.test(value)) throw new BadRequestException(`${field} must be a non-negative integer string`);
  return BigInt(value);
}

function parseOptionalMoney(value: string | undefined, field: string): bigint {
  if (value === undefined) return 0n;
  return parseMoney(value, field);
}
