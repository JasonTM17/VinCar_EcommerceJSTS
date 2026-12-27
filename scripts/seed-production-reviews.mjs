#!/usr/bin/env node
/**
 * Seeds verified customer reviews through the real API so the RAG customer-
 * psychology analysis has a deep, honest corpus.
 *
 * Every review is tied to a real paid order: the script derives the eligible
 * (customer, model) pairs from `/admin/orders` (the same purchase rule the API
 * enforces), logs in as the demo customer and posts to
 * `POST /vehicles/:modelId/reviews`. Reviews that already exist are enriched
 * through the owner endpoint `PATCH /reviews/:id` instead of being duplicated,
 * and a rerun whose bodies already match does nothing.
 *
 * Configuration (only SEED_* keys are read from env files):
 *   SEED_API_URL                default http://localhost:4000/api/v1
 *   SEED_ADMIN_EMAIL/PASSWORD   admin login (required)
 *   SEED_CUSTOMER_PASSWORD      demo.customer* password (default Customer123!)
 *   SEED_ORDERS_CUSTOMER_PASSWORD  seed.customer.* password (default SeedDemo123!)
 *   SEED_REVIEW_DELAY_MS        pause between write requests (default 250)
 *   SEED_REVIEW_MIN_BODY        shorter existing bodies are rewritten (default 600)
 *
 * Idempotency: one review per (customer, model) is the domain unique key, and
 * the generated body is deterministic for (email, model, rating, trim). A
 * rerun therefore compares text and skips unchanged rows.
 *
 * Usage: pnpm seed:reviews [--dry-run] [--verify] [--api=URL] [--delay=MS]
 */
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { generateReview, ratingFor } from "./lib/review-corpus.mjs";
import { loadSeedEnvFiles } from "./lib/seed-env.mjs";
import { createApiClient, ok } from "./lib/seed-http.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const USAGE = `seed-production-reviews - verified customer reviews for the RAG corpus

  --dry-run           print the plan, write nothing
  --verify            print the published review snapshot, write nothing
  --api=URL           override SEED_API_URL
  --env-file=PATH     read SEED_* keys from PATH
  --delay=MS          pause between write requests (default 250)
  --min-body=N        rewrite existing bodies shorter than N (default 600)
  --limit=N           cap how many reviews this run writes
  -h, --help          show this help`;

function parseArgs(argv) {
  const options = { dryRun: false, verify: false, help: false, api: null, envFile: null, delay: null, minBody: null, limit: null, unknown: [] };
  for (const raw of argv) {
    const arg = raw.trim();
    if (arg === "--dry-run") options.dryRun = true;
    else if (arg === "--verify") options.verify = true;
    else if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg.startsWith("--api=")) options.api = arg.slice("--api=".length);
    else if (arg.startsWith("--env-file=")) options.envFile = arg.slice("--env-file=".length);
    else if (arg.startsWith("--delay=")) options.delay = Number(arg.slice("--delay=".length));
    else if (arg.startsWith("--min-body=")) options.minBody = Number(arg.slice("--min-body=".length));
    else if (arg.startsWith("--limit=")) options.limit = Number(arg.slice("--limit=".length));
    else options.unknown.push(arg);
  }
  return options;
}

const argv = parseArgs(process.argv.slice(2));
if (argv.help) {
  console.log(USAGE);
  process.exit(0);
}
if (argv.unknown.length > 0) {
  console.error(`Unknown argument(s): ${argv.unknown.join(" ")}\n\n${USAGE}`);
  process.exit(2);
}

const envFiles = argv.envFile
  ? [argv.envFile]
  : process.env.SEED_ENV_FILE
    ? [process.env.SEED_ENV_FILE]
    : [".env.seed", ".env", join("apps", "api", ".env")];
const usedEnvFiles = loadSeedEnvFiles({ root: ROOT, files: envFiles, env: process.env });

const API = (argv.api ?? process.env.SEED_API_URL ?? "http://localhost:4000/api/v1").replace(/\/+$/, "");
if (!/^https?:\/\//.test(API)) {
  console.error(`SEED_API_URL must start with http:// or https:// (got: ${API})`);
  process.exit(2);
}

const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD;
const DEMO_PASSWORD = process.env.SEED_CUSTOMER_PASSWORD ?? "Customer123!";
const SEED_CUSTOMER_PASSWORD = process.env.SEED_ORDERS_CUSTOMER_PASSWORD ?? "SeedDemo123!";
const parsedDelay = Number(process.env.SEED_REVIEW_DELAY_MS ?? 250);
const DELAY_MS = Number.isFinite(argv.delay) && argv.delay >= 0 ? argv.delay : Number.isFinite(parsedDelay) && parsedDelay >= 0 ? parsedDelay : 250;
/** `/auth/login` has its own 60 requests/minute bucket; one login per second
 * cannot trip it even when a run refreshes every reviewer. */
