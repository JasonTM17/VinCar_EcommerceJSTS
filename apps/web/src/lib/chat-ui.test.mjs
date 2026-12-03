import assert from "node:assert/strict";
import test from "node:test";

const ui = await import("./chat-ui.ts");

test("vehicle pages get prompts about that car, and other routes stay general", () => {
  assert.equal(ui.vehicleSlugFromPath("/vehicles/lv-sedan-s3"), "lv-sedan-s3");
  assert.equal(ui.vehicleSlugFromPath("/vehicles/LV-Sedan-S3/"), "lv-sedan-s3");
  assert.equal(ui.vehicleSlugFromPath("/vehicles/lv-sedan-s3?utm=1"), "lv-sedan-s3");
  assert.equal(ui.vehicleSlugFromPath("/vehicles"), null);
  assert.equal(ui.vehicleSlugFromPath("/"), null);

  const onCar = ui.chatSuggestions("/vehicles/lv-sedan-s3");
  const general = ui.chatSuggestions("/");
  assert.ok(onCar.some((item) => item.includes("xe này")));
  assert.equal(onCar.includes("Xe dưới 700 triệu"), false);
  assert.ok(general.includes("Xe dưới 700 triệu"));
  assert.equal(general.some((item) => item.includes("xe này")), false);
});
