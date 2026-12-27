import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_INVENTORY_SWEEP_MS,
  DEFAULT_OUTBOX_POLL_MS,
  DEFAULT_WORKER_CONNECTION_LIMIT,
  MAX_INVENTORY_SWEEP_MS,
  MAX_OUTBOX_POLL_MS,
  MIN_INVENTORY_SWEEP_MS,
  MIN_OUTBOX_POLL_MS,
  clampInventorySweepMs,
  clampOutboxPollMs,
  createWorkerRunner,
  withWorkerConnectionLimit,
} from './worker-config.ts';

test('clampOutboxPollMs defaults on invalid/empty/zero values and clamps bounds', () => {
  assert.equal(clampOutboxPollMs(undefined), DEFAULT_OUTBOX_POLL_MS);
  assert.equal(clampOutboxPollMs(''), DEFAULT_OUTBOX_POLL_MS);
  assert.equal(clampOutboxPollMs('0'), DEFAULT_OUTBOX_POLL_MS);
  assert.equal(clampOutboxPollMs('-500'), DEFAULT_OUTBOX_POLL_MS);
  assert.equal(clampOutboxPollMs('abc'), DEFAULT_OUTBOX_POLL_MS);
  assert.equal(clampOutboxPollMs('100'), MIN_OUTBOX_POLL_MS);
  assert.equal(clampOutboxPollMs('999999999'), MAX_OUTBOX_POLL_MS);
  assert.equal(clampOutboxPollMs('30000'), 30_000);
});

test('clampInventorySweepMs defaults on invalid values and clamps to 15s..300s', () => {
  assert.equal(clampInventorySweepMs(undefined), DEFAULT_INVENTORY_SWEEP_MS);
  assert.equal(clampInventorySweepMs(''), DEFAULT_INVENTORY_SWEEP_MS);
  assert.equal(clampInventorySweepMs('0'), DEFAULT_INVENTORY_SWEEP_MS);
  assert.equal(clampInventorySweepMs('abc'), DEFAULT_INVENTORY_SWEEP_MS);
  assert.equal(clampInventorySweepMs('5000'), MIN_INVENTORY_SWEEP_MS);
  assert.equal(clampInventorySweepMs('999999'), MAX_INVENTORY_SWEEP_MS);
  assert.equal(clampInventorySweepMs('45000'), 45_000);
});

test('withWorkerConnectionLimit bounds pool without overriding explicit URL param', () => {
  assert.equal(withWorkerConnectionLimit(undefined, '4'), undefined);
  assert.equal(
    withWorkerConnectionLimit('postgresql://u:p@db:5432/autonova?schema=public', ''),
    `postgresql://u:p@db:5432/autonova?schema=public&connection_limit=${DEFAULT_WORKER_CONNECTION_LIMIT}`,
  );
  assert.equal(
    withWorkerConnectionLimit('postgresql://u:p@db:5432/autonova?connection_limit=2', '9'),
    'postgresql://u:p@db:5432/autonova?connection_limit=2',
  );
  assert.equal(
    withWorkerConnectionLimit('postgresql://u:p@db:5432/autonova', '3'),
    'postgresql://u:p@db:5432/autonova?connection_limit=3',
  );
});

test('createWorkerRunner prevents overlapping ticks and waits for in-flight tick on stop', async () => {
  let runs = 0;
  let releaseTick;
  let tickFinished = false;
  const errors = [];

  const runner = createWorkerRunner({
    intervalMs: 60_000,
    jitterMs: 1,
    onTick: async () => {
      runs += 1;
      await new Promise((resolve) => {
        releaseTick = resolve;
      });
      tickFinished = true;
    },
    onError: (err) => errors.push(err),
    drainTimeoutMs: 5_000,
  });

  const first = runner.tick();
  await runner.tick(); // overlaps -> ignored
  assert.equal(runs, 1);
  assert.equal(runner.isInFlight(), true);

  let stopResolved = false;
  const stopPromise = runner.stop().then(() => {
    stopResolved = true;
  });
  await new Promise((resolve) => setTimeout(resolve, 15));
  assert.equal(stopResolved, false);

  releaseTick();
  await Promise.all([first, stopPromise]);
  assert.equal(tickFinished, true);
  assert.equal(stopResolved, true);
  assert.equal(errors.length, 0);
});