const LOGIN_DELAY_MS = Math.max(DELAY_MS, 1_100);
const parsedMinBody = Number(process.env.SEED_REVIEW_MIN_BODY ?? 600);
const MIN_BODY = Number.isFinite(argv.minBody) && argv.minBody >= 0 ? argv.minBody : Number.isFinite(parsedMinBody) && parsedMinBody >= 0 ? parsedMinBody : 600;
const WRITE_LIMIT = Number.isFinite(argv.limit) && argv.limit > 0 ? argv.limit : Infinity;
const ELIGIBLE_STATUSES = new Set(["DEPOSIT_PAID", "ALLOCATED", "DELIVERED"]);
const ORDERS_PAGE = 100;
const REVIEWS_PAGE = 50;

const api = createApiClient({
  baseUrl: API,
  timeoutMs: Number(process.env.SEED_HTTP_TIMEOUT_MS ?? 45_000),
  retries: Number(process.env.SEED_HTTP_RETRIES ?? 3),
});
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const counters = {
  pairs: 0,
  unknownCustomer: 0,
  created: 0,
  refreshed: 0,
  unchanged: 0,
  alreadyExists: 0,
  ineligible: 0,
  failed: 0,
  writes: 0,
};
const failures = [];

function fail(scope, message) {
  counters.failed += 1;
  if (failures.length < 20) failures.push(`${scope}: ${message}`);
}
function note(message) {
  if (!argv.dryRun && !argv.verify) console.log(message);
}

/** Demo password for known account families; anything else is never guessed. */
function passwordFor(email) {
  if (/^demo\.customer\d+@autonova\.local$/i.test(email)) return DEMO_PASSWORD;
  if (/^customer@autonova\.local$/i.test(email)) return DEMO_PASSWORD;
  if (/^seed\.customer\.\d+@demo\.lacviet\.local$/i.test(email)) return SEED_CUSTOMER_PASSWORD;
  return null;
}

const tokenCache = new Map();

async function customerToken(email) {
  if (tokenCache.has(email)) return tokenCache.get(email);
  const password = passwordFor(email);
  if (!password) return null;
  const response = await api("/auth/login", { method: "POST", body: { email, password } });
  const token = ok(response) ? response.data?.token ?? null : null;
  if (!token) fail(email, `login ${response.status} ${String(response.data?.message ?? "").slice(0, 80)}`);
  tokenCache.set(email, token);
  counters.writes += 1;
  await sleep(LOGIN_DELAY_MS);
  return token;
}

function planAndCreate(pair, rating) {
  return generateReview({
    email: pair.email,
    model: pair.model,
    trim: pair.trim,
    rating: rating ?? ratingFor(pair.email, pair.model.slug),
  });
}

async function loadModels(token) {
  const response = await api("/admin/catalog/vehicles?pageSize=100", { token });
  if (!ok(response)) throw new Error(`catalog ${response.status}`);
  const models = new Map();
  const trims = new Map();
  for (const model of response.data?.data ?? []) {
    models.set(model.id, {
      id: model.id,
      name: model.name,
      slug: model.slug,
      category: model.category ?? null,
      seats: model.seats ?? null,
      segment: model.segment ?? null,
    });
    for (const trim of model.trims ?? []) {
      trims.set(trim.id, { id: trim.id, name: trim.name, rangeKm: trim.rangeKm, modelId: model.id });
    }
  }
  return { models, trims };
}

async function loadPairs(token, models, trims) {
  const pairs = new Map();
  for (let skip = 0; skip < 20_000; skip += ORDERS_PAGE) {
    const response = await api(`/admin/orders?skip=${skip}&take=${ORDERS_PAGE}`, { token });
    if (!ok(response)) throw new Error(`orders skip=${skip} -> ${response.status}`);
    const rows = Array.isArray(response.data) ? response.data : [];
    for (const order of rows) {
      if (!ELIGIBLE_STATUSES.has(order.status)) continue;
      const email = order.user?.email;
      const trimId = order.quote?.config?.trimId;
      const trim = trims.get(trimId);
      const model = trim ? models.get(trim.modelId) : null;
      if (!email || !trim || !model) continue;
      const key = `${email}|${model.id}`;
      // Orders arrive newest first, so the first hit is the most recent purchase.
      if (!pairs.has(key)) pairs.set(key, { key, email, model, trim, orderId: order.id, status: order.status });
    }
    if (rows.length < ORDERS_PAGE) break;
    await sleep(Math.min(DELAY_MS, 150));
  }
  return pairs;
}

