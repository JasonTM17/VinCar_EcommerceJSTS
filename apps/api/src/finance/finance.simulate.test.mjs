import assert from "node:assert/strict";
import test from "node:test";
import { calculateFinance } from "@autonova/pricing";
import { simulateFinance } from "./finance-simulate.ts";

test("simulate returns the pricing schedule payment for the same inputs", () => {
  const input = {
    principalVnd: "479000000",
    annualRateBps: 750,
    termMonths: 36,
    method: "EQUAL_PAYMENT",
  };
  const result = simulateFinance(input);
  const priced = calculateFinance({
    principal: BigInt(input.principalVnd),
    annualRateBps: input.annualRateBps,
    termMonths: input.termMonths,
    method: input.method,
  });

  assert.equal(result.monthlyPaymentVnd, priced.schedule[0].payment.toString());
  assert.match(result.monthlyPaymentVnd, /^\d+$/);
  assert.equal(result.totalInterestVnd, priced.totalInterest.toString());
  assert.equal(result.totalPaymentVnd, priced.totalPayment.toString());
  assert.equal(result.prepayment.actualMonths, 36);
  assert.equal(result.prepayment.monthsSaved, 0);
  assert.equal(result.prepayment.interestSavedVnd, "0");
  assert.equal(result.schedule.every((row) => row.feeVnd === "0"), true);
});

test("simulate includes a same-input comparison of both repayment methods", () => {
  const input = {
    principalVnd: "300000000",
    annualRateBps: 900,
    termMonths: 60,
    method: "EQUAL_PAYMENT",
  };
  const result = simulateFinance(input);
  const equalPayment = calculateFinance({
    principal: 300_000_000n,
    annualRateBps: 900,
    termMonths: 60,
    method: "EQUAL_PAYMENT",
  });
  const equalPrincipal = calculateFinance({
    principal: 300_000_000n,
    annualRateBps: 900,
    termMonths: 60,
    method: "EQUAL_PRINCIPAL",
  });
  assert.deepEqual(result.comparison.EQUAL_PAYMENT, {
    monthlyPaymentVnd: equalPayment.schedule[0].payment.toString(),
    finalPaymentVnd: equalPayment.schedule[59].payment.toString(),
    totalInterestVnd: equalPayment.totalInterest.toString(),
    totalPaymentVnd: equalPayment.totalPayment.toString(),
  });
  assert.deepEqual(result.comparison.EQUAL_PRINCIPAL, {
    monthlyPaymentVnd: equalPrincipal.schedule[0].payment.toString(),
    finalPaymentVnd: equalPrincipal.schedule[59].payment.toString(),
    totalInterestVnd: equalPrincipal.totalInterest.toString(),
    totalPaymentVnd: equalPrincipal.totalPayment.toString(),
  });
  // Equal principal always costs less interest at the same nominal rate/term.
  assert.ok(BigInt(result.comparison.EQUAL_PRINCIPAL.totalInterestVnd) < BigInt(result.comparison.EQUAL_PAYMENT.totalInterestVnd));
});

test("simulate applies extra monthly and lump-sum prepayments with early repayment fee", () => {
  const result = simulateFinance({
    principalVnd: "12000000",
    annualRateBps: 0,
    termMonths: 12,
    method: "EQUAL_PAYMENT",
    extraMonthlyVnd: "500000",
    lumpSumVnd: "2000000",
    lumpSumMonth: 2,
    earlyRepaymentFeeBps: 200,
  });
  // Scheduled 1,000,000/month + 500,000 extra; month 2 also pays 2,000,000 lump (2% fee = 40,000).
  assert.equal(result.schedule.length, 7);
  assert.equal(result.prepayment.actualMonths, 7);
  assert.equal(result.prepayment.monthsSaved, 5);
  assert.equal(result.prepayment.earlyRepaymentFeeVnd, "40000");
  assert.equal(result.schedule[1].feeVnd, "40000");
  assert.equal(result.schedule[1].paymentVnd, "3540000");
  assert.equal(result.totalInterestVnd, "0");
  assert.equal(result.totalPaymentVnd, "12040000");
  assert.equal(result.prepayment.totalPaymentSavedVnd, "-40000");
  assert.equal(
    result.schedule.reduce((sum, row) => sum + BigInt(row.principalVnd), 0n),
    12_000_000n,
  );
  assert.equal(result.schedule.at(-1)?.balanceAfterVnd, "0");
});

test("simulate reduces interest with extra monthly payments on an interest-bearing loan", () => {
  const base = simulateFinance({
    principalVnd: "500000000",
    annualRateBps: 800,
    termMonths: 60,
    method: "EQUAL_PAYMENT",
  });
  const extra = simulateFinance({
    principalVnd: "500000000",
    annualRateBps: 800,
    termMonths: 60,
    method: "EQUAL_PAYMENT",
    extraMonthlyVnd: "3000000",
  });
  assert.ok(extra.prepayment.actualMonths < 60);
  assert.ok(extra.prepayment.monthsSaved > 0);
  assert.ok(BigInt(extra.prepayment.interestSavedVnd) > 0n);
  assert.equal(extra.prepayment.earlyRepaymentFeeVnd, "0");
  assert.equal(
    extra.schedule.reduce((sum, row) => sum + BigInt(row.principalVnd), 0n),
    500_000_000n,
  );
  assert.ok(BigInt(extra.totalInterestVnd) < BigInt(base.totalInterestVnd));
});

test("simulate validates prepayment bounds and cross-field lump-sum month rules", () => {
  const base = {
    principalVnd: "100000000",
    annualRateBps: 800,
    termMonths: 12,
    method: "EQUAL_PAYMENT",
  };
  assert.throws(() => simulateFinance({ ...base, extraMonthlyVnd: "-1" }), /extraMonthlyVnd/);
  assert.throws(() => simulateFinance({ ...base, lumpSumVnd: "1000000" }), /lumpSumMonth is required/);
  assert.throws(() => simulateFinance({ ...base, lumpSumVnd: "1000000", lumpSumMonth: 13 }), /within the loan term/);
  assert.throws(() => simulateFinance({ ...base, lumpSumMonth: 0 }), /within the loan term/);
  assert.throws(() => simulateFinance({ ...base, earlyRepaymentFeeBps: 10_001 }), /earlyRepaymentFeeBps/);
  assert.throws(() => simulateFinance({ ...base, extraMonthlyVnd: "100000000000000" }), /at most/);
});
