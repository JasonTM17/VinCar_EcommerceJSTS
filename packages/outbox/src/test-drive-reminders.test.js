const test = require("node:test");
const assert = require("node:assert/strict");
const {
  isTestDriveReminderDue,
  remindTestDrives,
  slotStartAt,
} = require("../dist/index.js");

function createReminderFake(bookings) {
  const state = {
    rows: new Map(
      bookings.map((booking) => [
        booking.id,
        {
          reminderSentAt: null,
          status: "CONFIRMED",
          deliveryMode: "AT_DEALER",
          ...booking,
        },
      ]),
    ),
    notifications: [],
    outbox: new Map(),
    failNotifications: false,
  };

  function matches(row, where) {
    if (where.id?.gt !== undefined && !(row.id > where.id.gt)) return false;
    if (where.id !== undefined && typeof where.id === "string" && row.id !== where.id) return false;
    if (where.status !== undefined && row.status !== where.status) return false;
    if (where.reminderSentAt === null && row.reminderSentAt !== null) return false;
    const dateRange = where.slot?.date;
    if (dateRange) {
      const at = row.slot.date.getTime();
      if (dateRange.gte && at < dateRange.gte.getTime()) return false;
      if (dateRange.lte && at > dateRange.lte.getTime()) return false;
    }
    return true;
  }

  const db = {
    testDrive: {
      findMany: async ({ where, take }) => {
        let rows = [...state.rows.values()].filter((row) => matches(row, where));
        rows.sort((a, b) => a.id.localeCompare(b.id));
        rows = rows.slice(0, take ?? Infinity);
        return rows.map((row) => ({
          id: row.id,
          userId: row.userId,
          modelSlug: row.modelSlug,
          deliveryMode: row.deliveryMode,
          dealer: { name: row.dealerName },
          slot: { date: row.slot.date, startTime: row.slot.startTime },
        }));
      },
      updateMany: async ({ where, data }) => {
        const row = state.rows.get(where.id);
        if (!row) return { count: 0 };
        if (where.status !== undefined && row.status !== where.status) return { count: 0 };
        if (where.reminderSentAt === null && row.reminderSentAt !== null) return { count: 0 };
        Object.assign(row, data);
        return { count: 1 };
      },
    },
    notification: {
      createMany: async ({ data, skipDuplicates }) => {
        if (state.failNotifications) throw new Error("notification write failed");
        let count = 0;
        for (const row of data) {
          if (state.notifications.some((existing) => existing.id === row.id)) {
            if (skipDuplicates) continue;
            throw new Error(`duplicate notification ${row.id}`);
          }
          state.notifications.push(row);
          count += 1;
        }
        return { count };
      },
    },
    outboxEvent: {
      createMany: async ({ data, skipDuplicates }) => {
        let count = 0;
        for (const row of data) {
          if (state.outbox.has(row.id)) {
            if (skipDuplicates) continue;
            throw new Error(`duplicate outbox ${row.id}`);
          }
          state.outbox.set(row.id, row);
          count += 1;
        }
        return { count };
      },
    },
    $transaction: async (fn) => {
      const rowsSnapshot = new Map([...state.rows].map(([id, row]) => [id, { ...row }]));
      const notificationsSnapshot = [...state.notifications];
      const outboxSnapshot = new Map([...state.outbox].map(([id, row]) => [id, { ...row }]));
      try {
        return await fn(db);
      } catch (error) {
        state.rows = rowsSnapshot;
        state.notifications = notificationsSnapshot;
        state.outbox = outboxSnapshot;
        throw error;
      }
    },
  };
  return { db, state };
}

const NOW = new Date("2030-01-01T00:00:00.000Z");

function booking(overrides) {
  return {
    id: "b1",
    userId: "u1",
    modelSlug: "vf-9",
    deliveryMode: "AT_DEALER",
    dealerName: "Lạc Việt Hà Nội",
    status: "CONFIRMED",
    reminderSentAt: null,
    slot: { date: new Date("2030-01-01T00:00:00.000Z"), startTime: "09:00" },
    ...overrides,
  };
}

test("slot start converts Vietnam local HH:mm on a UTC-midnight service day to UTC", () => {
  assert.equal(
    slotStartAt(new Date("2030-01-01T00:00:00.000Z"), "09:00").toISOString(),
    "2030-01-01T02:00:00.000Z",
  );
  assert.equal(
    slotStartAt(new Date("2030-01-01T00:00:00.000Z"), "00:30").toISOString(),
    "2029-12-31T17:30:00.000Z",
  );
  assert.equal(slotStartAt(new Date("2030-01-01T00:00:00.000Z"), "25:00"), null);
  assert.equal(isTestDriveReminderDue(new Date("2030-01-01T00:00:00.000Z"), "09:00", NOW), true);
  assert.equal(isTestDriveReminderDue(new Date("2030-01-01T00:00:00.000Z"), "07:00", NOW), false);
  assert.equal(isTestDriveReminderDue(new Date("2030-01-02T00:00:00.000Z"), "07:00", NOW), true);
  assert.equal(isTestDriveReminderDue(new Date("2030-01-02T00:00:00.000Z"), "07:01", NOW), false);
});

