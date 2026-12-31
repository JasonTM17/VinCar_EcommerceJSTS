import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  cartDealEmailEnabled,
  cartReasonLabels,
  cartUnavailableReasonVi,
  normalizeCartResponse,
} from "./cart-ui.ts";

test("normalizeCartResponse keeps valid cart items and recommendations while dropping malformed rows", () => {
  const result = normalizeCartResponse({
    items: [
      {
        id: "c1",
        modelId: "m1",
        trimId: "t1",
        slug: "lv-5-suv",
        modelName: "LV 5",
        trimName: "Plus",
        brandName: "Lạc Việt",
        basePriceVnd: "900000000",
        discountVnd: "50000000",
        finalPriceVnd: "850000000",
        promotions: [{ id: "p1", code: "TET2026", name: "Tết", discountVnd: "50000000" }],
        available: true,
      },
      { id: "broken" },
    ],
    recommendations: [
      {
        modelId: "m2",
        slug: "lv-6-suv",
        name: "LV 6",
        brandName: "Lạc Việt",
        trimId: "t2",
        trim: { id: "t2", name: "Plus", basePriceVnd: "950000000", rangeKm: 480 },
        reasonCodes: ["SAME_SEGMENT", "SIMILAR_PRICE"],
      },
      { slug: "no-trim" },
    ],
    emailOptIn: true,
    totals: { baseTotalVnd: "900000000", discountTotalVnd: "50000000", finalTotalVnd: "850000000" },
  });
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].slug, "lv-5-suv");
  assert.equal(result.items[0].promotions[0].code, "TET2026");
  assert.equal(result.recommendations.length, 1);
  assert.deepEqual(result.recommendations[0].reasonCodes, ["SAME_SEGMENT", "SIMILAR_PRICE"]);
  assert.equal(result.emailOptIn, true);
  assert.equal(result.count, 1);
});

test("normalizeCartResponse fails safe on junk input", () => {
  const result = normalizeCartResponse(null);
  assert.deepEqual(result.items, []);
  assert.deepEqual(result.recommendations, []);
  assert.equal(result.emailOptIn, false);
  assert.equal(result.totals.finalTotalVnd, "0");
});

test("cart labels and preference helper use Vietnamese copy and strict booleans", () => {
  assert.deepEqual(cartReasonLabels(["SAME_SEGMENT", "SAME_SEGMENT", "SIMILAR_PRICE", "UNKNOWN"]), [
    "Cùng phân khúc",
    "Giá tương đương",
    "UNKNOWN",
  ]);
  assert.equal(cartUnavailableReasonVi("MODEL_UNAVAILABLE"), "Mẫu xe đã ngừng bán");
  assert.equal(cartUnavailableReasonVi("OTHER"), "Xe tạm thời không khả dụng");
  assert.equal(cartDealEmailEnabled({ cartDealEmail: true }), true);
  assert.equal(cartDealEmailEnabled({ cartDealEmail: "true" }), false);
  assert.equal(cartDealEmailEnabled(null), false);
});

test("cart UI keeps accessibility contracts: focus rings, 44px controls and no nested buttons", () => {
  const source = readFileSync(new URL("../components/customer/CartPage.tsx", import.meta.url), "utf8");
  const actions = readFileSync(new URL("../components/customer/CartActions.tsx", import.meta.url), "utf8");
  assert.match(source, /focus-visible:ring-2 focus-visible:ring-\[#0066CC\]/);
  assert.match(source, /min-h-11/);
  assert.match(source, /\/me\/cart\/preferences/);
  assert.match(source, /\/me\/cart/);
  assert.match(source, /\/cart\/preview/);
  assert.match(source, /readGuestCart/);
  assert.match(source, /mergeGuestCart/);
  assert.match(source, /Giỏ hàng/);
  assert.match(source, /Gợi ý xe tiếp theo/);
  assert.match(actions, /\/me\/cart/);
  assert.match(actions, /addGuestCartItem/);
  assert.match(actions, /guestCartContains/);
  assert.doesNotMatch(actions, /Đăng nhập để thêm vào giỏ/);
  assert.match(actions, /min-h-11/);
  assert.match(actions, /focus-visible:ring-2/);
  assert.doesNotMatch(actions, /outline-none(?!.*focus-visible)/);
  assert.doesNotMatch(source, /window\.confirm/);
  assert.match(source, /Xác nhận bỏ/);
  assert.match(source, /aria-label="Xác nhận bỏ xe khỏi giỏ"/);
  assert.doesNotMatch(source, /disabled=\{busyKey === item\.trimId\}/);
});
