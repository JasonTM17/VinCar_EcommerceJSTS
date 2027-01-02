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

test("every storefront color picker wires live color imagery or repaintable 3D", () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

  const home3d = read("../components/home/Home3DShowcase.tsx");
  assert.match(home3d, /getShowcaseColorImage\(activeSlug, activeColor\)/);
  assert.match(home3d, /colorChangeSeq=\{colorChangeSeq\}/);

  const detail = read("../components/vehicles/VehicleDetailClient.tsx");
  assert.match(detail, /colorChangeSeq=\{colorChangeSeq\}/);
  assert.match(detail, /detailTurntableImage\(vehicle, color\)/);

  const sketchfabStage = read("../components/vehicles/SketchfabPaintStage.tsx");
  assert.match(sketchfabStage, /setViewMode\("photo"\)/);
  assert.match(sketchfabStage, /onSwitchToLocal3D/);
  assert.match(sketchfabStage, /3D màu/);

  const paintStage = read("../components/vehicles/PaintStage3D.tsx");
  assert.match(paintStage, /onSwitchToLocal3D=/);
  assert.match(paintStage, /onSwitchToSketchfab=/);

  const turntable = read("../components/vehicles/VehicleTurntable.tsx");
  assert.match(turntable, /type ViewMode = "color" \| "real" \| "studio" \| "3d"/);
  assert.match(turntable, /3D đổi màu/);
  assert.match(turntable, /Ảnh theo màu/);
  assert.match(turntable, /setViewMode\("color"\)/);

  const compare = read("../app/(storefront)/compare/page.tsx");
  assert.match(compare, /colorAwareCarImage\(live \?\? \{ slug \}, color\)/);

  const onRoad = read("../app/(storefront)/on-road/page.tsx");
  assert.match(onRoad, /<ColorStage/);
  assert.match(onRoad, /detailTurntableImage\(vehicle, activeColor\)/);
  assert.doesNotMatch(onRoad, /getCarImage\(vehicle\.slug\)/);

  const editorial = read("../components/storefront/EditorialPanel.tsx");
  assert.match(editorial, /<ColorStage/);
  assert.match(editorial, /detailTurntableImage\(vehicle, color\)/);
});
