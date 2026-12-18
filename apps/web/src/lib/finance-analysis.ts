import { roundHalfUpDiv } from "./financing.ts";

/**
 * Pure, exact-money calculations for the storefront finance analysis tools.
 * UI components only collect assumptions and format these results; they do not
 * maintain a second set of financial formulas.
 */

export type DecimalAssumption = number | string;

export type TcoInputs = {
  evPriceVnd: bigint;
  gasPriceVnd: bigint;
  annualKm: number;
  years: number;
  electricityVndPerKwh: number;
  /** Consumption is parsed as an exact decimal with at most two places. */
  evKwhPer100Km: DecimalAssumption;
  gasolineVndPerLiter: number;
  gasLitersPer100Km: DecimalAssumption;
  evMaintenanceVndPerYear: bigint;
  gasMaintenanceVndPerYear: bigint;
  evInsuranceRateBps: number;
  gasInsuranceRateBps: number;
  evResaleRateBps: number;
  gasResaleRateBps: number;
  /** Interest is specific to each vehicle; one vehicle's loan is never copied to the other. */
  evFinancingInterestVnd: bigint;
  gasFinancingInterestVnd: bigint;
};

export type TcoVehicleResult = {
  priceVnd: bigint;
  energyVnd: bigint;
  maintenanceVnd: bigint;
  insuranceVnd: bigint;
  resaleVnd: bigint;
  financingVnd: bigint;
  tcoVnd: bigint;
  costPerKmVnd: bigint;
};

export type TcoResult = {
  ev: TcoVehicleResult;
  gas: TcoVehicleResult;
  savingsVnd: bigint;
  totalKm: bigint;
};

const DECIMAL_SCALE = 100n;
const PER_HUNDRED_DENOMINATOR = 100n * DECIMAL_SCALE;
const BPS_DENOMINATOR = 10_000n;

