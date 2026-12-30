#!/usr/bin/env node
/**
 * Production-safe, idempotent growth demo seed.
 *
 * Writes only deterministic `seed-growth-*` namespaces directly with Prisma:
 *   - GrowthSession + GrowthEvent (funnel + home_resume/pdp_cta/voucher_offer)
 *   - GarageDraft rows for up to 12 synthetic demo customer accounts
 *   - PriceWatch rows for up to 15 synthetic demo customer accounts
 *     (only demo.customer*@autonova.local / seed.customer.*@demo.lacviet.local;
 *     real customer accounts are never touched)
 *
 * Configuration:
 *   - DATABASE_URL comes from the shell; only when absent it is read from
 *     `--env-file=PATH` (default `.env` at the repo root). Only DATABASE_URL
 *     and DATABASE_URL_UNPOOLED are read; values are never printed.
 *   - --dry-run prints planned create/delete counts and writes nothing.
 *   - --verify prints current seeded counts and exits (read-only).
 *   - --scale=N multiplies the 600 base sessions (default 1).
 *
 * Usage: pnpm seed:growth [--dry-run] [--verify] [--scale=N] [--env-file=PATH]
 */
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  SEED_GROWTH_PREFIX,
  buildGarageDraftPlan,
  buildGrowthPlan,
  buildPriceWatchPlan,
  loadDatabaseEnvFile,
} from "./lib/seed-growth.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const USAGE = `seed-growth - idempotent growth sessions, garage drafts and price watches

  --dry-run            print the plan and current counts, write nothing
  --verify             print current seeded counts and exit (read-only)
  --scale=N            multiply the 600 base sessions (default 1)
  --env-file=PATH      read DATABASE_URL/DATABASE_URL_UNPOOLED from PATH (default .env)
  -h, --help           show this help

