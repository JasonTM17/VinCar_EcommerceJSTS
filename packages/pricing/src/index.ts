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
  /** Early-repayment fee charged in this month (0/absent when none). */
  fee?: MoneyVnd;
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

function assertFiniteFinanceInput(input: FinanceInput) {
  if (!Number.isInteger(input.termMonths) || input.termMonths <= 0) throw new Error("termMonths must be positive");
  if (input.principal <= 0n) throw new Error("principal must be positive");
  if (!Number.isInteger(input.annualRateBps) || input.annualRateBps < 0) throw new Error("rate must be a non-negative integer of basis points");
}

/**
 * Exact rational annuity payment, rounded once (half up) to integer VND:
 *   payment = P * r / (1 - (1 + r)^-n)  with r = bps / 120_000
 *           = P * bps * q^n / (d * (q^n - d^n))  with q = d + bps, d = 120_000.
 */
function annuityPayment(principal: MoneyVnd, bps: bigint, termMonths: number): MoneyVnd {
  if (bps === 0n) return principal / BigInt(termMonths);
  const d = 120_000n;
  const q = d + bps;
  const nBig = BigInt(termMonths);
  const qPow = q ** nBig;
  const dPow = d ** nBig;
  return roundHalfUpDiv(principal * bps * qPow, d * (qPow - dPow));
}

