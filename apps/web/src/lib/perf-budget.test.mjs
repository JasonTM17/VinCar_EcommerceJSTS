import test from "node:test";
import assert from "node:assert/strict";
import {
  PERF_BUDGETS,
  budgetKbForGroup,
  computeFirstLoadReport,
  entryChunksForRoute,
  formatKb,
  formatPerfReport,
  normalizeChunkPath,
  normalizeRoutePath,
  parseClientReferenceManifest,
  routeChunksFromAppBuildManifest,
  routeChunksFromBuildManifest,
  routeChunksFromClientReferenceManifests,
  routeGroup,
  sharedChunksFromBuildManifest,
} from "./perf-budget.ts";

const KB = 1024;

const appBuildManifest = {
  pages: {
    "/layout": ["static/chunks/root.js"],
    "/page": ["/_next/static/chunks/root.js", "static/chunks/home.js"],
    "/(storefront)/vehicles/[slug]/page": ["static/chunks/vehicle.js"],
    "/admin/layout": ["static/chunks/admin-root.js"],
    "/admin/page": ["static/chunks/admin.js"],
    "/seller/orders/page": ["static/chunks/seller.js"],
    "/_not-found/page": ["static/chunks/not-found.js"],
  },
  polyfillFiles: ["static/chunks/poly.js"],
  rootMainFiles: ["static/chunks/root.js", "static/chunks/runtime.js"],
};

const buildManifest = {
  polyfillFiles: ["static/chunks/poly.js"],
  rootMainFiles: ["static/chunks/root.js", "static/chunks/runtime.js"],
  pages: { "/_app": [] },
};

// Shared base = poly 10 + root 20 + runtime 30 = 60 KB.
const baseSizes = {
  "static/chunks/poly.js": 10 * KB,
  "static/chunks/root.js": 20 * KB,
  "static/chunks/runtime.js": 30 * KB,
  "static/chunks/home.js": 40 * KB,
  "static/chunks/vehicle.js": 50 * KB,
  "static/chunks/admin.js": 100 * KB,
  "static/chunks/seller.js": 80 * KB,
  "static/chunks/not-found.js": 5 * KB,
  "static/chunks/admin-root.js": 12 * KB,
};

const routesByPath = (specs) => Object.fromEntries(specs.map((spec) => [spec.route, spec.chunks]));

test("budgets expose calibrated storefront/admin/shared/chunk limits", () => {
  assert.deepEqual(PERF_BUDGETS, {
    storefrontRouteKb: 350,
    privilegedRouteKb: 600,
    sharedBaseKb: 220,
    singleChunkKb: 220,
  });
  assert.equal(formatKb(1536), "1.5");
});

test("route and chunk path normalization handles public, grouped app, and /_next forms", () => {
  assert.equal(normalizeRoutePath("/"), "/");
  assert.equal(normalizeRoutePath("/page"), "/");
  assert.equal(normalizeRoutePath("/(storefront)/page"), "/");
  assert.equal(normalizeRoutePath("/(storefront)/page/"), "/");
  assert.equal(normalizeRoutePath("/admin/page"), "/admin");
  assert.equal(normalizeRoutePath("/admin/analytics/page"), "/admin/analytics");
  assert.equal(normalizeRoutePath("/(storefront)/vehicles/[slug]/page"), "/vehicles/[slug]");
  assert.equal(normalizeRoutePath("/(storefront)/page"), "/");
  assert.equal(normalizeRoutePath("/seller/orders/page"), "/seller/orders");
  assert.equal(normalizeRoutePath("/(group)/admin/page"), "/admin");
  assert.equal(normalizeRoutePath(""), "/");

  assert.equal(normalizeChunkPath("/_next/static/chunks/a.js"), "static/chunks/a.js");
  assert.equal(normalizeChunkPath("static/chunks/a.js"), "static/chunks/a.js");
  assert.equal(normalizeChunkPath("./static/chunks/a.js"), "static/chunks/a.js");
  assert.equal(normalizeChunkPath("  "), "");

  assert.equal(routeGroup("/"), "storefront");
  assert.equal(routeGroup("/vehicles/[slug]"), "storefront");
  assert.equal(routeGroup("/admin"), "admin");
  assert.equal(routeGroup("/admin/marketing"), "admin");
  assert.equal(routeGroup("/seller/orders"), "seller");
  assert.equal(routeGroup("/_not-found"), "system");
  assert.equal(budgetKbForGroup("storefront"), 350);
  assert.equal(budgetKbForGroup("admin"), 600);
  assert.equal(budgetKbForGroup("seller"), 600);
  assert.equal(budgetKbForGroup("system"), 350);
});

