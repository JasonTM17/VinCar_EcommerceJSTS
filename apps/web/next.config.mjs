import path from "node:path";
import { fileURLToPath } from "node:url";

const dirname = path.dirname(fileURLToPath(import.meta.url));

// The API origin the browser connects to — CSP connect-src takes origins
// only, so the /api/v1 path segment is stripped.
function apiOrigin() {
  const raw = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api/v1";
  try {
    return new URL(raw).origin;
  } catch {
    return "http://localhost:4000";
  }
}

// Interim hardening while the session token still lives in localStorage
// (the httpOnly-cookie migration is a documented follow-up). script-src keeps
// 'unsafe-inline' because Next.js serializes hydration data into inline boot
// scripts and there is no per-request nonce pipeline yet; style-src keeps it
// for antd's CSS-in-JS. The meaningful rails here: external script injection
// is blocked, framing is denied everywhere EXCEPT the /vr/:path* embed stage
// (allowed same-origin only, see the dedicated rule below), and connect-src
// whitelists the exact API origin a token thief could exfiltrate to.
function contentSecurityPolicy(frameAncestors = "'none'") {
  return [
    "default-src 'self'",
    "base-uri 'self'",
    `frame-ancestors ${frameAncestors}`,
    "form-action 'self'",
    "object-src 'none'",
    // The Showroom VR dialog embeds a dealer's vrUrl: the in-app /vr/<id> stage
    // (same-origin) or an external https 360-tour provider. NOTE: bare https:
    // deliberately allows ANY https host as a frame source — vrUrl is
    // admin-controlled and scheme-validated (server + client), so narrow to
    // specific provider hosts here if that ever changes.
    "frame-src 'self' https:",
    // https://vercel.com is the Vercel Blob client-upload data plane: trade-in
    // photo bytes travel browser → that API directly (never through this
    // server), so the exact host is whitelisted next to the app API origin.
    `connect-src 'self' blob: ${apiOrigin()} https://vercel.com`,
    "img-src 'self' data: blob: https:",
    // 'wasm-unsafe-eval' (not 'unsafe-eval') — the GLB viewer's Draco/meshopt
    // decoders instantiate WebAssembly; full JS eval stays blocked in prod/test.
    // React dev-mode callstack reconstruction requires 'unsafe-eval' only in dev.
    process.env.NODE_ENV === "development"
      ? "script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval'"
      : "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    // three.js spawns decoder workers and fetches GLB textures through
    // blob: object URLs, so both directives whitelist the blob scheme.
    "worker-src 'self' blob:",
  ].join("; ");
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  async headers() {
    const headers = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      { key: "Content-Security-Policy", value: contentSecurityPolicy() },
    ];
    if (process.env.NODE_ENV === "production") {
      headers.push({ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" });
    }
    // One catch-all source: every storefront/admin/seller route is covered,
    // including routes added later without a headers update. The /vr/:path*
    // rule comes AFTER it on purpose: for matching paths the later rule wins
    // per key, so the VR stage may be framed same-origin while everything else
    // stays XFO DENY / frame-ancestors 'none'.
    return [
      { source: "/:path*", headers },
      {
        source: "/vr/:path*",
        headers: [
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Content-Security-Policy", value: contentSecurityPolicy("'self'") },

        ],
      },
      {
        // The AI "tìm xe bằng giọng nói" page records the mic via the Web
        // Speech API, so it needs microphone=(self). Every other route keeps
        // the catch-all microphone=() lockdown (later rules win per key).
        source: "/recommend",
        headers: [
          { key: "Permissions-Policy", value: "camera=(), microphone=(self), geolocation=()" },
        ],
      },
      {
        // Self-hosted brand/car media under /public: cache at the edge/browser
        // for repeat visits while still allowing a weekly refresh after updates.
        source: "/assets/:path*",
        headers: [
          { key: "Cache-Control", value: "public, max-age=604800, stale-while-revalidate=86400" },
        ],
      },
    ];
  },
  // Local E2E/dev access uses 127.0.0.1 as well as localhost. Next dev treats
  // those hosts as cross-origin and blocks its HMR/client dev resources unless
  // both are allowlisted, which leaves the page unhydrated in Playwright.
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  // Standalone output exists for the self-hosted Docker image. On Vercel it
  // conflicts with the build-output API (the nested monorepo path inside
  // .next/standalone breaks output collection), so it stays off there —
  // VERCEL=1 is set for every Vercel build, local prebuilt ones included.
  output: process.env.VERCEL ? undefined : "standalone",
  turbopack: {
    // pnpm monorepo: dependencies resolve through symlinks into the
    // workspace-root virtual store, so the root must be the repo root —
    // auto-detection fails in environments that build the app directory
    // without the lockfile-visible parent chain (e.g. Vercel CLI builds).
    root: path.join(dirname, "..", ".."),
  },
  images: {
    // Standalone output serves /public assets directly without the image
    // optimizer, so components use plain <img> with explicit width/height
    // (or aspect-ratio) instead of next/image.
    unoptimized: true,
  },
  // Don't advertise the framework in the x-powered-by response header.
  poweredByHeader: false,
  // Pre-rebrand vehicle URLs keep working: bookmarks, shared links and search
  // results for the legacy vf-* slugs permanently redirect to the lv-* routes.
  async redirects() {
    const legacyVehicleSlugs = [
      ["vf-3", "lv-mini-m4"],
      ["vf-5-plus", "lv-urban-c5"],
      ["vf-6", "lv-5-suv"],
      ["vf-7", "lv-sport-gt"],
      ["vf-8", "lv-sedan-s8"],
      ["vf-9", "lv-7-mpv"],
      ["vf-cargo", "lv-cargo-v9"],
    ];
    return legacyVehicleSlugs.map(([from, to]) => ({
      source: `/vehicles/${from}`,
      destination: `/vehicles/${to}`,
      permanent: true,
    }));
  },
};
export default nextConfig;
