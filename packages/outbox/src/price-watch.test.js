const test = require("node:test");
const assert = require("node:assert/strict");
const {
  DEFAULT_GROWTH_SWEEP_MS,
  MAX_GROWTH_SWEEP_MS,
  MIN_GROWTH_SWEEP_MS,
  clampGrowthSweepMs,
  deliver,
  observe,
  shouldAlert,
} = require("../dist/index.js");

test("growth sweep interval defaults and clamps to 60s..24h", () => {
  assert.equal(clampGrowthSweepMs(undefined), DEFAULT_GROWTH_SWEEP_MS);
  assert.equal(clampGrowthSweepMs(""), DEFAULT_GROWTH_SWEEP_MS);
  assert.equal(clampGrowthSweepMs("abc"), DEFAULT_GROWTH_SWEEP_MS);
  assert.equal(clampGrowthSweepMs("0"), DEFAULT_GROWTH_SWEEP_MS);
  assert.equal(clampGrowthSweepMs("1000"), MIN_GROWTH_SWEEP_MS);
  assert.equal(clampGrowthSweepMs(String(MAX_GROWTH_SWEEP_MS * 2)), MAX_GROWTH_SWEEP_MS);
  assert.equal(clampGrowthSweepMs("600000"), 600_000);
});

test("only new reductions, no catch-up after pause", () => {
  const prices = [600n, 580n, 580n, 590n, 570n];
  const start = new Date(100);
  assert.deepEqual(
    prices.slice(1).map((value, index) => shouldAlert(prices[index], value, start, start)),
    [true, false, false, true],
  );
  assert.equal(shouldAlert(5n, 3n, new Date(99), start), false);
  assert.equal(shouldAlert(5n, 0n, start, start), false);
  assert.equal(shouldAlert(5n, 6n, start, start), false);
});

function createDeliverFake({ events, watch, flagEnabled = true }) {
  const outbox = new Map(
    events.map((event) => [
      event.id,
      { status: "WATCH_PENDING", createdAt: new Date(1000), processedAt: null, attempts: 0, ...event },
    ]),
  );
  const notifications = [];
  const tx = {
    $queryRaw: async (strings) => {
      const sql = strings.join("?");
      if (sql.includes('FROM "FeatureFlag"')) {
        return [{ enabled: flagEnabled, updatedAt: new Date(0) }];
      }
      if (sql.includes('FROM "OutboxEvent"')) {
        const next = [...outbox.values()].find(
          (row) => row.status === "WATCH_PENDING" && row.type === "PRICE_DROP",
        );
        return next ? [{ id: next.id, createdAt: next.createdAt, payload: next.payload }] : [];
      }
      if (sql.includes('FROM "PriceWatch"')) return watch ? [watch] : [];
      return [];
    },
    outboxEvent: {
      createMany: async ({ data, skipDuplicates }) => {
        let count = 0;
        for (const row of data) {
          if (outbox.has(row.id)) {
            if (skipDuplicates) continue;
            throw new Error(`duplicate outbox id ${row.id}`);
          }
          outbox.set(row.id, { status: "PENDING", attempts: 0, createdAt: new Date(2000), ...row });
          count += 1;
        }
        return { count };
      },
      update: async ({ where, data }) => {
        const row = outbox.get(where.id);
        if (!row) throw new Error(`missing outbox row ${where.id}`);
        Object.assign(row, data);
        return { ...row };
      },
    },
    notification: {
      createMany: async ({ data, skipDuplicates }) => {
        let count = 0;
        for (const row of data) {
          if (notifications.some((existing) => existing.id === row.id)) {
            if (skipDuplicates) continue;
            throw new Error(`duplicate notification id ${row.id}`);
          }
          notifications.push(row);
          count += 1;
        }
        return { count };
      },
    },
  };
  const db = {
    $transaction: async (fn) => fn(tx),
  };
  return { db, outbox, notifications };
}

function createObserveFake(rows) {
  const events = [];
  const tx = {
    $queryRaw: async (strings) => {
      const sql = strings.join("?");
      if (sql.includes('FROM "FeatureFlag"')) {
        return [{ enabled: true, updatedAt: new Date(0) }];
      }
      return [];
    },
    priceWatch: {
      findMany: async ({ where, take }) =>
        rows
          .filter((row) => (!where.enabled || row.enabled === true) && (!where.id?.gt || row.id > where.id.gt))
          .sort((a, b) => a.id.localeCompare(b.id))
          .slice(0, take ?? Infinity)
          .map((row) => ({ ...row })),
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const row of rows) {
          if (where.id !== undefined && row.id !== where.id) continue;
          if (where.enabled !== undefined && row.enabled !== where.enabled) continue;
          if (where.version !== undefined && row.version !== where.version) continue;
          if (data.enabled !== undefined) row.enabled = data.enabled;
          if (data.paused !== undefined) row.paused = data.paused;
          if (data.lastObservedVnd !== undefined) row.lastObservedVnd = data.lastObservedVnd;
          if (data.version?.increment) row.version += data.version.increment;
          count += 1;
        }
        return { count };
      },
    },
    outboxEvent: {
      create: async ({ data }) => {
        events.push(data);
        return data;
      },
    },
  };
  return {
    db: { $transaction: async (fn) => fn(tx) },
    rows,
    events,
  };
}