test("manifest parsers extract shared/route chunks and filter layouts and unknown shapes", () => {
  assert.deepEqual(sharedChunksFromBuildManifest(appBuildManifest), [
    "static/chunks/poly.js",
    "static/chunks/root.js",
    "static/chunks/runtime.js",
  ]);
  assert.deepEqual(sharedChunksFromBuildManifest(null), []);
  assert.deepEqual(sharedChunksFromBuildManifest({ rootMainFiles: [5, "", "/_next/static/chunks/a.js"] }), [
    "static/chunks/a.js",
  ]);

  assert.deepEqual(routesByPath(routeChunksFromAppBuildManifest(appBuildManifest)), {
    "/": ["static/chunks/home.js", "static/chunks/root.js"],
    "/vehicles/[slug]": ["static/chunks/vehicle.js"],
    "/admin": ["static/chunks/admin.js"],
    "/seller/orders": ["static/chunks/seller.js"],
    "/_not-found": ["static/chunks/not-found.js"],
  });
  assert.deepEqual(routeChunksFromAppBuildManifest({ pages: { "/layout": ["x.js"] } }), []);
  assert.deepEqual(routeChunksFromAppBuildManifest(undefined), []);

  assert.deepEqual(
    routesByPath(
      routeChunksFromBuildManifest({
        pages: {
          "/_app": ["static/chunks/app.js"],
          "/_error": ["static/chunks/error.js"],
          "/finance": ["static/chunks/finance.js"],
          "/admin": ["static/chunks/admin.js"],
          "/empty": [],
        },
      }),
    ),
    {
      "/finance": ["static/chunks/finance.js"],
      "/admin": ["static/chunks/admin.js"],
    },
  );
});

test("computeFirstLoadReport sums deduped base + route gzip sizes and passes the baseline fixture", () => {
  const report = computeFirstLoadReport({
    appBuildManifest,
    buildManifest,
    gzipBytes: baseSizes,
    rawBytes: { "static/chunks/poly.js": 40 * KB, "static/chunks/home.js": 100 * KB },
  });
  assert.equal(report.passed, true);
  assert.deepEqual(report.violations, []);
  assert.equal(report.shared.chunkCount, 3);
  assert.equal(report.shared.gzipBytes, 60 * KB);
  assert.equal(report.shared.status, "PASS");

  const byRoute = Object.fromEntries(report.routes.map((row) => [row.route, row]));
  assert.equal(Object.keys(byRoute).length, 5);
  assert.equal(byRoute["/"].group, "storefront");
  assert.equal(byRoute["/"].gzipBytes, 100 * KB);
  assert.equal(byRoute["/"].chunkCount, 4); // root deduped against base
  assert.equal(byRoute["/"].budgetKb, 350);
  assert.equal(byRoute["/"].status, "PASS");
  assert.equal(byRoute["/"].rawBytes, 140 * KB);
  assert.equal(byRoute["/vehicles/[slug]"].gzipBytes, 110 * KB);
  assert.equal(byRoute["/admin"].group, "admin");
  assert.equal(byRoute["/admin"].gzipBytes, 160 * KB);
  assert.equal(byRoute["/admin"].budgetKb, 600);
  assert.equal(byRoute["/seller/orders"].group, "seller");
  assert.equal(byRoute["/seller/orders"].gzipBytes, 140 * KB);
  assert.equal(byRoute["/_not-found"].group, "system");
  assert.equal(byRoute["/_not-found"].gzipBytes, 65 * KB);

  assert.equal(report.chunks[0].chunk, "static/chunks/admin.js");
  assert.equal(report.chunks[0].status, "PASS");

  const table = formatPerfReport(report);
  assert.match(table, /Shared base: 60\.0 KB gzip \(3 chunks, budget 220 KB\) PASS/);
  assert.match(table, /RESULT: PASS/);
  assert.match(table, /\/admin\s+admin/);
});

test("storefront and admin/seller route budgets are enforced separately", () => {
  const gzipBytes = {
    ...baseSizes,
    "static/chunks/home.js": 150 * KB,
    "static/chunks/home-2.js": 150 * KB,
  };
  const report = computeFirstLoadReport({
    appBuildManifest: {
      ...appBuildManifest,
      pages: {
        ...appBuildManifest.pages,
        "/page": ["static/chunks/home.js", "static/chunks/home-2.js"],
      },
    },
    buildManifest,
    gzipBytes,
  });
  const byRoute = Object.fromEntries(report.routes.map((row) => [row.route, row]));
  // 60 base + 300 route chunks = 360 KB > 350 KB storefront budget.
  assert.equal(byRoute["/"].gzipBytes, 360 * KB);
  assert.equal(byRoute["/"].status, "FAIL");
  // 60 base + 100 route = 160 KB <= 600 KB admin budget.
  assert.equal(byRoute["/admin"].gzipBytes, 160 * KB);
  assert.equal(byRoute["/admin"].status, "PASS");
  assert.equal(report.passed, false);
  assert.ok(report.violations.some((violation) => violation.scope === "route" && violation.target === "/"));
  assert.equal(
    report.violations.some((violation) => violation.scope === "chunk"),
    false,
    "each chunk stays under the single-chunk cap",
  );
  assert.match(formatPerfReport(report), /RESULT: FAIL/);
});

