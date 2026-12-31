#!/usr/bin/env node
/**
 * Production-safe, idempotent bulk seed of verified customer reviews.
 *
 * Writes only rows in the deterministic `seed-bulkrev-*` namespace:
 *   - VehicleReview rows (one per planned synthetic customer/model pair,
 *     VERIFIED via an existing eligible order or a deterministic synthetic
 *     Quote + Order (DELIVERED) + Payment (SUCCEEDED) + COMMISSION_ACCRUAL
 *     LedgerEntry bundle)
 *   - Optional official adminReply/adminRepliedAt on those new reviews only
 *
 * Existing reviews, orders, replies, real customers and demo rows are never
 * modified or deleted. Synthetic owners are existing demo CUSTOMER accounts
 * (`demo.customer*@autonova.local` / `seed.customer.*@demo.lacviet.local`)
 * only; published models/trims and active dealers come from the database.
 *
 * Configuration:
 *   - DATABASE_URL comes from the shell; only when absent it is read from
 *     `--env-file=PATH` (default `.env` at the repo root). Only DATABASE_URL
 *     and DATABASE_URL_UNPOOLED are read; values are never printed.
 *   - --dry-run prints the plan (counts by model, rating and reply), no writes.
 *   - --verify prints own seeded counts and total review stats (read-only).
 *   - --limit=N caps how many new reviews this run writes.
 *   - --scale=N multiplies the 780 base review target (default 1).
 *
 * Usage: pnpm seed:reviews:bulk [--dry-run] [--verify] [--scale=N] [--limit=N] [--env-file=PATH]
 */
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  BASE_TOTAL_REVIEWS,
  OWN_LEDGER_ID_PREFIX,
  OWN_ORDER_ID_PREFIX,
  OWN_PAYMENT_ID_PREFIX,
  OWN_QUOTE_ID_PREFIX,
  OWN_REVIEW_ID_PREFIX,
  SEED_BULK_REVIEWS_PREFIX,
  buildBulkReviewPlan,
  loadDatabaseEnvFile,
  summarizeBulkReviewPlan,
} from "./lib/seed-bulk-reviews.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const USAGE = `seed-bulk-reviews - idempotent verified review corpus (seed-bulkrev-*)

  --dry-run            print the plan (by model/rating/reply), write nothing
  --verify             print own seeded counts and total review stats (read-only)
  --scale=N            multiply the ${BASE_TOTAL_REVIEWS} base review target (default 1)
  --limit=N            cap how many new reviews this run writes
  --env-file=PATH      read DATABASE_URL/DATABASE_URL_UNPOOLED from PATH (default .env)
  -h, --help           show this help

