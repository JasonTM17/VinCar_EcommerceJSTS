import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { releaseExpiredReservations } from '@autonova/outbox';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ReferralService } from '../referral/referral.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  buildInventoryHealth,
  EXPIRING_SOON_WINDOW_MS,
  INVENTORY_DEFAULT_STALE_DAYS,
  INVENTORY_HEALTH_MAX_UNITS,
  INVENTORY_MAX_STALE_DAYS,
  INVENTORY_MIN_STALE_DAYS,
  type HealthReservationRow,
  type HealthUnitRow,
} from './inventory-health';

const RESERVATION_TTL_MS = 30 * 60 * 1000; // a deposit hold lasts 30 minutes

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
  async releaseExpired(actorId: string | null = null) {
    return releaseExpiredReservations(this.prisma, {
      actorId,
      hooks: {
        cancelReferral: (tx, orderId, reason, actor) => this.referrals.cancelForOrder(tx, orderId, reason, actor),
        notifyCancelled: (tx, input) =>
          this.notifications.notify(
            input.userId,
            'ORDER_CANCELLED',
            'Đơn hàng đã hủy',
            `Đơn hàng ${input.orderId} đã được hủy vì hết thời gian giữ xe.`,
            '/me?tab=orders',
            tx,
          ),
        publishCancelledEmail: (tx, input) =>
          this.notifications.publishEmail(tx, 'ORDER_CANCELLED', {
            userId: input.userId,
            orderId: input.orderId,
          }),
        recordTradeInReleaseAudit: (tx, input) =>
          this.audit.record(tx, {
            actorId: input.actorId,
            action: 'TRADE_IN_CREDIT_RELEASED',
            resource: 'TradeInRequest',
            resourceId: input.tradeInRequestId,
            meta: {
              orderId: input.orderId,
              creditVnd: input.creditVnd,
              reason: input.reason,
              source: 'inventory-expiry',
            },
          }),
      },
    });
  }

  /** Assigns a specific physical unit to a paid order and converts the hold. */
  async allocate(orderId: string, vehicleUnitId: string, actorId?: string) {
    return this.prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({ where: { id: orderId }, include: { reservation: true, quote: true } });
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

      const quoteTrimId = (order.quote?.config as { trimId?: string } | null)?.trimId;
      if (quoteTrimId) {
        const trim = await tx.vehicleTrim.findUnique({ where: { id: quoteTrimId }, select: { modelId: true } });
        if (trim && unit.modelId !== trim.modelId) {
          throw new BadRequestException('Unit model does not match the ordered vehicle');
        }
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

      // Reallocating onto a different physical unit must release the previously
      // held unit back to IN_STOCK so it is never orphaned in RESERVED.
      if (order.reservation?.status === 'HELD' && order.reservation.vehicleUnitId && order.reservation.vehicleUnitId !== unit.id) {
        await tx.$executeRaw`
          UPDATE "VehicleUnit" SET "status" = 'IN_STOCK'
          WHERE "id" = ${order.reservation.vehicleUnitId} AND "status" = 'RESERVED'
        `;
      }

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

  /**
   * Inventory control tower: bounded active-unit analysis (oldest first so
   * truncation keeps the riskiest rows), exact status/reservation counts and
   * server-derived aging buckets/alerts. Money is serialized as strings by the
   * pure builder; no client-side totals are trusted.
   */
  async inventoryHealth(query: { dealerId?: string; staleDays?: string } = {}) {
    const dealerId = query.dealerId?.trim() || undefined;
    if (dealerId && dealerId.length > 64) throw new BadRequestException('dealerId must be at most 64 characters');
    const staleRaw = query.staleDays?.trim();
    let staleDays = INVENTORY_DEFAULT_STALE_DAYS;
    if (staleRaw) {
      if (!/^\d+$/.test(staleRaw)) {
        throw new BadRequestException(
          `staleDays must be an integer between ${INVENTORY_MIN_STALE_DAYS} and ${INVENTORY_MAX_STALE_DAYS}`,
        );
      }
      staleDays = Number(staleRaw);
      if (!Number.isSafeInteger(staleDays) || staleDays < INVENTORY_MIN_STALE_DAYS || staleDays > INVENTORY_MAX_STALE_DAYS) {
        throw new BadRequestException(
          `staleDays must be an integer between ${INVENTORY_MIN_STALE_DAYS} and ${INVENTORY_MAX_STALE_DAYS}`,
        );
      }
    }

    const now = new Date();
    const soon = new Date(now.getTime() + EXPIRING_SOON_WINDOW_MS);
    const unitWhere: Prisma.VehicleUnitWhereInput = dealerId ? { dealerId } : {};
    const activeUnitWhere: Prisma.VehicleUnitWhereInput = { ...unitWhere, status: { not: 'SOLD' } };
    const reservationBase: Prisma.InventoryReservationWhereInput = {
      status: 'HELD',
      ...(dealerId ? { order: { dealerId } } : {}),
    };
    const [statusGroups, activeUnits, held, expired, expiringSoon, heldRows] = await Promise.all([
      this.prisma.vehicleUnit.groupBy({ by: ['status'], where: unitWhere, _count: { _all: true } }),
      this.prisma.vehicleUnit.findMany({
        where: activeUnitWhere,
        orderBy: { createdAt: 'asc' },
        take: INVENTORY_HEALTH_MAX_UNITS + 1,
        select: {
          id: true,
          dealerId: true,
          modelId: true,
          trimId: true,
          vin: true,
          status: true,
          createdAt: true,
          dealer: { select: { id: true, name: true, province: true } },
          model: { select: { id: true, name: true, slug: true } },
          trim: { select: { id: true, name: true, basePriceVnd: true } },
        },
      }),
      this.prisma.inventoryReservation.count({ where: reservationBase }),
      this.prisma.inventoryReservation.count({ where: { ...reservationBase, expiresAt: { lte: now } } }),
      this.prisma.inventoryReservation.count({
        where: { ...reservationBase, expiresAt: { gt: now, lte: soon } },
      }),
      this.prisma.inventoryReservation.findMany({
        where: reservationBase,
        orderBy: { expiresAt: 'asc' },
        take: 50,
        select: {
          id: true,
          orderId: true,
          expiresAt: true,
          createdAt: true,
          order: { select: { id: true, status: true, dealerId: true } },
          vehicleUnit: {
            select: { id: true, vin: true, modelId: true, model: { select: { name: true } } },
          },
        },
      }),
    ]);

    const truncated = activeUnits.length > INVENTORY_HEALTH_MAX_UNITS;
    const boundedUnits = truncated ? activeUnits.slice(0, INVENTORY_HEALTH_MAX_UNITS) : activeUnits;
    return buildInventoryHealth({
      now,
      staleDays,
      units: boundedUnits as unknown as HealthUnitRow[],
      statusCounts: statusGroups.map((group) => ({ status: group.status, count: group._count._all })),
      reservationCounts: { held, expired, expiringSoon },
      heldReservations: heldRows as unknown as HealthReservationRow[],
      truncated,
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