test("shared base and single-chunk budgets are enforced independently", () => {
  const sharedReport = computeFirstLoadReport({
    appBuildManifest,
    buildManifest,
    gzipBytes: {
      ...baseSizes,
      "static/chunks/poly.js": 80 * KB,
      "static/chunks/root.js": 80 * KB,
      "static/chunks/runtime.js": 70 * KB,
    },
  });
  assert.equal(sharedReport.shared.gzipBytes, 230 * KB);
  assert.equal(sharedReport.shared.status, "FAIL");
  assert.equal(sharedReport.passed, false);
  assert.ok(sharedReport.violations.some((violation) => violation.scope === "shared"));

  const chunkReport = computeFirstLoadReport({
    appBuildManifest,
    buildManifest,
    gzipBytes: {
      ...baseSizes,
      "static/chunks/home.js": 230 * KB,
    },
  });
  const homeRow = chunkReport.routes.find((row) => row.route === "/");
  assert.equal(homeRow.status, "PASS"); // 290 KB <= 350 KB route budget
  const bigChunk = chunkReport.chunks.find((chunk) => chunk.chunk === "static/chunks/home.js");
  assert.equal(bigChunk.status, "FAIL");
  assert.ok(chunkReport.violations.some((violation) => violation.scope === "chunk"));
  assert.equal(chunkReport.passed, false);
});

test("missing chunk sizes fail the route and are reported without inflating the total", () => {
  const report = computeFirstLoadReport({
    appBuildManifest: {
      ...appBuildManifest,
      pages: { "/page": ["static/chunks/home.js", "static/chunks/missing.js"] },
    },
    buildManifest,
    gzipBytes: baseSizes,
  });
  const home = report.routes.find((row) => row.route === "/");
  assert.equal(home.status, "FAIL");
  assert.deepEqual(home.missingChunks, ["static/chunks/missing.js"]);
  assert.equal(home.gzipBytes, 100 * KB);
  assert.equal(report.passed, false);
  assert.ok(report.violations.some((violation) => violation.message.includes("static/chunks/missing.js")));
});

test("empty route manifests produce a manifest violation rather than a false PASS", () => {
  const report = computeFirstLoadReport({
    appBuildManifest: { pages: { "/layout": ["static/chunks/root.js"] } },
    buildManifest: { rootMainFiles: ["static/chunks/root.js"] },
    gzipBytes: baseSizes,
  });
  assert.deepEqual(report.routes, []);
  assert.equal(report.passed, false);
  assert.ok(report.violations.some((violation) => violation.scope === "manifest"));
});

test("parseClientReferenceManifest and routeChunksFromClientReferenceManifests feed the Turbopack fallback", () => {
  const source = [
    "globalThis.__RSC_MANIFEST = globalThis.__RSC_MANIFEST || {};",
    'globalThis.__RSC_MANIFEST["/(storefront)/page"] = ' +
      JSON.stringify({
        entryJSFiles: {
          "[project]/apps/web/src/app/layout": ["static/chunks/layout.js"],
          "[project]/apps/web/src/app/(storefront)/page": [
            "/static/chunks/layout.js",
            "/_next/static/chunks/home.js",
          ],
        },
      }) +
      ";",
  ].join("\n");
  const parsed = parseClientReferenceManifest(source);
  assert.ok(parsed);
  assert.equal(parsed.routeKey, "/(storefront)/page");
  assert.deepEqual(entryChunksForRoute(parsed), ["static/chunks/home.js", "static/chunks/layout.js"]);
  assert.deepEqual(routeChunksFromClientReferenceManifests([parsed, null, undefined]), [
    { route: "/", chunks: ["static/chunks/home.js", "static/chunks/layout.js"] },
  ]);

  const systemSource =
    'globalThis.__RSC_MANIFEST = globalThis.__RSC_MANIFEST || {};\n' +
    'globalThis.__RSC_MANIFEST["/_not-found/page"] = ' +
    JSON.stringify({
      entryJSFiles: {
        "[project]/apps/web/src/app/layout": ["static/chunks/layout.js"],
        "[project]/apps/web/src/app/not-found": ["static/chunks/not-found.js"],
      },
    }) +
    ";";
  const system = parseClientReferenceManifest(systemSource);
  assert.ok(system);
  // No exact "app/_not-found/page" entry: falls back to the union of entries.
  assert.deepEqual(entryChunksForRoute(system), ["static/chunks/layout.js", "static/chunks/not-found.js"]);

  assert.equal(parseClientReferenceManifest("not a manifest"), null);
  assert.equal(parseClientReferenceManifest(42), null);
  assert.equal(parseClientReferenceManifest('globalThis.__RSC_MANIFEST["/x/page"] = {bad;'), null);

  const report = computeFirstLoadReport({
    buildManifest,
    routeChunks: routeChunksFromClientReferenceManifests([parsed]),
    gzipBytes: {
      "static/chunks/poly.js": 10 * KB,
      "static/chunks/root.js": 20 * KB,
      "static/chunks/runtime.js": 30 * KB,
      "static/chunks/layout.js": 20 * KB,
      "static/chunks/home.js": 40 * KB,
    },
  });
  assert.equal(report.passed, true);
  assert.equal(report.routes.length, 1);
  assert.equal(report.routes[0].route, "/");
  assert.equal(report.routes[0].gzipBytes, 120 * KB);
});
