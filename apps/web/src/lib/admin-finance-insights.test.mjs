import assert from "node:assert/strict";
import test from "node:test";

const {
  batteryModeLabel,
  formatCount,
  formatVnd,
  ledgerTypeLabel,
  paymentProviderLabel,
  shortDateTimeVi,
  sumVndStrings,
} = await import("./admin-finance-insights.ts");

test("formatVnd keeps integer VND strings exact beyond the float safe range", () => {
  assert.equal(formatVnd("9007199254740993"), "9.007.199.254.740.993 ₫");
  assert.equal(formatVnd(1_250_000n), "1.250.000 ₫");
  assert.equal(formatVnd(""), "0 ₫");
  assert.equal(formatVnd("not-a-number"), "0 ₫");
});

test("sumVndStrings adds exact integer strings and ignores malformed or empty values", () => {
  assert.equal(sumVndStrings(["9007199254740993", "9007199254740993"]), "18014398509481986");
  assert.equal(sumVndStrings(["1000", "", null, "abc", "-200"]), "800");
});

test("finance labels translate known operational values and preserve unknown backend keys", () => {
  assert.equal(paymentProviderLabel("mock"), "Mock checkout");
  assert.equal(paymentProviderLabel("vnpay"), "VNPAY");
  assert.equal(paymentProviderLabel("new-provider"), "new-provider");
  assert.equal(batteryModeLabel("RENTAL"), "Thuê pin");
  assert.equal(batteryModeLabel("PURCHASE"), "Mua pin");
  assert.equal(ledgerTypeLabel("COMMISSION_ACCRUAL"), "Ghi nhận hoa hồng");
  assert.equal(ledgerTypeLabel("NEW_TYPE"), "NEW_TYPE");
});

test("count and oldest-date formatting are vi-VN and fail closed for invalid dates", () => {
  assert.equal(formatCount(1234567), "1.234.567");
  assert.equal(shortDateTimeVi("not-a-date"), "—");
  assert.equal(shortDateTimeVi(null), "—");
  assert.notEqual(shortDateTimeVi("2025-01-05T08:30:00.000Z"), "—");
});
