/**
 * Exact-money amortizing-loan calculations for the storefront financing estimator.
 *
 * Money enters as integer VND (bigint, integer string, or safe integer) and every
 * money result is a bigint whole-đồng amount. The money path never uses a float:
 * the annual percentage rate is parsed as a decimal with at most two fractional
 * digits, converted exactly to integer basis points, and all division is integer
 * division with explicit round-half-up semantics.
 *
 * Rounding contract:
 * - the contractual annuity payment is evaluated as an exact rational and rounded
 *   once, half up, to whole đồng;
 * - each month's interest on the current integer balance is rounded half up to
 *   whole đồng;
 * - the final month repays the remaining balance exactly, so the final payment can
 *   differ from the regular payment by a few đồng.
 */

export const FINANCING_MIN_PRINCIPAL_VND = 10_000_000n;
export const FINANCING_MAX_PRINCIPAL_VND = 100_000_000_000n;
export const FINANCING_MIN_TERM_MONTHS = 6;
export const FINANCING_MAX_TERM_MONTHS = 84;
export const FINANCING_MIN_RATE_PERCENT = 0;
export const FINANCING_MAX_RATE_PERCENT = 30;
export const FINANCING_DEFAULT_RATE_PERCENT = "9,0";
export const FINANCING_DEFAULT_DOWN_PAYMENT_PERCENT = 20;
export const FINANCING_TERM_OPTIONS_MONTHS = [12, 24, 36, 48, 60, 72, 84] as const;

/** bps denominator for one month: 10_000 bps per 100% divided by 12 months. */
const MONTHLY_BPS_DENOMINATOR = 120_000n;

export type VndInput = string | number | bigint;

export type FinancingField =
  | "principalVnd"
  | "annualRatePercent"
  | "termMonths"
  | "downPaymentPercent"
  | "priceVnd"
  | "monthlyNetIncomeVnd"
  | "otherMonthlyDebtVnd"
  | "monthlyPaymentVnd"
  | "maxMonthlyPaymentVnd";

export class FinancingInputError extends Error {
  readonly field: FinancingField;

  constructor(field: FinancingField, message: string) {
    super(message);
    this.name = "FinancingInputError";
    this.field = field;
  }
}

export interface AmortizingLoanInput {
  principalVnd: VndInput;
  /** Nominal annual rate in percent, for example 9 or "8.75" for 9%/8.75% per year. */
  annualRatePercent: string | number;
  termMonths: number;
}

export interface AmortizationMonth {
  month: number;
  paymentVnd: bigint;
  interestVnd: bigint;
  principalVnd: bigint;
  balanceAfterVnd: bigint;
}

export interface AmortizingLoanResult {
  principalVnd: bigint;
  annualRateBps: number;
  termMonths: number;
  /** Regular annuity payment. The final row adjusts to the exact remaining balance. */
  monthlyPaymentVnd: bigint;
  totalInterestVnd: bigint;
  totalPayableVnd: bigint;
  firstMonth: AmortizationMonth;
  finalMonth: AmortizationMonth;
  schedule: AmortizationMonth[];
}

/** Exact round-half-up of a non-negative integer numerator divided by a positive integer denominator. */
export function roundHalfUpDiv(numerator: bigint, denominator: bigint): bigint {
  if (numerator < 0n) throw new Error("numerator must be non-negative");
  if (denominator <= 0n) throw new Error("denominator must be positive");
  const quotient = numerator / denominator;
  const remainder = numerator % denominator;
  return 2n * remainder >= denominator ? quotient + 1n : quotient;
}

function parsePositiveVnd(value: VndInput, field: FinancingField): bigint {
  let parsed: bigint;
  if (typeof value === "bigint") {
    parsed = value;
  } else if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) {
      throw new FinancingInputError(field, `${field} must be a safe integer VND amount`);
    }
    parsed = BigInt(value);
  } else if (typeof value === "string") {
    const trimmed = value.trim();
    if (!/^\d+$/.test(trimmed)) {
      throw new FinancingInputError(field, `${field} must be an integer VND amount`);
    }
    parsed = BigInt(trimmed);
  } else {
    throw new FinancingInputError(field, `${field} must be an integer VND amount`);
  }
  if (parsed <= 0n) throw new FinancingInputError(field, `${field} must be positive`);
  return parsed;
}

