import type { Prisma, PrismaClient } from "@prisma/client";
import { sendBirthdayPromotions, sendOccasionPromotions } from "./promo-occasions";
import { remindTestDrives } from "./test-drive-reminders";
import { enqueueCartDeals } from "./cart-deals";

type Db = Prisma.TransactionClient;
type WatchPayload = { watchId: string; version: number; old: string; price: string };

/**
 * Email-only companion to the in-app PRICE_DROP notification. Written to the
 * outbox only when the watch owner explicitly opted into `priceAlertEmail`;
 * `channels: ['email']` keeps dispatch from writing a duplicate inbox row.
 */
type PriceDropAlertPayload = {
  userId: string;
  watchId: string;
  version: number;
  model: string;
  trim: string;
  modelSlug: string;
  trimId: string;
  old: string;
  new: string;
  price: string;
  href: string;
  channels: ["email"];
};

export const DEFAULT_GROWTH_SWEEP_MS = 900_000;
export const MIN_GROWTH_SWEEP_MS = 60_000;
export const MAX_GROWTH_SWEEP_MS = 86_400_000;

const INTEGER_PATTERN = /^\d+$/;

export function clampGrowthSweepMs(raw: string | undefined): number {
  const trimmed = (raw ?? "").trim();
  if (!/^\d+$/.test(trimmed)) return DEFAULT_GROWTH_SWEEP_MS;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed) || parsed < 1) return DEFAULT_GROWTH_SWEEP_MS;
  return Math.max(MIN_GROWTH_SWEEP_MS, Math.min(MAX_GROWTH_SWEEP_MS, parsed));
}

/** Reads the switch inside the caller's transaction; an absent/disabled row keeps alerts off. */
async function activeFlag(db: Db): Promise<Date | null> {
  const [flag] = await db.$queryRaw<{ enabled: boolean; updatedAt: Date }[]>`
    SELECT enabled, "updatedAt" FROM "FeatureFlag" WHERE key = 'priceAlerts' FOR SHARE
  `;
  return flag?.enabled ? flag.updatedAt : null;
}

/** Only a new reduction after the watch was observed/enabled triggers an alert. */
export function shouldAlert(previous: bigint, next: bigint, observed: Date, activated: Date) {
  return observed >= activated && next > 0n && next < previous;
}

export async function observe(db: PrismaClient) {
  let cursor = "";
  for (;;) {
    const batch = await db.$transaction(
      async (tx) => {
        const activated = await activeFlag(tx);
        if (!activated) return [];

        // Bounded keyset scan: one query for up to 100 watches, never one query per account.
        const rows = await tx.priceWatch.findMany({
          where: { enabled: true, id: { gt: cursor } },
          include: {
            trim: {
              select: {
                basePriceVnd: true,
                model: { select: { status: true } },
              },
            },
          },
          orderBy: { id: "asc" },
          take: 100,
        });

        for (const row of rows) {
          const price = row.trim.basePriceVnd;
          // Missing price or a hidden model pauses the watch. Re-enabling via
          // PUT /me/price-watches/:trimId takes a fresh baseline, so no catch-up
          // alert can leak across the paused interval. `paused` distinguishes
          // this system pause from a customer-stopped watch (enabled=false).
          if (row.trim.model.status !== "PUBLISHED" || price <= 0n) {
            await tx.priceWatch.updateMany({
              where: { id: row.id, enabled: true, version: row.version },
              data: { enabled: false, paused: true, version: { increment: 1 } },
            });
            continue;
          }

          // After a flag re-enable, record the current price as the new
          // observation boundary even when it did not change, without alerting.
          if (row.lastObservedVnd === price && row.updatedAt >= activated) continue;

          const { count } = await tx.priceWatch.updateMany({
            where: { id: row.id, enabled: true, version: row.version },
            // A successfully processed enabled watch is never system-paused.
            data: { lastObservedVnd: price, paused: false, version: { increment: 1 } },
          });
          if (!count) continue;

          if (shouldAlert(row.lastObservedVnd, price, row.updatedAt, activated)) {
            const version = row.version + 1;
            await tx.outboxEvent.create({
              data: {
                // Stable per watch version: a retried transaction cannot mint a second event.
                id: `price:${row.id}:${version}`,
                type: "PRICE_DROP",
                status: "WATCH_PENDING",
                payload: {
                  watchId: row.id,
                  version,
                  old: row.lastObservedVnd.toString(),
                  price: price.toString(),
                } satisfies WatchPayload,
              },
            });
          }
        }
        return rows;
      },
      { timeout: 20_000 },
    );

    if (batch.length < 100) return;
    cursor = batch[batch.length - 1].id;
  }
}

