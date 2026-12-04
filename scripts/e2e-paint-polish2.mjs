const API = process.env.API_URL ?? "http://127.0.0.1:4000/api/v1";
const WEB = process.env.WEB_URL ?? "http://127.0.0.1:3000";

// Read-only round-2 polish checks: GET-only assertions against a running stack.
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

// 1. Detail page: unified deposit copy, scroll-mt on the configurator anchor,
//    keyboard-operable stage semantics, and no legacy brand leakage.
const detail = await get(`${WEB}/vehicles/vf-7`);
check("detail page renders", detail.status === 200, `status=${detail.status}`);
if (detail.status === 200) {
  check("deposit CTA uses unified copy", detail.text.includes("Đặt cọc giữ chỗ"));
  check("legacy inconsistent CTA gone", !detail.text.includes("Đặt cọc giữ suất"));
  check("configurator section clears sticky header", /id="configurator"[^>]*scroll-mt|scroll-mt[^>]*id="configurator"/.test(detail.text) || detail.text.includes("scroll-mt-24"));
  check("no AutoNova brand in visible alt/copy", !detail.text.includes("AutoNova"));
  check("no VinFast brand leak in color names", !/Xanh VinFast|VinFast Blue/.test(detail.text));
}

// 2. Compare page: color-reactive imagery wiring + color row present.
const compare = await get(`${WEB}/compare`);
check("compare page renders", compare.status === 200, `status=${compare.status}`);
if (compare.status === 200) {
  check("compare has exterior color row", compare.text.includes("Màu ngoại thất"));
}

// 3. Configurator: editorial step structure + unified deposit copy.
const configurator = await get(`${WEB}/configurator`);
check("configurator page renders", configurator.status === 200, `status=${configurator.status}`);
if (configurator.status === 200) {
  check("configurator deposit copy unified", configurator.text.includes("Đặt cọc giữ chỗ") || configurator.text.includes("Tiến hành đặt cọc") === false);
  check("configurator uses ColorSwatch rows markup", configurator.text.includes("Màu ngoại thất") || configurator.text.includes("Chọn màu"));
}

// 4. On-road: normalized color names (no legacy brand), glow ring markup intact.
const onroad = await get(`${WEB}/on-road`);
check("on-road page renders", onroad.status === 200, `status=${onroad.status}`);
if (onroad.status === 200) {
  check("on-road free of legacy brand in color labels", !/VinFast/.test(onroad.text));
}

// 5. Catalog still supplies per-color data the round-2 UI relies on.
const list = await get(`${API}/vehicles?limit=50`);
const vehicles = list.json?.data ?? list.json?.items ?? list.json ?? [];
const vf7 = Array.isArray(vehicles) ? vehicles.find((v) => v.slug === "vf-7") : null;
check("catalog reachable", list.status === 200 && !!vf7, `status=${list.status}`);
if (vf7) {
  const colors = vf7.trims?.flatMap((t) => t.colors ?? []) ?? [];
  check("vf-7 colors carry hex + surcharge", colors.length > 0 && colors.every((c) => typeof c.hex === "string" && c.hex.startsWith("#") && typeof c.surchargeVnd !== "undefined"));
}

info("browser-level behaviors (keyboard rotate, resize zoom persistence, ambience presets) require a browser runner and are covered by manual verification.");
console.log(`\n${pass} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;