/** Parses and validates the financed principal as an integer VND amount in a realistic vehicle-loan range. */
export function parsePrincipalVnd(value: VndInput): bigint {
  const principal = parsePositiveVnd(value, "principalVnd");
  if (principal < FINANCING_MIN_PRINCIPAL_VND || principal > FINANCING_MAX_PRINCIPAL_VND) {
    throw new FinancingInputError(
      "principalVnd",
      `principalVnd must be between ${FINANCING_MIN_PRINCIPAL_VND.toString()} and ${FINANCING_MAX_PRINCIPAL_VND.toString()}`,
    );
  }
  return principal;
}

/**
 * Converts an annual percentage rate to exact integer basis points.
 * Accepts dot or comma decimals, but at most two fractional digits because one
 * basis point is 0.01%. This is decimal-string math, never float division.
 */
export function annualRatePercentToBps(value: string | number): number {
  let raw: string;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new FinancingInputError("annualRatePercent", "annualRatePercent must be finite");
    }
    raw = String(value);
  } else {
    raw = value.trim();
  }

  // Vietnamese users commonly type a decimal comma. Normalize it before validation.
  const normalized = raw.replace(",", ".");
  if (!/^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(normalized)) {
    throw new FinancingInputError("annualRatePercent", "annualRatePercent must have at most two decimal places");
  }

  const [wholePart = "0", fractionPart = ""] = normalized.split(".");
  const wholeBps = BigInt(wholePart || "0") * 100n;
  const fractionDigits = (fractionPart + "00").slice(0, 2);
  const fractionBps = fractionDigits === "" ? 0n : BigInt(fractionDigits);
  const bps = wholeBps + fractionBps;
  const maxBps = BigInt(FINANCING_MAX_RATE_PERCENT * 100);
  if (bps < 0n || bps > maxBps) {
    throw new FinancingInputError("annualRatePercent", `annualRatePercent must be between 0 and ${FINANCING_MAX_RATE_PERCENT}`);
  }
  return Number(bps);
}

function parseTermMonths(value: number): number {
  if (!Number.isInteger(value) || value < FINANCING_MIN_TERM_MONTHS || value > FINANCING_MAX_TERM_MONTHS) {
    throw new FinancingInputError(
      "termMonths",
      `termMonths must be an integer between ${FINANCING_MIN_TERM_MONTHS} and ${FINANCING_MAX_TERM_MONTHS}`,
    );
  }
  return value;
}

/** Monthly interest on an outstanding balance: balance * bps / (10_000 * 12), rounded once, half up. */
function monthlyInterestVnd(balanceVnd: bigint, annualRateBps: bigint): bigint {
  return roundHalfUpDiv(balanceVnd * annualRateBps, MONTHLY_BPS_DENOMINATOR);
}

/**
 * Exact rational annuity payment, rounded once to whole đồng:
 * payment = P * r / (1 - (1 + r)^-n), with r = bps / 120_000.
 * Rewritten for integers as P*bps*q^n / (d*(q^n-d^n)), q=d+bps and d=120_000.
 */
function annuityPaymentVnd(principalVnd: bigint, annualRateBps: bigint, termMonths: number): bigint {
  const term = BigInt(termMonths);
  if (annualRateBps === 0n) return roundHalfUpDiv(principalVnd, term);
  const denominatorUnit = MONTHLY_BPS_DENOMINATOR;
  const growthNumerator = denominatorUnit + annualRateBps;
  const growthPower = growthNumerator ** term;
  const denominatorPower = denominatorUnit ** term;
  return roundHalfUpDiv(
    principalVnd * annualRateBps * growthPower,
    denominatorUnit * (growthPower - denominatorPower),
  );
}

