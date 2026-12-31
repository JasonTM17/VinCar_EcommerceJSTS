import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const mod = await import("./vehicle-embeds.ts");

const EXPECTED_SLUGS = [
  "lv-mini-m4",
  "lv-urban-c5",
  "lv-5-suv",
  "lv-sport-gt",
  "lv-sedan-s8",
  "lv-7-mpv",
  "lv-cargo-v9",
  "lv-city-h3",
  "lv-sedan-s3",
  "lv-pickup-p6",
  "lv-7-prestige",
  "lv-trail-x7",
];

test("Sketchfab embeds cover every current catalog slug exactly once", () => {
  assert.deepEqual(Object.keys(mod.SKETCHFAB_EMBEDS).sort(), [...EXPECTED_SLUGS].sort());
  const uids = Object.values(mod.SKETCHFAB_EMBEDS).map((entry) => entry.modelUid);
  assert.equal(new Set(uids).size, uids.length, "each catalog slug must use a distinct public model");
});

test("every embed has a verifiable public URL, credit and an allowed license contract", () => {
  for (const [slug, entry] of Object.entries(mod.SKETCHFAB_EMBEDS)) {
    assert.match(entry.modelUid, /^[0-9a-f]{32}$/, `${slug}: invalid Sketchfab uid`);
    assert.equal(entry.embedUrl, `https://sketchfab.com/models/${entry.modelUid}/embed`, `${slug}: embed URL must match uid`);
    assert.ok(entry.modelUrl.includes(entry.modelUid), `${slug}: model page must match uid`);
    assert.ok(entry.modelName.trim().length > 0, `${slug}: model name is required for attribution`);
    assert.ok(entry.authorName.trim().length > 0, `${slug}: author name is required for attribution`);
    assert.match(entry.authorUrl, /^https:\/\/sketchfab\.com\//, `${slug}: invalid author URL`);
    assert.ok(entry.fit === "exact" || entry.fit === "illustrative", `${slug}: invalid fit label`);
    assert.doesNotMatch(entry.licenseLabel ?? "", /Editorial|NonCommercial/i, `${slug}: restricted license`);
    if (entry.licenseLabel?.includes("CC Attribution")) {
      assert.equal(entry.licenseUrl, "https://creativecommons.org/licenses/by/4.0/", `${slug}: CC-BY link missing`);
    }
    if (entry.licenseLabel === null) {
      assert.equal(entry.licenseUrl, null, `${slug}: null license must not invent a license URL`);
    }
  }
});

test("lookup helpers fail closed for unknown slugs", () => {
  for (const slug of EXPECTED_SLUGS) {
    assert.equal(mod.hasSketchfabEmbed(slug), true, slug);
    assert.equal(mod.getSketchfabEmbed(slug)?.modelUid, mod.SKETCHFAB_EMBEDS[slug].modelUid, slug);
  }
  for (const slug of ["unknown", "lv-nonexistent-x9", ""]) {
    assert.equal(mod.hasSketchfabEmbed(slug), false, slug);
    assert.equal(mod.getSketchfabEmbed(slug), null, slug);
  }
});

test("LV-5 keeps the user-selected VF9 embed and labels it honestly as illustrative", () => {
  const entry = mod.getSketchfabEmbed("lv-5-suv");
  assert.equal(entry?.modelUid, "cac6cb95b9084d0abee37dccb46fa10b");
  assert.equal(entry?.authorName, "Giang Trần");
  assert.equal(entry?.licenseLabel, "CC Attribution 4.0");
  assert.equal(entry?.fit, "illustrative", "legacy catalog mapping is VF6, so VF9 must not be called exact");
});

test("only legacy-mapped real models are marked exact", () => {
  const exact = Object.entries(mod.SKETCHFAB_EMBEDS)
    .filter(([, entry]) => entry.fit === "exact")
    .map(([slug]) => slug)
    .sort();
  assert.deepEqual(exact, ["lv-7-mpv", "lv-mini-m4", "lv-sedan-s8", "lv-urban-c5"]);
});

test("embed component preserves viewer permissions and accessible collapsed attribution", () => {
  const src = readFileSync(new URL("../components/vehicles/SketchfabEmbed.tsx", import.meta.url), "utf8");
  for (const token of [
    "allowFullScreen",
    'allow="autoplay; fullscreen; xr-spatial-tracking"',
    "config.modelName",
    "config.authorName",
    "config.authorUrl",
    "config.licenseLabel",
    'href="https://sketchfab.com"',
    "không đồng bộ với bộ chọn màu",
    "<details",
    "<summary",
    "Nguồn model &amp; giấy phép",
    "ShieldCheck",
    "ChevronDown",
    "group-open:rotate-180",
    "[&::-webkit-details-marker]:hidden",
    "absolute inset-x-0 bottom-full z-20",
    "Tác giả:",
  ]) {
    assert.ok(src.includes(token), `SketchfabEmbed.tsx must retain ${token}`);
  }
  const detailsStart = src.indexOf("<details");
  const attributionStart = src.indexOf("config.modelName", detailsStart);
  const detailsEnd = src.indexOf("</details>", detailsStart);
  assert.ok(detailsStart >= 0 && attributionStart > detailsStart && detailsEnd > attributionStart,
    "model, author and license attribution must stay inside the collapsible details");
  assert.doesNotMatch(src, /max-h-24 shrink-0 overflow-y-auto/, "long attribution must not remain always visible");
});

test("viewer mode switch stays clear of the expanded attribution panel", () => {
  const src = readFileSync(new URL("../components/vehicles/SketchfabPaintStage.tsx", import.meta.url), "utf8");
  assert.match(src, /absolute left-1\/2 top-3 z-30/);
  assert.doesNotMatch(src, /absolute bottom-24 left-1\/2 z-30/);
});

test("only the intersection-gated paint stage opts into eager iframe loading", () => {
  const embed = readFileSync(new URL("../components/vehicles/SketchfabEmbed.tsx", import.meta.url), "utf8");
  const stage = readFileSync(new URL("../components/vehicles/SketchfabPaintStage.tsx", import.meta.url), "utf8");
  const turntable = readFileSync(new URL("../components/vehicles/VehicleTurntable.tsx", import.meta.url), "utf8");
  assert.match(embed, /loading = "lazy"/, "direct embeds must remain lazy by default");
  assert.match(embed, /loading=\{loading\}/);
  assert.match(stage, /loading="eager"/, "the parent observer already gates this frame");
  assert.match(turntable, /<SketchfabEmbed config=\{sketchfabEmbed\} className="absolute inset-0" \/>/,
    "the detail turntable must not become an offscreen eager viewer");
});

test("viewer warmup stays gated and keeps the poster visible during loading", () => {
  const src = readFileSync(new URL("../components/vehicles/SketchfabPaintStage.tsx", import.meta.url), "utf8");
  assert.match(src, /SKETCHFAB_MOUNT_ROOT_MARGIN = "600px 0px"/);
  assert.match(src, /rootMargin: SKETCHFAB_MOUNT_ROOT_MARGIN/);
  assert.match(src, /detected && !saveData && viewMode === "3d"/);
  assert.match(src, /rel="preconnect" href="https:\/\/sketchfab\.com"/);
  assert.match(src, /const showPoster = !showViewer \|\| !loaded;/);
  assert.doesNotMatch(src, /const showPoster = !showViewer \|\| !shouldMount;/);
  assert.match(src, /inert=\{!loaded\}/, "a hidden loading frame must not take keyboard focus");
  assert.match(src, /absolute inset-x-3 top-14 z-20/, "the compact status must stay visible near the mode switch");
  assert.doesNotMatch(src, /bg-\[#111216\]\/95/, "loading must not cover the poster with an opaque panel");
  assert.doesNotMatch(src, /autostart=1|[?&]preload=1/, "warmup must not force model or texture downloads");
});

test("embed config stays a pure data module", () => {
  const src = readFileSync(new URL("./vehicle-embeds.ts", import.meta.url), "utf8");
  assert.doesNotMatch(src, /from ["'](?:react|three)["']/);
});

test("viewer origins and intent event stay pinned to the real Sketchfab embed hosts", () => {
  assert.deepEqual([...mod.SKETCHFAB_PRECONNECT_ORIGINS].sort(), [
    "https://sketchfab.com",
    "https://static.sketchfab.com",
  ]);
  assert.deepEqual([...mod.SKETCHFAB_DNS_PREFETCH_ORIGINS], ["https://media.sketchfab.com"]);
  assert.equal(mod.SKETCHFAB_WARM_EVENT, "lv:sketchfab-stage-warm");
});

test("stage hoists preconnect hints during SSR and the embed provides them for direct mounts", () => {
  const stage = readFileSync(new URL("../components/vehicles/SketchfabPaintStage.tsx", import.meta.url), "utf8");
  const embed = readFileSync(new URL("../components/vehicles/SketchfabEmbed.tsx", import.meta.url), "utf8");
  const layout = readFileSync(new URL("../app/layout.tsx", import.meta.url), "utf8");
  for (const src of [stage, embed]) {
    assert.match(src, /rel="preconnect" href="https:\/\/static\.sketchfab\.com"/);
    assert.match(src, /rel="dns-prefetch" href="https:\/\/media\.sketchfab\.com"/);
  }
  assert.match(embed, /showResourceHints = true/);
  assert.match(stage, /showResourceHints=\{false\}/, "stage renders one hint set before the frame mounts");
  assert.match(layout, /rel="dns-prefetch" href="https:\/\/sketchfab\.com"/);
  assert.match(layout, /rel="dns-prefetch" href="https:\/\/static\.sketchfab\.com"/);
  assert.match(layout, /rel="dns-prefetch" href="https:\/\/media\.sketchfab\.com"/);
  // The hints must not sit behind the client-only detection gate.
  const hintsStart = stage.indexOf('<link rel="preconnect"');
  const detectionGate = stage.indexOf("{detected && !saveData ? (");
  assert.ok(hintsStart > 0 && detectionGate > hintsStart, "preconnect hints render before the toggle gating");
});

test("stage warms on idle and intent without loading the iframe in photo mode", () => {
  const src = readFileSync(new URL("../components/vehicles/SketchfabPaintStage.tsx", import.meta.url), "utf8");
  assert.match(src, /const showViewer = viewerAvailable && viewMode === "3d"/, "photo mode must not mount the third-party frame");
  assert.match(src, /const canWarm = detected && !saveData && viewMode === "3d"/);
  assert.match(src, /requestIdleCallback\(warm, \{ timeout: SKETCHFAB_IDLE_WARM_TIMEOUT_MS \}\)/);
  assert.match(src, /cancelIdleCallback\?\.\(handle\)/);
  assert.match(src, /clearTimeout\(timeout\)/);
  assert.match(src, /window\.addEventListener\(SKETCHFAB_WARM_EVENT, handleIntent\)/);
  assert.match(src, /window\.removeEventListener\(SKETCHFAB_WARM_EVENT, handleIntent\)/);
  assert.match(src, /onPointerEnter=\{handleWarmIntent\}/);
  assert.match(src, /onFocus=\{handleStageFocus\}/);
  assert.match(src, /if \(event\.target === event\.currentTarget\) handleWarmIntent\(\)/);
  assert.match(src, /key=\{`\$\{modelUid\}-\$\{mountAttempt\}`\}/, "retry remounts the frame once per attempt");
  assert.match(src, /setShouldMount\(true\)/);
});

test("stage keeps the poster immediate and offers honest slow/failure actions while the frame loads", () => {
  const src = readFileSync(new URL("../components/vehicles/SketchfabPaintStage.tsx", import.meta.url), "utf8");
  assert.match(src, /SKETCHFAB_SLOW_AFTER_MS = 6000/);
  assert.match(src, /SKETCHFAB_FAIL_AFTER_MS = 30000/);
  assert.match(src, /const showSlowNotice = isLoading && slowLoad/);
  assert.match(src, /const stageState = loaded \? "loaded" : loadFailed \? "failed" : slowLoad \? "slow" : shouldMount \? "loading" : "idle"/);
  assert.match(src, /data-sketchfab-stage-state=\{stageState\}/);
  assert.match(src, /Sketchfab tải lâu hơn bình thường\./);
  assert.match(src, /Mở trên Sketchfab/);
  assert.match(src, /Mở model trực tiếp trên Sketchfab/);
  assert.match(src, /onClick=\{handleRetry\}/);
  assert.match(src, /role="alert"/);
  assert.match(src, /Đang kết nối Sketchfab…/);
  assert.doesNotMatch(src, /loadedUid\s*=\s*modelUid[\s\S]{0,80}setTimeout/, "never fake a loaded viewer on timeout");
});

test("hero 3D anchor warms the stage on hover, focus and click in the detail client", () => {
  const detail = readFileSync(new URL("../components/vehicles/VehicleDetailClient.tsx", import.meta.url), "utf8");
  assert.match(detail, /import \{ SKETCHFAB_WARM_EVENT, getSketchfabEmbed \} from "@\/lib\/vehicle-embeds"/);
  assert.match(detail, /href="#configurator"\s+onPointerEnter=\{warmSketchfabStage\}\s+onFocus=\{warmSketchfabStage\}\s+onClick=\{warmSketchfabStage\}/);
  assert.match(detail, /new CustomEvent\(SKETCHFAB_WARM_EVENT, \{ detail: \{ modelUid: sketchfabEmbed\.modelUid \} \}\)/);
});