async function loadExistingReviews(token) {
  const byPair = new Map();
  let total = 0;
  for (const status of ["PUBLISHED", "HIDDEN"]) {
    for (let page = 1; page <= 80; page += 1) {
      const response = await api(`/admin/reviews?page=${page}&limit=${REVIEWS_PAGE}&status=${status}`, { token });
      if (!ok(response)) throw new Error(`reviews status=${status} page=${page} -> ${response.status}`);
      const rows = response.data?.data ?? [];
      if (status === "PUBLISHED") total = response.data?.meta?.total ?? total;
      for (const row of rows) {
        const key = `${row.reviewer?.email}|${row.vehicleModel?.id}`;
        byPair.set(key, { id: row.id, rating: row.rating, body: row.body, title: row.title, status });
      }
      if (rows.length < REVIEWS_PAGE) break;
      await sleep(Math.min(DELAY_MS, 150));
    }
  }
  return { byPair, total };
}

async function runWrites(pairs, reviews) {
  let writesStarted = 0;
  for (const pair of pairs.values()) {
    if (writesStarted >= WRITE_LIMIT) break;
    if (!passwordFor(pair.email)) {
      counters.unknownCustomer += 1;
      continue;
    }
    const existing = reviews.byPair.get(pair.key);

    if (existing) {
      const generated = planAndCreate(pair, existing.rating);
      if (existing.body.length >= MIN_BODY && existing.body !== generated.body) {
        counters.unchanged += 1;
        continue;
      }
      if (existing.body === generated.body && existing.title === generated.title) {
        counters.unchanged += 1;
        continue;
      }
      const token = await customerToken(pair.email);
      if (!token) continue;
      writesStarted += 1;
      counters.writes += 1;
      const response = await api(`/reviews/${existing.id}`, {
        method: "PATCH",
        token,
        body: { rating: existing.rating, title: generated.title, body: generated.body },
      });
      if (ok(response)) {
        counters.refreshed += 1;
        note(`REFRESH ${pair.email} ${pair.model.name} ${existing.body.length} -> ${generated.body.length} chars`);
      } else {
        fail(pair.key, `patch ${response.status} ${String(response.data?.message ?? "").slice(0, 80)}`);
      }
      await sleep(DELAY_MS);
      continue;
    }

    const generated = planAndCreate(pair);
    const token = await customerToken(pair.email);
    if (!token) continue;
    writesStarted += 1;
    counters.writes += 1;
    const response = await api(`/vehicles/${pair.model.id}/reviews`, {
      method: "POST",
      token,
      body: { rating: generated.rating, title: generated.title, body: generated.body },
    });
    if (ok(response)) {
      counters.created += 1;
      note(`CREATE  ${pair.email} ${pair.model.name} ${generated.rating}* ${generated.body.length} chars`);
    } else if (response.status === 409) {
      counters.alreadyExists += 1;
    } else if (response.status === 403) {
      counters.ineligible += 1;
      note(`INELIGIBLE ${pair.email} ${pair.model.name}`);
    } else {
      fail(pair.key, `post ${response.status} ${String(response.data?.message ?? "").slice(0, 80)}`);
    }
    await sleep(DELAY_MS);
  }
}

async function snapshot(token, models) {
  const byModel = new Map();
  const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let total = 0;
  let ratingSum = 0;
  let shortBodies = 0;
  let bodyChars = 0;
  for (let page = 1; page <= 80; page += 1) {
    const response = await api(`/admin/reviews?page=${page}&limit=${REVIEWS_PAGE}&status=PUBLISHED`, { token });
    if (!ok(response)) throw new Error(`reviews page=${page} -> ${response.status}`);
    const rows = response.data?.data ?? [];
    total = response.data?.meta?.total ?? total;
    for (const row of rows) {
      const name = models.get(row.vehicleModel?.id)?.name ?? row.vehicleModel?.name ?? '?';
      const entry = byModel.get(name) ?? { count: 0, ratingSum: 0, short: 0 };
      entry.count += 1;
      entry.ratingSum += row.rating;
      if (row.body.length < MIN_BODY) entry.short += 1;
      byModel.set(name, entry);
      distribution[String(row.rating)] = (distribution[String(row.rating)] ?? 0) + 1;
      ratingSum += row.rating;
      bodyChars += row.body.length;
      if (row.body.length < MIN_BODY) shortBodies += 1;
    }
    if (rows.length < REVIEWS_PAGE) break;
    await sleep(Math.min(DELAY_MS, 150));
  }
  return { total, ratingSum, distribution, byModel, bodyChars, shortBodies };
}

