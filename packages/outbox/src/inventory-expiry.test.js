// Tests for the shared expired-reservation sweeper used by both API and worker.
const test = require('node:test');
const assert = require('node:assert/strict');

const { releaseExpiredReservations } = require('../dist/index.js');

function makePrisma({ expired = [], remaining = 0, tx }) {
  return {
    inventoryReservation: {
      findMany: async () => expired,
      count: async () => remaining,
    },
    $transaction: async (cb) => cb(tx),
  };
}

test('releaseExpiredReservations cancels order, releases unit, cleans incentives, cancels referral, notifies and audits', async () => {
  const calls = { raw: [], exec: [], audits: [], notifications: [], outbox: [], coupons: 0, marketing: 0, tradeIn: 0 };
  const reservation = {
    id: 'res-1',
    orderId: 'ord-1',
    vehicleUnitId: 'unit-1',
    status: 'HELD',
    order: { userId: 'u1', tradeInRequestId: 'trade-1', tradeInCreditVnd: 150_000_000n },
  };
  const tx = {
    $queryRaw: async (strings, ...vals) => {
      calls.raw.push({ sql: strings.join('?'), vals });
      return [];
    },
    $executeRaw: async (strings, ...vals) => {
      calls.exec.push({ sql: strings.join('?'), vals });
      return 1;
    },
    order: { updateMany: async () => ({ count: 1 }) },
    referral: {
      findUnique: async () => ({ id: 'ref-1', status: 'PENDING', code: 'LV-ABC123' }),
      updateMany: async () => ({ count: 1 }),
    },
    couponRedemption: { deleteMany: async () => { calls.coupons += 1; return { count: 1 }; } },
    marketingEvent: { deleteMany: async () => { calls.marketing += 1; return { count: 1 }; } },
    tradeInRequest: { updateMany: async () => { calls.tradeIn += 1; return { count: 1 }; } },
    notification: { create: async ({ data }) => { calls.notifications.push(data); return data; } },
    outboxEvent: { create: async ({ data }) => { calls.outbox.push(data); return data; } },
    auditLog: { create: async ({ data }) => { calls.audits.push(data); return data; } },
  };

  const result = await releaseExpiredReservations(makePrisma({ expired: [reservation], remaining: 2, tx }));
  assert.deepEqual(result, { expired: 1, released: 1, remaining: 2 });
  assert.equal(calls.raw.length, 1);
  assert.match(calls.raw[0].sql, /FOR UPDATE/);
  assert.equal(calls.exec.length, 2);
  assert.equal(calls.coupons, 1);
  assert.equal(calls.marketing, 1);
  assert.equal(calls.tradeIn, 1);
  assert.equal(calls.notifications.length, 1);
  assert.equal(calls.notifications[0].type, 'ORDER_CANCELLED');
  assert.equal(calls.outbox.length, 1);
  assert.deepEqual(calls.outbox[0].payload.channels, ['email']);
  assert.deepEqual(
    calls.audits.map((a) => a.action).sort(),
    ['ORDER_CANCELLED', 'REFERRAL_CANCELLED', 'TRADE_IN_CREDIT_RELEASED'],
  );
});

test('releaseExpiredReservations skips when order moved off PENDING_DEPOSIT', async () => {
  let execCalled = false;
  const reservation = { id: 'res-1', orderId: 'ord-1', vehicleUnitId: 'unit-1', order: { userId: 'u1' } };
  const tx = {
    $queryRaw: async () => [],
    $executeRaw: async () => { execCalled = true; return 1; },
    order: { updateMany: async () => ({ count: 0 }) },
  };
  const result = await releaseExpiredReservations(makePrisma({ expired: [reservation], tx }));
  assert.deepEqual(result, { expired: 1, released: 0, remaining: 0 });
  assert.equal(execCalled, false);
});

test('releaseExpiredReservations rolls back cleanly when reservation claim loses the race', async () => {
  let auditCalled = false;
  const reservation = { id: 'res-1', orderId: 'ord-1', vehicleUnitId: 'unit-1', order: { userId: 'u1' } };
  const tx = {
    $queryRaw: async () => [],
    $executeRaw: async () => 0,
    order: { updateMany: async () => ({ count: 1 }) },
    auditLog: { create: async () => { auditCalled = true; } },
  };
  const result = await releaseExpiredReservations(makePrisma({ expired: [reservation], tx }));
  assert.deepEqual(result, { expired: 1, released: 0, remaining: 0 });
  assert.equal(auditCalled, false);
});