Own rows use ids starting with "${SEED_BULK_REVIEWS_PREFIX}" and are created
append-only. Existing reviews/orders/replies are never modified or deleted.`;

function parseArgs(args) {
  const options = {
    dryRun: false,
    verify: false,
    help: false,
    scale: null,
    limit: null,
    envFile: null,
    unknown: [],
  };
  for (const raw of args) {
    const arg = raw.trim();
    if (!arg || arg === "--") continue;
    if (arg === "--dry-run") options.dryRun = true;
    else if (arg === "--verify") options.verify = true;
    else if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg.startsWith("--scale=")) options.scale = arg.slice("--scale=".length);
    else if (arg.startsWith("--limit=")) options.limit = arg.slice("--limit=".length);
    else if (arg.startsWith("--env-file=")) options.envFile = arg.slice("--env-file=".length);
    else options.unknown.push(arg);
  }
  return options;
}

function parsePositiveInt(raw, flag) {
  const value = String(raw ?? "").trim();
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) {
    console.error(`${flag} must be a positive integer.`);
    process.exit(2);
  }
  return Number(value);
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

let SCALE = 1;
if (argv.scale !== null) SCALE = parsePositiveInt(argv.scale, "--scale");

let LIMIT = null;
if (argv.limit !== null) LIMIT = parsePositiveInt(argv.limit, "--limit");

if (argv.envFile !== null && argv.envFile.trim() === "") {
  console.error("--env-file requires a path.");
  process.exit(2);
}

const VERIFY = argv.verify;
const DRY = !VERIFY && argv.dryRun;

function nodeConsumedEnvFile() {
  return (process.execArgv ?? []).some(
    (arg) =>
      arg === "--env-file" ||
      arg === "--env-file-if-exists" ||
      arg.startsWith("--env-file=") ||
      arg.startsWith("--env-file-if-exists="),
  );
}

function ensureDatabaseUrl() {
  if (process.env.DATABASE_URL) return;
  const file = argv.envFile ?? ".env";
  if (argv.envFile === null && nodeConsumedEnvFile()) {
    console.error("DATABASE_URL is not set; the --env-file passed to Node did not contain DATABASE_URL.");
    process.exit(2);
  }
  let loaded;
  try {
    loaded = loadDatabaseEnvFile({ root: ROOT, file, env: process.env });
  } catch {
    console.error("Cannot read the env file. Pass --env-file=PATH or set DATABASE_URL.");
    process.exit(2);
  }
  if (!loaded.found) {
    console.error("DATABASE_URL is not set and the env file was not found. Set DATABASE_URL or pass --env-file=PATH.");
    process.exit(2);
  }
  if (!process.env.DATABASE_URL) {
    console.error("The env file has no DATABASE_URL (only DATABASE_URL and DATABASE_URL_UNPOOLED are read).");
    process.exit(2);
  }
}

function loadPrismaClient() {
  try {
    const requireFromApi = createRequire(new URL("../apps/api/package.json", import.meta.url));
    return requireFromApi("@prisma/client").PrismaClient;
  } catch {
    console.error("Cannot load @prisma/client from apps/api. Run pnpm install and pnpm prisma:generate first.");
    process.exit(1);
  }
}

async function loadOwners(db) {
  return db.user.findMany({
    where: {
      role: "CUSTOMER",
      OR: [
        { email: { startsWith: "demo.customer", endsWith: "@autonova.local" } },
        { email: { startsWith: "seed.customer.", endsWith: "@demo.lacviet.local" } },
      ],
    },
    orderBy: [{ email: "asc" }, { id: "asc" }],
    select: { id: true, email: true, name: true },
  });
}

async function loadCatalog(db) {
  const models = await db.vehicleModel.findMany({
    where: { status: "PUBLISHED", trims: { some: {} } },
    orderBy: { slug: "asc" },
    select: {
      id: true,
      name: true,
      slug: true,
      category: true,
      seats: true,
      segment: true,
      status: true,
      trims: {
        orderBy: [{ name: "asc" }, { id: "asc" }],
        select: { id: true, name: true, basePriceVnd: true, rangeKm: true },
      },
    },
  });
  return { models };
}

async function loadExistingReviews(db) {
  return db.vehicleReview.findMany({
    select: { id: true, userId: true, vehicleModelId: true },
  });
}

async function loadActiveDealers(db) {
  return db.dealer.findMany({
    where: { status: "ACTIVE" },
    orderBy: { id: "asc" },
    select: { id: true, name: true, province: true, city: true, status: true },
  });
}

async function loadCommissionRules(db) {
  return db.commissionRule.findMany({
    where: { status: "ACTIVE" },
    select: { id: true, dealerId: true, category: true, rateBps: true, status: true, createdAt: true },
  });
}

/** Same eligibility rule as ReviewsService.hasEligiblePurchase. */
async function loadEligiblePairs(db) {
  const rows = await db.$queryRaw`
    SELECT DISTINCT o."userId" AS "userId", vt."modelId" AS "modelId"
    FROM "Order" o
    JOIN "Quote" q ON q."id" = o."quoteId"
    JOIN "VehicleTrim" vt ON vt."id" = (q."config" ->> 'trimId')
    WHERE o."status" IN ('DEPOSIT_PAID', 'ALLOCATED', 'DELIVERED')
  `;
  return rows.map((row) => ({ userId: row.userId, modelId: row.modelId }));
}

class DatabaseUnreachableError extends Error {}

function redactErrorText(text) {
  return String(text)
    .replace(/postgres(?:ql)?:\/\/\S+/gi, "[redacted-url]")
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[redacted-email]")
    .slice(0, 240);
}

function safeFailure(error) {
  if (error instanceof DatabaseUnreachableError) {
    return "Database unreachable: check DATABASE_URL and that the database server accepts connections.";
  }
  const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
  if (["P1001", "P1002", "P1003", "P1017"].includes(code)) {
    return `Database unreachable (Prisma ${code}): check DATABASE_URL and network access.`;
  }
  if (code) {
    return `seed-bulk-reviews failed (Prisma ${code}). Check database state and retry.`;
  }
  const message = error instanceof Error ? error.message : String(error);
  return `seed-bulk-reviews failed: ${redactErrorText(message)}`;
}

function chunks(values, size = 200) {
  const output = [];
  for (let index = 0; index < values.length; index += size) {
    output.push(values.slice(index, index + size));
  }
  return output;
}

async function verify(db) {
  const likePrefix = `${SEED_BULK_REVIEWS_PREFIX}%`;
  const [
    ownOrders,
    ownQuotes,
    ownPayments,
    ownLedger,
    ownReviews,
    ownReplies,
    ownPublished,
    ownOrderStatuses,
    totalReviews,
    publishedReviews,
    publishedGroups,
    totalReplies,
  ] = await Promise.all([
    db.order.count({ where: { id: { startsWith: OWN_ORDER_ID_PREFIX } } }),
    db.quote.count({ where: { id: { startsWith: OWN_QUOTE_ID_PREFIX } } }),
    db.payment.count({ where: { id: { startsWith: OWN_PAYMENT_ID_PREFIX } } }),
    db.ledgerEntry.count({ where: { id: { startsWith: OWN_LEDGER_ID_PREFIX } } }),
    db.vehicleReview.count({ where: { id: { startsWith: OWN_REVIEW_ID_PREFIX } } }),
    db.vehicleReview.count({
      where: { id: { startsWith: OWN_REVIEW_ID_PREFIX }, adminReply: { not: null } },
    }),
    db.vehicleReview.count({
      where: { id: { startsWith: OWN_REVIEW_ID_PREFIX }, status: "PUBLISHED" },
    }),
    db.order.groupBy({
      by: ["status"],
      where: { id: { startsWith: OWN_ORDER_ID_PREFIX } },
      _count: { _all: true },
    }),
    db.vehicleReview.count(),
    db.vehicleReview.count({ where: { status: "PUBLISHED" } }),
    db.vehicleReview.groupBy({ by: ["rating"], where: { status: "PUBLISHED" }, _count: { _all: true } }),
    db.vehicleReview.count({ where: { adminReply: { not: null } } }),
  ]);

  const invalidEligibility = await db.$queryRaw`
    SELECT COUNT(*)::int AS "invalid"
    FROM "VehicleReview" r
    WHERE r."id" LIKE ${likePrefix}
      AND NOT EXISTS (
        SELECT 1
        FROM "Order" o
        JOIN "Quote" q ON q."id" = o."quoteId"
        JOIN "VehicleTrim" vt ON vt."id" = (q."config" ->> 'trimId')
        WHERE o."userId" = r."userId"
          AND o."status" IN ('DEPOSIT_PAID', 'ALLOCATED', 'DELIVERED')
          AND vt."modelId" = r."vehicleModelId"
      )
  `;
  const invalidCount = Number(invalidEligibility?.[0]?.invalid ?? 0);

  const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let ratingSum = 0;
  let ratingCount = 0;
  for (const group of publishedGroups) {
    const rating = Number(group.rating);
    const count = group._count?._all ?? 0;
    if (rating >= 1 && rating <= 5) distribution[rating] += count;
    ratingSum += rating * count;
    ratingCount += count;
  }
  const averageRating = ratingCount === 0 ? 0 : ratingSum / ratingCount;
  const ownStatusesText = ownOrderStatuses
    .map((group) => `${group.status}=${group._count?._all ?? 0}`)
    .sort()
    .join(",") || "none";

  console.log(
    `verify ownOrders=${ownOrders} ownQuotes=${ownQuotes} ownPayments=${ownPayments} ownLedger=${ownLedger} ownReviews=${ownReviews} ownReplies=${ownReplies} ownPublished=${ownPublished}`,
  );
  console.log(`verify ownOrderStatuses=${ownStatusesText} ownReviewsWithoutEligibleOrder=${invalidCount}`);
  console.log(
    `verify totalReviews=${totalReviews} publishedReviews=${publishedReviews} totalReplies=${totalReplies} avgRating=${averageRating.toFixed(2)} distribution=${JSON.stringify(distribution)}`,
  );
}

function printPlan(summary) {
  console.log(
    `dry-run scale=${summary.scale} target=${summary.target} planned=${summary.planned} skippedExisting=${summary.skippedExisting} skippedNoOwner=${summary.skippedNoOwner} shortfall=${summary.shortfall} models=${summary.models} owners=${summary.ownersAvailable} dealers=${summary.dealersAvailable}`,
  );
  console.log(
    `plan rows reviews=${summary.planned} quotes=${summary.planned - summary.reusedExistingOrders} orders=${summary.needsOrders} payments=${summary.needsOrders} ledger=${summary.needsOrders} replies=${summary.replies} needsOrders=${summary.needsOrders} reusedExistingOrders=${summary.reusedExistingOrders}`,
  );
  console.log(
    `PLAN ratings 5=${summary.ratings[5]} 4=${summary.ratings[4]} 3=${summary.ratings[3]} 2=${summary.ratings[2]} 1=${summary.ratings[1]} avg=${summary.averageRating.toFixed(2)} replies=${summary.replies} (${(summary.replyShare * 100).toFixed(1)}%) avgBodyWords=${summary.averageBodyWords} outOfRangeBodies=${summary.shortBodies}`,
  );
  for (const model of summary.byModel) {
    console.log(
      `PLAN model=${model.slug || model.modelId} total=${model.count} 5=${model.ratings[5]} 4=${model.ratings[4]} 3=${model.ratings[3]} 2=${model.ratings[2]} 1=${model.ratings[1]} replies=${model.replies}`,
    );
  }
}

async function main() {
  ensureDatabaseUrl();
  const PrismaClient = loadPrismaClient();
  const db = new PrismaClient();
  try {
    try {
      await db.$connect();
    } catch (error) {
      throw new DatabaseUnreachableError(String(error));
    }

    if (VERIFY) {
      await verify(db);
      return;
    }

    const now = Date.now();
    const [owners, catalog, existingReviews, dealers, commissionRules, eligibleOrders] = await Promise.all([
      loadOwners(db),
      loadCatalog(db),
      loadExistingReviews(db),
      loadActiveDealers(db),
      loadCommissionRules(db),
      loadEligiblePairs(db),
    ]);

    const plan = buildBulkReviewPlan({
      owners,
      catalog,
      existingReviews,
      existingEligibleOrders: eligibleOrders,
      dealers,
      commissionRules,
      now,
      scale: SCALE,
      limit: LIMIT,
    });
    const summary = summarizeBulkReviewPlan(plan);

    if (DRY) {
      printPlan(summary);
      return;
    }

    const result = await db.$transaction(
      async (tx) => {
        let createdQuotes = 0;
        let createdOrders = 0;
        let createdPayments = 0;
        let createdLedger = 0;
        let createdReviews = 0;

        for (const part of chunks(plan.quotes)) {
          createdQuotes += (await tx.quote.createMany({ data: part, skipDuplicates: true })).count;
        }
        for (const part of chunks(plan.orders)) {
          createdOrders += (await tx.order.createMany({ data: part, skipDuplicates: true })).count;
        }
        for (const part of chunks(plan.payments)) {
          createdPayments += (await tx.payment.createMany({ data: part, skipDuplicates: true })).count;
        }
        for (const part of chunks(plan.ledgerEntries)) {
          createdLedger += (await tx.ledgerEntry.createMany({ data: part, skipDuplicates: true })).count;
        }
        for (const part of chunks(plan.reviews)) {
          createdReviews += (await tx.vehicleReview.createMany({ data: part, skipDuplicates: true })).count;
        }
        return {
          createdQuotes,
          createdOrders,
          createdPayments,
          createdLedger,
          createdReviews,
        };
      },
      { maxWait: 30_000, timeout: 180_000 },
    );

    console.log(
      `applied scale=${SCALE} limit=${LIMIT ?? "none"} planned=${summary.planned} createdQuotes=${result.createdQuotes} createdOrders=${result.createdOrders} createdPayments=${result.createdPayments} createdLedger=${result.createdLedger} createdReviews=${result.createdReviews} plannedReplies=${summary.replies} skippedExisting=${summary.skippedExisting} skippedNoOwner=${summary.skippedNoOwner}`,
    );
  } finally {
    await db.$disconnect().catch(() => undefined);
  }
}

main().catch((error) => {
  console.error(safeFailure(error));
  process.exitCode = 1;
});
