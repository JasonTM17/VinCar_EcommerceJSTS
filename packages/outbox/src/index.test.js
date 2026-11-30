// Tests for the outbox dispatcher's atomic claiming behavior.
//
// This file is plain JS on purpose: the package has no @types/node dependency,
// so a src/*.test.ts importing node:test would not typecheck. It runs against
// the compiled dist output (the monorepo builds packages before running tests).
const test = require('node:test');
const assert = require('node:assert/strict');

const { dispatchOutbox } = require('../dist/index.js');

/**
 * Minimal in-memory Prisma stand-in covering the exact query shapes
 * dispatchOutbox uses. updateMany bodies run synchronously (like a single
 * UPDATE statement), so a lost claim race is reported as count 0.
 *
 * notification.create / outboxEvent.update return lazy thenables so their
 * side effects only run when awaited inside $transaction, mirroring how
 * Prisma defers array-transaction elements and rolls back on failure.
 */
function lazy(fn) {
  let executed = false;
  let inner;
  return {
    then(onFulfilled, onRejected) {
      if (!executed) {
        executed = true;
        inner = fn();
      }
      return Promise.resolve(inner).then(onFulfilled, onRejected);
    },
    catch(onRejected) {
      return this.then(undefined, onRejected);
    },
  };
}

function createFakePrisma(seedEvents) {
  const events = new Map();
  for (const e of seedEvents) {
    events.set(e.id, { attempts: 0, processedAt: null, createdAt: new Date(), ...e });
  }
  const notifications = [];
  const prisma = {
    __failNotifications: false,
    __events: events,
    __notifications: notifications,
    outboxEvent: {
      findMany: async ({ where, orderBy, take }) =>
        [...events.values()]
          .filter((r) => matches(r, where))
          .sort((a, b) => (orderBy?.createdAt === 'asc' ? a.createdAt - b.createdAt : 0))
          .slice(0, take ?? Infinity)
          .map((r) => ({ ...r })),
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const row of events.values()) {
          if (matches(row, where)) {
            apply(row, data);
            count += 1;
          }
        }
        return { count };
      },
      update: ({ where, data }) =>
        lazy(() => {
          const row = events.get(where.id);
          if (!row) throw new Error(`outbox row not found: ${where.id}`);
          apply(row, data);
          return { ...row };
        }),
    },
    notification: {
      create: ({ data }) =>
        lazy(() => {
          if (prisma.__failNotifications) throw new Error('notification insert failed');
          const row = { id: `n${notifications.length + 1}`, ...data };
          notifications.push(row);
          return row;
        }),
    },
    $transaction: async (promises) => {
      const out = [];
      for (const p of promises) out.push(await p);
      return out;
    },
  };
  return prisma;
}

function matches(row, where) {
  if (where.id !== undefined && row.id !== where.id) return false;
  if (where.status !== undefined && row.status !== where.status) return false;
  if (where.processedAt?.lt !== undefined && !(row.processedAt instanceof Date && row.processedAt < where.processedAt.lt)) return false;
  return true;
}

function apply(row, data) {
  if (data.status !== undefined) row.status = data.status;
  if (data.processedAt !== undefined) row.processedAt = data.processedAt;
  if (data.attempts?.increment !== undefined) row.attempts += data.attempts.increment;
}

const PAYLOAD = { userId: 'u1', orderId: 'ord-1', amountVnd: '1000' };

test('pending events are claimed and processed into notifications', async () => {
  const prisma = createFakePrisma([
    { id: 'e1', type: 'ORDER_CREATED', payload: { userId: 'u1', orderId: 'ord-1' }, status: 'PENDING' },
    { id: 'e2', type: 'PAYMENT_SUCCEEDED', payload: PAYLOAD, status: 'PENDING' },
  ]);
  const result = await dispatchOutbox(prisma);
  assert.deepEqual(result, { pending: 2, processed: 2 });
  assert.equal(prisma.__notifications.length, 2);
  assert.equal(prisma.__events.get('e1').status, 'PROCESSED');
  assert.equal(prisma.__events.get('e2').status, 'PROCESSED');
  assert.ok(prisma.__events.get('e1').processedAt instanceof Date);
  const n = prisma.__notifications.find((x) => x.type === 'PAYMENT_SUCCEEDED');
  assert.equal(n.userId, 'u1');
  assert.match(n.body, /ord-1/);
});

test('empty outbox is a no-op', async () => {
  const prisma = createFakePrisma([]);
  assert.deepEqual(await dispatchOutbox(prisma), { pending: 0, processed: 0 });
  assert.equal(prisma.__notifications.length, 0);
});