async function main() {
  console.log(`target ${API} dryRun=${argv.dryRun} verify=${argv.verify} delay=${DELAY_MS}ms minBody=${MIN_BODY}`);
  if (usedEnvFiles.length > 0) {
    console.log(`env file ${usedEnvFiles.map((entry) => `${entry.file} (${entry.keys} SEED_ keys)`).join(", ")}`);
  } else {
    console.log("env file none (values came from the shell)");
  }
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
    console.error("SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD are required to read orders and reviews.");
    process.exit(2);
  }

  const login = await api("/auth/login", { method: "POST", body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } });
  const adminToken = ok(login) ? login.data?.token : null;
  if (!adminToken) {
    console.error(`admin login failed: ${login.status} ${String(login.data?.message ?? "").slice(0, 100)}`);
    process.exit(1);
  }
  if (login.data?.user?.role !== "ADMIN") {
    console.error(`admin login role is ${login.data?.user?.role}, ADMIN required`);
    process.exit(1);
  }

  const { models, trims } = await loadModels(adminToken);
  console.log(`catalog models=${models.size} trims=${trims.size}`);

  const existing = await loadExistingReviews(adminToken);
  console.log(`published reviews=${existing.total}`);

  if (argv.verify) {
    const snap = await snapshot(adminToken, models);
    console.log(`VERIFY total=${snap.total} avg=${(snap.ratingSum / Math.max(1, snap.total)).toFixed(2)} shortBodies=${snap.shortBodies} avgChars=${Math.round(snap.bodyChars / Math.max(1, snap.total))}`);
    console.log(`DISTRIBUTION ${JSON.stringify(snap.distribution)}`);
    console.log(`PER MODEL ${[...snap.byModel.entries()].map(([name, entry]) => `${name}=${entry.count}(${(entry.ratingSum / entry.count).toFixed(2)}*)`).join(" ")}`);
    return;
  }

  const pairs = await loadPairs(adminToken, models, trims);
  counters.pairs = pairs.size;
  const missing = [...pairs.values()].filter((pair) => !existing.byPair.has(pair.key));
  const refreshable = [...pairs.values()].filter((pair) => {
    const row = existing.byPair.get(pair.key);
    return row && row.body.length < MIN_BODY;
  });
  console.log(`eligible pairs=${counters.pairs} missing=${missing.length} existingShort=${refreshable.length}`);
  console.log(`unknown customer passwords=${[...pairs.values()].filter((pair) => !passwordFor(pair.email)).length}`);

  if (argv.dryRun) {
    console.log(`PLAN create=${missing.length} refresh=${refreshable.length} pairs=${pairs.size}, no writes`);
    return;
  }

  await runWrites(pairs, existing);

  const snap = await snapshot(adminToken, models);
  console.log('SUMMARY');
  console.log(`  pairs:                ${counters.pairs}`);
  console.log(`  reviews created:      ${counters.created}`);
  console.log(`  reviews refreshed:    ${counters.refreshed}`);
  console.log(`  already existed:      ${counters.alreadyExists}`);
  console.log(`  unchanged (>= min):   ${counters.unchanged}`);
  console.log(`  unknown password:     ${counters.unknownCustomer}`);
  console.log(`  not eligible:         ${counters.ineligible}`);
  console.log(`  failed:               ${counters.failed}`);
  console.log(`  write requests:       ${counters.writes}`);
  if (failures.length > 0) {
    for (const failure of failures) console.log(`  FAIL ${failure}`);
  }
  console.log('VERIFY');
  console.log(`  published reviews:    ${snap.total}`);
  console.log(`  average rating:       ${(snap.ratingSum / Math.max(1, snap.total)).toFixed(2)}`);
  console.log(`  short bodies (<${MIN_BODY}): ${snap.shortBodies}`);
  console.log(`  average body chars:   ${Math.round(snap.bodyChars / Math.max(1, snap.total))}`);
  console.log(`  distribution:         ${JSON.stringify(snap.distribution)}`);
  console.log(`  per model:            ${[...snap.byModel.entries()].map(([name, entry]) => `${name}=${entry.count}`).join(" ")}`);
  if (counters.failed > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(`seed failed: ${error.message}`);
  process.exit(1);
});
