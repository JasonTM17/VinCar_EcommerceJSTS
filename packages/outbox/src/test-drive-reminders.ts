import type { Prisma, PrismaClient } from "@prisma/client";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** Reminder window: slot starts in the future and no more than 24h ahead. */
export const TEST_DRIVE_REMINDER_WINDOW_MS = DAY_MS;
/**
 * Slot service days are bounded around `now` before the per-row exact start
 * check: a due slot (start in (now, now+24h]) has a Vietnam service day at UTC
 * midnight within roughly [now-17h, now+31h], so +/-2 days is a safe bound.
 */
const SLOT_DATE_LOOKBACK_MS = 2 * DAY_MS;
const SLOT_DATE_LOOKAHEAD_MS = 2 * DAY_MS;
const REMINDER_BATCH_SIZE = 50;

type ReminderPayload = {
  userId: string;
  bookingId: string;
  modelSlug: string;
  dealerName: string;
  slotDate: string;
  startTime: string;
  deliveryMode: string;
  channels: ["email"];
};

/**
 * `TestDriveSlot.date` is the Vietnam service day stamped at UTC midnight and
 * `startTime` is local wall-clock HH:mm (UTC+7). Returns the matching UTC
 * instant, or null for a malformed time.
 */
export function slotStartAt(slotDate: Date, startTime: string): Date | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(startTime.trim());
  if (!match) return null;
  const minutes = Number(match[1]) * 60 + Number(match[2]);
  return new Date(slotDate.getTime() + (minutes - 7 * 60) * 60_000);
}

/** True when the slot start is strictly in the future and within the next 24h. */
export function isTestDriveReminderDue(slotDate: Date, startTime: string, now: Date): boolean {
  const start = slotStartAt(slotDate, startTime);
  if (!start) return false;
  const delta = start.getTime() - now.getTime();
  return delta > 0 && delta <= TEST_DRIVE_REMINDER_WINDOW_MS;
}

function formatServiceDate(slotDate: Date): string {
  const day = String(slotDate.getUTCDate()).padStart(2, "0");
  const month = String(slotDate.getUTCMonth() + 1).padStart(2, "0");
  return `${day}/${month}/${slotDate.getUTCFullYear()}`;
}

function reminderCopy(booking: {
  modelSlug: string;
  deliveryMode: string;
  dealer: { name: string };
  slot: { date: Date; startTime: string };
}) {
  const date = formatServiceDate(booking.slot.date);
  const model = booking.modelSlug;
  const dealer = booking.dealer.name;
  const time = booking.slot.startTime;
  if (booking.deliveryMode === "AT_HOME") {
    return {
      title: `Nhắc lịch lái thử ${model}`,
      body: `Lịch lái thử ${model} tại nhà do ${dealer} phục vụ sẽ bắt đầu lúc ${time} ngày ${date}.`,
    };
  }
  return {
    title: `Nhắc lịch lái thử ${model}`,
    body: `Lịch lái thử ${model} tại ${dealer} sẽ bắt đầu lúc ${time} ngày ${date}.`,
  };
}

/**
 * Claims CONFIRMED test-drive bookings whose Vietnam-local slot start falls in
 * the next 24 hours and that have not been reminded yet. Each booking is
 * claimed atomically (`reminderSentAt: null` -> `now`) inside its own
 * transaction; only the winner writes the idempotent inbox Notification and
 * the email-only TEST_DRIVE_REMINDER outbox event lifecycled through the
 * outbox dispatcher. Returns the number of reminders claimed and written.
 *
 * No real email is sent here: email delivery is handled by dispatchOutbox
 * with the configured EmailSender.
 */
export async function remindTestDrives(db: PrismaClient, now = new Date()): Promise<number> {
  const from = new Date(now.getTime() - SLOT_DATE_LOOKBACK_MS);
  const to = new Date(now.getTime() + SLOT_DATE_LOOKAHEAD_MS);
  let cursor: string | undefined;
  let reminded = 0;

  for (;;) {
    const bookings = await db.testDrive.findMany({
      where: {
        status: "CONFIRMED",
        reminderSentAt: null,
        slot: { date: { gte: from, lte: to } },
        ...(cursor ? { id: { gt: cursor } } : {}),
      },
      select: {
        id: true,
        userId: true,
        modelSlug: true,
        deliveryMode: true,
        dealer: { select: { name: true } },
        slot: { select: { date: true, startTime: true } },
      },
      orderBy: { id: "asc" },
      take: REMINDER_BATCH_SIZE,
    });
    if (bookings.length === 0) break;
    cursor = bookings[bookings.length - 1].id;

    for (const booking of bookings) {
      if (!isTestDriveReminderDue(booking.slot.date, booking.slot.startTime, now)) continue;

      const claimed = await db.$transaction(async (tx: Prisma.TransactionClient) => {
        // Atomic claim: a concurrent sweep (API + worker) or replay loses this
        // conditional UPDATE and writes nothing.
        const claim = await tx.testDrive.updateMany({
          where: { id: booking.id, status: "CONFIRMED", reminderSentAt: null },
          data: { reminderSentAt: now },
        });
        if (claim.count === 0) return false;

        const copy = reminderCopy(booking);
        await tx.notification.createMany({
          data: [
            {
              id: `test_drive_reminder:${booking.id}`,
              userId: booking.userId,
              type: "TEST_DRIVE_REMINDER",
              title: copy.title,
              body: copy.body,
              href: "/me?tab=testdrives",
            },
          ],
          skipDuplicates: true,
        });

        const payload: ReminderPayload = {
          userId: booking.userId,
          bookingId: booking.id,
          modelSlug: booking.modelSlug,
          dealerName: booking.dealer.name,
          slotDate: booking.slot.date.toISOString(),
          startTime: booking.slot.startTime,
          deliveryMode: booking.deliveryMode,
          channels: ["email"],
        };
        await tx.outboxEvent.createMany({
          data: [
            {
              id: `test_drive_reminder:${booking.id}:email`,
              type: "TEST_DRIVE_REMINDER",
              status: "PENDING",
              payload: payload satisfies ReminderPayload,
            },
          ],
          skipDuplicates: true,
        });
        return true;
      });

      if (claimed) reminded += 1;
    }

    if (bookings.length < REMINDER_BATCH_SIZE) break;
  }

  return reminded;
}
