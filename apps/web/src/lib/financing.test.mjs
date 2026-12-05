import assert from "node:assert/strict";
import test from "node:test";

const financing = await import("./financing.ts");

const {
  FINANCING_MAX_PRINCIPAL_VND,
  annualRatePercentToBps,
  calculateAmortizingLoan,
  roundHalfUpDiv,
  splitPriceByDownPayment,
} = financing;

test("annuity matches the hand-computed 12% / 12-month reference schedule", () => {
  // P = 10_000_000, annual rate 12% -> monthly r = 1%.
  // exact payment = P*r/(1-(1+r)^-12) = 888_487.886783417...
  // rounded once half up -> 888_488; the final month settles the integer balance.
  const result = calculateAmortizingLoan({
    principalVnd: 10_000_000n,
    annualRatePercent: "12",
    termMonths: 12,
  });

  assert.equal(result.annualRateBps, 1200);
  assert.equal(result.monthlyPaymentVnd, 888_488n);
  assert.deepEqual(result.firstMonth, {
    month: 1,
    paymentVnd: 888_488n,
    interestVnd: 100_000n,
    principalVnd: 788_488n,
    balanceAfterVnd: 9_211_512n,
  });
  assert.deepEqual(result.finalMonth, {
    month: 12,
    paymentVnd: 888_485n,
    interestVnd: 8_797n,
    principalVnd: 879_688n,
    balanceAfterVnd: 0n,
  });
  assert.equal(result.totalInterestVnd, 661_853n);
  assert.equal(result.totalPayableVnd, 10_661_853n);
});

test("0% interest is the exact principal divided over the term with final-cent adjustment", () => {
  const result = calculateAmortizingLoan({
    principalVnd: "10000001",
    annualRatePercent: 0,
    termMonths: 6,
  });

  // 10_000_001 / 6 = 1_666_666.833..., rounded half up to a regular payment
  // of 1_666_667; the last month pays the exact lower remainder.
  assert.equal(result.monthlyPaymentVnd, 1_666_667n);
  assert.equal(result.firstMonth.paymentVnd, 1_666_667n);
  assert.equal(result.firstMonth.interestVnd, 0n);
  assert.equal(result.finalMonth.paymentVnd, 1_666_666n);
  assert.equal(result.finalMonth.interestVnd, 0n);
  assert.equal(result.totalInterestVnd, 0n);
  assert.equal(result.totalPayableVnd, 10_000_001n);
  assert.equal(result.finalMonth.balanceAfterVnd, 0n);
});

test("round-half-up integer division is explicit at exact and near halves", () => {
  assert.equal(roundHalfUpDiv(1n, 2n), 1n);
  assert.equal(roundHalfUpDiv(5n, 2n), 3n);
  assert.equal(roundHalfUpDiv(1n, 3n), 0n);
  assert.equal(roundHalfUpDiv(2n, 3n), 1n);
});

test("monthly interest uses round-half-up integer VND rather than float rounding", () => {
  // 10_020_000 * 3 / 120_000 = 250.5 exactly, so half-up yields 251 đồng.
  const result = calculateAmortizingLoan({
    principalVnd: 10_020_000n,
    annualRatePercent: "0.03",
    termMonths: 12,
  });
  assert.equal(result.annualRateBps, 3);
  assert.equal(result.firstMonth.interestVnd, 251n);
});

test("annual rate parsing accepts decimal dot or comma and converts exactly to basis points", () => {
  assert.equal(annualRatePercentToBps("9"), 900);
  assert.equal(annualRatePercentToBps("8.5"), 850);
  assert.equal(annualRatePercentToBps("8,75"), 875);
  assert.equal(annualRatePercentToBps(".5"), 50);
  assert.equal(annualRatePercentToBps(0), 0);
  assert.equal(annualRatePercentToBps("30.00"), 3000);
});

