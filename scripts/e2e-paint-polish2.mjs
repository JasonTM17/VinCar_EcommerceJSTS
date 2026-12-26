const API = process.env.API_URL ?? "http://127.0.0.1:4000/api/v1";
const WEB = process.env.WEB_URL ?? "http://127.0.0.1:3000";

// Round-2 polish checks (Q-1..Q-4). Read-only like its siblings: this script
// only GETs page/asset data and HEADs static files. Camera rotation sampling,
// reduced-motion emulation, key events, and swatch clicking need a browser
// runner — those stay documented as info lines, same precedent as
// e2e-paint-polish.mjs. What IS verified end to end here:
//   Q-2 detail stage keyboard contract (SSR tabindex/focus ring/dvh clamp,
//       brand sweep, keyboard + hint + alt strings shipping in client chunks)
//   Q-1 canvas runtime fixes ship in the client chunks (userMovedCam resize
//       guard, tween re-base, idle render skip)
//   Q-4 compare color-reactive imagery (SSR cutout fallback, live catalog
//       swap chain, per-color imageUrl data pipeline, "Xem mô hình 3D" links)
//   Q-3 configurator auto-spin parity wiring (autoSpinDefault prop +
//       reduced-motion gate + touch hint ship in client chunks)
const REQUEST_TIMEOUT_MS = Number(process.env.E2E_REQUEST_TIMEOUT_MS ?? 15_000);
let pass = 0, fail = 0;
function check(name, cond, detail = "") {
  if (cond) { pass++; console.log(`PASS  ${name}`); } else { fail++; console.log(`FAIL  ${name} ${detail}`); }
}
function info(message) {
  console.log(`INFO  ${message}`);
}
async function get(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    const text = await res.text();
    let json; try { json = JSON.parse(text); } catch { json = null; }
    return { status: res.status, text, json };
  } catch (err) {
    return { status: 0, text: "", json: null, error: err?.cause?.message ?? err?.message ?? String(err) };
  }
}
async function head(url) {
  return fetch(url, { method: "HEAD", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }).catch(() => null);
}
function sectionMarkup(html, id) {
  const anchor = html.indexOf(`id="${id}"`);
  if (anchor === -1) return "";
  const start = html.lastIndexOf("<section", anchor);
  const next = html.indexOf("<section", anchor + 1);
  return html.slice(start === -1 ? anchor : start, next === -1 ? undefined : next);
}
// Visible copy = the document minus embedded scripts and machine-readable
// metadata. RSC flight payloads and JSON-LD ride inside <script> tags and may
// legitimately carry raw seed data; <meta>/<link> tags carry no rendered text
// and their canonical/og URLs contain the deployment host — infrastructure,
// not branding. What a visitor can read (body text, alt/title/aria-label
// attributes, the document title) never may carry the legacy brand.
function visibleCopy(html) {
  return html
    .replace(/<script\b[\s\S]*?<\/script>/gi, "")
    .replace(/<meta\b[^>]*>/gi, "")
    .replace(/<link\b[^>]*>/gi, "");
}

// Client behavior verification without a browser: dev servers expose the
// module graph as fetchable chunks (per-module in Turbopack, bundled but
// unminified in webpack dev), so the round-2 logic can be pinned as shipped
// to the browser. Entry chunks are scanned first, then every nested chunk
// reference breadth-first. Unicode-escaped strings are normalized so Vietnamese
// copy matches whether or not the compiler escapes it.
function normalizeChunkText(text) {
  return text.replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}