function watchRow(overrides = {}) {
  const price = overrides.price ?? 600n;
  return {
    id: "w1",
    ownerId: "u1",
    enabled: true,
    paused: false,
    version: 1,
    lastObservedVnd: price,
    updatedAt: new Date(0),
    trim: { basePriceVnd: price, model: { status: "PUBLISHED" } },
    ...overrides,
  };
}

test("observe pauses hidden or unpriced watches with paused=true and clears paused on healthy updates", async () => {
  const rows = [
    watchRow({ id: "w-hidden", trim: { basePriceVnd: 600n, model: { status: "HIDDEN" } } }),
    watchRow({ id: "w-unpriced", trim: { basePriceVnd: 0n, model: { status: "PUBLISHED" } } }),
    watchRow({
      id: "w-healthy",
      paused: true,
      lastObservedVnd: 600n,
      trim: { basePriceVnd: 580n, model: { status: "PUBLISHED" } },
    }),
  ];
  // The fake mirrors the DB default: a new watch starts unpaused.
  assert.equal(watchRow().paused, false);
  const { db } = createObserveFake(rows);

  await observe(db);

  const hidden = rows.find((row) => row.id === "w-hidden");
  const unpriced = rows.find((row) => row.id === "w-unpriced");
  const healthy = rows.find((row) => row.id === "w-healthy");
  assert.deepEqual(
    { enabled: hidden.enabled, paused: hidden.paused, version: hidden.version },
    { enabled: false, paused: true, version: 2 },
  );
  assert.deepEqual(
    { enabled: unpriced.enabled, paused: unpriced.paused, version: unpriced.version },
    { enabled: false, paused: true, version: 2 },
  );
  assert.deepEqual(
    {
      enabled: healthy.enabled,
      paused: healthy.paused,
      version: healthy.version,
      lastObservedVnd: healthy.lastObservedVnd,
    },
    { enabled: true, paused: false, version: 2, lastObservedVnd: 580n },
  );
});

const WATCH = {
  ownerId: "u1",
  priceAlertEmail: false,
  slug: "vf-9",
  model: "VF 9",
  trim: "Plus",
  trimId: "trim-1",
};

const DROP_EVENT = {
  id: "price:w1:2",
  type: "PRICE_DROP",
  status: "WATCH_PENDING",
  payload: { watchId: "w1", version: 2, old: "600000000", price: "550000000" },
};

test("price-drop delivery keeps email OFF by default (explicit opt-in required)", async () => {
  const { db, outbox, notifications } = createDeliverFake({
    events: [DROP_EVENT],
    watch: WATCH,
  });

  await deliver(db);

  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].id, "price:w1:2");
  assert.equal(notifications[0].type, "PRICE_DROP");
  assert.equal(notifications[0].href, "/vehicles/vf-9?from=price-alert&trim=trim-1");
  assert.equal(outbox.get("price:w1:2").status, "PROCESSED");
  const emailEvents = [...outbox.values()].filter((row) => row.type === "PRICE_DROP_ALERT");
  assert.equal(emailEvents.length, 0);
  assert.equal(outbox.has("price:w1:2:email"), false);
});

test("price-drop delivery with consent adds one replay-safe email-only outbox event", async () => {
  const { db, outbox, notifications } = createDeliverFake({
    events: [DROP_EVENT],
    watch: { ...WATCH, priceAlertEmail: true },
  });

  await deliver(db);

  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].type, "PRICE_DROP");
  const emailEvents = [...outbox.values()].filter((row) => row.type === "PRICE_DROP_ALERT");
  assert.equal(emailEvents.length, 1);
  const emailEvent = outbox.get("price:w1:2:email");
  assert.equal(emailEvent.status, "PENDING");
  assert.deepEqual(emailEvent.payload, {
    userId: "u1",
    watchId: "w1",
    version: 2,
    model: "VF 9",
    trim: "Plus",
    modelSlug: "vf-9",
    trimId: "trim-1",
    old: "600000000",
    new: "550000000",
    price: "550000000",
    href: "/vehicles/vf-9?from=price-alert&trim=trim-1",
    channels: ["email"],
  });

  // Replaying the delivery (or a concurrent retry) must not mint a second
  // email event or notification because ids are deterministic and skip-dupes.
  outbox.set("price:w1:2", { ...outbox.get("price:w1:2"), status: "WATCH_PENDING", processedAt: null });
  await deliver(db);
  assert.equal([...outbox.values()].filter((row) => row.type === "PRICE_DROP_ALERT").length, 1);
  assert.equal(notifications.length, 1);
});
