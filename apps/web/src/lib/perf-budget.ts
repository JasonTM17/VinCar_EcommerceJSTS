/**
 * Pure performance budget model for the Next.js web build.
 *
 * The script `scripts/web-perf-budget.mjs` reads `apps/web/.next` after a
 * production build, gzip-sizes JS chunks with `zlib.gzipSync`, and feeds the
 * manifest + sizes into these functions. Everything here is filesystem-free
 * and unit-testable with fixture manifests.
 *
 * What counts as "first-load JS" per route:
 * - shared base: `polyfillFiles` + `rootMainFiles` from build-manifest (Next
 *   16 Turbopack also puts its runtime chunk in rootMainFiles)
 * - route chunks: the route's layout + page client entry chunks from
 *   `app-build-manifest.json` when present, or (Next 16 Turbopack builds that
 *   omit app-build-manifest.json) from each `page_client-reference-manifest.js`
 *   `entryJSFiles` entry. Chunks are normalized and deduped against the base.
 * - Budgets compare gzip bytes; raw sizes are informational only.
 *
 * Budget calibration — baseline measured 2026-12-30 by running
 * `node scripts/web-perf-budget.mjs` against the existing production build
 * artifacts in `apps/web/.next` (Next 16.4.5 Turbopack):
 * - shared base (polyfill + rootMainFiles): 168.5 KB gzip / 7 chunks
 * - public storefront routes: 188.9 KB min (/vr/[dealerId]) .. 246.8 KB max
 *   (root "/", 14 chunks; /vehicles/[slug] 243.0 KB, /register 219.6 KB)
 * - admin/seller routes: 356.1 KB min (/admin/[...missing]) .. 524.1 KB max
 *   (/admin/marketing, 19 chunks); typical dashboard pages are ~455-503 KB
 *   because admin/seller pull antd + editor vendor chunks
 * - largest single JS chunk: 188.4 KB gzip (static/chunks/3n_92wf0wns9n.js,
 *   admin/editor vendor chunk)
 *
 * Budgets below keep useful headroom over that baseline while catching
 * accidental bundle growth. Storefront and admin/seller are separate because
 * the authenticated dashboards legitimately ship antd; they must not mask
 * storefront regressions, and the storefront budget must not fail admin builds.
 */

export const PERF_BUDGETS = {
  /** Every public storefront route's first-load JS (gzip). */
  storefrontRouteKb: 350,
  /** Authenticated /admin and /seller routes' first-load JS (gzip). */
  privilegedRouteKb: 600,
  /** Shared base JS loaded by every route (gzip). */
  sharedBaseKb: 220,
  /** Largest individual emitted JS chunk (gzip). */
  singleChunkKb: 220,
} as const;

export type PerfBudgets = {
  storefrontRouteKb: number;
  privilegedRouteKb: number;
  sharedBaseKb: number;
  singleChunkKb: number;
};

export type RouteGroup = "storefront" | "admin" | "seller" | "system";

export type RouteChunkSpec = {
  route: string;
  chunks: string[];
};

export type PerfBudgetInput = {
  appBuildManifest?: unknown;
  buildManifest?: unknown;
  /**
   * Route chunk specs extracted from another source (e.g. Next 16 Turbopack
   * client-reference manifests). Takes precedence over manifest route maps.
   */
  routeChunks?: RouteChunkSpec[] | Record<string, string[]>;
  /** Gzip-compressed byte size keyed by chunk path. */
  gzipBytes: Record<string, number>;
  /** Optional raw byte sizes keyed by chunk path (informational). */
  rawBytes?: Record<string, number>;
};

export type PerfRouteRow = {
  route: string;
  group: RouteGroup;
  chunks: string[];
  chunkCount: number;
  gzipBytes: number;
  gzipKb: number;
  rawBytes: number;
  budgetKb: number;
  status: "PASS" | "FAIL";
  missingChunks: string[];
};

export type SharedBaseRow = {
  chunks: string[];
  chunkCount: number;
  gzipBytes: number;
  gzipKb: number;
  budgetKb: number;
  status: "PASS" | "FAIL";
  missingChunks: string[];
};

export type PerfChunkRow = {
  chunk: string;
  gzipBytes: number;
  gzipKb: number;
  budgetKb: number;
  status: "PASS" | "FAIL";
};

export type PerfViolation = {
  scope: "route" | "shared" | "chunk" | "manifest";
  target: string;
  message: string;
};

export type PerfReport = {
  budgets: PerfBudgets;
  shared: SharedBaseRow;
  routes: PerfRouteRow[];
  chunks: PerfChunkRow[];
  violations: PerfViolation[];
  passed: boolean;
};

