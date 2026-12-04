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
  assert.ok(csp.includes("frame-ancestors 'none'"), "CSP must forbid framing");
  assert.ok(csp.includes("connect-src 'self'"), "CSP connect-src must include self");
  assert.ok(!csp.includes("connect-src *"), "connect-src must not be wide open");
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