async function chunkCorpus(pageHtml, { maxFetches = 48 } = {}) {
  const nextBase = new URL("/_next/", WEB);
  const initial = [...pageHtml.matchAll(/<script\b[^>]+src="([^"]+)"/g)].map((m) => m[1]);
  const corpus = new Map();
  const queue = [...initial];
  const queued = new Set(queue);
  let fetches = 0;
  while (queue.length > 0 && fetches < maxFetches) {
    const src = queue.shift();
    const url = new URL(src, nextBase).toString();
    if (corpus.has(url)) continue;
    fetches++;
    const res = await get(url);
    if (res.status !== 200) continue;
    corpus.set(url, normalizeChunkText(res.text));
    for (const m of res.text.matchAll(/["'](static\/chunks\/[^"']+\.js)["']/g)) {
      if (!queued.has(m[1])) {
        queued.add(m[1]);
        queue.push(m[1]);
      }
    }
  }
  return corpus;
}
function corpusHas(corpus, needle) {
  if (needle instanceof RegExp) {
    for (const text of corpus.values()) if (needle.test(text)) return true;
    return false;
  }
  for (const text of corpus.values()) if (text.includes(needle)) return true;
  return false;
}

const { getCarImage } = await import("../apps/web/src/lib/car-assets.ts");

// ─── 1. The seeded catalog carries the data round-2 behaviors consume ──────
const list = await get(`${API}/vehicles?limit=50`);
check("vehicles list reachable", list.status === 200 && Array.isArray(list.json?.data), `status=${list.status} ${list.error ?? ""}`);
const vehicles = list.json?.data ?? [];
const vf7 = vehicles.find((v) => v.slug === "lv-sport-gt");
const vf6 = vehicles.find((v) => v.slug === "lv-5-suv");
check("compare default columns lv-5-suv/lv-sport-gt present in seeded catalog", Boolean(vf6 && vf7));

// Compare's live swap chain: colorAwareCarImage falls back to the catalog card
// once client data lands, so both default columns must expose card art.
check("lv-sport-gt exposes catalog card art for the live compare image", Boolean(vf7?.cardImage?.trim()), vf7?.cardImage ?? "none");
check("lv-5-suv exposes catalog card art for the live compare image", Boolean(vf6?.cardImage?.trim()), vf6?.cardImage ?? "none");

