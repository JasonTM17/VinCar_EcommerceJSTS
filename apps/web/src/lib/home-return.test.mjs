import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("every error boundary uses Next 16 retry and offers a way back to the homepage", () => {
  const files = [
    "../app/global-error.tsx",
    "../app/error.tsx",
    "../app/(storefront)/error.tsx",
    "../app/admin/error.tsx",
  ];
  for (const file of files) {
    const source = read(file);
    assert.match(source, /\bretry\b/, `${file} wires retry`);
    assert.doesNotMatch(source, /\breset\s*\(/, `${file} must not call the removed reset()`);
    assert.doesNotMatch(source, /\breset\s*:/, `${file} must not type a removed reset prop`);
    assert.match(source, /href="\/"/, `${file} links back to the homepage`);
  }
  const globalError = read("../app/global-error.tsx");
  assert.match(globalError, /import "\.\/globals\.css"/, "global-error loads global styles itself");
});

test("both 404 pages keep a clear, touch-sized route back to the homepage", () => {
  for (const file of ["../app/not-found.tsx", "../app/(storefront)/not-found.tsx"]) {
    const source = read(file);
    assert.match(source, /href="\/"/, `${file} has home link`);
    assert.match(source, /Về trang chủ/, `${file} labels the home link`);
    assert.match(source, /min-h-11/, `${file} home controls reach 44px`);
    assert.match(source, /focus-visible:ring-2/, `${file} home controls keep a focus ring`);
  }
});

test("admin and seller gates never trap the user without a home escape", () => {
  const sellerGuard = read("../app/seller/SellerGuard.tsx");
  assert.ok((sellerGuard.match(/href="\/"/g) ?? []).length >= 3, "anonymous, forbidden and error seller states link home");
  const adminShell = read("../components/admin/AdminShell.tsx");
  assert.ok((adminShell.match(/href="\/"/g) ?? []).length >= 2, "admin verification error and shell link home");
  const adminError = read("../app/admin/error.tsx");
  assert.match(adminError, /href="\/"/, "admin error boundary links home");
});

test("guided finder CTA on the homepage performs a hard navigation to /recommend", () => {
  const purchasePath = read("../components/home/PurchasePath.tsx");
  assert.match(purchasePath, /<a href="\/recommend"/);
  assert.doesNotMatch(purchasePath, /<Link href="\/recommend"/);
});

test("header home controls are touch-sized, labelled and keyboard-contained on mobile", () => {
  const header = read("../components/common/Header.tsx");
  assert.match(header, /<Link href="\/" className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-2"/);
  assert.match(header, /id="mobile-nav"/);
  assert.match(header, /aria-controls="mobile-nav"/);
  assert.match(header, /overlay\.narrowOpen \? "Đóng menu" : "Mở menu"/);
  assert.match(header, /aria-current=\{pathname === "\/" \? "page" : undefined\}/);
  assert.match(header, /narrowOpen \? "Đóng menu"/);
  assert.match(header, /menuToggleRef\.current\?\.focus\(\)/);
  assert.match(header, /max-h-\[calc\(100dvh-3\.5rem\)\] overflow-y-auto border-t/);
  assert.doesNotMatch(header, /\{overlay\.narrowOpen && \(\s*<nav/, "mega panel state must not stack the narrow nav");
});

test("seller shell keeps a direct home link outside the antd Menu and never nests Link inside menu items", () => {
  const shared = read("../app/seller/_shared.tsx");
  assert.match(shared, /\{ key: "\/", label: "Về cửa hàng" \}/);
  assert.doesNotMatch(shared, /\{ key: "[^"]+", label: <Link/);
  assert.match(shared, /aria-label="Về cửa hàng"/);
  assert.match(shared, /href="\/"[\s\S]{0,300}aria-label="Về cửa hàng"|aria-label="Về cửa hàng"[\s\S]{0,200}href="\/"/);
  assert.match(shared, /min-h-11 min-w-11/);
});

test("secondary home links keep accessible landmarks, names, targets and preserved return paths", () => {
  const brand = read("../components/common/BrandLogo.tsx");
  assert.match(brand, /alt=""/, "BrandLogo avoids double-announcing its name");
  const rootNotFound = read("../app/not-found.tsx");
  assert.match(rootNotFound, /<header[\s\S]*<BrandLogo \/>/);
  const adminNotFound = read("../app/admin/not-found.tsx");
  assert.match(adminNotFound, /href="\/"/);
  assert.match(read("../app/(storefront)/login/page.tsx"), /min-h-11 items-center rounded-full px-2 text-xs font-semibold text-\[#0066CC\]/);
  assert.match(read("../app/(storefront)/unsubscribe/page.tsx"), /min-h-11 items-center rounded-full/);
  assert.match(read("../components/common/Footer.tsx"), /<Link href="\/"/);
  assert.match(read("../app/vr/[dealerId]/page.tsx"), /href="\/"[\s\S]{0,120}target="_top"/);
  assert.match(read("../app/(storefront)/register/page.tsx"), /isSafeInternalPath/);
  assert.match(read("../app/(storefront)/service/page.tsx"), /window\.location|URLSearchParams/);
  assert.match(read("../app/(storefront)/trade-in/page.tsx"), /window\.location\.search/);
});

test("auth redirects clear expired tokens and preserve query strings", () => {
  const adminShell = read("../components/admin/AdminShell.tsx");
  assert.match(adminShell, /loggingOutRef\.current = true/);
  assert.match(adminShell, /loggingOutRef\.current\s*\? "\/login"/);
  assert.match(adminShell, /err\.status === 401[\s\S]{0,120}logout\(\)/);
  assert.match(adminShell, /window\.location\.search/);
  const sellerGuard = read("../app/seller/SellerGuard.tsx");
  assert.match(sellerGuard, /"unauthorized"/);
  assert.match(sellerGuard, /err\.status === 401[\s\S]{0,320}logout\(\)/);
  assert.match(sellerGuard, /window\.location\.search/);
  assert.match(sellerGuard, /Phiên đăng nhập đã hết hạn/);
});

test("homepage anchors clear the two-row sticky header on desktop and stay single min-h declarations", () => {
  for (const file of [
    "../components/storefront/CatalogShowcase.tsx",
    "../components/home/HomeLineup.tsx",
    "../components/home/HomeChargingNetwork.tsx",
    "../components/home/HomeCostCalculator.tsx",
    "../components/home/HomePillars.tsx",
    "../components/home/Home3DShowcase.tsx",
  ]) {
    assert.match(read(file), /scroll-mt-16[\s\S]*?lg:scroll-mt-\[7rem\]/, `${file} anchor clears the sticky header`);
  }
  const home3d = read("../components/home/Home3DShowcase.tsx");
  assert.doesNotMatch(home3d, /min-h-\[clamp\([^\]]+\)\]\s+min-h-\[380px\]/, "no competing min-h-* utilities");
  assert.match(home3d, /if \(!stageRequested\) return;/, "color preloads wait for the 3D section to approach");
  assert.match(home3d, /h-11 w-11 rounded-full/, "homepage color swatches reach 44px");
  const colorStage = read("../components/vehicles/ColorStage.tsx");
  assert.match(colorStage, /loading=\{loading\}/);
  assert.match(colorStage, /decoding=\{decoding\}/);
  assert.match(colorStage, /loading = "lazy"/);
});

test("async storefront simulations cancel stale responses on input changes", () => {
  const onRoad = read("../app/(storefront)/on-road/page.tsx");
  assert.match(onRoad, /function cancelSimulation\(\)/);
  assert.match(onRoad, /simReqRef\.current \+= 1/);
  assert.match(onRoad, /requestId === simReqRef\.current/);
  assert.match(onRoad, /if \(result \|\| loading\)/);
  assert.match(onRoad, /cancelSimulation\(\);[\s\S]{0,160}toggleOption|cancelSimulation\(\);[\s\S]{0,40}setOptionIds/s);
});