Existing rows are only deleted when they belong to the seed namespace:
GrowthSession ids in this plan, their GrowthEvents, GarageDraft/PriceWatch ids
starting with "${SEED_GROWTH_PREFIX}". Non-seed watches on the same
(owner, trim) pair are skipped, never overwritten.`;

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

function chunkRows(rows, size) {
  const chunks = [];
  for (let index = 0; index < rows.length; index += size) chunks.push(rows.slice(index, index + size));
  return chunks;
}

async function countByChunks(countFn, keys, size = 500) {
  let total = 0;
  for (const chunk of chunkRows(keys, size)) total += await countFn(chunk);
  return total;
}

/**
 * Only synthetic demo accounts may own seeded drafts/watches. Never fall back
 * to arbitrary real customers: production has plenty of documented demo
 * customers (demo.customer*@autonova.local) and seeded demo customers
 * (seed.customer.*@demo.lacviet.local); if fewer exist, seed fewer rows.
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
    select: { id: true },
  });
}

async function loadCatalog(db) {
  const models = await db.vehicleModel.findMany({
    where: { status: "PUBLISHED" },
    orderBy: { slug: "asc" },
    select: {
      id: true,
      slug: true,
      trims: {
        orderBy: [{ name: "asc" }, { id: "asc" }],
        select: {
          id: true,
          name: true,
          basePriceVnd: true,
          rangeKm: true,
          colors: { orderBy: [{ name: "asc" }, { id: "asc" }], select: { id: true } },
          options: { orderBy: [{ name: "asc" }, { id: "asc" }], select: { id: true, category: true } },
        },
      },
    },
  });
  return { models };
}

class DatabaseUnreachableError extends Error {}

function safeFailure(error) {
  if (error instanceof DatabaseUnreachableError) {
    return "Database unreachable: check DATABASE_URL and that the database server accepts connections.";
  }
  const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
  if (["P1001", "P1002", "P1003", "P1017"].includes(code)) {
    return `Database unreachable (Prisma ${code}): check DATABASE_URL and network access.`;
  }
  const message = error instanceof Error ? error.message : String(error);
  return `seed-growth failed: ${message.replace(/postgres(?:ql)?:\/\/\S+/gi, "[redacted-url]").slice(0, 240)}`;
}

async function verify(db) {
  const plan = buildGrowthPlan({ now: Date.now(), scale: SCALE, catalog: { models: [], rentalPlans: [] } });
  const sessionIds = plan.sessions.map((row) => row.id);
  const seededSessions = await countByChunks(
    (chunk) => db.growthSession.count({ where: { id: { in: chunk } } }),
    sessionIds,
  );
  const seededEvents = await countByChunks(
    (chunk) => db.growthEvent.count({ where: { sessionId: { in: chunk } } }),
    sessionIds,
  );
  const drafts = await db.garageDraft.count({ where: { id: { startsWith: SEED_GROWTH_PREFIX } } });
  const watches = await db.priceWatch.count({ where: { id: { startsWith: SEED_GROWTH_PREFIX } } });
  console.log(
    `verify sessions=${seededSessions}/${plan.sessions.length} events=${seededEvents}/${plan.events.length} drafts=${drafts} watches=${watches}`,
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
    const owners = await loadOwners(db, 15);
    const catalog = await loadCatalog(db);
    const rentalPlans = await db.batteryRentalPlan.findMany({
      where: { status: "ACTIVE" },
      orderBy: { id: "asc" },
      select: { id: true, code: true, minRangeKm: true, maxRangeKm: true, status: true },
    });
    const plan = buildGrowthPlan({ now, scale: SCALE, catalog });
    const sessionIds = plan.sessions.map((row) => row.id);

    const draftOwners = owners.slice(0, 12);
    const existingDraftRows =
      draftOwners.length > 0
        ? await db.garageDraft.findMany({
            where: { ownerId: { in: draftOwners.map((owner) => owner.id) } },
            select: { id: true, ownerId: true },
          })
        : [];
    const nonSeedDraftCounts = new Map();
    for (const row of existingDraftRows) {
      if (row.id.startsWith(SEED_GROWTH_PREFIX)) continue;
      nonSeedDraftCounts.set(row.ownerId, (nonSeedDraftCounts.get(row.ownerId) ?? 0) + 1);
    }
    const draftEligibleOwners = draftOwners.filter((owner) => (nonSeedDraftCounts.get(owner.id) ?? 0) < 20);
    const draftSkippedOwners = draftOwners.length - draftEligibleOwners.length;
    const draftPlan = buildGarageDraftPlan({
      owners: draftEligibleOwners,
      catalog,
      rentalPlans,
      now,
      limit: 12,
    });

    const watchOwners = owners.slice(0, 15);
    const existingWatchRows =
      watchOwners.length > 0
        ? await db.priceWatch.findMany({
            where: { ownerId: { in: watchOwners.map((owner) => owner.id) } },
            select: { id: true, ownerId: true, trimId: true },
          })
        : [];
    const watchTrims = catalog.models.flatMap((model) =>
      model.trims
        .filter((trim) => trim.basePriceVnd > 0n)
        .map((trim) => ({ id: trim.id, basePriceVnd: trim.basePriceVnd, model: { status: "PUBLISHED" } })),
    );
    const watchPlan = buildPriceWatchPlan({
      owners: watchOwners,
      trims: watchTrims,
      existingWatches: existingWatchRows,
      now,
      limit: 15,
    });

    if (DRY) {
      const existingSessions = await countByChunks(
        (chunk) => db.growthSession.count({ where: { id: { in: chunk } } }),
        sessionIds,
      );
      const existingEvents = await countByChunks(
        (chunk) => db.growthEvent.count({ where: { sessionId: { in: chunk } } }),
        sessionIds,
      );
      const existingDrafts = await db.garageDraft.count({ where: { id: { startsWith: SEED_GROWTH_PREFIX } } });
      const existingWatches = await db.priceWatch.count({ where: { id: { startsWith: SEED_GROWTH_PREFIX } } });
      console.log(`dry-run scale=${SCALE}`);
      console.log(`sessions create=${plan.sessions.length} delete=${existingSessions}`);
      console.log(`events create=${plan.events.length} delete=${existingEvents}`);
      console.log(`drafts create=${draftPlan.drafts.length} delete=${existingDrafts} skipped=${draftSkippedOwners}`);
      console.log(`watches create=${watchPlan.watches.length} delete=${existingWatches} skipped=${watchPlan.skipped}`);
      return;
    }

    const created = await db.$transaction(
      async (tx) => {
        let deletedEvents = 0;
        let deletedSessions = 0;
        for (const chunk of chunkRows(sessionIds, 500)) {
          const eventsDeleted = await tx.growthEvent.deleteMany({ where: { sessionId: { in: chunk } } });
          deletedEvents += eventsDeleted.count;
          const sessionsDeleted = await tx.growthSession.deleteMany({ where: { id: { in: chunk } } });
          deletedSessions += sessionsDeleted.count;
        }
        const deletedDrafts = (
          await tx.garageDraft.deleteMany({ where: { id: { startsWith: SEED_GROWTH_PREFIX } } })
        ).count;
        const deletedWatches = (
          await tx.priceWatch.deleteMany({ where: { id: { startsWith: SEED_GROWTH_PREFIX } } })
        ).count;

        let createdSessions = 0;
        for (const chunk of chunkRows(plan.sessions, 500)) {
          createdSessions += (await tx.growthSession.createMany({ data: chunk })).count;
        }
        let createdEvents = 0;
        for (const chunk of chunkRows(plan.events, 1000)) {
          createdEvents += (await tx.growthEvent.createMany({ data: chunk })).count;
        }
        let createdDrafts = 0;
        if (draftPlan.drafts.length > 0) {
          createdDrafts = (await tx.garageDraft.createMany({ data: draftPlan.drafts })).count;
        }
        let createdWatches = 0;
        if (watchPlan.watches.length > 0) {
          createdWatches = (
            await tx.priceWatch.createMany({ data: watchPlan.watches, skipDuplicates: true })
          ).count;
        }

        return {
          deletedSessions,
          deletedEvents,
          deletedDrafts,
          deletedWatches,
          createdSessions,
          createdEvents,
          createdDrafts,
          createdWatches,
        };
      },
      { maxWait: 30_000, timeout: 180_000 },
    );

    const draftsSkipped = draftSkippedOwners + (draftPlan.drafts.length - created.createdDrafts);
    const watchesSkipped = watchPlan.skipped + (watchPlan.watches.length - created.createdWatches);
    console.log(`sessions created=${created.createdSessions} deleted=${created.deletedSessions}`);
    console.log(`events created=${created.createdEvents} deleted=${created.deletedEvents}`);
    console.log(`drafts created=${created.createdDrafts} deleted=${created.deletedDrafts} skipped=${draftsSkipped}`);
    console.log(`watches created=${created.createdWatches} deleted=${created.deletedWatches} skipped=${watchesSkipped}`);
  } finally {
    await db.$disconnect().catch(() => undefined);
  }
}

main().catch((error) => {
  console.error(safeFailure(error));
  process.exitCode = 1;
});
