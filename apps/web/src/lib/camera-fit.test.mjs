import assert from "node:assert/strict";
import test from "node:test";

const fit = await import("./camera-fit.ts");

const FOV_DEG = 36;
const PORTRAIT_ASPECT = 1.03; // 360px-wide phone stage: about 328x320 once padding is applied.
const LANDSCAPE_ASPECT = 16 / 9;
const MODEL_HALF_LENGTH = 4.7 / 2;
const LEGACY_HERO_DISTANCE = Math.hypot(4.35, 1.85, 4.15); // Fixed pre-fit hero34 camera position.

function horizontalHalfWidth(distance, fovDeg, aspect) {
  const halfVerticalFov = (fovDeg * Math.PI) / 360;
  const halfHorizontalFov = Math.atan(Math.tan(halfVerticalFov) * aspect);
  return distance * Math.tan(halfHorizontalFov);
}

function verticalDistanceNeeded(radius, fovDeg, padding = 1.12) {
  const halfVerticalFov = (fovDeg * Math.PI) / 360;
  return (radius / Math.tan(halfVerticalFov)) * padding;
}

function assertClose(actual, expected, message, epsilon = 1e-9) {
  assert.ok(Math.abs(actual - expected) <= epsilon, `${message}: expected ${expected}, got ${actual}`);
}

test("portrait phone aspect clips lv-7-mpv at the old fixed hero distance", () => {
  const fixedVisibleHalfWidth = horizontalHalfWidth(LEGACY_HERO_DISTANCE, FOV_DEG, PORTRAIT_ASPECT);
  assert.ok(
    fixedVisibleHalfWidth < MODEL_HALF_LENGTH,
    `legacy framing must reproduce the clip: visible half-width ${fixedVisibleHalfWidth}, model half-length ${MODEL_HALF_LENGTH}`,
  );

  const fitted = fit.fitDistance(MODEL_HALF_LENGTH, FOV_DEG, PORTRAIT_ASPECT);
  assert.ok(fitted > LEGACY_HERO_DISTANCE, `portrait fit must move the camera back beyond ${LEGACY_HERO_DISTANCE}, got ${fitted}`);
  assertClose(
    horizontalHalfWidth(fitted, FOV_DEG, PORTRAIT_ASPECT),
    MODEL_HALF_LENGTH * 1.12,
    "portrait fit includes the default safety padding",
  );
});

test("landscape aspect fits the same model with a shorter horizontal-fit distance", () => {
  const portrait = fit.fitDistance(MODEL_HALF_LENGTH, FOV_DEG, PORTRAIT_ASPECT);
  const landscape = fit.fitDistance(MODEL_HALF_LENGTH, FOV_DEG, LANDSCAPE_ASPECT);

  assert.ok(landscape < portrait, `landscape fit ${landscape} must be closer than portrait fit ${portrait}`);
  assert.ok(landscape < LEGACY_HERO_DISTANCE, `wide-viewport fit should not back off beyond the legacy desktop framing: ${landscape}`);
  assertClose(
    horizontalHalfWidth(landscape, FOV_DEG, LANDSCAPE_ASPECT),
    MODEL_HALF_LENGTH * 1.12,
    "landscape fit still includes the default safety padding",
  );
});

test("fitProjectedDistance uses whichever of horizontal or vertical clearance is larger", () => {
  const horizontalRequired = fit.fitDistance(2.35, FOV_DEG, LANDSCAPE_ASPECT);
  assertClose(
    fit.fitProjectedDistance(2.35, 0.8, FOV_DEG, LANDSCAPE_ASPECT),
    horizontalRequired,
    "a low body in landscape is constrained by its horizontal radius",
  );

  const verticalRequired = verticalDistanceNeeded(2.0, FOV_DEG);
  assertClose(
    fit.fitProjectedDistance(0.4, 2.0, FOV_DEG, LANDSCAPE_ASPECT),
    verticalRequired,
    "a tall projection is constrained by vertical radius even on a wide viewport",
  );
});

test("fit distance scales linearly with per-model length", () => {
  const vf3 = fit.fitDistance(3.95 / 2, FOV_DEG, PORTRAIT_ASPECT);
  const vf9 = fit.fitDistance(4.7 / 2, FOV_DEG, PORTRAIT_ASPECT);

  assert.ok(vf9 > vf3, `lv-7-mpv fit ${vf9} must be farther than lv-mini-m4 fit ${vf3}`);
  assertClose(vf9 / vf3, 4.7 / 3.95, "fit-distance ratio matches the target-length ratio");
});

test("scaleForLength normalizes the showroom stage around a 4.5m vehicle", () => {
  assertClose(fit.scaleForLength(4.5), 1, "4.5m keeps the baseline stage scale");
  assert.ok(fit.scaleForLength(4.7) > 1, "longer models enlarge the stage");
  assert.ok(fit.scaleForLength(3.95) < 1, "shorter models shrink the stage");
  assertClose(fit.scaleForLength(4.7) / fit.scaleForLength(3.95), 4.7 / 3.95, "stage scale stays proportional to length");
});

test("camera-fit stays free of three.js so pages can use it in any bundle", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("./camera-fit.ts", import.meta.url), "utf8");
  assert.ok(!/from "three"/.test(src) && !/from 'three'/.test(src), "must not import three");
});
