import assert from "node:assert/strict";
import test from "node:test";

const mod = await import("./vehicle-3d.ts");

test("vehicle-3d module exists and exposes the pure paint-data API", () => {
  assert.ok(mod, "lib/vehicle-3d must exist as a pure data module");
  assert.equal(typeof mod.hasGlbModel, "function");
  assert.equal(typeof mod.resolvePaintHex, "function");
  assert.ok(mod.GLB_MODEL_CONFIG, "GLB_MODEL_CONFIG exported");
  assert.ok(mod.DEFAULT_PAINT, "DEFAULT_PAINT exported");
});

test("hasGlbModel covers exactly the six showroom slugs", () => {
  for (const slug of ["vf-7", "vf-5-plus", "vf-3", "vf-6", "vf-9", "vf-cargo"]) {
    assert.equal(mod.hasGlbModel(slug), true, `${slug} must have a GLB model`);
  }
  for (const slug of ["vf-8", "nova-v8", "unknown", ""]) {
    assert.equal(mod.hasGlbModel(slug), false, `${slug} must not claim a GLB`);
  }
});

test("resolvePaintHex prefers the color hex, then the per-slug default, then the global fallback", () => {
  assert.equal(mod.resolvePaintHex("#123456", "vf-7"), "#123456");
  assert.equal(mod.resolvePaintHex(null, "vf-7"), mod.DEFAULT_PAINT["vf-7"]);
  assert.equal(mod.resolvePaintHex(undefined, "vf-9"), mod.DEFAULT_PAINT["vf-9"]);
  assert.equal(mod.resolvePaintHex(null, "vf-8"), "#B91C1C");
});

test("every showroom slug has both a GLB entry and a DEFAULT_PAINT entry", () => {
  for (const slug of Object.keys(mod.GLB_MODEL_CONFIG)) {
    assert.ok(mod.DEFAULT_PAINT[slug], `DEFAULT_PAINT missing for ${slug}`);
    assert.match(mod.DEFAULT_PAINT[slug], /^#[0-9a-fA-F]{6}$/);
  }
});

test("vf-9 matcher repaints both paint tones but never interior Pearl/Graphite variants", () => {
  const matchers = mod.GLB_MODEL_CONFIG["vf-9"].bodyMatMatchers;
  const hit = (name) => matchers.some((re) => re.test(name));
  assert.equal(hit("Paint 1 Carmine"), true);
  assert.equal(hit("Paint 2 Carmine"), true, "roof/mirror/grill meshes must repaint too");
  assert.equal(hit("Interior 3 Carmine"), false);
  assert.equal(hit("Interior 2"), false);
});

test("vf-6 matcher repaints exterior only — interior and door panels keep their material", () => {
  const matchers = mod.GLB_MODEL_CONFIG["vf-6"].bodyMatMatchers;
  const hit = (name) => matchers.some((re) => re.test(name));
  assert.equal(hit("AO_CarPaint"), true);
  assert.equal(hit("AO_CarPaint_Int"), false, "cabin paint must not follow exterior color");
  assert.equal(hit("AO_Carpaint_Door"), false, "interior door panels must not follow exterior color");
});

test("vehicle-3d stays free of three.js so pages can use it in any bundle", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("./vehicle-3d.ts", import.meta.url), "utf8");
  assert.ok(!/from "three"/.test(src) && !/from 'three'/.test(src), "must not import three");
});
