import type { Prisma, PrismaClient } from '@prisma/client';

class ReservationReleaseConflictError extends Error {}

export interface ReleaseExpiredHooks {
  cancelReferral?: (tx: Prisma.TransactionClient, orderId: string, reason: string, actorId: string | null) => Promise<unknown>;
  notifyCancelled?: (tx: Prisma.TransactionClient, input: { userId: string; orderId: string }) => Promise<unknown>;
  publishCancelledEmail?: (tx: Prisma.TransactionClient, input: { userId: string; orderId: string }) => Promise<unknown>;
  recordTradeInReleaseAudit?: (
    tx: Prisma.TransactionClient,
    input: {
      actorId: string | null;
      orderId: string;
      tradeInRequestId: string;
      creditVnd: string | null;
      reason: string;
    },
  ) => Promise<unknown>;
}

export interface ReleaseExpiredOptions {
  actorId?: string | null;
  limit?: number;
  now?: Date;
  hooks?: ReleaseExpiredHooks;
}

export interface ReleaseExpiredResult {
  expired: number;
  released: number;
  remaining: number;
}

async function defaultCancelReferral(tx: Prisma.TransactionClient, orderId: string, reason: string, actorId: string | null) {
  const referral = await tx.referral.findUnique({
    where: { orderId },
    select: { id: true, status: true, code: true },
  });
  if (!referral || referral.status === 'CANCELLED') return;
  const claimed = await tx.referral.updateMany({
    where: { id: referral.id, status: { not: 'CANCELLED' } },
    data: { status: 'CANCELLED', cancelledAt: new Date() },
  });
  if (claimed.count === 0) return;
  await tx.auditLog.create({
    data: {
      actorId,
      action: 'REFERRAL_CANCELLED',
      resource: 'Referral',
      resourceId: referral.id,
      meta: { orderId, code: referral.code, previousStatus: referral.status, reason },
    },
  });
}

async function defaultReleaseTradeInCredit(
  tx: Prisma.TransactionClient,
  orderId: string,
  tradeInRequestId: string | null | undefined,
): Promise<boolean> {
  if (!tradeInRequestId) return false;
  const released = await tx.tradeInRequest.updateMany({
    where: { id: tradeInRequestId, appliedOrderId: orderId },
    data: { appliedOrderId: null, appliedAt: null },
  });
  return released.count > 0;
}

/**
 * Single source of truth for releasing expired deposit holds, shared by the
 * API (`InventoryService.releaseExpired`) and the standalone worker so
 * `MAINTENANCE_ENABLED=false` deployments never leak held stock or stale orders.
 */
