import assert from "node:assert/strict";
import test from "node:test";

const mod = await import("./vehicle-3d.ts");

test("vehicle-3d module exists and exposes the pure paint-data API", () => {
  assert.ok(mod, "lib/vehicle-3d must exist as a pure data module");
  assert.equal(typeof mod.hasGlbModel, "function");
  assert.equal(typeof mod.resolvePaintHex, "function");
  assert.equal(typeof mod.getPaintStageVisibility, "function");
  assert.equal(typeof mod.getVehicleModelProgressPercent, "function");
  assert.equal(typeof mod.formatVehicleModelProgress, "function");
  assert.ok(mod.GLB_MODEL_CONFIG, "GLB_MODEL_CONFIG exported");
  assert.ok(mod.DEFAULT_PAINT, "DEFAULT_PAINT exported");
});

test("hasGlbModel covers exactly the six showroom slugs", () => {
  for (const slug of ["lv-sport-gt", "lv-urban-c5", "lv-mini-m4", "lv-5-suv", "lv-7-mpv", "lv-cargo-v9"]) {
    assert.equal(mod.hasGlbModel(slug), true, `${slug} must have a GLB model`);
  }
  for (const slug of ["lv-sedan-s8", "lv-nonexistent-x9", "unknown", ""]) {
    assert.equal(mod.hasGlbModel(slug), false, `${slug} must not claim a GLB`);
  }
});

