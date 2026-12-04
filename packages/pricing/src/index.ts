export type MoneyVnd = bigint;

/**
 * Single source of truth for the Vietnamese estimation disclaimer shown by the
 * finance simulator and the on-road quote: figures are reference-only, never a
 * credit commitment. Lives in the package so the API services and the node
 * test runner share one import-clean copy.
 */
export const ESTIMATION_DISCLAIMER_VI = "Kết quả ước tính chỉ mang tính tham khảo, không cấu thành cam kết tín dụng.";

export interface QuoteInput {
  basePrice: MoneyVnd;
  colorSurcharge: MoneyVnd;
  optionsTotal: MoneyVnd;
  discount: MoneyVnd;
  registrationFee: MoneyVnd;
  plateFee: MoneyVnd;
  otherFees: MoneyVnd;
}

export interface QuoteBreakdown {
  vehicleBeforeDiscount: MoneyVnd;
  discount: MoneyVnd;
  vehicleAfterDiscount: MoneyVnd;
  registrationFee: MoneyVnd;
  plateFee: MoneyVnd;
  otherFees: MoneyVnd;
  onRoadTotal: MoneyVnd;
}

export function calculateQuote(input: QuoteInput): QuoteBreakdown {
  const vehicleBeforeDiscount = input.basePrice + input.colorSurcharge + input.optionsTotal;
  const discount = input.discount < 0n ? 0n : input.discount > vehicleBeforeDiscount ? vehicleBeforeDiscount : input.discount;
  const vehicleAfterDiscount = vehicleBeforeDiscount - discount;
  const onRoadTotal = vehicleAfterDiscount + input.registrationFee + input.plateFee + input.otherFees;
  return { vehicleBeforeDiscount, discount, vehicleAfterDiscount, registrationFee: input.registrationFee, plateFee: input.plateFee, otherFees: input.otherFees, onRoadTotal };
}

export type FinanceMethod = "EQUAL_PAYMENT" | "EQUAL_PRINCIPAL";

export interface FinanceInput {
  principal: MoneyVnd;
  annualRateBps: number;
  termMonths: number;
  method: FinanceMethod;
}

export interface ScheduleRow {
  month: number;
  payment: MoneyVnd;
  interest: MoneyVnd;
  principal: MoneyVnd;
  balanceAfter: MoneyVnd;
}

export interface FinanceResult {
  monthlyPayment: MoneyVnd;
  totalInterest: MoneyVnd;
  totalPayment: MoneyVnd;
  schedule: ScheduleRow[];
}

/** Exact round-half-up of num / den for non-negative integers, matching Math.round semantics. */
function roundHalfUpDiv(num: bigint, den: bigint): bigint {
  const quot = num / den;
  const rem = num % den;
  return 2n * rem >= den ? quot + 1n : quot;
}

/** Monthly interest on an outstanding balance: balance * bps / (10_000 * 12), rounded once, half up. */
function monthlyInterest(balance: bigint, bps: bigint): bigint {
  return roundHalfUpDiv(balance * bps, 120_000n);
}

export function calculateFinance(input: FinanceInput): FinanceResult {
  if (!Number.isInteger(input.termMonths) || input.termMonths <= 0) throw new Error("termMonths must be positive");
  if (input.principal <= 0n) throw new Error("principal must be positive");
  if (!Number.isInteger(input.annualRateBps) || input.annualRateBps < 0) throw new Error("rate must be a non-negative integer of basis points");
  // Money math is exact integer VND throughout: no float ever enters the schedule.
  // Every row's principal part is precisely the decrement of the running balance and
  // the final period repays whatever balance remains, so sum(principalParts) === principal
  // holds by construction, at any magnitude.
  const bps = BigInt(input.annualRateBps);
  const n = input.termMonths;
  const nBig = BigInt(n);
  const P = input.principal;
  const schedule: ScheduleRow[] = [];
  let balance = P;
  let totalInterest = 0n;
  if (bps === 0n) {
    const base = P / nBig;
    for (let i = 1; i <= n; i++) {
      const principal = i === n ? balance : base;
      balance -= principal;
      schedule.push({ month: i, payment: principal, interest: 0n, principal, balanceAfter: balance });
    }
  } else if (input.method === "EQUAL_PAYMENT") {
    // Exact annuity payment as a rational, rounded once (half up) to integer VND:
    //   payment = P * r / (1 - (1 + r)^-n)  with r = bps / 120_000
    //           = P * bps * q^n / (d * (q^n - d^n))  with q = d + bps, d = 120_000.
    const d = 120_000n;
    const q = d + bps;
    const qPow = q ** nBig;
    const dPow = d ** nBig;
    const monthly = roundHalfUpDiv(P * bps * qPow, d * (qPow - dPow));
    for (let i = 1; i <= n; i++) {
      const interest = monthlyInterest(balance, bps);
      let principal: bigint;
      if (i === n) {
        principal = balance;
      } else {
        principal = monthly - interest;
        if (principal > balance) principal = balance;
      }
      balance -= principal;
      totalInterest += interest;
      schedule.push({ month: i, payment: interest + principal, interest, principal, balanceAfter: balance });
    }
  } else {
    const principalBase = P / nBig;
    for (let i = 1; i <= n; i++) {
      const interest = monthlyInterest(balance, bps);
      let principal = i === n ? balance : principalBase;
      if (principal > balance) principal = balance;
      balance -= principal;
      totalInterest += interest;
      schedule.push({ month: i, payment: interest + principal, interest, principal, balanceAfter: balance });
    }
  }
  const totalPayment = input.principal + totalInterest;
  return { monthlyPayment: schedule[0]?.payment ?? 0n, totalInterest, totalPayment, schedule };
}
