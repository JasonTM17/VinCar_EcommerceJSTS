import assert from "node:assert/strict";
import test from "node:test";

const color = await import("./color-stage.ts");

test("swatch ink stays readable on light and dark paints", () => {
  assert.equal(color.swatchInk("#F8FAFC"), "#111111");
  assert.equal(color.swatchInk("#111827"), "#ffffff");
  assert.equal(color.swatchInk("nope"), "#ffffff");
});