test("rejects malformed, capped, or non-integer inputs", () => {
  const cases = [
    [{ principalVnd: "10000000.5", annualRatePercent: "9", termMonths: 12 }, "principalVnd"],
    [{ principalVnd: 0n, annualRatePercent: "9", termMonths: 12 }, "principalVnd"],
    [{ principalVnd: 9_999_999n, annualRatePercent: "9", termMonths: 12 }, "principalVnd"],
    [{ principalVnd: FINANCING_MAX_PRINCIPAL_VND + 1n, annualRatePercent: "9", termMonths: 12 }, "principalVnd"],
    [{ principalVnd: 10_000_000n, annualRatePercent: "9", termMonths: 5 }, "termMonths"],
    [{ principalVnd: 10_000_000n, annualRatePercent: "9", termMonths: 85 }, "termMonths"],
    [{ principalVnd: 10_000_000n, annualRatePercent: "9", termMonths: 12.5 }, "termMonths"],
    [{ principalVnd: 10_000_000n, annualRatePercent: "-0.1", termMonths: 12 }, "annualRatePercent"],
    [{ principalVnd: 10_000_000n, annualRatePercent: "30.01", termMonths: 12 }, "annualRatePercent"],
    [{ principalVnd: 10_000_000n, annualRatePercent: "8.755", termMonths: 12 }, "annualRatePercent"],
    [{ principalVnd: 10_000_000n, annualRatePercent: Number.POSITIVE_INFINITY, termMonths: 12 }, "annualRatePercent"],
    [{ principalVnd: 10_000_000n, annualRatePercent: "abc", termMonths: 12 }, "annualRatePercent"],
  ];

  for (const [input, field] of cases) {
    assert.throws(
      () => calculateAmortizingLoan(input),
      (error) => error?.name === "FinancingInputError" && error.field === field,
      `expected FinancingInputError for ${field}`,
    );
  }
});

test("schedule invariants hold across boundary terms, rates, and vehicle-scale principals", () => {
  const principals = [10_000_000n, 479_000_000n, 99_999_999_999n];
  const rates = ["0", "9", "30"];
  const terms = [6, 12, 84];

  for (const principalVnd of principals) {
    for (const annualRatePercent of rates) {
      for (const termMonths of terms) {
        const result = calculateAmortizingLoan({ principalVnd, annualRatePercent, termMonths });
        const label = `P=${principalVnd} rate=${annualRatePercent} n=${termMonths}`;
        assert.equal(result.schedule.length, termMonths, label);
        assert.equal(result.finalMonth.balanceAfterVnd, 0n, label);
        assert.equal(
          result.schedule.reduce((sum, row) => sum + row.principalVnd, 0n),
          principalVnd,
          `principal parts must sum exactly: ${label}`,
        );
        assert.equal(
          result.schedule.reduce((sum, row) => sum + row.interestVnd, 0n),
          result.totalInterestVnd,
          `interest rows must sum exactly: ${label}`,
        );
        assert.equal(
          result.schedule.reduce((sum, row) => sum + row.paymentVnd, 0n),
          result.totalPayableVnd,
          `payments must sum to total payable: ${label}`,
        );
        assert.equal(result.totalPayableVnd, principalVnd + result.totalInterestVnd, label);
        for (const row of result.schedule) {
          assert.equal(row.paymentVnd, row.principalVnd + row.interestVnd, `${label} month ${row.month}`);
          assert.ok(row.principalVnd >= 0n, `${label} month ${row.month}`);
          assert.ok(row.interestVnd >= 0n, `${label} month ${row.month}`);
          assert.ok(row.balanceAfterVnd >= 0n, `${label} month ${row.month}`);
        }
      }
    }
  }
});

test("money results are bigint values, not floats", () => {
  const result = calculateAmortizingLoan({ principalVnd: 10_000_000, annualRatePercent: "9.5", termMonths: 12 });
  for (const value of [result.principalVnd, result.monthlyPaymentVnd, result.totalInterestVnd, result.totalPayableVnd]) {
    assert.equal(typeof value, "bigint");
  }
  for (const row of result.schedule) {
    assert.equal(typeof row.paymentVnd, "bigint");
    assert.equal(typeof row.interestVnd, "bigint");
    assert.equal(typeof row.principalVnd, "bigint");
    assert.equal(typeof row.balanceAfterVnd, "bigint");
  }
});

test("down-payment split rounds half up while preserving price exactly", () => {
  const typical = splitPriceByDownPayment("479000000", 20);
  assert.equal(typical.downPaymentVnd, 95_800_000n);
  assert.equal(typical.principalVnd, 383_200_000n);

  const half = splitPriceByDownPayment(10_000_002n, 25);
  // 10_000_002 * 25% = 2_500_000.5, rounded half up.
  assert.equal(half.downPaymentVnd, 2_500_001n);
  assert.equal(half.principalVnd, 7_500_001n);
  assert.equal(half.downPaymentVnd + half.principalVnd, half.priceVnd);

  assert.throws(() => splitPriceByDownPayment(10_000_000n, 20.5), { name: "FinancingInputError", field: "downPaymentPercent" });
  assert.throws(() => splitPriceByDownPayment("10000000.5", 20), { name: "FinancingInputError", field: "priceVnd" });
});