/** Calculates a fixed-payment amortizing loan with integer-VND rounding at every money boundary. */
export function calculateAmortizingLoan(input: AmortizingLoanInput): AmortizingLoanResult {
  const principalVnd = parsePrincipalVnd(input.principalVnd);
  const annualRateBps = annualRatePercentToBps(input.annualRatePercent);
  const termMonths = parseTermMonths(input.termMonths);
  const rateBps = BigInt(annualRateBps);
  const monthlyPaymentVnd = annuityPaymentVnd(principalVnd, rateBps, termMonths);

  const schedule: AmortizationMonth[] = [];
  let balance = principalVnd;
  let totalInterestVnd = 0n;

  for (let month = 1; month <= termMonths; month += 1) {
    const interestVnd = monthlyInterestVnd(balance, rateBps);
    let principalPartVnd: bigint;
    if (month === termMonths) {
      principalPartVnd = balance;
    } else {
      principalPartVnd = monthlyPaymentVnd - interestVnd;
      if (principalPartVnd <= 0n) {
        // The validated vehicle-loan input range is far above the sub-đồng rounding
        // regime, so this is an invariant guard rather than normal control flow.
        throw new Error("rounded annuity payment does not amortize the principal");
      }
      if (principalPartVnd > balance) principalPartVnd = balance;
    }

    balance -= principalPartVnd;
    totalInterestVnd += interestVnd;
    const paymentVnd = principalPartVnd + interestVnd;
    schedule.push({
      month,
      paymentVnd,
      interestVnd,
      principalVnd: principalPartVnd,
      balanceAfterVnd: balance,
    });
  }

  const firstMonth = schedule[0];
  const finalMonth = schedule[schedule.length - 1];
  if (!firstMonth || !finalMonth || finalMonth.balanceAfterVnd !== 0n) {
    throw new Error("amortization schedule did not settle to zero");
  }

  return {
    principalVnd,
    annualRateBps,
    termMonths,
    monthlyPaymentVnd,
    totalInterestVnd,
    totalPayableVnd: principalVnd + totalInterestVnd,
    firstMonth,
    finalMonth,
    schedule,
  };
}

export interface DownPaymentSplit {
  priceVnd: bigint;
  downPaymentPercent: number;
  downPaymentVnd: bigint;
  principalVnd: bigint;
}

/**
 * Splits a vehicle price into down payment and financed principal at a whole
 * percent. The down payment itself is rounded half up to whole đồng; principal is
 * always the exact remainder, so downPayment + principal === price.
 */
export function splitPriceByDownPayment(priceInput: VndInput, percentInput: number): DownPaymentSplit {
  const priceVnd = parsePositiveVnd(priceInput, "priceVnd");
  if (!Number.isInteger(percentInput) || percentInput < 0 || percentInput > 100) {
    throw new FinancingInputError("downPaymentPercent", "downPaymentPercent must be an integer between 0 and 100");
  }
  const downPaymentVnd = roundHalfUpDiv(priceVnd * BigInt(percentInput), 100n);
  return {
    priceVnd,
    downPaymentPercent: percentInput,
    downPaymentVnd,
    principalVnd: priceVnd - downPaymentVnd,
  };
}

function parseNonNegativeVnd(value: VndInput, field: FinancingField): bigint {
  let parsed: bigint;
  if (typeof value === "bigint") {
    parsed = value;
  } else if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) {
      throw new FinancingInputError(field, `${field} must be a safe integer VND amount`);
    }
    parsed = BigInt(value);
  } else if (typeof value === "string") {
    const trimmed = value.trim();
    if (!/^\d+$/.test(trimmed)) {
      throw new FinancingInputError(field, `${field} must be an integer VND amount`);
    }
    parsed = BigInt(trimmed);
  } else {
    throw new FinancingInputError(field, `${field} must be an integer VND amount`);
  }
  if (parsed < 0n) throw new FinancingInputError(field, `${field} must be non-negative`);
  return parsed;
}

export type AffordabilityStatus = "SAFE" | "CAUTION" | "RISKY";

export type AffordabilityInput = {
  monthlyNetIncomeVnd: VndInput;
  otherMonthlyDebtVnd?: VndInput;
  monthlyPaymentVnd: VndInput;
  /** DTI threshold (basis points) up to which the plan is healthy; default 35%. */
  healthyDtiBps?: number;
  /** DTI threshold up to which the plan is a caution; default 50%. */
  cautionDtiBps?: number;
};

export type AffordabilityResult = {
  monthlyNetIncomeVnd: bigint;
  otherMonthlyDebtVnd: bigint;
  monthlyPaymentVnd: bigint;
  totalMonthlyDebtVnd: bigint;
  dtiBps: number;
  surplusVnd: bigint;
  /** Maximum monthly payment available for the new loan under the healthy DTI cap. */
  availableMonthlyPaymentVnd: bigint;
  status: AffordabilityStatus;
};

/**
 * Debt-to-income check for a proposed monthly payment. All money stays bigint;
 * DTI is rounded half up to basis points. The healthy budget reserves
 * `healthyDtiBps` of net income for all debt payments and picks the largest
 * monthly payment that still fits once existing debt is subtracted.
 */
