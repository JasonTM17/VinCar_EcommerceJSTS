import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { DEFAULT_FINANCE_PRICE, parseFinancePriceParam } from "./finance-price.ts";

test("absent price keeps the default sample, valid integers pass through", () => {
  assert.equal(parseFinancePriceParam(undefined), undefined);
  assert.equal(DEFAULT_FINANCE_PRICE, 850_000_000);
  assert.equal(parseFinancePriceParam("850000000"), 850_000_000);
  assert.equal(parseFinancePriceParam(" 700000000 "), 700_000_000);
});

test("invalid, non-positive and non-integer prices never fall back to the sample", () => {
  for (const raw of ["", "abc", "0", "-1", "12.5", "1e9", "  ", "9007199254740993"]) {
    assert.equal(Number.isNaN(parseFinancePriceParam(raw)), true, raw);
  }
  assert.equal(Number.isNaN(parseFinancePriceParam(["850000000"])), true);
});

test("finance page distinguishes loading from an invalid price", () => {
  const source = readFileSync(new URL("../app/(storefront)/finance/page.tsx", import.meta.url), "utf8");
  assert.match(source, /!previewState\.settled/);
  assert.match(source, /parseFinancePriceParam\(sp\.price\)/);
  assert.match(source, /!priceText \?/);
});