export type ClientReferenceManifest = {
  routeKey: string;
  entryJSFiles: Record<string, string[]>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/** Normalizes a manifest/route path to a public route ("/", "/admin", ...). */
export function normalizeRoutePath(route: string): string {
  if (typeof route !== "string") return "/";
  const input = route.trim();
  if (!input) return "/";
  let path = input.startsWith("/") ? input : `/${input}`;
  // Drop Next route groups such as /(storefront) and collapse duplicate slashes.
  path = path.replace(/\/\([^/]+\)(?=\/|$)/g, "");
  path = path.replace(/\/{2,}/g, "/");
  if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  if (path.endsWith("/page")) path = path.slice(0, -"/page".length);
  return path || "/";
}

/** Normalizes chunk keys against "/_next/static/..." and "static/..." forms. */
export function normalizeChunkPath(chunk: string): string {
  if (typeof chunk !== "string") return "";
  let out = chunk.trim();
  out = out.replace(/^\.\//, "");
  out = out.replace(/^\/+/, "");
  out = out.replace(/^_next\//, "");
  return out;
}

export function routeGroup(route: string): RouteGroup {
  const path = normalizeRoutePath(route);
  if (path === "/admin" || path.startsWith("/admin/")) return "admin";
  if (path === "/seller" || path.startsWith("/seller/")) return "seller";
  if (path.startsWith("/_")) return "system";
  return "storefront";
}

export function budgetKbForGroup(group: RouteGroup, budgets: PerfBudgets = PERF_BUDGETS): number {
  if (group === "admin" || group === "seller") return budgets.privilegedRouteKb;
  return budgets.storefrontRouteKb;
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const chunk = normalizeChunkPath(item);
    if (chunk) out.push(chunk);
  }
  return out;
}

function sortedUnique(values: Iterable<string>): string[] {
  return Array.from(new Set(values)).sort((a, b) => a.localeCompare(b));
}

/** Shared chunks every route loads (polyfills + root main/runtime chunks). */
export function sharedChunksFromBuildManifest(manifest: unknown): string[] {
  if (!isRecord(manifest)) return [];
  return sortedUnique([...stringList(manifest.polyfillFiles), ...stringList(manifest.rootMainFiles)]);
}

function isPageRouteKey(key: string): boolean {
  const trimmed = key.trim();
  return trimmed === "/" || trimmed === "/page" || trimmed.endsWith("/page");
}

function mergeRouteSpecs(specs: RouteChunkSpec[]): RouteChunkSpec[] {
  const merged = new Map<string, Set<string>>();
  for (const spec of specs) {
    if (!spec || typeof spec.route !== "string") continue;
    const route = normalizeRoutePath(spec.route);
    const bucket = merged.get(route) ?? new Set<string>();
    for (const chunk of stringList(spec.chunks)) bucket.add(chunk);
    merged.set(route, bucket);
  }
  return Array.from(merged.entries())
    .map(([route, chunks]) => ({ route, chunks: Array.from(chunks).sort((a, b) => a.localeCompare(b)) }))
    .sort((a, b) => a.route.localeCompare(b.route));
}

/**
 * Parses Next `app-build-manifest.json`: `pages["/page" | "/admin/page"]`
 * maps app page entries to their client chunk lists. Layout keys are skipped.
 */
export function routeChunksFromAppBuildManifest(manifest: unknown): RouteChunkSpec[] {
  if (!isRecord(manifest) || !isRecord(manifest.pages)) return [];
  const specs: RouteChunkSpec[] = [];
  for (const [key, value] of Object.entries(manifest.pages)) {
    if (typeof key !== "string" || !isPageRouteKey(key)) continue;
    const chunks = Array.isArray(value)
      ? stringList(value)
      : isRecord(value)
        ? stringList(value.files)
        : [];
    specs.push({ route: key, chunks });
  }
  return mergeRouteSpecs(specs);
}

/** Fallback parser for classic build-manifest `pages` route -> chunk lists. */
export function routeChunksFromBuildManifest(manifest: unknown): RouteChunkSpec[] {
  if (!isRecord(manifest) || !isRecord(manifest.pages)) return [];
  const specs: RouteChunkSpec[] = [];
  for (const [key, value] of Object.entries(manifest.pages)) {
    if (typeof key !== "string" || !key.startsWith("/") || key.startsWith("/_")) continue;
    const chunks = stringList(value);
    if (!chunks.length) continue;
    specs.push({ route: key, chunks });
  }
  return mergeRouteSpecs(specs);
}

/**
 * Parses one Next 16 Turbopack `*_client-reference-manifest.js` file
 * (`globalThis.__RSC_MANIFEST["/route/page"] = {...}`).
 */
export function parseClientReferenceManifest(source: unknown): ClientReferenceManifest | null {
  if (typeof source !== "string") return null;
  const match = source.match(/globalThis\.__RSC_MANIFEST\[["']([^"']+)["']\]\s*=\s*(\{[\s\S]*\})\s*;?\s*$/);
  if (!match) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(match[2]);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  const entryJSFiles: Record<string, string[]> = {};
  if (isRecord(parsed.entryJSFiles)) {
    for (const [entry, chunks] of Object.entries(parsed.entryJSFiles)) {
      entryJSFiles[entry] = sortedUnique(stringList(chunks));
    }
  }
  return { routeKey: match[1], entryJSFiles };
}

/**
 * Selects the client chunks for a route entry. Exact entry path match first
 * (`.../app/(storefront)/page`); falls back to the union of entry chunks for
 * system routes whose app file name differs from the route key.
 */
export function entryChunksForRoute(
  manifest: ClientReferenceManifest,
  routeKey: string = manifest.routeKey,
): string[] {
  const entries = Object.keys(manifest.entryJSFiles);
  const suffix = `/app/${routeKey.replace(/^\/+/, "")}`;
  const exact = entries.find((entry) => entry === suffix || entry.endsWith(suffix));
  if (exact) return sortedUnique(manifest.entryJSFiles[exact] ?? []);
  return sortedUnique(entries.flatMap((entry) => manifest.entryJSFiles[entry] ?? []));
}

export function routeChunksFromClientReferenceManifests(
  manifests: Array<ClientReferenceManifest | null | undefined>,
): RouteChunkSpec[] {
  const specs: RouteChunkSpec[] = [];
  for (const manifest of manifests) {
    if (!manifest) continue;
    specs.push({
      route: manifest.routeKey,
      chunks: entryChunksForRoute(manifest),
    });
  }
  return mergeRouteSpecs(specs);
}

function normalizedSizeMap(sizes: Record<string, number> | undefined): Map<string, number> {
  const map = new Map<string, number>();
  if (!sizes || typeof sizes !== "object") return map;
  for (const [rawKey, value] of Object.entries(sizes)) {
    const key = normalizeChunkPath(rawKey);
    if (!key || typeof value !== "number" || !Number.isFinite(value) || value < 0) continue;
    map.set(key, value);
  }
  return map;
}

export function formatKb(bytes: number): string {
  return (bytes / 1024).toFixed(1);
}

function budgetBytes(kb: number): number {
  return kb * 1024;
}

/**
 * Computes the per-route first-load JS report, shared/shared-chunk caps and
 * violations. Route ordering is alphabetical for deterministic output.
 */
export function computeFirstLoadReport(
  input: PerfBudgetInput,
  budgets: PerfBudgets = PERF_BUDGETS,
): PerfReport {
  const gzipSizes = normalizedSizeMap(input.gzipBytes);
  const rawSizes = normalizedSizeMap(input.rawBytes);
  const baseChunks = sortedUnique([
    ...sharedChunksFromBuildManifest(input.appBuildManifest),
    ...sharedChunksFromBuildManifest(input.buildManifest),
  ]);

  let routeSpecs: RouteChunkSpec[] = [];
  if (input.routeChunks) {
    const specs = Array.isArray(input.routeChunks)
      ? input.routeChunks
      : Object.entries(input.routeChunks).map(([route, chunks]) => ({ route, chunks }));
    routeSpecs = mergeRouteSpecs(specs);
  }
  if (!routeSpecs.length) routeSpecs = routeChunksFromAppBuildManifest(input.appBuildManifest);
  if (!routeSpecs.length) routeSpecs = routeChunksFromBuildManifest(input.buildManifest);

  const violations: PerfViolation[] = [];

  const missingBase = baseChunks.filter((chunk) => !gzipSizes.has(chunk));
  let sharedBytes = 0;
  for (const chunk of baseChunks) sharedBytes += gzipSizes.get(chunk) ?? 0;
  const sharedOver = sharedBytes > budgetBytes(budgets.sharedBaseKb);
  const sharedStatus: "PASS" | "FAIL" = sharedOver || missingBase.length ? "FAIL" : "PASS";
  if (sharedOver) {
    violations.push({
      scope: "shared",
      target: "shared-base",
      message: `Shared base ${formatKb(sharedBytes)} KB gzip exceeds ${budgets.sharedBaseKb} KB budget`,
    });
  }
  if (missingBase.length) {
    violations.push({
      scope: "shared",
      target: "shared-base",
      message: `Shared base references missing chunk size(s): ${missingBase.join(", ")}`,
    });
  }
  const shared: SharedBaseRow = {
    chunks: baseChunks,
    chunkCount: baseChunks.length,
    gzipBytes: sharedBytes,
    gzipKb: sharedBytes / 1024,
    budgetKb: budgets.sharedBaseKb,
    status: sharedStatus,
    missingChunks: missingBase,
  };

  const routes: PerfRouteRow[] = routeSpecs.map((spec) => {
    const group = routeGroup(spec.route);
    const chunks = sortedUnique([...baseChunks, ...spec.chunks]);
    const missingChunks = chunks.filter((chunk) => !gzipSizes.has(chunk));
    let gzipBytes = 0;
    let rawBytes = 0;
    for (const chunk of chunks) {
      gzipBytes += gzipSizes.get(chunk) ?? 0;
      rawBytes += rawSizes.get(chunk) ?? 0;
    }
    const budgetKb = budgetKbForGroup(group, budgets);
    const over = gzipBytes > budgetBytes(budgetKb);
    const status: "PASS" | "FAIL" = over || missingChunks.length ? "FAIL" : "PASS";
    if (over) {
      violations.push({
        scope: "route",
        target: spec.route,
        message: `Route ${spec.route} ${formatKb(gzipBytes)} KB gzip exceeds ${budgetKb} KB budget`,
      });
    }
    if (missingChunks.length) {
      violations.push({
        scope: "route",
        target: spec.route,
        message: `Route ${spec.route} references missing chunk size(s): ${missingChunks.join(", ")}`,
      });
    }
    return {
      route: spec.route,
      group,
      chunks,
      chunkCount: chunks.length,
      gzipBytes,
      gzipKb: gzipBytes / 1024,
      rawBytes,
      budgetKb,
      status,
      missingChunks,
    };
  });

  if (!routes.length) {
    violations.push({
      scope: "manifest",
      target: "routes",
      message: "No app page routes found in build manifests",
    });
  }

  const chunks: PerfChunkRow[] = Array.from(gzipSizes.entries())
    .map(([chunk, gzipBytes]) => {
      const over = gzipBytes > budgetBytes(budgets.singleChunkKb);
      const status: "PASS" | "FAIL" = over ? "FAIL" : "PASS";
      if (over) {
        violations.push({
          scope: "chunk",
          target: chunk,
          message: `Chunk ${chunk} ${formatKb(gzipBytes)} KB gzip exceeds ${budgets.singleChunkKb} KB budget`,
        });
      }
      return {
        chunk,
        gzipBytes,
        gzipKb: gzipBytes / 1024,
        budgetKb: budgets.singleChunkKb,
        status,
      };
    })
    .sort((a, b) => b.gzipBytes - a.gzipBytes || a.chunk.localeCompare(b.chunk));

  return {
    budgets,
    shared,
    routes,
    chunks,
    violations,
    passed: violations.length === 0,
  };
}

function pad(value: string, width: number): string {
  return value.length >= width ? value : value + " ".repeat(width - value.length);
}

function padStart(value: string, width: number): string {
  return value.length >= width ? value : " ".repeat(width - value.length) + value;
}

/** Formats a human-readable table plus violations and final PASS/FAIL result. */
export function formatPerfReport(report: PerfReport): string {
  const lines: string[] = [];
  const { budgets } = report;
  lines.push("Web performance budget — first-load JS (gzip)");
  lines.push(
    `Budgets: storefront <= ${budgets.storefrontRouteKb} KB, admin/seller <= ${budgets.privilegedRouteKb} KB, ` +
      `shared base <= ${budgets.sharedBaseKb} KB, single chunk <= ${budgets.singleChunkKb} KB`,
  );
  lines.push(
    `Shared base: ${formatKb(report.shared.gzipBytes)} KB gzip (${report.shared.chunkCount} chunks, ` +
      `budget ${report.shared.budgetKb} KB) ${report.shared.status}`,
  );
  lines.push("");
  lines.push(
    `${pad("Route", 34)}${pad("Group", 12)}${padStart("Chunks", 7)}${padStart("Gzip KB", 10)}${padStart("Budget", 9)}  Status`,
  );
  for (const row of report.routes) {
    lines.push(
      `${pad(row.route, 34)}${pad(row.group, 12)}${padStart(String(row.chunkCount), 7)}` +
        `${padStart(formatKb(row.gzipBytes), 10)}${padStart(`${row.budgetKb} KB`, 9)}  ${row.status}`,
    );
  }
  lines.push("");
  const largest = report.chunks[0];
  if (largest) {
    lines.push(
      `Chunks: ${report.chunks.length} scanned, largest ${largest.chunk} ${formatKb(largest.gzipBytes)} KB ` +
        `(budget ${budgets.singleChunkKb} KB) ${largest.status === "PASS" ? "PASS" : "FAIL"}`,
    );
  } else {
    lines.push("Chunks: 0 scanned");
  }
  if (report.violations.length) {
    lines.push("");
    lines.push("Violations:");
    for (const violation of report.violations) {
      lines.push(` - [${violation.scope}] ${violation.target}: ${violation.message}`);
    }
  }
  lines.push("");
  lines.push(`RESULT: ${report.passed ? "PASS" : "FAIL"}`);
  return lines.join("\n");
}
