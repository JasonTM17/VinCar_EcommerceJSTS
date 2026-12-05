import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

import { Logger } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

import { createEmailSenderFromEnv, dispatchOutbox } from '@autonova/outbox';

// The plain worker shares the API's local env file during `pnpm dev`. Node does
// not load it automatically outside Nest, and existing process env always wins.
if (!process.env.NODE_ENV) {
  for (const candidate of [resolve(process.cwd(), '../api/.env'), resolve(process.cwd(), 'apps/api/.env')]) {
    if (existsSync(candidate)) {
      process.loadEnvFile(candidate);
      break;
    }
  }
}

const prisma = new PrismaClient();
const logger = new Logger('Worker');
const emailSender = createEmailSenderFromEnv(process.env, logger);

const INTERVAL_MS = Number(process.env.OUTBOX_POLL_MS ?? 15_000);

// Small random jitter so multiple workers do not poll in lockstep.
const JITTER_MS = Math.max(1, Math.min(1_000, Math.floor(INTERVAL_MS / 10)));

let inFlight = false;
let timer: NodeJS.Timeout | undefined;

async function tick() {
  // Never let ticks overlap: a slow dispatch just skips the next poll.
  if (inFlight) return;
  inFlight = true;
  try {
    const result = await dispatchOutbox(prisma, 100, undefined, { emailSender });
    if (result.processed > 0) logger.log(`[worker] dispatched ${result.processed} outbox event(s)`);
  } catch (error) {
    // A failed dispatch leaves events retryable (back to PENDING, or reclaimed
    // after the claim lease expires), so a later tick retries them.
    logger.error('[worker] dispatch failed', error instanceof Error ? error.stack : String(error));
  } finally {
    inFlight = false;
  }
}

function scheduleNext() {
  const delay = INTERVAL_MS + Math.floor(Math.random() * JITTER_MS);
  timer = setTimeout(() => void run(), delay);
}

async function run() {
  await tick();
  scheduleNext();
}

async function shutdown(signal: string) {
  logger.log(`[worker] ${signal} received, shutting down`);
  if (timer) clearTimeout(timer); // stop any pending poll
  await prisma.$disconnect();
  process.exit(0);
}

async function main() {
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  await run();
  logger.log(`[worker] outbox worker polling every ${INTERVAL_MS}ms (+0-${JITTER_MS}ms jitter)`);
}

void main();
