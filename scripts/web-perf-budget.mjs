#!/usr/bin/env node
/**
 * Web performance budget gate.
 *
 * Reads the real `apps/web/.next` production build after `next build`, gzip
 * sizes every JS chunk with `zlib.gzipSync`, computes first-load JS per app
 * route (shared base + layout/page chunks) and prints a per-route table.
 *
 * Supports both Next manifest shapes:
 * - `.next/app-build-manifest.json` (route pages -> chunks) when emitted
 * - Next 16 Turbopack `.next/server/app/**\/page_client-reference-manifest.js`
 *   when app-build-manifest.json is absent (current build).
 *
 * Usage: node scripts/web-perf-budget.mjs [--next-dir=<path-to-.next>]
 * Exit codes:
 *   0 = every route/shared/chunk is within budget
 *   1 = at least one budget or manifest violation
 *   2 = NOT_RUN: `.next` (or required manifest) is missing/unreadable — run a
 *       production build first (`pnpm --filter @autonova/web build`).
 *
 * Budget values are calibrated and documented in
 * `apps/web/src/lib/perf-budget.ts` (PERF_BUDGETS).
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import {
  computeFirstLoadReport,
  formatPerfReport,
  parseClientReferenceManifest,
  routeChunksFromAppBuildManifest,
  routeChunksFromClientReferenceManifests,
} from "../apps/web/src/lib/perf-budget.ts";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(scriptDir, "..");

function parseArgs(argv) {
  let nextDir = resolve(repoRoot, "apps/web", ".next");
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--help" || arg === "-h") return { help: true };
    if (arg.startsWith("--next-dir=")) {
      nextDir = resolve(arg.slice("--next-dir=".length));
    } else if (arg === "--next-dir") {
      const value = argv[index + 1];
      if (!value) return { error: "--next-dir requires a path" };
      nextDir = resolve(value);
      index += 1;
    } else {
      return { error: `Unknown argument: ${arg}` };
    }
  }
  return { nextDir };
}

function notRun(message) {
  console.error(`Performance budget: NOT_RUN — ${message}`);
  process.exit(2);
}

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function walkFiles(dir, filter, out = []) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, filter, out);
    } else if (entry.isFile() && filter(entry.name, full)) {
      out.push(full);
    }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  console.log("Usage: node scripts/web-perf-budget.mjs [--next-dir=<path-to-.next>]");
  process.exit(0);
}
if (args.error) {
  console.error(`Performance budget: ${args.error}`);
  process.exit(2);
}

const nextDir = args.nextDir;
if (!existsSync(nextDir) || !statSync(nextDir).isDirectory()) {
  notRun(".next directory not found; run `pnpm --filter @autonova/web build` first");
}

const buildManifestPath = join(nextDir, "build-manifest.json");
if (!existsSync(buildManifestPath)) {
  notRun("build-manifest.json missing from .next; run a production build first");
}
const buildManifest = readJson(buildManifestPath);
if (!buildManifest) notRun("build-manifest.json could not be parsed");

let appBuildManifest;
const appBuildManifestPath = join(nextDir, "app-build-manifest.json");
if (existsSync(appBuildManifestPath)) {
  appBuildManifest = readJson(appBuildManifestPath);
  if (!appBuildManifest) notRun("app-build-manifest.json could not be parsed");
}

let routeChunks;
const hasAppBuildRoutes =
  appBuildManifest !== undefined && routeChunksFromAppBuildManifest(appBuildManifest).length > 0;
if (!hasAppBuildRoutes) {
  // Next 16 Turbopack builds emit per-route RSC client-reference manifests
  // under server/app instead of a root app-build-manifest.json.
  const serverAppDir = join(nextDir, "server", "app");
  const manifests = walkFiles(serverAppDir, (name) => name === "page_client-reference-manifest.js")
    .map((file) => parseClientReferenceManifest(readFileSync(file, "utf8")))
    .filter(Boolean);
  routeChunks = routeChunksFromClientReferenceManifests(manifests);
}

const staticChunksDir = join(nextDir, "static", "chunks");
if (!existsSync(staticChunksDir) || !statSync(staticChunksDir).isDirectory()) {
  notRun("static/chunks directory missing from .next; run a production build first");
}

const gzipBytes = {};
const rawBytes = {};
for (const file of walkFiles(staticChunksDir, (name) => name.endsWith(".js"))) {
  const rel = "static/chunks/" + relative(staticChunksDir, file).split(sep).join("/");
  const buffer = readFileSync(file);
  gzipBytes[rel] = gzipSync(buffer).length;
  rawBytes[rel] = buffer.length;
}

const report = computeFirstLoadReport({
  appBuildManifest,
  buildManifest,
  routeChunks: routeChunks && routeChunks.length ? routeChunks : undefined,
  gzipBytes,
  rawBytes,
});
console.log(formatPerfReport(report));
process.exit(report.passed ? 0 : 1);
