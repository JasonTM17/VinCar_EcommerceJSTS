import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

import { Logger } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

import {
  clampGrowthSweepMs,
  createEmailSenderFromEnv,
  dispatchOutbox,
  emailTrackingConfigFromEnv,
  growthTick,
  releaseExpiredReservations,
} from '@autonova/outbox';
import {
  clampInventorySweepMs,
  clampOutboxPollMs,
  createWorkerRunner,
  withWorkerConnectionLimit,
} from './worker-config';

// The plain worker shares the API's local env files during `pnpm dev`.
// Precedence matches the API's ConfigModule: optional .env.smtp provider
// overlay > .env.local > .env. Node does not load them automatically outside
// Nest, and keys already present in process.env always win.
if (!process.env.NODE_ENV) {
  const candidates = [
    [resolve(process.cwd(), '../api/.env.smtp'), resolve(process.cwd(), 'apps/api/.env.smtp')],
    [resolve(process.cwd(), '../api/.env.local'), resolve(process.cwd(), 'apps/api/.env.local')],
    [resolve(process.cwd(), '../api/.env'), resolve(process.cwd(), 'apps/api/.env')],
  ];
  for (const group of candidates) {
    for (const candidate of group) {
      if (existsSync(candidate)) {
        process.loadEnvFile(candidate);
        break;
      }
    }
  }
}

const logger = new Logger('Worker');

if (!process.env.DATABASE_URL) {
  logger.error('[worker] DATABASE_URL is required but not set');
  process.exit(1);
}

const datasourceUrl = withWorkerConnectionLimit(process.env.DATABASE_URL);
const prisma = new PrismaClient(datasourceUrl ? { datasourceUrl } : undefined);
const emailSender = createEmailSenderFromEnv(process.env, logger);

const OUTBOX_INTERVAL_MS = clampOutboxPollMs(process.env.OUTBOX_POLL_MS);
const OUTBOX_JITTER_MS = Math.max(1, Math.min(1_000, Math.floor(OUTBOX_INTERVAL_MS / 10)));

const INVENTORY_INTERVAL_MS = clampInventorySweepMs(process.env.INVENTORY_SWEEP_MS);
const INVENTORY_JITTER_MS = Math.max(1, Math.min(1_000, Math.floor(INVENTORY_INTERVAL_MS / 10)));

const outboxRunner = createWorkerRunner({
  intervalMs: OUTBOX_INTERVAL_MS,
  jitterMs: OUTBOX_JITTER_MS,
  onTick: async () => {
    const result = await dispatchOutbox(prisma, 100, undefined, {
      emailSender,
      tracking: emailTrackingConfigFromEnv(process.env) ?? undefined,
      onError: (eventId, error) => {
        logger.warn(`[worker] outbox event ${eventId} failed transiently: ${error instanceof Error ? error.message : String(error)}`);
      },
    });
    if (result.processed > 0) logger.log(`[worker] dispatched ${result.processed} outbox event(s)`);
  },
  onError: (error) => {
    logger.error('[worker] dispatch failed', error instanceof Error ? error.stack : String(error));
  },
});

const inventoryRunner = createWorkerRunner({
  intervalMs: INVENTORY_INTERVAL_MS,
  jitterMs: INVENTORY_JITTER_MS,
  onTick: async () => {
    const result = await releaseExpiredReservations(prisma);
    if (result.released > 0) {
      logger.log(`[worker] released ${result.released} expired reservation(s) (remaining=${result.remaining})`);
    }
  },
  onError: (error) => {
    logger.error('[worker] inventory expiry sweep failed', error instanceof Error ? error.stack : String(error));
  },
});

const GROWTH_INTERVAL_MS = clampGrowthSweepMs(process.env.GROWTH_SWEEP_MS);
const GROWTH_JITTER_MS = Math.max(1, Math.min(1_000, Math.floor(GROWTH_INTERVAL_MS / 10)));
const growthRunner = createWorkerRunner({
  intervalMs: GROWTH_INTERVAL_MS,
  jitterMs: GROWTH_JITTER_MS,
  onTick: async () => {
    // growthTick also runs the 24h test-drive reminder sweep, matching the
    // API's embedded GrowthMaintenanceService topology.
    await growthTick(prisma);
  },
  onError: (error) => {
    logger.error('[worker] growth/price/reminder sweep failed', error instanceof Error ? error.stack : String(error));
  },
});
let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.log(`[worker] ${signal} received, draining in-flight work`);
  await Promise.all([outboxRunner.stop(), inventoryRunner.stop(), growthRunner.stop()]);
  await prisma.$disconnect();
  process.exit(0);
}

async function main() {
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  logger.log(
    `[worker] polling outbox every ${OUTBOX_INTERVAL_MS}ms, inventory expiry every ${INVENTORY_INTERVAL_MS}ms, growth/price/reminder sweep every ${GROWTH_INTERVAL_MS}ms`,
  );
  await Promise.all([outboxRunner.run(), inventoryRunner.run(), growthRunner.run()]);
}

void main();
