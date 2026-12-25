import assert from "node:assert/strict";
import test from "node:test";

const { default: nextConfig } = await import("../../next.config.mjs");

test("security headers cover every route with the hardened set", async () => {
  assert.equal(typeof nextConfig.headers, "function", "next.config must expose a headers() source");
  const rules = await nextConfig.headers();
  assert.ok(Array.isArray(rules) && rules.length > 0, "headers() must return at least one source rule");

  const catchAll = rules.find((rule) => rule.source === "/:path*");
  assert.ok(catchAll, "a catch-all /:path* source must cover storefront, admin and seller routes");

  const byKey = new Map(catchAll.headers.map((h) => [h.key, h.value]));
  assert.equal(byKey.get("X-Content-Type-Options"), "nosniff");
  assert.equal(byKey.get("X-Frame-Options"), "DENY");
  assert.equal(byKey.get("Referrer-Policy"), "no-referrer");
  assert.ok(byKey.get("Permissions-Policy")?.includes("camera=()"), "Permissions-Policy must disable camera");

  const csp = byKey.get("Content-Security-Policy");
  assert.ok(csp, "a Content-Security-Policy header is required while the session token sits in localStorage");
  assert.ok(csp.includes("default-src 'self'"), "CSP default-src");
  assert.ok(csp.includes("frame-ancestors 'none'"), "CSP must forbid framing on the catch-all");
  assert.ok(csp.includes("frame-src 'self' https:"), "CSP frame-src must allow the same-origin /vr embed and https 360 tours");
  assert.ok(csp.includes("connect-src 'self'"), "CSP connect-src must include self");
  assert.ok(!csp.includes("connect-src *"), "connect-src must not be wide open");
});

test("the /recommend page may use the microphone (voice search) while the catch-all locks it", async () => {
  const rules = await nextConfig.headers();
  const catchAll = rules.find((rule) => rule.source === "/:path*");
  const catchAllPolicy = new Map(catchAll.headers.map((h) => [h.key, h.value])).get("Permissions-Policy");
  assert.ok(catchAllPolicy?.includes("microphone=()"), "catch-all must deny the microphone");

  // Later rules win per key on matching paths, so /recommend must come after.
  const recommendIndex = rules.findIndex((rule) => rule.source === "/recommend");
  assert.ok(recommendIndex > rules.findIndex((rule) => rule.source === "/:path*"), "/recommend rule must come after /:path*");
  const recommendPolicy = new Map(rules[recommendIndex].headers.map((h) => [h.key, h.value])).get("Permissions-Policy");
  assert.ok(recommendPolicy?.includes("microphone=(self)"), "/recommend must allow microphone for itself");
  assert.ok(recommendPolicy?.includes("camera=()"), "/recommend must still deny the camera");
});

test("the /vr/:path* embed stage is frameable same-origin only", async () => {
  const rules = await nextConfig.headers();
  // Next.js header precedence: for the same key on matching paths, the LAST rule wins,
  // so the /vr rule must come after the catch-all.
  const catchAllIndex = rules.findIndex((rule) => rule.source === "/:path*");
  const vrIndex = rules.findIndex((rule) => rule.source === "/vr/:path*");
  assert.ok(vrIndex > catchAllIndex, "/vr/:path* rule must come after /:path* to override it");

  const vr = rules[vrIndex];
  const byKey = new Map(vr.headers.map((h) => [h.key, h.value]));
  assert.equal(byKey.get("X-Frame-Options"), "SAMEORIGIN", "VR stage may be framed by our own origin only");
  const csp = byKey.get("Content-Security-Policy");
  assert.ok(csp.includes("frame-ancestors 'self'"), "VR stage CSP must allow same-origin framing");
  assert.ok(!csp.includes("frame-ancestors 'none'"), "VR stage must not inherit the catch-all frame ban");
  // The embed stage still needs the full pipeline (GLB fetch, WASM, workers).
  assert.ok(csp.includes("'wasm-unsafe-eval'"), "VR stage keeps the WebGL pipeline CSP");
  assert.ok(csp.includes("worker-src 'self' blob:"), "VR stage keeps blob workers");
});

test("self-hosted media under /assets is cacheable with a bounded freshness window", async () => {
  const rules = await nextConfig.headers();
  const assets = rules.find((rule) => rule.source === "/assets/:path*");
  assert.ok(assets, "/assets/:path* cache rule must exist");
  const cacheControl = new Map(assets.headers.map((h) => [h.key, h.value])).get("Cache-Control");
  assert.ok(cacheControl?.includes("public"));
  assert.match(cacheControl ?? "", /max-age=\d+/);
  assert.ok(cacheControl?.includes("stale-while-revalidate"));
});

test("CSP connect-src whitelists the configured API origin without its path", async () => {
  const rules = await nextConfig.headers();
  const csp = rules[0].headers.find((h) => h.key === "Content-Security-Policy").value;
  const connectSrc = csp.split(";").map((part) => part.trim()).find((part) => part.startsWith("connect-src"));
  assert.ok(connectSrc, "connect-src directive present");
  const origins = connectSrc.split(/\s+/).slice(1);
  for (const origin of origins) {
    if (origin === "'self'" || origin === "blob:") continue;
    assert.match(origin, /^https?:\/\/[^/]+$/, `connect-src entry ${origin} must be a bare origin`);
  }
  const expected = process.env.NEXT_PUBLIC_API_URL ? new URL(process.env.NEXT_PUBLIC_API_URL).origin : "http://localhost:4000";
  assert.ok(
    connectSrc.includes(expected),
    `connect-src must include the API origin ${expected}`,
  );
});

test("CSP permits the WebGL pipeline: WASM decoders, blob workers and blob textures", async () => {
  const rules = await nextConfig.headers();
  const csp = rules[0].headers.find((h) => h.key === "Content-Security-Policy").value;
  const directives = new Map(
    csp.split(";").map((part) => part.trim()).map((part) => {
      const tokens = part.split(/\s+/);
      return [tokens[0], tokens.slice(1)];
    }),
  );
  const scriptSrc = directives.get("script-src") ?? [];
  assert.ok(
    scriptSrc.includes("'wasm-unsafe-eval'"),
    "script-src must allow WebAssembly instantiation for the Draco/meshopt GLB decoders",
  );
  assert.ok(!scriptSrc.includes("'unsafe-eval'"), "script-src must not open full eval");
  const connectSrc = directives.get("connect-src") ?? [];
  assert.ok(connectSrc.includes("blob:"), "connect-src must allow blob: for GLB texture fetches");
  const imgSrc = directives.get("img-src") ?? [];
  assert.ok(imgSrc.includes("blob:"), "img-src must allow blob: object URLs for decoded GLB textures");
  const workerSrc = directives.get("worker-src") ?? [];
  assert.ok(workerSrc.includes("blob:"), "worker-src must allow blob: decoder workers");
});
