import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ReferralService } from '../referral/referral.service';
import { PrismaService } from '../prisma/prisma.service';
import { releaseTradeInCreditForOrder } from '../trade-in/trade-in-credit';

const RESERVATION_TTL_MS = 30 * 60 * 1000; // a deposit hold lasts 30 minutes

class ReservationReleaseConflictError extends Error {}

@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly referrals: ReferralService,
    private readonly notifications: NotificationsService,
  ) {}

  /**
   * Holds stock for a new order. A single atomic conditional UPDATE claims the unit,
   * so two orders cannot both take the same physical car. When nothing is in stock the
   * reservation is still created (without a unit) to represent a factory order.
   */
  async reserveForOrder(tx: Prisma.TransactionClient, orderId: string, dealerId: string, modelId: string) {
    const expiresAt = new Date(Date.now() + RESERVATION_TTL_MS);
    const unit = await tx.vehicleUnit.findFirst({ where: { dealerId, modelId, status: 'IN_STOCK' }, orderBy: { createdAt: 'asc' } });

    if (unit) {
      const claimed = await tx.$executeRaw`
        UPDATE "VehicleUnit" SET "status" = 'RESERVED'
        WHERE "id" = ${unit.id} AND "status" = 'IN_STOCK'
      `;
      if (claimed === 0) {
        return tx.inventoryReservation.create({ data: { orderId, expiresAt } });
      }
      return tx.inventoryReservation.create({ data: { orderId, vehicleUnitId: unit.id, expiresAt }, include: { vehicleUnit: true } });
    }

    return tx.inventoryReservation.create({ data: { orderId, expiresAt } });
  }

  /** Releases holds whose deposit window closed without payment. */
  async releaseExpired() {
    const now = new Date();
    const where: Prisma.InventoryReservationWhereInput = { status: 'HELD', expiresAt: { lt: now }, order: { status: 'PENDING_DEPOSIT' } };
    const expired = await this.prisma.inventoryReservation.findMany({
      where,
      include: { vehicleUnit: true, order: { select: { userId: true, tradeInRequestId: true, tradeInCreditVnd: true } } },
      orderBy: { expiresAt: 'asc' },
      take: 500,
    });

    let released = 0;
    for (const reservation of expired) {
      let didRelease = false;
      try {
        didRelease = await this.prisma.$transaction(async (tx) => {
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
          // Returning false here would still commit the earlier order cancellation.
          // Throw instead so PostgreSQL rolls the whole transition back; the catch
          // below treats only this race as a skipped reservation.
          if (result === 0) throw new ReservationReleaseConflictError();
          if (reservation.vehicleUnitId) {
            await tx.$executeRaw`
              UPDATE "VehicleUnit" SET "status" = 'IN_STOCK'
              WHERE "id" = ${reservation.vehicleUnitId} AND "status" = 'RESERVED'
            `;
          }
          // Expiry is an order cancellation too: referral promises must die in
          // the same transaction, exactly as they do for customer/staff cancels.
          await this.referrals.cancelForOrder(tx, reservation.orderId, 'Deposit reservation expired', null);
          await tx.couponRedemption.deleteMany({ where: { orderId: reservation.orderId } });
          await tx.marketingEvent.deleteMany({ where: { orderId: reservation.orderId, type: 'CONVERTED' } });
          // Expiry is also cancellation for trade-in credit purposes. Only the
          // live marker is cleared; the order row keeps its historical credit.
          const tradeInCreditReleased = await releaseTradeInCreditForOrder(tx, {
            orderId: reservation.orderId,
            tradeInRequestId: reservation.order.tradeInRequestId,
          });
          await this.notifications.notify(
            reservation.order.userId,
            'ORDER_CANCELLED',
            'Đơn hàng đã hủy',
            `Đơn hàng ${reservation.orderId} đã được hủy vì hết thời gian giữ xe.`,
            '/me?tab=orders',
            tx,
          );
          await this.notifications.publishEmail(tx, 'ORDER_CANCELLED', {
            userId: reservation.order.userId,
            orderId: reservation.orderId,
          });
          if (tradeInCreditReleased && reservation.order.tradeInRequestId) {
            await this.audit.record(tx, {
              actorId: null,
              action: 'TRADE_IN_CREDIT_RELEASED',
              resource: 'TradeInRequest',
              resourceId: reservation.order.tradeInRequestId,
              meta: {
                orderId: reservation.orderId,
                creditVnd: reservation.order.tradeInCreditVnd?.toString() ?? null,
                reason: 'Deposit reservation expired',
                source: 'inventory-expiry',
              },
            });
          }
          await tx.auditLog.create({
            data: {
              actorId: null,
              action: 'ORDER_CANCELLED',
              resource: 'Order',
              resourceId: reservation.orderId,
              meta: {
                reason: 'Deposit reservation expired',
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
    const remaining = await this.prisma.inventoryReservation.count({ where });
    return { expired: expired.length, released, remaining };
  }

  /** Assigns a specific physical unit to a paid order and converts the hold. */
  async allocate(orderId: string, vehicleUnitId: string, actorId?: string) {
    return this.prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({ where: { id: orderId }, include: { reservation: true } });
      if (!order) throw new NotFoundException('Order not found');
      if (order.status !== 'DEPOSIT_PAID') throw new BadRequestException(`Only DEPOSIT_PAID orders can be allocated (current: ${order.status})`);

      // Claim the order transition first and conditionally: a concurrent cancel
      // that already committed leaves zero rows matched, and any later throw
      // rolls this back inside the same transaction — so the order can never
      // end up ALLOCATED while its refund is in flight.
      const claimed = await tx.order.updateMany({ where: { id: orderId, status: 'DEPOSIT_PAID' }, data: { status: 'ALLOCATED' } });
      if (claimed.count === 0) throw new BadRequestException('Order state changed; refresh and retry');

      const unit = await tx.vehicleUnit.findUnique({ where: { id: vehicleUnitId } });
      if (!unit || unit.dealerId !== order.dealerId) throw new NotFoundException('Unit not found for this dealer');
      if (unit.status !== 'IN_STOCK' && unit.status !== 'RESERVED') throw new BadRequestException(`Unit is not available (status: ${unit.status})`);
      if (unit.status === 'RESERVED' && !(order.reservation?.status === 'HELD' && order.reservation.vehicleUnitId === unit.id)) {
        throw new BadRequestException('Unit is reserved for another order');
      }

      // A RESERVED unit is only claimable when this order itself holds it —
      // never a unit reserved by a different order, even if it flipped back
      // to IN_STOCK and got re-reserved between our read and this write.
      const allocated = await tx.$executeRaw`
        UPDATE "VehicleUnit" SET "status" = 'ALLOCATED', "vin" = COALESCE("vin", ${`VIN-${unit.id}`})
        WHERE "id" = ${unit.id} AND (
          "status" = 'IN_STOCK'
          OR ("status" = 'RESERVED' AND "id" IN (
            SELECT "vehicleUnitId" FROM "InventoryReservation" WHERE "orderId" = ${orderId} AND "status" = 'HELD'
          ))
        )
      `;
      if (allocated === 0) throw new BadRequestException('Unit state changed; refresh and retry');

      if (order.reservation) {
        await tx.inventoryReservation.update({ where: { id: order.reservation.id }, data: { status: 'CONVERTED', vehicleUnitId: unit.id } });
      } else {
        await tx.inventoryReservation.create({ data: { orderId, vehicleUnitId: unit.id, status: 'CONVERTED', expiresAt: new Date() } });
      }

      // The audit row shares this transaction, so the allocation is never
      // committed without its trail nor audited without committing.
      await this.audit.record(tx, {
        actorId: actorId ?? null,
        action: 'ORDER_ALLOCATED',
        resource: 'Order',
        resourceId: orderId,
        meta: { orderId, vehicleUnitId: unit.id },
      });
      await this.notifications.notify(
        order.userId,
        'ORDER_ALLOCATED',
        'Xe đã được phân bổ',
        `Đơn hàng ${orderId} đã được phân bổ xe tại đại lý.`,
        '/me?tab=orders',
        tx,
      );

      return tx.order.findUniqueOrThrow({ where: { id: orderId }, include: { reservation: { include: { vehicleUnit: true } } } });
    });
  }

  listUnits(dealerId?: string) {
    return this.prisma.vehicleUnit.findMany({
      where: dealerId ? { dealerId } : {},
      include: { model: true, trim: true },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
  }

  listReservations() {
    return this.prisma.inventoryReservation.findMany({ include: { vehicleUnit: true, order: true }, orderBy: { createdAt: 'desc' }, take: 100 });
  }
}