// Swatch picks key off color ids; every compare-eligible color must carry one.
const vf7Colors = vf7?.trims?.[0]?.colors ?? [];
check(
  "lv-sport-gt first-trim colors carry ids, hex, and surcharge for swatch picking",
  vf7Colors.length >= 2 && vf7Colors.every((c) => c.id && /^#[0-9a-fA-F]{6}$/.test(c.hex ?? "") && typeof c.surchargeVnd === "string"),
  `${vf7Colors.length} colors`,
);

// The per-color image pipeline exists in the seed: at least one catalog model
// gives its colors distinct files, proving color.imageUrl flows end to end
// even though the six compare-selectable slugs currently rely on card art.
const perColor = [];
for (const vehicle of vehicles) {
  for (const trim of vehicle.trims ?? []) {
    const urls = (trim.colors ?? []).map((c) => c.imageUrl?.trim()).filter(Boolean);
    if (new Set(urls).size >= 2) perColor.push({ slug: vehicle.slug, urls: [...new Set(urls)] });
  }
}
check(
  "at least one seeded model carries distinct per-color image files",
  perColor.length > 0,
  perColor.length ? `${perColor[0].slug} +${perColor.length - 1} more` : "none found",
);
if (perColor.length > 0) {
  const probe = await head(`${WEB}${perColor[0].urls[0]}`);
  check("per-color image file is served", probe?.status === 200, `${perColor[0].urls[0]} status=${probe?.status}`);
}

// ─── 2. /vehicles/lv-sport-gt — detail stage keyboard operability (Q-2) ───────────
const detail = await get(`${WEB}/vehicles/lv-sport-gt`);
check("lv-sport-gt detail page renders", detail.status === 200, `status=${detail.status} ${detail.error ?? ""}`);
const configurator = sectionMarkup(detail.text, "configurator");
check("configurator section present", configurator.length > 0);

const stageTags = [...configurator.matchAll(/<div\b[^>]*aria-label="Mô hình 3D xe[^"]*"[^>]*>/g)].map((m) => m[0]);
check(
  "detail stage wrapper is keyboard-focusable in SSR (tabindex=0)",
  stageTags.length > 0 && stageTags.some((tag) => /tabindex="0"/.test(tag)),
  `${stageTags.length} stage tags`,
);
check(
  "detail stage wrapper carries the focus-visible ring",
  stageTags.some((tag) => tag.includes("focus-visible:ring-2")),
);
check(
  "detail stage uses the dvh-aware min-height clamp",
  stageTags.some((tag) => tag.includes("min-h-[clamp(300px,48dvh,480px)]")),
);

const detailVisible = visibleCopy(detail.text);
const legacyInCopy = detailVisible.match(/vinfast/i);
check("lv-sport-gt visible copy is free of the legacy brand", !legacyInCopy, legacyInCopy ? `found "${legacyInCopy[0]}"` : "");
const offBrand = detailVisible.match(/autonova|mample/i);
check("lv-sport-gt visible copy never says AutoNova or the Mample typo", !offBrand, offBrand ? `found "${offBrand[0]}"` : "");

// ─── 3. Client chunks: keyboard rotate/zoom + camera runtime fixes ─────────
const detailCorpus = await chunkCorpus(detail.text);
if (detailCorpus.size === 0) {
  info("no analyzable client chunks exposed for /vehicles/lv-sport-gt (production-hashed build?) — chunk marker assertions skipped");
} else {
  info(`detail chunk corpus: ${detailCorpus.size} chunks scanned`);
  // Q-2: arrow-key rotate/zoom handler, ±π/5 rotate step, touch hint wording,
  // and the brand-correct poster fallback alt all ship to the browser.
  check(
    "keyboard rotate/zoom handler ships in detail client chunks",
    corpusHas(detailCorpus, "ArrowLeft") && corpusHas(detailCorpus, "ArrowRight"),
  );
  check("rotate step of ±π/5 ships in detail client chunks", corpusHas(detailCorpus, /Math\.PI\s*\/\s*5/));
  check(
    "coarse-pointer pinch hint ships in detail client chunks",
    corpusHas(detailCorpus, "Chụm hai ngón để thu phóng"),
  );
  check(
    "brand-correct poster fallback alt ships in detail client chunks",
    corpusHas(detailCorpus, "Mẫu xe điện Lạc Việt EV"),
  );
  // Q-1: resize never reframes a user-positioned camera (sticky flag), the
  // hidden-tab paint tween re-bases instead of snapping, and idle frames skip
  // the scene render.
  check(
    "resize camera guard (userMovedCam) ships in canvas chunk",
    corpusHas(detailCorpus, "userMovedCam"),
  );
  check(
    "paint tween resume re-base ships in canvas chunk",
    corpusHas(detailCorpus, "pausedFor") || corpusHas(detailCorpus, "syncTweenClock"),
  );
  check(
    "idle render skip signal ships in canvas chunk",
    corpusHas(detailCorpus, "renderSignalRef"),
  );
}

// ─── 4. /compare — color-reactive imagery + 3D entry points (Q-4) ──────────
const compare = await get(`${WEB}/compare`);
check("compare page renders", compare.status === 200, `status=${compare.status} ${compare.error ?? ""}`);

// Before the client-side catalog fetch resolves, both header images SSR the
// editorial slug cutout — the documented pre-live fallback.
const vf6Cutout = getCarImage("lv-5-suv");
const vf7Cutout = getCarImage("lv-sport-gt");
check(
  "compare header images SSR the editorial slug cutouts",
  compare.text.includes(`src="${vf6Cutout}"`) && compare.text.includes(`src="${vf7Cutout}"`),
  `expect ${vf6Cutout} + ${vf7Cutout}`,
);
// Fresh seeds align the live catalog card art with the curated SSR color card,
// while older databases may still return a different catalog frame; either way
// both headers must resolve to real, non-placeholder car imagery.
check(
  "live catalog card art resolves for compare headers",
  Boolean(vf7?.cardImage && vf6?.cardImage) &&
    vf7.cardImage.startsWith("/assets/cars/") &&
    vf6.cardImage.startsWith("/assets/cars/") &&
    vf7.cardImage !== "/assets/cars/ev-brand-mark.webp" &&
    vf6.cardImage !== "/assets/cars/ev-brand-mark.webp",
);
for (const [label, src] of [["lv-5-suv cutout", vf6Cutout], ["lv-sport-gt cutout", vf7Cutout]]) {
  const probe = await head(`${WEB}${src}`);
  check(`compare ${label} asset served`, probe?.status === 200, `${src} status=${probe?.status}`);
}
if (vf7?.cardImage) {
  const probe = await head(`${WEB}${vf7.cardImage}`);
  check("lv-sport-gt catalog card asset served", probe?.status === 200, `${vf7.cardImage} status=${probe?.status}`);
}
if (vf6?.cardImage) {
  const probe = await head(`${WEB}${vf6.cardImage}`);
  check("lv-5-suv catalog card asset served", probe?.status === 200, `${vf6.cardImage} status=${probe?.status}`);
}

// Both columns link into the configurator instead of dead-ending in photos.
const anchorTags = [...compare.text.matchAll(/<a\b[^>]*>/g)].map((m) => m[0]);
for (const slug of ["lv-5-suv", "lv-sport-gt"]) {
  check(
    `compare column ${slug} links to the 3D configurator`,
    anchorTags.some((tag) => tag.includes(`href="/configurator?model=${slug}"`) && tag.includes('aria-label="Xem mô hình 3D')),
  );
}
const compareVisible = visibleCopy(compare.text);
const compareLegacy = compareVisible.match(/vinfast|autonova/i);
check("compare visible copy is free of legacy/off-brand strings", !compareLegacy, compareLegacy ? `found "${compareLegacy[0]}"` : "");

// ─── 5. /configurator — auto-spin first-impression parity (Q-3) ────────────
const cfg = await get(`${WEB}/configurator?model=lv-sport-gt`);
check("configurator page renders", cfg.status === 200, `status=${cfg.status} ${cfg.error ?? ""}`);

const cfgCorpus = await chunkCorpus(cfg.text);
if (cfgCorpus.size === 0) {
  info("no analyzable client chunks exposed for /configurator (production-hashed build?) — chunk marker assertions skipped");
} else {
  info(`configurator chunk corpus: ${cfgCorpus.size} chunks scanned`);
  // autoSpinDefault is a JSX prop key and object property — it survives even
  // minification, in the page chunk (passing) and the turntable (consuming).
  check(
    "autoSpinDefault wiring ships in configurator client chunks",
    corpusHas(cfgCorpus, "autoSpinDefault"),
  );
  // Reduced-motion users must get a static stage: the gate is the media query.
  check(
    "prefers-reduced-motion gate ships in configurator client chunks",
    corpusHas(cfgCorpus, "prefers-reduced-motion"),
  );
  // Q-3 mirrored the coarse-pointer hint wording onto the turntable.
  check(
    "coarse-pointer pinch hint ships in configurator client chunks",
    corpusHas(cfgCorpus, "Chụm hai ngón để thu phóng"),
  );
}
const cfgVisible = visibleCopy(cfg.text);
const cfgLegacy = cfgVisible.match(/vinfast|autonova/i);
check("configurator visible copy is free of legacy/off-brand strings", !cfgLegacy, cfgLegacy ? `found "${cfgLegacy[0]}"` : "");

info("browser-only behaviors not covered here (need a browser runner): arrow-key rotate incrementing rotateTrigger,");
info("camera zoom persistence across viewport resize, RAF-sampled auto-spin vs reduced-motion emulation, swatch-click image");
info("crossfade timing. Their logic is pinned by storefront-ui unit tests plus the chunk/SSR/data assertions above.");

console.log(`\n${pass} passed, ${fail} failed`);
// Let undici close keep-alive sockets naturally: process.exit() can trip a
// Windows libuv assertion when a fetch/AbortSignal timeout handle is closing.
process.exitCode = fail === 0 ? 0 : 1;
