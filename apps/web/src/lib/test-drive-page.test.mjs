import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(new URL("../app/(storefront)/test-drive/page.tsx", import.meta.url), "utf8");

test("test-drive login redirect keeps the chosen model and dealer", () => {
  assert.match(source, /import Link from "next\/link"/);
  assert.match(source, /params\.set\("model", modelSlug\)/);
  assert.match(source, /params\.set\("dealerId", dealerId\)/);
  assert.match(source, /"\/login\?next=" \+ encodeURIComponent\("\/test-drive" \+/);
});

test("successful booking offers clear next conversion steps and honest free-booking copy", () => {
  for (const label of ["Xem lịch hẹn của tôi", "Cấu hình và đặt cọc", "Xem chi tiết mẫu xe"]) {
    assert.ok(source.includes(label), `missing next-step CTA: ${label}`);
  }
  assert.ok(source.includes("Miễn phí, không cần thanh toán khi đặt lịch lái thử."));
});
