import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { rate } from "./journey-dashboard.ts";

test("rates use the previous step or full cohort and hide a zero denominator", () => {
  assert.deepEqual([rate(3, 5), rate(4, 10), rate(1, 10), rate(0, 0)], ["60%", "40%", "10%", "Chưa đủ dữ liệu"]);
  assert.equal(rate(1, 3), "33,33%");
  assert.equal(rate(2, 3), "66,67%");
  assert.equal(rate(0, 5), "0%");
});

test("journey tab exposes role tablist/tab/tabpanel, loading/error/empty states and resets on close", () => {
  const source = readFileSync(new URL("../components/admin/JourneyDashboard.tsx", import.meta.url), "utf8");
  assert.match(source, /role="tablist"/);
  assert.match(source, /role="tab"/);
  assert.match(source, /aria-selected=\{open\}/);
  assert.match(source, /role="tabpanel"/);
  assert.match(source, /setQuery\(\{ value: "" \}\)/);
  assert.match(source, /role="status"/);
  assert.match(source, /Alert type="error"/);
  assert.match(source, /TableEmpty/);
  assert.match(source, /Không áp dụng bộ lọc phân nhóm/);
});
