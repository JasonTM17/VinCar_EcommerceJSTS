#!/usr/bin/env node
/**
 * Production-safe, idempotent community demo seed.
 *
 * Writes only:
 *   - WaitlistEntry rows in the deterministic `seed-community-waitlist-*`
 *     namespace (18 base rows at scale 1: synthetic demo owner accounts plus
 *     4 guest entries, all unique on the active dedupe key)
 *   - Official VehicleReview.adminReply cleanly filled for the stable first 8
 *     PUBLISHED reviews with a substantial body; existing non-empty admin
 *     replies are never overwritten and rating/body/status are never changed.
 *
 * Configuration:
 *   - DATABASE_URL comes from the shell; only when absent it is read from
 *     `--env-file=PATH` (default `.env` at the repo root). Only DATABASE_URL
 *     and DATABASE_URL_UNPOOLED are read; values are never printed.
 *   - --dry-run prints planned create/delete/skip counts and writes nothing.
 *   - --verify prints current seeded/reply counts and exits (read-only).
 *   - --scale=N multiplies the 18 base waitlist entries (default 1).
 *
 * Usage: pnpm seed:community [--dry-run] [--verify] [--scale=N] [--env-file=PATH]
 */
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  REVIEW_REPLY_BASE_COUNT,
  SEED_COMMUNITY_WAITLIST_PREFIX,
  WAITLIST_BASE_COUNT,
  buildReviewReplyPlan,
  buildWaitlistPlan,
  loadDatabaseEnvFile,
  summarizeReviewReplyVerification,
  summarizeWaitlistStatuses,
  waitlistCleanupWhere,
} from "./lib/seed-community.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const USAGE = `seed-community - idempotent waitlist entries and official review replies

  --dry-run            print the plan and current counts, write nothing
  --verify             print current seeded counts and exit (read-only)
  --scale=N            multiply the ${WAITLIST_BASE_COUNT} base waitlist entries (default 1)
  --env-file=PATH      read DATABASE_URL/DATABASE_URL_UNPOOLED from PATH (default .env)
  -h, --help           show this help

