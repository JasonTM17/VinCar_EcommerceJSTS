const API = process.env.API_URL ?? "http://127.0.0.1:4000/api/v1";
const WEB = process.env.WEB_URL ?? "http://127.0.0.1:3000";

// Per-request timeout so a hung service fails fast instead of blocking the script.
const REQUEST_TIMEOUT_MS = Number(process.env.E2E_REQUEST_TIMEOUT_MS ?? 15_000);
let pass = 0, fail = 0;
function check(name, cond, detail = "") {
  if (cond) { pass++; console.log(`PASS  ${name}`); } else { fail++; console.log(`FAIL  ${name} ${detail}`); }
}
async function get(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = null; }
  return { status: res.status, text, json };
}

const SHOWROOM_SLUGS = ["lv-sport-gt", "lv-urban-c5", "lv-mini-m4", "lv-5-suv", "lv-7-mpv", "lv-cargo-v9"];
const HEX_RE = /^#[0-9a-fA-F]{6}$/;

// 1. Every showroom trim color carries a valid hex — the paint pipeline's only data input.
const list = await get(`${API}/vehicles?limit=50`);
check("vehicles list reachable", list.status === 200 && Array.isArray(list.json?.data), `status=${list.status}`);
const vehicles = (list.json?.data ?? []).filter((v) => SHOWROOM_SLUGS.includes(v.slug));
check("all six showroom slugs present in catalog", vehicles.length === 6, `got ${vehicles.length}`);

let colorCount = 0;
let hexOk = true;
for (const vehicle of vehicles) {
  for (const trim of vehicle.trims ?? []) {
    for (const color of trim.colors ?? []) {
      colorCount++;
      if (!HEX_RE.test(color.hex ?? "")) {
        hexOk = false;
        console.log(`  bad hex: ${vehicle.slug}/${trim.name}/${color.name} -> ${color.hex}`);
      }
    }
  }
}
check("every showroom trim color has a #rrggbb hex", hexOk && colorCount > 0, `${colorCount} colors checked`);

// 2. Detail page SSR: configurator section renders swatches + the static paint-stage fallback.
for (const slug of ["lv-sport-gt", "lv-7-mpv"]) {
  const page = await get(`${WEB}/vehicles/${slug}`);
  check(`${slug} detail page renders`, page.status === 200, `status=${page.status}`);
  check(`${slug} configurator section present`, page.text.includes('id="configurator"'));
  check(`${slug} swatch buttons have Vietnamese aria-labels`, /<button[^>]*aria-label="[^"]*(Đen|Trắng|Xanh|Xám|Bạc|Đỏ|Vàng|Nâu|Cam)[^"]*"/.test(page.text));
  check(`${slug} SSR falls back to the static cutout image`, page.text.includes("/assets/cars/") && page.text.includes(".webp"));
}

// 3. The GLB assets the paint stage depends on are served.
for (const model of ["lv-sport-gt", "lv-7-mpv"]) {
  const glb = await fetch(`${WEB}/assets/models/${model}.glb`, { method: "HEAD", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }).catch(() => null);
  check(`${model}.glb served`, glb?.status === 200, `status=${glb?.status}`);
}
const draco = await fetch(`${WEB}/draco/gltf/draco_decoder.wasm`, { method: "HEAD", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }).catch(() => null);
check("draco decoder wasm served", draco?.status === 200, `status=${draco?.status}`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
