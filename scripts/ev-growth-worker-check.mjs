// Isolated worker fixture: concurrent observe/deliver, pause-on-hidden, opt-out,
// flag-off and cleanup. Requires `--isolated-worker` and the fixed test DB URL.
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const { PrismaClient } = createRequire(new URL("../apps/api/package.json", import.meta.url))("@prisma/client");
const { observe, deliver } = createRequire(new URL("../packages/outbox/package.json", import.meta.url))("./dist/index.js");

if (!process.argv.includes("--isolated-worker")) {
  throw new Error("Run with --isolated-worker against the isolated fixture database only");
}
assert.equal(process.env.DATABASE_URL, "postgresql://evtest:fixture@127.0.0.1:55941/evtest");

const db = new PrismaClient();
let watchId = null;
let originalPrice = null;
let originalStatus = null;
let originalFlag = null;
let ownerId = null;
let trimId = null;
let modelId = null;

try {
  ownerId = (await db.user.findFirstOrThrow({ where: { role: "CUSTOMER" }, select: { id: true } })).id;
  const trim = await db.vehicleTrim.findFirstOrThrow({
    where: { model: { status: "PUBLISHED" }, basePriceVnd: { gt: 500_000_000n } },
    select: { id: true, basePriceVnd: true, modelId: true, model: { select: { status: true } } },
  });
  trimId = trim.id;
  modelId = trim.modelId;
  originalPrice = trim.basePriceVnd;
  originalStatus = trim.model.status;
  const flag = await db.featureFlag.findUniqueOrThrow({ where: { key: "priceAlerts" }, select: { enabled: true } });
  originalFlag = flag.enabled;

  const setPrice = (millions) => db.vehicleTrim.update({ where: { id: trimId }, data: { basePriceVnd: BigInt(millions) * 1_000_000n } });
  const prefix = () => "price:" + watchId + ":";
  const count = () => db.notification.count({ where: { id: { startsWith: prefix() } } });
  const outboxCount = () =>
    db.outboxEvent.count({ where: { id: { startsWith: prefix() } } });

  await db.featureFlag.update({ where: { key: "priceAlerts" }, data: { enabled: true } });
  await db.priceWatch.deleteMany({ where: { ownerId, trimId } });
  await setPrice(600);
  const watch = await db.priceWatch.create({
    data: { ownerId, trimId, baselineVnd: 600_000_000n, lastObservedVnd: 600_000_000n },
  });
  watchId = watch.id;

  // 600 -> 580 -> 580 -> 590 -> 570 yields exactly two alerts, even with two sweeps racing each step.
  for (const millions of [580, 580, 590, 570]) {
    await setPrice(millions);
    await Promise.all([observe(db), observe(db)]);
    await Promise.all([deliver(db), deliver(db)]);
    await deliver(db);
  }
  assert.equal(await count(), 2);

  // Hidden model pauses the watch instead of catching up after it returns.
  await db.vehicleModel.update({ where: { id: modelId }, data: { status: "HIDDEN" } });
  await observe(db);
  assert.equal((await db.priceWatch.findUniqueOrThrow({ where: { id: watchId } })).enabled, false);
  await db.vehicleModel.update({ where: { id: modelId }, data: { status: originalStatus } });
  await setPrice(590);
  await observe(db);
  assert.equal(await count(), 2);

  // Re-enable (fresh baseline simulated), drop once, then opt out before delivery.
  await setPrice(500);
  await db.priceWatch.update({
    where: { id: watchId },
    data: { enabled: true, baselineVnd: 500_000_000n, lastObservedVnd: 500_000_000n, version: { increment: 1 } },
  });
  await observe(db);
  await setPrice(480);
  await observe(db);
  const outboxBeforeOptOut = await outboxCount();
  assert.equal(outboxBeforeOptOut, 3);
  await db.priceWatch.update({ where: { id: watchId }, data: { enabled: false, version: { increment: 1 } } });
  await deliver(db);
  assert.equal(await count(), 2, "opted-out watch must not receive a notification");

  // priceAlerts OFF blocks both observe creation and delivery; no stale catch-up.
  await db.priceWatch.update({ where: { id: watchId }, data: { enabled: true, version: { increment: 1 } } });
  await setPrice(470);
  await db.featureFlag.update({ where: { key: "priceAlerts" }, data: { enabled: false } });
  await observe(db);
  await deliver(db);
  assert.equal(await outboxCount(), outboxBeforeOptOut);
  assert.equal(await count(), 2);
  await db.featureFlag.update({ where: { key: "priceAlerts" }, data: { enabled: true } });
  await observe(db); // updates observation boundary without alerting for the paused interval
  await setPrice(460);
  await observe(db);
  await deliver(db);
  assert.equal(await count(), 3);

  console.log("PASS concurrent watch, hidden pause, opt-out, flag-off and fresh baseline");
} finally {
  if (watchId) {
    await db.notification.deleteMany({ where: { id: { startsWith: "price:" + watchId + ":" } } }).catch(() => undefined);
    await db.outboxEvent.deleteMany({ where: { id: { startsWith: "price:" + watchId + ":" } } }).catch(() => undefined);
    await db.priceWatch.deleteMany({ where: { id: watchId } }).catch(() => undefined);
  }
  if (modelId && originalStatus) {
    await db.vehicleModel.update({ where: { id: modelId }, data: { status: originalStatus } }).catch(() => undefined);
  }
  if (trimId && originalPrice !== null) {
    await db.vehicleTrim.update({ where: { id: trimId }, data: { basePriceVnd: originalPrice } }).catch(() => undefined);
  }
  if (originalFlag !== null) {
    await db.featureFlag.update({ where: { key: "priceAlerts" }, data: { enabled: originalFlag } }).catch(() => undefined);
  }
  await db.$disconnect();
}