Waitlist rows are only deleted when their id starts with
"${SEED_COMMUNITY_WAITLIST_PREFIX}". Review replies are only filled when
adminReply is empty; existing admin replies are never overwritten.`;

function parseArgs(args) {
  const options = { dryRun: false, verify: false, help: false, scale: null, envFile: null, unknown: [] };
  for (const raw of args) {
    const arg = raw.trim();
    if (!arg || arg === "--") continue;
    if (arg === "--dry-run") options.dryRun = true;
    else if (arg === "--verify") options.verify = true;
    else if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg.startsWith("--scale=")) options.scale = arg.slice("--scale=".length);
    else if (arg.startsWith("--env-file=")) options.envFile = arg.slice("--env-file=".length);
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

let SCALE = 1;
if (argv.scale !== null) {
  const rawScale = argv.scale.trim();
  if (!/^[1-9]\d*$/.test(rawScale) || !Number.isSafeInteger(Number(rawScale))) {
    console.error("--scale must be a positive integer (default 1).");
    process.exit(2);
  }
  SCALE = Number(rawScale);
}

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

/**
 * Only synthetic demo accounts may own seeded waitlist rows; real customer
 * accounts are never touched and never fall back as owners.
 */
async function loadOwners(db, limit) {
  return db.user.findMany({
    where: {
      role: "CUSTOMER",
      OR: [
        { email: { startsWith: "demo.customer", endsWith: "@autonova.local" } },
        { email: { startsWith: "seed.customer.", endsWith: "@demo.lacviet.local" } },
      ],
    },
    orderBy: [{ email: "asc" }, { id: "asc" }],
    take: limit,
    select: { id: true, email: true, name: true },
  });
}

async function loadCatalog(db) {
  const models = await db.vehicleModel.findMany({
    where: { status: "PUBLISHED", trims: { some: {} } },
    orderBy: { slug: "asc" },
    select: {
      id: true,
      slug: true,
      status: true,
      trims: { orderBy: [{ name: "asc" }, { id: "asc" }], select: { id: true } },
    },
  });
  return { models };
}

async function loadActiveWaitlist(db) {
  return db.waitlistEntry.findMany({
    where: { status: { in: ["WAITING", "NOTIFIED"] } },
    select: { id: true, email: true, modelId: true, trimId: true, status: true },
  });
}

async function loadPublishedReviews(db) {
  return db.vehicleReview.findMany({
    where: { status: "PUBLISHED" },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      rating: true,
      body: true,
      adminReply: true,
      createdAt: true,
      status: true,
      vehicleModel: { select: { name: true, slug: true } },
    },
  });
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
    return `seed-community failed (Prisma ${code}). Check database state and retry.`;
  }
  const message = error instanceof Error ? error.message : String(error);
  return `seed-community failed: ${redactErrorText(message)}`;
}

async function verify(db) {
  const target = WAITLIST_BASE_COUNT * SCALE;
  const seededRows = await db.waitlistEntry.findMany({
    where: waitlistCleanupWhere(),
    select: { status: true },
  });
  const breakdown = summarizeWaitlistStatuses(seededRows.map((row) => row.status));
  console.log(
    `verify waitlist seeded=${seededRows.length}/${target} waiting=${breakdown.WAITING} notified=${breakdown.NOTIFIED} fulfilled=${breakdown.FULFILLED} cancelled=${breakdown.CANCELLED}`,
  );

  const reviews = await loadPublishedReviews(db);
  const summary = summarizeReviewReplyVerification({ reviews, limit: REVIEW_REPLY_BASE_COUNT });
  console.log(
    `verify reviews selected=${summary.selected}/${summary.limit} replied=${summary.replied}/${summary.selected} exact=${summary.exact}/${summary.selected} planned=${summary.plannedUpdates} published=${summary.published} publishedReplies=${summary.publishedReplies}`,
  );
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
    const [owners, catalog, activeWaitlist, reviews] = await Promise.all([
      loadOwners(db, WAITLIST_BASE_COUNT * SCALE),
      loadCatalog(db),
      loadActiveWaitlist(db),
      loadPublishedReviews(db),
    ]);
    const waitlistPlan = buildWaitlistPlan({
      owners,
      catalog,
      existingWaitlist: activeWaitlist,
      now,
      scale: SCALE,
    });
    const reviewPlan = buildReviewReplyPlan({ reviews, now, limit: REVIEW_REPLY_BASE_COUNT });

    if (DRY) {
      const existingOwnWaitlist = await db.waitlistEntry.count({ where: waitlistCleanupWhere() });
      console.log(`dry-run scale=${SCALE}`);
      console.log(
        `waitlist create=${waitlistPlan.waitlist.length} delete=${existingOwnWaitlist} skipped=${waitlistPlan.skipped} target=${waitlistPlan.target} models=${waitlistPlan.models} owners=${waitlistPlan.ownersAvailable}`,
      );
      console.log(
        `reviews updates=${reviewPlan.updates.length} skipExisting=${reviewPlan.skippedExisting} selected=${reviewPlan.selected.length}/${reviewPlan.limit} shortfall=${reviewPlan.shortfall}`,
      );
      return;
    }

    const result = await db.$transaction(
      async (tx) => {
        const deletedWaitlist = (await tx.waitlistEntry.deleteMany({ where: waitlistCleanupWhere() })).count;
        let createdWaitlist = 0;
        if (waitlistPlan.waitlist.length > 0) {
          createdWaitlist = (
            await tx.waitlistEntry.createMany({ data: waitlistPlan.waitlist, skipDuplicates: true })
          ).count;
        }

        let repliedReviews = 0;
        for (const update of reviewPlan.updates) {
          const updated = await tx.vehicleReview.updateMany({
            where: {
              id: update.id,
              status: "PUBLISHED",
              adminReply: update.expectedAdminReply === null ? null : update.expectedAdminReply,
            },
            data: { adminReply: update.adminReply, adminRepliedAt: update.adminRepliedAt },
          });
          repliedReviews += updated.count;
        }

        return { deletedWaitlist, createdWaitlist, repliedReviews };
      },
      { maxWait: 30_000, timeout: 180_000 },
    );

    const waitlistSkipped = waitlistPlan.skipped + (waitlistPlan.waitlist.length - result.createdWaitlist);
    const reviewSkipped = reviewPlan.skippedExisting + (reviewPlan.updates.length - result.repliedReviews);
    console.log(
      `waitlist created=${result.createdWaitlist} deleted=${result.deletedWaitlist} skipped=${waitlistSkipped} target=${waitlistPlan.target}`,
    );
    console.log(
      `reviews replied=${result.repliedReviews} skipped=${reviewSkipped} selected=${reviewPlan.selected.length}/${reviewPlan.limit} shortfall=${reviewPlan.shortfall}`,
    );
  } finally {
    await db.$disconnect().catch(() => undefined);
  }
}

main().catch((error) => {
  console.error(safeFailure(error));
  process.exitCode = 1;
});
