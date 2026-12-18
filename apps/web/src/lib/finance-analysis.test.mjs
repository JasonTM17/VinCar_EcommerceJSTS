import assert from "node:assert/strict";
import test from "node:test";

const {
  calculateBatteryBreakEven,
  computeTco,
  formatTenthsVi,
} = await import("./finance-analysis.ts");

const baseTcoInputs = {
  evPriceVnd: 100_000_000n,
  gasPriceVnd: 120_000_000n,
  annualKm: 10_000,
  years: 2,
  electricityVndPerKwh: 3_000,
  evKwhPer100Km: 10,
  gasolineVndPerLiter: 25_000,
  gasLitersPer100Km: 5,
  evMaintenanceVndPerYear: 1_000_000n,
  gasMaintenanceVndPerYear: 2_000_000n,
  evInsuranceRateBps: 100,
  gasInsuranceRateBps: 100,
  evResaleRateBps: 5_000,
  gasResaleRateBps: 4_000,
  evFinancingInterestVnd: 5_000_000n,
  gasFinancingInterestVnd: 7_000_000n,
};

test("TCO keeps each vehicle's price, running costs, resale and financing independent", () => {
  const result = computeTco(baseTcoInputs);

  assert.equal(result.totalKm, 20_000n);
  assert.deepEqual(result.ev, {
    priceVnd: 100_000_000n,
    energyVnd: 6_000_000n,
    maintenanceVnd: 2_000_000n,
    insuranceVnd: 2_000_000n,
    resaleVnd: 50_000_000n,
    financingVnd: 5_000_000n,
    tcoVnd: 65_000_000n,
    costPerKmVnd: 3_250n,
  });
  assert.deepEqual(result.gas, {
    priceVnd: 120_000_000n,
    energyVnd: 25_000_000n,
    maintenanceVnd: 4_000_000n,
    insuranceVnd: 2_400_000n,
    resaleVnd: 48_000_000n,
    financingVnd: 7_000_000n,
    tcoVnd: 110_400_000n,
    costPerKmVnd: 5_520n,
  });
  assert.equal(result.savingsVnd, 45_400_000n);

  const withoutFinancing = computeTco({
    ...baseTcoInputs,
    evFinancingInterestVnd: 0n,
    gasFinancingInterestVnd: 0n,
  });
  assert.equal(result.ev.tcoVnd - withoutFinancing.ev.tcoVnd, 5_000_000n);
  assert.equal(result.gas.tcoVnd - withoutFinancing.gas.tcoVnd, 7_000_000n);
});

test("TCO parses fractional consumption exactly and rounds half up at the money boundary", () => {
  const result = computeTco({
    ...baseTcoInputs,
    evPriceVnd: 0n,
    gasPriceVnd: 0n,
    annualKm: 1,
    years: 1,
    electricityVndPerKwh: 5_000,
    evKwhPer100Km: "0.01",
    gasolineVndPerLiter: 0,
    gasLitersPer100Km: 0,
    evMaintenanceVndPerYear: 0n,
    gasMaintenanceVndPerYear: 0n,
    evInsuranceRateBps: 0,
    gasInsuranceRateBps: 0,
    evResaleRateBps: 0,
    gasResaleRateBps: 0,
    evFinancingInterestVnd: 0n,
    gasFinancingInterestVnd: 0n,
  });

  // 1 km * 0.01 kWh/100 km * 5,000 VND/kWh = 0.5 VND -> 1 VND half up.
  assert.equal(result.ev.energyVnd, 1n);
  assert.equal(result.gas.energyVnd, 0n);
  assert.throws(() => computeTco({ ...baseTcoInputs, evKwhPer100Km: "1.234" }), /at most two places/);
  assert.throws(() => computeTco({ ...baseTcoInputs, evFinancingInterestVnd: -1n }), /non-negative bigint/);
});

test("cost per km uses the same explicit half-up money rounding", () => {
  const result = computeTco({
    ...baseTcoInputs,
    evPriceVnd: 65_010_000n,
    electricityVndPerKwh: 0,
    evKwhPer100Km: 0,
    evMaintenanceVndPerYear: 0n,
    evInsuranceRateBps: 0,
    evResaleRateBps: 0,
    evFinancingInterestVnd: 0n,
  });

  assert.equal(result.ev.tcoVnd, 65_010_000n);
  assert.equal(result.totalKm, 20_000n);
  // 65,010,000 / 20,000 = 3,250.5 -> 3,251 rather than truncation to 3,250.
  assert.equal(result.ev.costPerKmVnd, 3_251n);
});

test("battery break-even uses the first whole month and handles exact equality", () => {
  const before = calculateBatteryBreakEven({
    monthlyFeeVnd: 1_900_000n,
    batteryValueVnd: 120_000_000n,
    months: 60,
  });
  assert.equal(before.totalRentalVnd, 114_000_000n);
  assert.equal(before.breakEvenMonths, 64n);
  assert.equal(before.breakEvenYearsTenths, 53n);
  assert.equal(formatTenthsVi(before.breakEvenYearsTenths), "5,3");
  assert.equal(before.comparison, "RENTAL");
  assert.equal(before.differenceVnd, 6_000_000n);

  const after = calculateBatteryBreakEven({
    monthlyFeeVnd: 1_900_000n,
    batteryValueVnd: 120_000_000n,
    months: 64,
  });
  assert.equal(after.comparison, "PURCHASE");
  assert.equal(after.differenceVnd, 1_600_000n);

  const equal = calculateBatteryBreakEven({
    monthlyFeeVnd: 2_000_000n,
    batteryValueVnd: 24_000_000n,
    months: 12,
  });
  assert.equal(equal.breakEvenMonths, 12n);
  assert.equal(equal.comparison, "EQUAL");
  assert.equal(equal.differenceVnd, 0n);
  assert.equal(formatTenthsVi(equal.breakEvenYearsTenths), "1,0");
});

test("battery break-even keeps ceiling-month guidance and year labels consistent", () => {
  const roundedUp = calculateBatteryBreakEven({
    monthlyFeeVnd: 2_000_000n,
    batteryValueVnd: 119_000_000n,
    months: 60,
  });
  assert.equal(roundedUp.breakEvenMonths, 60n);
  assert.equal(roundedUp.comparison, "PURCHASE");
  assert.equal(roundedUp.differenceVnd, 1_000_000n);
  assert.equal(formatTenthsVi(roundedUp.breakEvenYearsTenths), "5,0");

  const short = calculateBatteryBreakEven({
    monthlyFeeVnd: 3_000_000n,
    batteryValueVnd: 1_000_000n,
    months: 1,
  });
  assert.equal(short.breakEvenMonths, 1n);
  assert.equal(formatTenthsVi(short.breakEvenYearsTenths), "0,1");
});

test("battery break-even rejects invalid fee, money and month inputs", () => {
  assert.throws(
    () => calculateBatteryBreakEven({ monthlyFeeVnd: 0n, batteryValueVnd: 1n, months: 1 }),
    /monthlyFeeVnd must be positive/,
  );
  assert.throws(
    () => calculateBatteryBreakEven({ monthlyFeeVnd: 1n, batteryValueVnd: -1n, months: 1 }),
    /batteryValueVnd/,
  );
  assert.throws(
    () => calculateBatteryBreakEven({ monthlyFeeVnd: 1n, batteryValueVnd: 1n, months: 1.5 }),
    /months/,
  );
});