export function assessAffordability(input: AffordabilityInput): AffordabilityResult {
  const monthlyNetIncomeVnd = parsePositiveVnd(input.monthlyNetIncomeVnd, "monthlyNetIncomeVnd");
  const otherMonthlyDebtVnd = parseNonNegativeVnd(input.otherMonthlyDebtVnd ?? 0n, "otherMonthlyDebtVnd");
  const monthlyPaymentVnd = parseNonNegativeVnd(input.monthlyPaymentVnd, "monthlyPaymentVnd");
  const healthyDtiBps = input.healthyDtiBps ?? 3500;
  const cautionDtiBps = input.cautionDtiBps ?? 5000;
  for (const [name, value] of [["healthyDtiBps", healthyDtiBps], ["cautionDtiBps", cautionDtiBps]] as const) {
    if (!Number.isInteger(value) || value < 0 || value > 10_000) {
      throw new Error(`${name} must be an integer between 0 and 10000`);
    }
  }
  if (healthyDtiBps > cautionDtiBps) throw new Error("healthyDtiBps must not exceed cautionDtiBps");
  const totalMonthlyDebtVnd = monthlyPaymentVnd + otherMonthlyDebtVnd;
  const dtiBps = Number(roundHalfUpDiv(totalMonthlyDebtVnd * 10_000n, monthlyNetIncomeVnd));
  const healthyBudgetVnd = (monthlyNetIncomeVnd * BigInt(healthyDtiBps)) / 10_000n;
  const availableMonthlyPaymentVnd =
    healthyBudgetVnd > otherMonthlyDebtVnd ? healthyBudgetVnd - otherMonthlyDebtVnd : 0n;
  const status: AffordabilityStatus = dtiBps <= healthyDtiBps ? "SAFE" : dtiBps <= cautionDtiBps ? "CAUTION" : "RISKY";
  return {
    monthlyNetIncomeVnd,
    otherMonthlyDebtVnd,
    monthlyPaymentVnd,
    totalMonthlyDebtVnd,
    dtiBps,
    surplusVnd: monthlyNetIncomeVnd - totalMonthlyDebtVnd,
    availableMonthlyPaymentVnd,
    status,
  };
}

/**
 * Largest loan principal whose first annuity payment at the given rate/term
 * does not exceed `maxMonthlyPaymentVnd`. Binary search over the exact integer
 * annuity function (no float inversion), capped at FINANCING_MAX_PRINCIPAL_VND.
 */
export function maxAffordablePrincipalVnd(input: {
  maxMonthlyPaymentVnd: VndInput;
  annualRatePercent: string | number;
  termMonths: number;
}): bigint {
  const maxPayment = parseNonNegativeVnd(input.maxMonthlyPaymentVnd, "maxMonthlyPaymentVnd");
  const annualRateBps = annualRatePercentToBps(input.annualRatePercent);
  const termMonths = parseTermMonths(input.termMonths);
  if (maxPayment === 0n) return 0n;
  const bps = BigInt(annualRateBps);
  const monthlyAt = (principal: bigint) => annuityPaymentVnd(principal, bps, termMonths);
  if (monthlyAt(FINANCING_MAX_PRINCIPAL_VND) <= maxPayment) return FINANCING_MAX_PRINCIPAL_VND;
  let low = 0n;
  let high = FINANCING_MAX_PRINCIPAL_VND;
  while (low < high) {
    const mid = (low + high + 1n) / 2n;
    if (monthlyAt(mid) <= maxPayment) low = mid;
    else high = mid - 1n;
  }
  return low;
}

export type AmortizationCsvRow = {
  month: number;
  paymentVnd: bigint;
  principalVnd: bigint;
  interestVnd: bigint;
  balanceAfterVnd: bigint;
  feeVnd?: bigint;
};

/** CSV export for a schedule (numeric columns only, stable column order). */
export function amortizationScheduleCsv(rows: AmortizationCsvRow[]): string {
  const header = "month,payment_vnd,principal_vnd,interest_vnd,fee_vnd,balance_after_vnd";
  const lines = rows.map((row) =>
    [
      String(row.month),
      row.paymentVnd.toString(),
      row.principalVnd.toString(),
      row.interestVnd.toString(),
      (row.feeVnd ?? 0n).toString(),
      row.balanceAfterVnd.toString(),
    ].join(","),
  );
  return [header, ...lines].join("\r\n");
}