function nonNegativeInteger(value: number, field: string): number {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${field} must be a non-negative safe integer`);
  }
  return value;
}

function nonNegativeMoney(value: bigint, field: string): bigint {
  if (typeof value !== "bigint" || value < 0n) {
    throw new Error(`${field} must be a non-negative bigint VND amount`);
  }
  return value;
}

function rateBps(value: number, field: string): number {
  nonNegativeInteger(value, field);
  if (value > 10_000) throw new Error(`${field} must be between 0 and 10000 bps`);
  return value;
}

/** Parses a non-negative decimal into hundredths without a float round-trip. */
function decimalHundredths(value: DecimalAssumption, field: string): bigint {
  const raw = typeof value === "number" ? String(value) : value.trim();
  if (!/^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(raw)) {
    throw new Error(`${field} must be a non-negative decimal with at most two places`);
  }
  const [whole = "0", fraction = ""] = raw.split(".");
  return BigInt(whole || "0") * DECIMAL_SCALE + BigInt((fraction + "00").slice(0, 2));
}

function energyCostVnd(totalKm: bigint, consumption: DecimalAssumption, unitPriceVnd: number, field: string): bigint {
  const consumptionHundredths = decimalHundredths(consumption, field);
  const unitPrice = nonNegativeInteger(unitPriceVnd, `${field}UnitPriceVnd`);
  return roundHalfUpDiv(totalKm * consumptionHundredths * BigInt(unitPrice), PER_HUNDRED_DENOMINATOR);
}

function vehicleTco(
  priceVnd: bigint,
  financingInterestVnd: bigint,
  energyVnd: bigint,
  maintenanceVnd: bigint,
  insuranceVnd: bigint,
  resaleVnd: bigint,
  totalKm: bigint,
): TcoVehicleResult {
  const tcoVnd = priceVnd + financingInterestVnd + energyVnd + maintenanceVnd + insuranceVnd - resaleVnd;
  return {
    priceVnd,
    energyVnd,
    maintenanceVnd,
    insuranceVnd,
    resaleVnd,
    financingVnd: financingInterestVnd,
    tcoVnd,
    costPerKmVnd: totalKm > 0n ? roundHalfUpDiv(tcoVnd, totalKm) : 0n,
  };
}

/**
 * Computes EV and gasoline TCO independently. Energy, insurance, resale and
 * cost-per-km divisions round half up to whole đồng; all money remains bigint end-to-end.
 */
export function computeTco(inputs: TcoInputs): TcoResult {
  const evPriceVnd = nonNegativeMoney(inputs.evPriceVnd, "evPriceVnd");
  const gasPriceVnd = nonNegativeMoney(inputs.gasPriceVnd, "gasPriceVnd");
  const annualKm = nonNegativeInteger(inputs.annualKm, "annualKm");
  const years = nonNegativeInteger(inputs.years, "years");
  const totalKm = BigInt(annualKm) * BigInt(years);
  const yearCount = BigInt(years);

  const evEnergyVnd = energyCostVnd(totalKm, inputs.evKwhPer100Km, inputs.electricityVndPerKwh, "evKwhPer100Km");
  const gasEnergyVnd = energyCostVnd(totalKm, inputs.gasLitersPer100Km, inputs.gasolineVndPerLiter, "gasLitersPer100Km");
  const evMaintenanceVnd = nonNegativeMoney(inputs.evMaintenanceVndPerYear, "evMaintenanceVndPerYear") * yearCount;
  const gasMaintenanceVnd = nonNegativeMoney(inputs.gasMaintenanceVndPerYear, "gasMaintenanceVndPerYear") * yearCount;

  const evInsuranceVnd = roundHalfUpDiv(
    evPriceVnd * BigInt(rateBps(inputs.evInsuranceRateBps, "evInsuranceRateBps")) * yearCount,
    BPS_DENOMINATOR,
  );
  const gasInsuranceVnd = roundHalfUpDiv(
    gasPriceVnd * BigInt(rateBps(inputs.gasInsuranceRateBps, "gasInsuranceRateBps")) * yearCount,
    BPS_DENOMINATOR,
  );
  const evResaleVnd = roundHalfUpDiv(
    evPriceVnd * BigInt(rateBps(inputs.evResaleRateBps, "evResaleRateBps")),
    BPS_DENOMINATOR,
  );
  const gasResaleVnd = roundHalfUpDiv(
    gasPriceVnd * BigInt(rateBps(inputs.gasResaleRateBps, "gasResaleRateBps")),
    BPS_DENOMINATOR,
  );

  const ev = vehicleTco(
    evPriceVnd,
    nonNegativeMoney(inputs.evFinancingInterestVnd, "evFinancingInterestVnd"),
    evEnergyVnd,
    evMaintenanceVnd,
    evInsuranceVnd,
    evResaleVnd,
    totalKm,
  );
  const gas = vehicleTco(
    gasPriceVnd,
    nonNegativeMoney(inputs.gasFinancingInterestVnd, "gasFinancingInterestVnd"),
    gasEnergyVnd,
    gasMaintenanceVnd,
    gasInsuranceVnd,
    gasResaleVnd,
    totalKm,
  );

  return { ev, gas, savingsVnd: gas.tcoVnd - ev.tcoVnd, totalKm };
}

export type BatteryBreakEvenInput = {
  monthlyFeeVnd: bigint;
  batteryValueVnd: bigint;
  months: number;
};

export type BatteryBreakEvenResult = {
  totalRentalVnd: bigint;
  /** First whole month whose cumulative rent is greater than or equal to purchase price. */
  breakEvenMonths: bigint;
  /** The displayed whole-month break-even, rounded to one decimal year for a consistent label. */
  breakEvenYearsTenths: bigint;
  comparison: "RENTAL" | "PURCHASE" | "EQUAL";
  differenceVnd: bigint;
};

/** Compares cumulative rental fees with an outright battery purchase exactly. */
export function calculateBatteryBreakEven(input: BatteryBreakEvenInput): BatteryBreakEvenResult {
  const monthlyFeeVnd = nonNegativeMoney(input.monthlyFeeVnd, "monthlyFeeVnd");
  const batteryValueVnd = nonNegativeMoney(input.batteryValueVnd, "batteryValueVnd");
  const months = nonNegativeInteger(input.months, "months");
  if (monthlyFeeVnd === 0n) throw new Error("monthlyFeeVnd must be positive");

  const totalRentalVnd = monthlyFeeVnd * BigInt(months);
  const breakEvenMonths = batteryValueVnd === 0n ? 0n : (batteryValueVnd + monthlyFeeVnd - 1n) / monthlyFeeVnd;
  const breakEvenYearsTenths = roundHalfUpDiv(breakEvenMonths * 10n, 12n);
  const comparison = totalRentalVnd === batteryValueVnd ? "EQUAL" : totalRentalVnd > batteryValueVnd ? "PURCHASE" : "RENTAL";
  const differenceVnd =
    totalRentalVnd > batteryValueVnd ? totalRentalVnd - batteryValueVnd : batteryValueVnd - totalRentalVnd;

  return { totalRentalVnd, breakEvenMonths, breakEvenYearsTenths, comparison, differenceVnd };
}

/** Formats a non-negative tenths value as a Vietnamese decimal label. */
export function formatTenthsVi(value: bigint): string {
  if (value < 0n) throw new Error("value must be non-negative");
  return `${value / 10n},${value % 10n}`;
}
