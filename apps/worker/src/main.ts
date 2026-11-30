import { PrismaClient } from '@prisma/client';

import { dispatchOutbox } from '@autonova/outbox';

const prisma = new PrismaClient();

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
    const result = await dispatchOutbox(prisma);
    if (result.processed > 0) console.log(`[worker] dispatched ${result.processed} outbox event(s)`);
  } catch (error) {
    // A failed dispatch leaves events retryable (back to PENDING, or reclaimed
    // after the claim lease expires), so a later tick retries them.
    console.error('[worker] dispatch failed', error);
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
  console.log(`[worker] ${signal} received, shutting down`);
  if (timer) clearTimeout(timer); // stop any pending poll
  await prisma.$disconnect();
  process.exit(0);
}

async function main() {
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  await run();
  console.log(`[worker] outbox worker polling every ${INTERVAL_MS}ms (+0-${JITTER_MS}ms jitter)`);
}

void main();
