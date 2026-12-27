const API = process.env.API_URL ?? "http://127.0.0.1:4000/api/v1";
const WEB = process.env.WEB_URL ?? "http://127.0.0.1:3000";

// Read-only polish-round checks: this script only GETs page/asset data and HEADs static files.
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

// Vehicle3DCanvas is intentionally client-only (`next/dynamic`, ssr:false), so its
// testid is not expected in SSR markup. In dev, Next exposes a named async loader;
// follow that loader to the app chunk and verify the marker ships to the browser.
async function canvasTestidLocation(pageHtml) {
  if (pageHtml.includes('data-testid="vehicle-3d-canvas"')) return { state: "ssr" };
  const scriptSrcs = [...pageHtml.matchAll(/<script\b[^>]+src="([^"]+)"/g)].map((m) => m[1]);
  const loaderSrc = scriptSrcs.find((src) => src.includes("Vehicle3DCanvas"));
  if (!loaderSrc) return { state: "unavailable" };

  const loader = await get(new URL(loaderSrc, WEB).toString());
  if (loader.status !== 200) return { state: "missing", detail: `loader status=${loader.status} ${loader.error ?? ""}` };
  if (loader.text.includes("vehicle-3d-canvas")) return { state: "client-chunk" };

  const nested = [...loader.text.matchAll(/"(static\/chunks\/[^"]+\.js)"/g)].map((m) => m[1]);
  const appChunks = nested.filter((src) => src.includes("apps_web_src"));
  const nextBase = new URL("/_next/", WEB);
  for (const src of appChunks) {
    const chunk = await get(new URL(src, nextBase).toString());
    if (chunk.status === 200 && chunk.text.includes("vehicle-3d-canvas")) return { state: "client-chunk" };
  }
  return { state: "missing", detail: "vehicle-3d-canvas not found in the async app chunk" };
}

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

// 1. The seeded catalog still supplies the paint data the detail page renders.
const list = await get(`${API}/vehicles?limit=50`);
check("vehicles list reachable", list.status === 200 && Array.isArray(list.json?.data), `status=${list.status} ${list.error ?? ""}`);
const vf7 = (list.json?.data ?? []).find((v) => v.slug === "lv-sport-gt");
check("lv-sport-gt present in seeded catalog", !!vf7);
const firstTrimColors = vf7?.trims?.[0]?.colors ?? [];
check("lv-sport-gt first trim exposes multiple paint colors", firstTrimColors.length >= 2, `got ${firstTrimColors.length}`);
check(
  "lv-sport-gt paint colors carry hex and surcharge data",
  firstTrimColors.length > 0 && firstTrimColors.every((color) => HEX_RE.test(color.hex ?? "") && typeof color.surchargeVnd === "string"),
  `${firstTrimColors.length} colors checked`,
);

// 2. Detail-page SSR exposes the accessible paint-stage contract before hydration.
const page = await get(`${WEB}/vehicles/lv-sport-gt`);
check("lv-sport-gt detail page renders", page.status === 200, `status=${page.status} ${page.error ?? ""}`);
const configurator = sectionMarkup(page.text, "configurator");
check("configurator section present", configurator.length > 0);
check("configurator section is numbered 03", /<span\b[^>]*>\s*03\s*<\/span>/.test(configurator));

const stageTags = [...configurator.matchAll(/<div\b[^>]*aria-label="Mô hình 3D xe[^"]*"[^>]*>/g)].map((m) => m[0]);
check(
  "paint stage wrapper is an aria-labelled group, not role=img",
  stageTags.some((tag) => tag.includes('role="group"')) && !stageTags.some((tag) => tag.includes('role="img"')),
  `${stageTags.length} stage tags`,
);
const roleImgTags = [...configurator.matchAll(/<div\b[^>]*role="img"[^>]*>/g)].map((m) => m[0]);
check(
  "poster fallback keeps the role=img label",
  roleImgTags.some((tag) => /aria-label="Mẫu xe điện màu [^"]+"/.test(tag)),
  `${roleImgTags.length} role=img tags`,
);
check(
  "aria-live color pill SSRs the selected color",
  /<div\b(?=[^>]*aria-live="polite")(?=[^>]*aria-atomic="true")[^>]*>[\s\S]*?<span class="sr-only">Màu\s+[^<]+<\/span>[\s\S]*?<\/div>/.test(configurator),
);
check(
  "SSR poster fallback uses a static cutout image",
  /<img\b[^>]*src="\/assets\/cars\/[^"]+\.webp"/.test(configurator),
);

// 3. Swatch state is SSR-visible, so hydration only has to flip aria-pressed on click.
const buttonTags = [...configurator.matchAll(/<button\b[^>]*>/g)].map((m) => m[0]);
const swatchTags = buttonTags.filter((tag) => tag.includes("aria-pressed=") && tag.includes("background-color:#"));
check(
  "paint swatches expose aria-label, aria-pressed, and tooltip affordances",
  swatchTags.length >= 2 && swatchTags.every((tag) => tag.includes('aria-label="') && tag.includes('title="')),
  `${swatchTags.length} swatches`,
);
check(
  "exactly one paint swatch is aria-pressed=true in SSR",
  swatchTags.filter((tag) => tag.includes('aria-pressed="true"')).length === 1,
  `${swatchTags.filter((tag) => tag.includes('aria-pressed="true"')).length} pressed`,
);
if (firstTrimColors.length > 0) {
  check(
    "SSR swatch count matches the seeded first trim",
    swatchTags.length === firstTrimColors.length,
    `expected ${firstTrimColors.length}, got ${swatchTags.length}`,
  );
}

// 4. The client-only canvas marker and the binary assets needed for a clean GLB load.
const testid = await canvasTestidLocation(page.text);
if (testid.state === "ssr") {
  check(
    "vehicle 3D canvas testid present in SSR markup",
    page.text.includes('data-testid="vehicle-3d-canvas"'),
    "marker present in the served HTML",
  );
} else if (testid.state === "client-chunk") {
  check(
    "vehicle 3D canvas testid ships in the client chunk",
    testid.state === "client-chunk",
    "marker found inside a served app chunk",
  );
} else if (testid.state === "missing") {
  check("vehicle 3D canvas testid ships in the client chunk", false, testid.detail);
} else {
  info("vehicle-3d-canvas is client-only and no named async loader was exposed; SSR testid assertion is not applicable");
}

const glb = await head(`${WEB}/assets/models/lv-sport-gt.glb`);
check("lv-sport-gt.glb served", glb?.status === 200, `status=${glb?.status}`);
const draco = await head(`${WEB}/draco/gltf/draco_decoder.wasm`);
check("draco decoder wasm served", draco?.status === 200, `status=${draco?.status}`);
info("swatch clicking, live-region updates, and browser console capture require a browser runner; this script stays GET/HEAD-only like its siblings");

console.log(`\n${pass} passed, ${fail} failed`);
// Let undici close keep-alive sockets naturally: process.exit() can trip a
// Windows libuv assertion when a fetch/AbortSignal timeout handle is closing.
process.exitCode = fail === 0 ? 0 : 1;