export function calculateFinance(input: FinanceInput): FinanceResult {
  assertFiniteFinanceInput(input);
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
    const monthly = annuityPayment(P, bps, n);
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

export interface PrepaymentOptions {
  /** Extra principal paid in addition to the scheduled principal every month. */
  extraMonthlyVnd?: MoneyVnd;
  /** One-time extra principal paid at `lumpSumMonth` (before the term ends). */
  lumpSumVnd?: MoneyVnd;
  /** 1-based month of the lump-sum payment; required when lumpSumVnd > 0. */
  lumpSumMonth?: number;
  /** Early-repayment fee charged on the actual lump-sum principal, in basis points. */
  earlyRepaymentFeeBps?: number;
}

export interface PrepaymentSummary {
  scheduledMonths: number;
  actualMonths: number;
  monthsSaved: number;
  scheduledFirstPaymentVnd: MoneyVnd;
  extraMonthlyVnd: MoneyVnd;
  lumpSumVnd: MoneyVnd;
  lumpSumMonth: number | null;
  earlyRepaymentFeeBps: number;
  earlyRepaymentFeeVnd: MoneyVnd;
  interestSavedVnd: MoneyVnd;
  /** Baseline total payment minus actual total payment (includes early-repayment fee). */
  totalPaymentSavedVnd: MoneyVnd;
}

export interface FinanceResultWithPrepayment extends FinanceResult {
  prepayment: PrepaymentSummary;
}

function nonNegativeMoney(value: MoneyVnd | undefined, field: string): MoneyVnd {
  if (value === undefined) return 0n;
  if (typeof value !== "bigint" || value < 0n) throw new Error(`${field} must be a non-negative bigint VND amount`);
  return value;
}

/**
 * Amortization schedule with optional extra monthly principal, a one-time
 * lump-sum principal payment and an early-repayment fee charged on the actual
 * lump-sum paid. Interest is always recomputed on the reduced outstanding
 * balance; the schedule ends early once the balance reaches zero. The
 * no-prepayment path returns the exact base schedule unchanged.
 */
export function calculateFinanceWithPrepayment(
  input: FinanceInput & { prepayment?: PrepaymentOptions },
): FinanceResultWithPrepayment {
  assertFiniteFinanceInput(input);
  const base = calculateFinance(input);
  const extraMonthlyVnd = nonNegativeMoney(input.prepayment?.extraMonthlyVnd, "extraMonthlyVnd");
  const lumpSumVnd = nonNegativeMoney(input.prepayment?.lumpSumVnd, "lumpSumVnd");
  const earlyRepaymentFeeBps = input.prepayment?.earlyRepaymentFeeBps ?? 0;
  if (!Number.isInteger(earlyRepaymentFeeBps) || earlyRepaymentFeeBps < 0 || earlyRepaymentFeeBps > 10_000) {
    throw new Error("earlyRepaymentFeeBps must be an integer between 0 and 10000");
  }
  const providedMonth = input.prepayment?.lumpSumMonth;
  if (providedMonth !== undefined && (!Number.isInteger(providedMonth) || providedMonth < 1 || providedMonth > input.termMonths)) {
    throw new Error("lumpSumMonth must be within the loan term");
  }
  if (lumpSumVnd > 0n && providedMonth === undefined) {
    throw new Error("lumpSumMonth is required when lumpSumVnd is positive");
  }
  const lumpSumMonth = providedMonth ?? null;
  const summaryBase = {
    scheduledMonths: input.termMonths,
    scheduledFirstPaymentVnd: base.monthlyPayment,
    extraMonthlyVnd,
    lumpSumVnd,
    lumpSumMonth,
    earlyRepaymentFeeBps,
  };
  if (extraMonthlyVnd === 0n && lumpSumVnd === 0n) {
    return {
      ...base,
      prepayment: {
        ...summaryBase,
        actualMonths: base.schedule.length,
        monthsSaved: input.termMonths - base.schedule.length,
        earlyRepaymentFeeVnd: 0n,
        interestSavedVnd: 0n,
        totalPaymentSavedVnd: 0n,
      },
    };
  }

  const bps = BigInt(input.annualRateBps);
  const n = input.termMonths;
  const P = input.principal;
  const principalBase = P / BigInt(n);
  const annuity = input.method === "EQUAL_PAYMENT" ? annuityPayment(P, bps, n) : 0n;
  const schedule: ScheduleRow[] = [];
  let balance = P;
  let totalInterest = 0n;
  let totalFee = 0n;

  for (let i = 1; i <= n && balance > 0n; i += 1) {
    const interest = monthlyInterest(balance, bps);
    let scheduledPrincipal: bigint;
    if (i === n) {
      scheduledPrincipal = balance;
    } else if (input.method === "EQUAL_PAYMENT") {
      scheduledPrincipal = annuity - interest;
      if (scheduledPrincipal < 0n) scheduledPrincipal = 0n;
    } else {
      scheduledPrincipal = principalBase;
    }
    if (scheduledPrincipal > balance) scheduledPrincipal = balance;
    let remaining = balance - scheduledPrincipal;

    const extraPrincipal = extraMonthlyVnd < remaining ? extraMonthlyVnd : remaining;
    remaining -= extraPrincipal;

    let lumpPrincipal = 0n;
    if (lumpSumMonth === i && lumpSumVnd > 0n && remaining > 0n) {
      lumpPrincipal = lumpSumVnd < remaining ? lumpSumVnd : remaining;
      remaining -= lumpPrincipal;
    }
    const fee =
      lumpPrincipal > 0n && earlyRepaymentFeeBps > 0
        ? roundHalfUpDiv(lumpPrincipal * BigInt(earlyRepaymentFeeBps), 10_000n)
        : 0n;
    const principalPaid = scheduledPrincipal + extraPrincipal + lumpPrincipal;
    balance = remaining;
    totalInterest += interest;
    totalFee += fee;
    schedule.push({
      month: i,
      payment: principalPaid + interest + fee,
      interest,
      principal: principalPaid,
      balanceAfter: balance,
      ...(fee > 0n ? { fee } : {}),
    });
  }
  if (balance !== 0n) throw new Error("prepayment schedule did not settle to zero");
  const totalPayment = P + totalInterest + totalFee;
  return {
    monthlyPayment: schedule[0]?.payment ?? 0n,
    totalInterest,
    totalPayment,
    schedule,
    prepayment: {
      ...summaryBase,
      actualMonths: schedule.length,
      monthsSaved: n - schedule.length,
      earlyRepaymentFeeVnd: totalFee,
      interestSavedVnd: base.totalInterest - totalInterest,
      totalPaymentSavedVnd: base.totalPayment - totalPayment,
    },
  };
}