function parsePayload(value: unknown): WatchPayload | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const payload = value as Record<string, unknown>;
  if (typeof payload.watchId !== "string" || !payload.watchId) return null;
  if (!Number.isSafeInteger(payload.version) || (payload.version as number) < 1) return null;
  if (typeof payload.price !== "string" || !INTEGER_PATTERN.test(payload.price)) return null;
  if (typeof payload.old !== "string" || !INTEGER_PATTERN.test(payload.old)) return null;
  return {
    watchId: payload.watchId,
    version: payload.version as number,
    old: payload.old,
    price: payload.price,
  };
}

/** Processes WATCH_PENDING price events one row at a time under a row lock. */
export async function deliver(db: PrismaClient) {
  for (;;) {
    const processed = await db.$transaction(async (tx) => {
      const activated = await activeFlag(tx);
      if (!activated) return false;

      const [event] = await tx.$queryRaw<{ id: string; createdAt: Date; payload: unknown }[]>`
        SELECT id, "createdAt", payload
        FROM "OutboxEvent"
        WHERE status = 'WATCH_PENDING' AND type = 'PRICE_DROP'
        ORDER BY "createdAt", id
        LIMIT 1
        FOR UPDATE SKIP LOCKED
      `;
      if (!event) return false;

      const payload = parsePayload(event.payload);
      if (!payload) {
        // A poison row must not block every later price event forever.
        await tx.outboxEvent.update({
          where: { id: event.id },
          data: { status: "FAILED", attempts: { increment: 1 }, processedAt: null },
        });
        return true;
      }

      if (event.createdAt >= activated) {
        const [watch] = await tx.$queryRaw<
          {
            ownerId: string;
            priceAlertEmail: boolean;
            slug: string;
            model: string;
            trim: string;
            trimId: string;
          }[]
        >`
          SELECT w."ownerId", u."priceAlertEmail", m.slug, m.name AS model, t.name AS trim, t.id AS "trimId"
          FROM "PriceWatch" w
          JOIN "User" u ON u.id = w."ownerId"
          JOIN "VehicleTrim" t ON t.id = w."trimId"
          JOIN "VehicleModel" m ON m.id = t."modelId"
          WHERE w.id = ${payload.watchId}
            AND w.version = ${payload.version}
            AND w.enabled
            AND t."basePriceVnd" = ${BigInt(payload.price)}
            AND m.status = 'PUBLISHED'
          FOR SHARE OF w, t, m
        `;
        if (watch) {
          const money = (value: string) => BigInt(value).toLocaleString("vi-VN") + " ₫";
          // Keep the watched trim in the return link so the detail page
          // preselects it and attributes the conversion to that trim.
          const href = "/vehicles/" + watch.slug + "?from=price-alert&trim=" + encodeURIComponent(watch.trimId);
          await tx.notification.createMany({
            data: [
              {
                id: event.id,
                type: "PRICE_DROP",
                userId: watch.ownerId,
                title: watch.model + " · " + watch.trim + " giảm giá",
                body: "Giá niêm yết từ " + money(payload.old) + " xuống " + money(payload.price),
                href,
              },
            ],
            skipDuplicates: true,
          });

          // Explicit opt-in only (default false). The email-only outbox row is
          // created in the same transaction as the inbox notification, keyed
          // deterministically under the watch-version prefix so replays and
          // concurrent deliveries cannot mint a second email event.
          if (watch.priceAlertEmail) {
            const emailPayload: PriceDropAlertPayload = {
              userId: watch.ownerId,
              watchId: payload.watchId,
              version: payload.version,
              model: watch.model,
              trim: watch.trim,
              modelSlug: watch.slug,
              trimId: watch.trimId,
              old: payload.old,
              new: payload.price,
              price: payload.price,
              href,
              channels: ["email"],
            };
            await tx.outboxEvent.createMany({
              data: [
                {
                  id: `price:${payload.watchId}:${payload.version}:email`,
                  type: "PRICE_DROP_ALERT",
                  status: "PENDING",
                  payload: emailPayload satisfies PriceDropAlertPayload,
                },
              ],
              skipDuplicates: true,
            });
          }
        }
      }

      await tx.outboxEvent.update({
        where: { id: event.id },
        data: { status: "PROCESSED", processedAt: new Date() },
      });
      return true;
    });

    if (!processed) return;
  }
}

/**
 * 15-minute maintenance tick: retention cleanup, price-watch observe/deliver,
 * and the 24h test-drive reminder sweep. Shared by the API's embedded
 * production maintenance loop and the standalone worker growth runner.
 */
export async function growthTick(db: PrismaClient) {
  await db.growthSession.deleteMany({
    where: { createdAt: { lt: new Date(Date.now() - 90 * 86400000) } },
  });
  await deliver(db);
  await observe(db);
  await deliver(db);
  await remindTestDrives(db);
  await sendOccasionPromotions(db);
  await sendBirthdayPromotions(db);
  await enqueueCartDeals(db);
}