test("hasLocal3DModel covers all twelve catalog slugs via GLB or bespoke parametric models", () => {
  const all12 = [
    "lv-sport-gt",
    "lv-urban-c5",
    "lv-mini-m4",
    "lv-5-suv",
    "lv-7-mpv",
    "lv-cargo-v9",
    "lv-7-prestige",
    "lv-sedan-s8",
    "lv-sedan-s3",
    "lv-city-h3",
    "lv-pickup-p6",
    "lv-trail-x7",
  ];
  for (const slug of all12) {
    assert.equal(mod.hasLocal3DModel(slug), true, `${slug} must have local 3D`);
    assert.ok(mod.getLocal3DModelConfig(slug), `${slug} must resolve local 3D config`);
    assert.match(mod.DEFAULT_PAINT[slug], /^#[0-9a-fA-F]{6}$/, `${slug} needs DEFAULT_PAINT hex`);
  }
  for (const slug of ["lv-nonexistent-x9", "unknown", ""]) {
    assert.equal(mod.hasLocal3DModel(slug), false, slug);
    assert.equal(mod.getLocal3DModelConfig(slug), null, slug);
  }
  for (const [slug, cfg] of Object.entries(mod.PARAMETRIC_MODEL_CONFIG)) {
    assert.equal(cfg.useParametric, true, slug);
    assert.equal(cfg.url, "", `${slug} must not advertise a non-existent GLB url`);
  }
});

test("resolvePaintHex prefers the color hex, then the per-slug default, then the global fallback", () => {
  assert.equal(mod.resolvePaintHex("#123456", "lv-sport-gt"), "#123456");
  assert.equal(mod.resolvePaintHex(null, "lv-sport-gt"), mod.DEFAULT_PAINT["lv-sport-gt"]);
  assert.equal(mod.resolvePaintHex(undefined, "lv-7-mpv"), mod.DEFAULT_PAINT["lv-7-mpv"]);
  assert.equal(mod.resolvePaintHex(null, "lv-nonexistent-x9"), "#B91C1C");
});

test("paint stage never presents catalog art as the selected 3D model while loading", () => {
  const loading = mod.getPaintStageVisibility({ showCanvas: true, modelReady: false, posterMounted: true });
  assert.equal(loading.isModelLoading, true);
  assert.equal(loading.showPoster, false, "the white pearl poster must not masquerade as Deep Ocean 3D");
  assert.equal(loading.showModelControls, false, "pause/orbit controls wait for a visible model");

  const ready = mod.getPaintStageVisibility({ showCanvas: true, modelReady: true, posterMounted: false });
  assert.equal(ready.isModelLoading, false);
  assert.equal(ready.showPoster, false);
  assert.equal(ready.showModelControls, true);

  const crossfade = mod.getPaintStageVisibility({ showCanvas: true, modelReady: true, posterMounted: true });
  assert.equal(crossfade.showPoster, true, "the mounted poster may finish its opacity crossfade");

  for (const input of [
    { showCanvas: false, modelReady: false, posterMounted: true },
    { showCanvas: false, modelReady: true, posterMounted: false },
  ]) {
    const fallback = mod.getPaintStageVisibility(input);
    assert.equal(fallback.isModelLoading, false);
    assert.equal(fallback.showPoster, true, "SSR, photo mode and WebGL fallback keep their poster");
    assert.equal(fallback.showModelControls, false);
  }
});

test("model progress uses percent only with a total and bytes for chunked responses", () => {
  assert.equal(mod.getVehicleModelProgressPercent(null), null);
  assert.equal(mod.formatVehicleModelProgress(null), "");
  assert.equal(mod.getVehicleModelProgressPercent({ loadedBytes: 50, totalBytes: 200 }), 25);
  assert.equal(mod.formatVehicleModelProgress({ loadedBytes: 50, totalBytes: 200 }), "25%");
  assert.equal(mod.getVehicleModelProgressPercent({ loadedBytes: 200, totalBytes: 200 }), 99);
  assert.equal(mod.getVehicleModelProgressPercent({ loadedBytes: 5 * 1024 * 1024, totalBytes: null }), null);
  assert.equal(mod.formatVehicleModelProgress({ loadedBytes: 5 * 1024 * 1024, totalBytes: null }), "~5.0 MB");
  assert.equal(mod.formatVehicleModelProgress({ loadedBytes: 0, totalBytes: null }), "0 MB");
  assert.equal(mod.getVehicleModelProgressPercent({ loadedBytes: 10, totalBytes: 0 }), null);
});

test("every showroom slug has both a GLB entry and a DEFAULT_PAINT entry", () => {
  for (const slug of Object.keys(mod.GLB_MODEL_CONFIG)) {
    assert.ok(mod.DEFAULT_PAINT[slug], `DEFAULT_PAINT missing for ${slug}`);
    assert.match(mod.DEFAULT_PAINT[slug], /^#[0-9a-fA-F]{6}$/);
  }
});

test("lv-7-mpv matcher repaints both paint tones but never interior Pearl/Graphite variants", () => {
  const matchers = mod.GLB_MODEL_CONFIG["lv-7-mpv"].bodyMatMatchers;
  const hit = (name) => matchers.some((re) => re.test(name));
  assert.equal(hit("Paint 1 Carmine"), true);
  assert.equal(hit("Paint 2 Carmine"), true, "roof/mirror/grill meshes must repaint too");
  assert.equal(hit("Interior 3 Carmine"), false);
  assert.equal(hit("Interior 2"), false);
});

test("lv-5-suv matcher repaints exterior only — interior and door panels keep their material", () => {
  const matchers = mod.GLB_MODEL_CONFIG["lv-5-suv"].bodyMatMatchers;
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

// F-53: pin matchers to the real GLB binaries. If an artist re-exports a
// model with renamed materials, this test fails instead of the repaint
// silently breaking in production again (the exact round-3 bug class).
import { readFileSync } from "node:fs";
import { join } from "node:path";

function parseGlbJson(filePath) {
  const buf = readFileSync(filePath);
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error(`${filePath}: not a GLB`);
  const jsonLen = buf.readUInt32LE(12);
  return JSON.parse(buf.subarray(20, 20 + jsonLen).toString("utf8"));
}

function usedMaterialNames(glb) {
  const used = new Set();
  for (const mesh of glb.meshes ?? []) {
    for (const prim of mesh.primitives ?? []) {
      if (typeof prim.material === "number") used.add(prim.material);
    }
  }
  return (glb.materials ?? [])
    .map((m, i) => ({ name: m.name ?? `material_${i}`, used: used.has(i) }))
    .filter((m) => m.used)
    .map((m) => m.name);
}

const modelsDir = join(import.meta.dirname, "../../public/assets/models");

test("lv-mini-m4 uses the parametric Mini body while keeping the city-car repaint contract", () => {
  const cfg = mod.GLB_MODEL_CONFIG["lv-mini-m4"];
  assert.equal(cfg.useParametric, true);
  assert.equal(cfg.url, "/assets/models/lv-mini-m4.glb");
  assert.equal(cfg.targetLength, 3.95);
  assert.equal(cfg.bodyMatMatchers.some((re) => re.test("bodypaint.001")), true);
  assert.equal(cfg.bodyMatMatchers.some((re) => re.test("bodypaint.002 roof")), true);
  assert.equal(cfg.glassMatMatchers.some((re) => re.test("WindowsGlass")), true);
  assert.equal(cfg.glassMatMatchers.some((re) => re.test("IntWindows")), true);
  assert.equal(cfg.headLightMatchers.length, 0);
  assert.equal(cfg.tailLightMatchers.length, 0);
});

test("lv-7-mpv uses the parametric MPV body while keeping the two-tone repaint contract", () => {
  const cfg = mod.GLB_MODEL_CONFIG["lv-7-mpv"];
  assert.equal(cfg.useParametric, true);
  assert.equal(cfg.url, "/assets/models/lv-7-mpv.glb");
  assert.equal(cfg.bodyMatMatchers.some((re) => re.test("Paint 1 Body")), true);
  assert.equal(cfg.bodyMatMatchers.some((re) => re.test("Paint 2 Roof")), true);
  assert.equal(cfg.glassMatMatchers.some((re) => re.test("Glass")), true);
  assert.equal(cfg.headLightMatchers.some((re) => re.test("Headlight")), true);
  assert.equal(cfg.tailLightMatchers.some((re) => re.test("Brakelight")), true);
});

for (const [slug, cfg] of Object.entries(mod.GLB_MODEL_CONFIG)) {
  if (cfg.useParametric) continue;
  test(`matchers hit only used materials in ${slug} GLB`, () => {
    const glbPath = join(modelsDir, cfg.url.split("/").pop());
    const glb = parseGlbJson(glbPath);
    const usedNames = usedMaterialNames(glb);
    assert.ok(usedNames.length > 0, `${slug}: GLB has no used materials`);

    const hit = usedNames.filter((n) => cfg.bodyMatMatchers.some((re) => re.test(n)));
    assert.ok(hit.length > 0, `${slug}: no used material matches bodyMatMatchers (repaint broken)`);

    // Interior/door materials must never repaint with the body color.
    const interiorish = usedNames.filter((n) => /interior|door|_int(_|$)/i.test(n));
    const interiorHit = interiorish.filter((n) => cfg.bodyMatMatchers.some((re) => re.test(n)));
    assert.deepEqual(interiorHit, [], `${slug}: interior materials would repaint: ${interiorHit}`);

    // Every matcher hit must be a real used material (no phantom-only matches).
    const allNames = (glb.materials ?? []).map((m, i) => m.name ?? `material_${i}`);
    for (const re of cfg.bodyMatMatchers) {
      const anyHit = allNames.some((n) => re.test(n));
      assert.ok(anyHit, `${slug}: matcher ${re} matches nothing in the GLB`);
    }
  });
}
