import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const ui = await import("./storefront-ui.ts");
const { getResponsiveImageSrcSet } = await import("./car-assets.ts");
const { serializeCsv } = await import("./csv.ts");

const readSource = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const publicFileExists = (path) => existsSync(new URL(`../../public${path}`, import.meta.url));

test("hero srcsets include smaller existing renditions at every advertised width", () => {
  for (const campaign of ui.HERO_CAMPAIGNS) {
    for (const width of [960, 1280, 1920, 2560, 3840]) {
      const path = `/assets/cars/covers/cover-${campaign.id}-${width}w.webp`;
      assert.ok(campaign.srcSet.includes(`${path} ${width}w`), `${campaign.id}: missing ${width}w candidate`);
      assert.ok(publicFileExists(path), `${campaign.id}: missing file ${path}`);
    }
  }
});

test("responsive catalog candidates stay local, existing and same-model", () => {
  const cases = [
    ["/assets/cars/studio-4k/lv-sport-gt-pearl.webp", "/assets/cars/catalog-32/lv-sport-gt-pearl.webp 1920w"],
    ["/assets/cars/studio-4k/lv-7-prestige-pearl.webp", "/assets/cars/catalog-32/lv-7-prestige-pearl.webp 1920w"],
    ["/assets/cars/covers/cover-trail-x7-1920w.webp", "/assets/cars/covers/cover-trail-x7-960w.webp 960w"],
  ];
  for (const [source, expectedCandidate] of cases) {
    const srcSet = getResponsiveImageSrcSet(source);
    assert.ok(srcSet?.includes(expectedCandidate), `${source}: missing ${expectedCandidate}`);
    for (const candidate of srcSet.split(", ")) {
      const path = candidate.split(" ")[0];
      assert.ok(path.startsWith("/assets/cars/"), `${source}: non-local candidate ${path}`);
      assert.ok(publicFileExists(path), `${source}: missing candidate ${path}`);
    }
  }
  assert.equal(getResponsiveImageSrcSet("https://example.com/vehicle.webp"), undefined);
  assert.equal(getResponsiveImageSrcSet("/assets/cars/lv-sport-gt.webp"), undefined);
});

test("homepage film is intersection-gated and never autoplays on mount", () => {
  const source = readSource("../components/home/HomeCampaignSection.tsx");
  assert.match(source, /preload="none"/);
  assert.match(source, /IntersectionObserver/);
  assert.match(source, /prefers-reduced-motion: reduce/);
  assert.match(source, /saveData/);
  assert.match(source, /userPausedRef/);
  assert.doesNotMatch(source, /\sautoPlay(?:\s|=|>)/);
});

test("homepage film removes floating icons but keeps click and keyboard controls", () => {
  const source = readSource("../components/home/HomeCampaignSection.tsx");
  assert.doesNotMatch(source, /absolute bottom-3 right-3/);
  assert.doesNotMatch(source, /<(?:Pause|Play|Volume2|VolumeX)\b/);
  assert.match(source, /onClick=\{togglePlay\}/);
  assert.match(source, /onKeyDown=\{handleFilmKeyDown\}/);
  assert.match(source, /event.key === "Enter" \|\| event.key === " "/);
  assert.match(source, /event.key.toLowerCase\(\) === "m"/);
  assert.match(source, /aria-keyshortcuts="Enter Space M"/);
  assert.match(source, /focus-visible:ring-2/);
});

test("homepage sections consume the shared catalog instead of duplicate fetches", () => {
  const shell = readSource("../components/storefront/StorefrontShell.tsx");
  assert.match(shell, /vehiclesStatus/);
  assert.match(shell, /setVehiclesStatus\("ready"\)/);
  assert.match(shell, /setVehiclesStatus\("error"\)/);
  for (const path of ["../components/home/HomeLineup.tsx", "../components/home/HomeCostCalculator.tsx"]) {
    const source = readSource(path);
    assert.match(source, /useStorefront/);
    assert.match(source, /vehiclesStatus/);
    assert.doesNotMatch(source, /"\/vehicles\?limit=50"/);
  }
});

test("trade-in loads the Blob client only inside the upload pipeline", () => {
  const source = readSource("../app/(storefront)/trade-in/page.tsx");
  assert.doesNotMatch(source, /import\s*\{\s*upload\s*\}\s*from\s*"@vercel\/blob\/client"/);
  assert.match(source, /await import\("@vercel\/blob\/client"\)/);
});