export async function releaseExpiredReservations(
  prisma: PrismaClient,
  options: ReleaseExpiredOptions = {},
): Promise<ReleaseExpiredResult> {
  const actorId = options.actorId ?? null;
  const limit = options.limit ?? 500;
  const now = options.now ?? new Date();
  const hooks = options.hooks ?? {};
  const where: Prisma.InventoryReservationWhereInput = {
    status: 'HELD',
    expiresAt: { lt: now },
    order: { status: 'PENDING_DEPOSIT' },
  };
  const expired = await prisma.inventoryReservation.findMany({
    where,
    include: {
      vehicleUnit: true,
      order: { select: { userId: true, tradeInRequestId: true, tradeInCreditVnd: true } },
    },
    orderBy: { expiresAt: 'asc' },
    take: limit,
  });

  let released = 0;
  for (const reservation of expired) {
    let didRelease = false;
    try {
      didRelease = await prisma.$transaction(async (tx) => {
        // Lock the Order row first so concurrent payment capture serializes cleanly.
        await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${reservation.orderId} FOR UPDATE`;
        // Claim the cancellation atomically first: if the order moved on (e.g. the
        // deposit was paid concurrently), the hold and the unit must stay untouched.
        const cancelled = await tx.order.updateMany({
          where: { id: reservation.orderId, status: 'PENDING_DEPOSIT' },
          data: { status: 'CANCELLED' },
        });
        if (cancelled.count === 0) return false;
        const result = await tx.$executeRaw`
          UPDATE "InventoryReservation" SET "status" = 'RELEASED'
          WHERE "id" = ${reservation.id} AND "status" = 'HELD'
        `;
        // Throw so PostgreSQL rolls the whole transition back if the hold already moved.
        if (result === 0) throw new ReservationReleaseConflictError();
        if (reservation.vehicleUnitId) {
          await tx.$executeRaw`
            UPDATE "VehicleUnit" SET "status" = 'IN_STOCK'
            WHERE "id" = ${reservation.vehicleUnitId} AND "status" = 'RESERVED'
          `;
        }
        const reason = 'Deposit reservation expired';
        if (hooks.cancelReferral) {
          await hooks.cancelReferral(tx, reservation.orderId, reason, actorId);
        } else {
          await defaultCancelReferral(tx, reservation.orderId, reason, actorId);
        }
        await tx.couponRedemption.deleteMany({ where: { orderId: reservation.orderId } });
        await tx.marketingEvent.deleteMany({ where: { orderId: reservation.orderId, type: 'CONVERTED' } });
        const tradeInCreditReleased = await defaultReleaseTradeInCredit(
          tx,
          reservation.orderId,
          reservation.order.tradeInRequestId,
        );
        if (hooks.notifyCancelled) {
          await hooks.notifyCancelled(tx, { userId: reservation.order.userId, orderId: reservation.orderId });
        } else {
          await tx.notification.create({
            data: {
              userId: reservation.order.userId,
              type: 'ORDER_CANCELLED',
              title: 'Đơn hàng đã hủy',
              body: `Đơn hàng ${reservation.orderId} đã được hủy vì hết thời gian giữ xe.`,
              href: '/me?tab=orders',
            },
          });
        }
        if (hooks.publishCancelledEmail) {
          await hooks.publishCancelledEmail(tx, { userId: reservation.order.userId, orderId: reservation.orderId });
        } else {
          await tx.outboxEvent.create({
            data: {
              type: 'ORDER_CANCELLED',
              payload: { userId: reservation.order.userId, orderId: reservation.orderId, channels: ['email'] },
            },
          });
        }
        if (tradeInCreditReleased && reservation.order.tradeInRequestId) {
          const creditVnd = reservation.order.tradeInCreditVnd?.toString() ?? null;
          if (hooks.recordTradeInReleaseAudit) {
            await hooks.recordTradeInReleaseAudit(tx, {
              actorId,
              orderId: reservation.orderId,
              tradeInRequestId: reservation.order.tradeInRequestId,
              creditVnd,
              reason,
            });
          } else {
            await tx.auditLog.create({
              data: {
                actorId,
                action: 'TRADE_IN_CREDIT_RELEASED',
                resource: 'TradeInRequest',
                resourceId: reservation.order.tradeInRequestId,
                meta: {
                  orderId: reservation.orderId,
                  creditVnd,
                  reason,
                  source: 'inventory-expiry',
                },
              },
            });
          }
        }
        await tx.auditLog.create({
          data: {
            actorId,
            action: 'ORDER_CANCELLED',
            resource: 'Order',
            resourceId: reservation.orderId,
            meta: {
              reason,
              source: 'inventory-expiry',
              tradeInRequestId: reservation.order.tradeInRequestId ?? null,
              tradeInCreditVnd: reservation.order.tradeInCreditVnd?.toString() ?? null,
              tradeInCreditReleased,
            },
          },
        });
        return true;
      });
    } catch (error) {
      if (!(error instanceof ReservationReleaseConflictError)) throw error;
    }
    if (didRelease) released += 1;
  }

  const remaining = await prisma.inventoryReservation.count({ where });
  return { expired: expired.length, released, remaining };
}