test("remindTestDrives reminds only future slots within 24h and includes model/dealer/date/time", async () => {
  const { db, state } = createReminderFake([
    booking({ id: "b-due-2h" }),
    // 07:00 local next day = exactly 24h from NOW -> included at the boundary.
    booking({
      id: "b-due-24h",
      slot: { date: new Date("2030-01-02T00:00:00.000Z"), startTime: "07:00" },
    }),
    // 07:01 local next day = 24h+1m -> outside the window.
    booking({
      id: "b-future-too-far",
      slot: { date: new Date("2030-01-02T00:00:00.000Z"), startTime: "07:01" },
    }),
    // 07:00 local same day = exactly NOW (not in the future).
    booking({
      id: "b-now",
      slot: { date: new Date("2030-01-01T00:00:00.000Z"), startTime: "07:00" },
    }),
    booking({
      id: "b-past",
      slot: { date: new Date("2030-01-01T00:00:00.000Z"), startTime: "06:00" },
    }),
    booking({
      id: "b-bad-time",
      slot: { date: new Date("2030-01-01T00:00:00.000Z"), startTime: "9h" },
    }),
  ]);

  const reminded = await remindTestDrives(db, NOW);

  assert.equal(reminded, 2);
  assert.deepEqual(
    state.notifications.map((row) => row.id).sort(),
    ["test_drive_reminder:b-due-24h", "test_drive_reminder:b-due-2h"],
  );
  const notification = state.notifications.find((row) => row.id === "test_drive_reminder:b-due-2h");
  assert.equal(notification.userId, "u1");
  assert.equal(notification.type, "TEST_DRIVE_REMINDER");
  assert.equal(notification.href, "/me?tab=testdrives");
  assert.match(notification.title, /vf-9/);
  assert.match(notification.body, /vf-9/);
  assert.match(notification.body, /Lạc Việt Hà Nội/);
  assert.match(notification.body, /09:00/);
  assert.match(notification.body, /01\/01\/2030/);
  assert.equal(state.rows.get("b-due-2h").reminderSentAt.getTime(), NOW.getTime());
  assert.equal(state.rows.get("b-future-too-far").reminderSentAt, null);
  assert.equal(state.rows.get("b-now").reminderSentAt, null);
  assert.equal(state.rows.get("b-past").reminderSentAt, null);
});

test("remindTestDrives writes a deterministic email-only outbox event with the reminder payload", async () => {
  const { db, state } = createReminderFake([
    booking({ id: "b1", deliveryMode: "AT_HOME" }),
  ]);

  assert.equal(await remindTestDrives(db, NOW), 1);

  assert.equal(state.outbox.size, 1);
  const event = state.outbox.get("test_drive_reminder:b1:email");
  assert.ok(event);
  assert.equal(event.type, "TEST_DRIVE_REMINDER");
  assert.equal(event.status, "PENDING");
  assert.deepEqual(event.payload, {
    userId: "u1",
    bookingId: "b1",
    modelSlug: "vf-9",
    dealerName: "Lạc Việt Hà Nội",
    slotDate: "2030-01-01T00:00:00.000Z",
    startTime: "09:00",
    deliveryMode: "AT_HOME",
    channels: ["email"],
  });
  const notification = state.notifications[0];
  assert.match(notification.body, /tại nhà/);
  assert.match(notification.body, /Lạc Việt Hà Nội/);
});

test("cancelled, already-reminded and non-confirmed bookings are skipped", async () => {
  const { db, state } = createReminderFake([
    booking({ id: "b-cancelled", status: "CANCELLED" }),
    booking({ id: "b-completed", status: "COMPLETED" }),
    booking({ id: "b-reminded", reminderSentAt: new Date("2029-12-31T00:00:00.000Z") }),
  ]);

  assert.equal(await remindTestDrives(db, NOW), 0);
  assert.equal(state.notifications.length, 0);
  assert.equal(state.outbox.size, 0);
});

test("concurrent sweeps claim each booking once and write one notification and email event", async () => {
  const { db, state } = createReminderFake([booking({ id: "b1" })]);

  const [a, b] = await Promise.all([
    remindTestDrives(db, NOW),
    remindTestDrives(db, NOW),
  ]);

  assert.equal(a + b, 1);
  assert.equal(state.notifications.length, 1);
  assert.equal(state.notifications[0].id, "test_drive_reminder:b1");
  assert.equal(state.outbox.size, 1);
  assert.equal(state.outbox.has("test_drive_reminder:b1:email"), true);
  assert.equal(state.rows.get("b1").reminderSentAt.getTime(), NOW.getTime());
});

test("a failed transaction rolls back the claim and reminder writes so it retries later", async () => {
  const { db, state } = createReminderFake([booking({ id: "b1" })]);
  state.failNotifications = true;

  await assert.rejects(() => remindTestDrives(db, NOW), /notification write failed/);
  assert.equal(state.rows.get("b1").reminderSentAt, null);
  assert.equal(state.notifications.length, 0);
  assert.equal(state.outbox.size, 0);

  state.failNotifications = false;
  assert.equal(await remindTestDrives(db, NOW), 1);
  assert.equal(state.rows.get("b1").reminderSentAt.getTime(), NOW.getTime());
  assert.equal(state.notifications.length, 1);
  assert.equal(state.outbox.size, 1);
});