test("metadata and page bodies share request-scoped server fetches", () => {
  const vehicle = readSource("../app/(storefront)/vehicles/[slug]/page.tsx");
  assert.match(vehicle, /import \{ cache \} from "react"/);
  assert.match(vehicle, /const getVehicle = cache\(/);
  assert.doesNotMatch(vehicle, /cache\(async \(slug: string\) => getVehicle/);
  const cms = readSource("../app/(storefront)/cms/[slug]/page.tsx");
  assert.match(cms, /import \{ cache \} from "react"/);
  assert.match(cms, /const getCmsPage = cache\(/);
});

test("CSV extraction preserves escaping and formula-injection protection", () => {
  const csv = serializeCsv(["A", "B"], [["=1+1", "x,\"y\""], ["ok", "-2"]]);
  assert.equal(csv, "A,B\r\n'=1+1,\"x,\"\"y\"\"\"\r\nok,'-2");
  const admin = readSource("../app/admin/page.tsx");
  assert.match(admin, /import \{ downloadCsvFile \} from "@\/lib\/csv"/);
  assert.doesNotMatch(admin, /@\/app\/seller\/_shared/);
  assert.doesNotMatch(readSource("../app/seller/_shared.tsx"), /export function downloadCsvFile/);
});

test("dialog film waits for Save-Data before metadata or autoplay", () => {
  const source = readSource("../components/storefront/IntroFilmPanel.tsx");
  assert.match(source, /saveData === false \? "metadata" : "none"/);
  assert.match(source, /reducedMotion === false && saveData === false/);
  assert.doesNotMatch(source, /preload="auto"/);
});

test("local photo mode opts out of GLB preload and idle warmup", () => {
  const source = readSource("../components/vehicles/PaintStage3D.tsx");
  assert.match(source, /viewMode === "3d" && !GLB_MODEL_CONFIG\[slug\]\?\.useParametric/);
  assert.match(source, /!interactiveAvailable \|\| viewMode !== "3d"/);
  assert.match(source, /\[interactiveAvailable, slug, viewMode\]/);
});

test("reduced motion disables global smooth scrolling", () => {
  const source = readSource("../app/globals.css");
  assert.match(source, /@media \(prefers-reduced-motion: reduce\)[\s\S]*html,\s*body\s*\{\s*scroll-behavior: auto;/);
});

test("vehicle listing and detail routes use ISR revalidate=60 with cached fetches", () => {
  const listing = readSource("../app/(storefront)/vehicles/page.tsx");
  assert.match(listing, /export const revalidate = 60;/);
  assert.doesNotMatch(listing, /force-dynamic/);
  // Static/ISR listing: no per-request searchParams or dynamic APIs in the page module.
  assert.doesNotMatch(listing, /searchParams/);
  assert.doesNotMatch(listing, /\bcookies\s*\(/);
  assert.doesNotMatch(listing, /\bheaders\s*\(/);
  assert.match(listing, /next:\s*\{\s*revalidate:\s*60\s*\}/);
  // One SSR round-trip: the list request opts into combined review summaries.
  assert.match(listing, /qs\.set\("includeReviewSummary", "1"\)/);
  assert.match(listing, /apiFetch<\{[\s\S]*?reviewSummaries\?: unknown;[\s\S]*?\}>\(`\/vehicles\?\$\{qs\}`, \{\s*next:\s*\{\s*revalidate:\s*60\s*\},\s*\}\)/);
  // The interactive filter lives in a client component fed by the prerendered catalog.
  const catalog = readSource("../components/vehicles/VehiclesCatalog.tsx");
  assert.match(listing, /<VehiclesCatalog vehicles=\{vehicles\} reviewAggregates=\{reviewAggregateRecord\} loadError=\{loadError\} \/>/);
  assert.match(catalog, /^"use client";/);
  assert.match(catalog, /useState<VehicleFilter>\(EMPTY_VEHICLE_FILTER\)/);
  assert.match(catalog, /window\.addEventListener\("popstate"/);

  const detail = readSource("../app/(storefront)/vehicles/[slug]/page.tsx");
  assert.match(detail, /export const revalidate = 60;/);
  assert.doesNotMatch(detail, /force-dynamic/);
  assert.match(detail, /\/vehicles\/\$\{slug\}[\s\S]{0,80}next:\s*\{\s*revalidate:\s*60\s*\}/);
  assert.match(detail, /\/promotions\?modelId=\$\{vehicle\.id\}[\s\S]{0,80}next:\s*\{\s*revalidate:\s*60\s*\}/);
});
