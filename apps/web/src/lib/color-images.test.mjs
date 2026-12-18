import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const mod = await import("./color-images.ts");
const colorStageSource = readFileSync(new URL("../components/vehicles/ColorStage.tsx", import.meta.url), "utf8");

test("derived catalog illustrations are labelled without claiming official paint photography", () => {
  const src = "/assets/cars/color-illustrations/lv-5-suv-deep-ocean.webp";
  assert.equal(mod.isDerivedColorImage(src), true);
  assert.equal(mod.isDerivedColorImage(`${src}?v=2`), true);
  assert.match(mod.DERIVED_COLOR_IMAGE_LABEL, /Ảnh catalog/);
  assert.match(mod.DERIVED_COLOR_IMAGE_LABEL, /minh họa màu/);
  assert.match(mod.DERIVED_COLOR_IMAGE_DESCRIPTION, /không phải ảnh chụp chính hãng/);
  assert.doesNotMatch(mod.DERIVED_COLOR_IMAGE_LABEL, /Deep Ocean|Jet Black|Neptune|Crimson/);
});

test("original, remote, blank and path-traversal images never receive the derived label", () => {
  for (const src of [
    null,
    undefined,
    "",
    "  ",
    "/assets/cars/studio-4k/lv-5-suv-pearl.webp",
    "/assets/cars/catalog-32/lv-5-suv-sapphire.webp",
    "https://cdn.example/color-illustrations/lv-5-suv-deep-ocean.webp",
    "/assets/cars/color-illustrations/../studio-4k/lv-5-suv-pearl.webp",
    "/assets/cars/color-illustrations/lv-5-suv-deep-ocean.png",
  ]) {
    assert.equal(mod.isDerivedColorImage(src), false, String(src));
  }
});

test("color crossfade cleans a returning selection and cancels stale commit timers", () => {
  // Regression for rapid A → B → A picking: the old B cover must not remain
  // mounted, and only the latest preload may commit its frame.
  assert.match(colorStageSource, /if \(src === shown\) \{[\s\S]*?setCover\(null\);[\s\S]*?setCoverOn\(false\);/);
  assert.match(colorStageSource, /clearTimeout\(commitTimer\)/);
  assert.match(colorStageSource, /setTimeout\(commit, 260\)/);
  assert.doesNotMatch(colorStageSource, /onTransitionEnd/);
});