test('unknown event type is marked FAILED with attempts incremented, not processed', async () => {
  const prisma = createFakePrisma([{ id: 'e1', type: 'NOPE', payload: {}, status: 'PENDING' }]);
  const result = await dispatchOutbox(prisma);
  assert.deepEqual(result, { pending: 1, processed: 0 });
  const row = prisma.__events.get('e1');
  assert.equal(row.status, 'FAILED');
  assert.equal(row.attempts, 1);
  assert.equal(row.processedAt, null);
  assert.equal(prisma.__notifications.length, 0);
});

test('two concurrent dispatches cannot double-dispatch the same event', async () => {
  const prisma = createFakePrisma([{ id: 'e1', type: 'ORDER_CREATED', payload: { userId: 'u1', orderId: 'ord-1' }, status: 'PENDING' }]);
  const [a, b] = await Promise.all([dispatchOutbox(prisma), dispatchOutbox(prisma)]);
  // Both dispatches observed the event as PENDING, but only one claim won.
  assert.equal(a.pending + b.pending >= 1, true);
  assert.equal(a.processed + b.processed, 1);
  assert.equal(prisma.__notifications.length, 1);
  assert.equal(prisma.__events.get('e1').status, 'PROCESSED');
});

test('a lost claim (count 0) skips the event without a notification', async () => {
  const prisma = createFakePrisma([{ id: 'e1', type: 'ORDER_CREATED', payload: { userId: 'u1', orderId: 'ord-1' }, status: 'PENDING' }]);
  // Simulate another worker holding the claim: findMany snapshot still shows
  // PENDING, but the row is already PROCESSING when the claim UPDATE runs.
  const origFindMany = prisma.outboxEvent.findMany;
  prisma.outboxEvent.findMany = async (args) => {
    const rows = await origFindMany(args);
    prisma.__events.get('e1').status = 'PROCESSING';
    prisma.__events.get('e1').processedAt = new Date();
    return rows;
  };
  const result = await dispatchOutbox(prisma);
  assert.deepEqual(result, { pending: 1, processed: 0 });
  assert.equal(prisma.__notifications.length, 0);
  assert.equal(prisma.__events.get('e1').status, 'PROCESSING');
});

test('stale PROCESSING claims are reclaimed and retried', async () => {
  const prisma = createFakePrisma([
    { id: 'e1', type: 'ORDER_CREATED', payload: { userId: 'u1', orderId: 'ord-1' }, status: 'PROCESSING', processedAt: new Date(Date.now() - 10 * 60_000) },
  ]);
  const result = await dispatchOutbox(prisma);
  assert.deepEqual(result, { pending: 1, processed: 1 });
  assert.equal(prisma.__events.get('e1').status, 'PROCESSED');
  assert.equal(prisma.__notifications.length, 1);
});

test('fresh PROCESSING claims by another worker are left alone', async () => {
  const prisma = createFakePrisma([
    { id: 'e1', type: 'ORDER_CREATED', payload: { userId: 'u1', orderId: 'ord-1' }, status: 'PROCESSING', processedAt: new Date() },
  ]);
  const result = await dispatchOutbox(prisma);
  assert.deepEqual(result, { pending: 0, processed: 0 });
  assert.equal(prisma.__events.get('e1').status, 'PROCESSING');
  assert.equal(prisma.__notifications.length, 0);
});

test('a failed dispatch releases the claim so the event stays retryable', async () => {
  const prisma = createFakePrisma([{ id: 'e1', type: 'ORDER_CREATED', payload: { userId: 'u1', orderId: 'ord-1' }, status: 'PENDING' }]);
  prisma.__failNotifications = true;
  await assert.rejects(() => dispatchOutbox(prisma), /notification insert failed/);
  const row = prisma.__events.get('e1');
  assert.equal(row.status, 'PENDING');
  assert.equal(row.processedAt, null);
  assert.equal(prisma.__notifications.length, 0);
  // Next dispatch succeeds.
  prisma.__failNotifications = false;
  const result = await dispatchOutbox(prisma);
  assert.deepEqual(result, { pending: 1, processed: 1 });
  assert.equal(prisma.__events.get('e1').status, 'PROCESSED');
  assert.equal(prisma.__notifications.length, 1);
});

test('limit caps how many events one dispatch handles', async () => {
  const prisma = createFakePrisma([
    { id: 'e1', type: 'ORDER_CREATED', payload: { userId: 'u1', orderId: 'o1' }, status: 'PENDING' },
    { id: 'e2', type: 'ORDER_CREATED', payload: { userId: 'u1', orderId: 'o2' }, status: 'PENDING' },
  ]);
  const result = await dispatchOutbox(prisma, 1);
  assert.deepEqual(result, { pending: 1, processed: 1 });
  assert.equal(prisma.__events.get('e2').status, 'PENDING');
});
