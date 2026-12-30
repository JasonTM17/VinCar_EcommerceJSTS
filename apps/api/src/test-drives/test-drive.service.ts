import { attachGrowth } from '../analytics/growth-events';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { AuditService } from '../audit/audit.service';

export const TEST_DRIVE_DELIVERY_MODES = ['AT_DEALER', 'AT_HOME'] as const;
export type TestDriveDeliveryMode = (typeof TEST_DRIVE_DELIVERY_MODES)[number];

/**
 * Machine-prefixed vi-VN errors: the prefix is the stable contract for
 * tests/clients, the Vietnamese sentence documents intent for operators
 * reading logs. Storefront UI never renders these raw — it validates client
 * side in vi-VN and maps failures through api-error-vi.
 */
export const TEST_DRIVE_ERRORS = {
  homeAddressRequired:
    'TEST_DRIVE_HOME_ADDRESS_REQUIRED: Vui lòng nhập địa chỉ nhận xe lái thử (số nhà, đường/phố) khi chọn lái thử tại nhà.',
  homeWardRequired: 'TEST_DRIVE_HOME_WARD_REQUIRED: Vui lòng nhập phường/xã nhận xe lái thử khi chọn lái thử tại nhà.',
  homeDistrictRequired: 'TEST_DRIVE_HOME_DISTRICT_REQUIRED: Vui lòng nhập quận/huyện nhận xe lái thử khi chọn lái thử tại nhà.',
  homeCityRequired: 'TEST_DRIVE_HOME_CITY_REQUIRED: Vui lòng nhập tỉnh/thành phố nhận xe lái thử khi chọn lái thử tại nhà.',
  invalidDeliveryMode: 'TEST_DRIVE_DELIVERY_MODE_INVALID: Hình thức lái thử không hợp lệ.',
} as const;

export interface BookTestDriveInput {
  dealerId: string;
  slotId: string;
  modelSlug: string;
  deliveryMode?: string;
  homeAddress?: string;
  homeWard?: string;
  homeDistrict?: string;
  homeCity?: string;
}

interface ResolvedDeliveryFields {
  deliveryMode: TestDriveDeliveryMode;
  homeAddress: string | null;
  homeWard: string | null;
  homeDistrict: string | null;
  homeCity: string | null;
}

@Injectable()
export class TestDriveService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  /** Today's Vietnam (UTC+7) service day, stored as UTC midnight like every slot. */
  private startOfTodayUtc() {
    const now = new Date();
    const vietnam = new Date(now.getTime() + 7 * 3_600_000);
    return new Date(Date.UTC(vietnam.getUTCFullYear(), vietnam.getUTCMonth(), vietnam.getUTCDate()));
  }

  /**
   * Cross-field delivery rules, enforced in the service (the trust boundary)
   * rather than the DTO so failures carry machine-prefixed vi-VN messages:
   * - AT_DEALER: address parts are stripped to null — storing unneeded
   *   customer home addresses would be pointless personal data retention.
   * - AT_HOME: all four address parts are required after trimming. Length
   *   caps live on the DTO (controller spec covers that matrix).
   * An unknown mode is rejected defensively even though the DTO's IsIn
   * already guards the HTTP edge.
   */
  private resolveDeliveryFields(input: BookTestDriveInput): ResolvedDeliveryFields {
    const mode = input.deliveryMode ?? 'AT_DEALER';
    if (mode === 'AT_DEALER') {
      return { deliveryMode: 'AT_DEALER', homeAddress: null, homeWard: null, homeDistrict: null, homeCity: null };
    }
    if (mode !== 'AT_HOME') {
      throw new BadRequestException(TEST_DRIVE_ERRORS.invalidDeliveryMode);
    }

    const homeAddress = input.homeAddress?.trim() ?? '';
    const homeWard = input.homeWard?.trim() ?? '';
    const homeDistrict = input.homeDistrict?.trim() ?? '';
    const homeCity = input.homeCity?.trim() ?? '';

    if (!homeAddress) throw new BadRequestException(TEST_DRIVE_ERRORS.homeAddressRequired);
    if (!homeWard) throw new BadRequestException(TEST_DRIVE_ERRORS.homeWardRequired);
    if (!homeDistrict) throw new BadRequestException(TEST_DRIVE_ERRORS.homeDistrictRequired);
    if (!homeCity) throw new BadRequestException(TEST_DRIVE_ERRORS.homeCityRequired);

    return { deliveryMode: 'AT_HOME', homeAddress, homeWard, homeDistrict, homeCity };
  }

  /** Honest confirmation copy: AT_HOME arrangements are confirmed by staff, never promised up front. */
  private confirmationBody(modelSlug: string, dealerName: string, delivery: ResolvedDeliveryFields) {
    if (delivery.deliveryMode === 'AT_HOME') {
      return `Lịch lái thử ${modelSlug} tại nhà đã được ghi nhận. Nhân viên ${dealerName} sẽ liên hệ xác nhận thời gian và khu vực phục vụ.`;
    }
    return `Lịch lái thử ${modelSlug} tại ${dealerName} đã được xác nhận.`;
  }

  /** Email facts are snapshotted into the outbox payload; later catalog/dealer edits cannot rewrite what the customer booked. */
  private async publishConfirmationEmail(
    tx: Prisma.TransactionClient,
    userId: string,
    booking: {
      id: string;
      modelSlug: string;
      homeAddress: string | null;
      homeWard: string | null;
      homeDistrict: string | null;
      homeCity: string | null;
      dealer: { name: string; address: string; city: string };
      slot: { date: Date; startTime: string };
    },
    deliveryMode: TestDriveDeliveryMode,
  ) {
    await this.notifications.publishEmail(tx, 'TEST_DRIVE_BOOKED', {
      userId,
      bookingId: booking.id,
      modelSlug: booking.modelSlug,
      dealerName: booking.dealer.name,
      dealerAddress: booking.dealer.address,
      dealerCity: booking.dealer.city,
      slotDate: booking.slot.date.toISOString(),
      startTime: booking.slot.startTime,
      deliveryMode,
      homeAddress: booking.homeAddress,
      homeWard: booking.homeWard,
      homeDistrict: booking.homeDistrict,
      homeCity: booking.homeCity,
    });
  }

  async listSlots(dealerId: string, date?: string) {
    let day: Date | undefined;
    if (date !== undefined) {
      const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
      if (!match) throw new BadRequestException('Invalid date');
      const year = Number(match[1]);
      const month = Number(match[2]);
      const dayOfMonth = Number(match[3]);
      const parsed = new Date(Date.UTC(year, month - 1, dayOfMonth));
      // A round-trip check rejects impossible calendar dates like 2026-02-30
      // instead of letting Date silently normalize them to March 2.
      if (
        Number.isNaN(parsed.getTime()) ||
        parsed.getUTCFullYear() !== year ||
        parsed.getUTCMonth() !== month - 1 ||
        parsed.getUTCDate() !== dayOfMonth
      ) {
        throw new BadRequestException('Invalid date');
      }
      day = parsed;
    }
    const nextDay = day ? new Date(day.getTime() + 24 * 60 * 60 * 1000) : undefined;
    // Without an explicit day the list is "what can I book", so it must start
    // today: a past slot sorts first (date asc) and the storefront preselects it,
    // then every booking attempt fails with 409 "Cannot book a past slot".
    const fromDay = day ?? this.startOfTodayUtc();
    return this.prisma.testDriveSlot.findMany({
      where: {
        dealerId,
        ...(day ? { date: { gte: day, lt: nextDay } } : { date: { gte: fromDay } }),
      },
      orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
      take: 500,
    });
  }

  /**
   * Capacity is enforced by a single atomic conditional UPDATE, so two concurrent
   * requests cannot both take the last seat. A unique (slotId, userId) constraint
   * additionally blocks the same user from double-booking.
   */
  async book(userId: string, input: BookTestDriveInput, session?: string) {
    // Validated before opening the transaction: a malformed home-address
    // payload must not hold a transaction open or touch slot capacity.
    const delivery = this.resolveDeliveryFields(input);

    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const dealer = await tx.dealer.findUnique({ where: { id: input.dealerId }, select: { id: true, status: true } });
      if (!dealer || dealer.status !== 'ACTIVE') throw new BadRequestException('Dealer unavailable');

      const model = await tx.vehicleModel.findUnique({
        where: { slug: input.modelSlug },
        select: { status: true },
      });
      if (!model || model.status !== 'PUBLISHED') throw new BadRequestException('Vehicle model unavailable');

      const slot = await tx.testDriveSlot.findUnique({ where: { id: input.slotId } });
      if (!slot || slot.dealerId !== input.dealerId) throw new NotFoundException('Slot not found for this dealer');
      if (slot.date < this.startOfTodayUtc()) throw new ConflictException('Cannot book a past slot');

      const existing = await tx.testDrive.findUnique({ where: { slotId_userId: { slotId: input.slotId, userId } } });
      if (existing && existing.status !== 'CANCELLED') throw new ConflictException('You already have a booking for this slot');

      const updated = await tx.$executeRaw`
        UPDATE "TestDriveSlot"
        SET "booked" = "booked" + 1
        WHERE "id" = ${input.slotId}
          AND "dealerId" = ${input.dealerId}
          AND "booked" < "capacity"
      `;
      if (updated === 0) throw new ConflictException('Slot is full');

      // A previously cancelled booking keeps its row so (slotId, userId) stays unique;
      // reactivate it instead of inserting a duplicate. The rebooking customer may
      // have switched modes, so the delivery fields are rewritten — including back
      // to nulls when they rebook AT_DEALER after a cancelled AT_HOME attempt.
      if (existing) {
        const claimed = await tx.testDrive.updateMany({
          where: { id: existing.id, status: 'CANCELLED' },
          // Clear the previous reminder claim so the rebooked slot can receive
          // a fresh 24h reminder; old deterministic reminder rows are removed
          // in the same transaction below.
          data: { status: 'CONFIRMED', modelSlug: input.modelSlug, reminderSentAt: null, ...delivery },
        });
        if (claimed.count === 0) throw new ConflictException('You already have a booking for this slot');
        await tx.notification.deleteMany({ where: { id: `test_drive_reminder:${existing.id}` } });
        await tx.outboxEvent.deleteMany({ where: { id: `test_drive_reminder:${existing.id}:email` } });
        const reactivated = await tx.testDrive.findUniqueOrThrow({
          where: { id: existing.id },
          include: { slot: true, dealer: true },
        });
        await this.notifications.notify(
          userId,
          'TEST_DRIVE_CONFIRMED',
          'Lịch lái thử đã xác nhận',
          this.confirmationBody(reactivated.modelSlug, reactivated.dealer.name, delivery),
          '/me?tab=testdrives',
          tx,
        );
        await this.publishConfirmationEmail(tx, userId, reactivated, delivery.deliveryMode);
        await this.audit.record(tx, {
          actorId: userId,
          action: 'TEST_DRIVE_BOOKED',
          resource: 'TestDrive',
          resourceId: reactivated.id,
          meta: { deliveryMode: delivery.deliveryMode, rebooked: true },
        });
        await attachGrowth(tx,session,'test_drive_booked',reactivated.id,reactivated.modelSlug);
        return reactivated;
      }

      try {
        const booking = await tx.testDrive.create({
          data: { userId, dealerId: input.dealerId, slotId: input.slotId, modelSlug: input.modelSlug, ...delivery },
          include: { slot: true, dealer: true },
        });
        await this.notifications.notify(
          userId,
          'TEST_DRIVE_CONFIRMED',
          'Lịch lái thử đã xác nhận',
          this.confirmationBody(booking.modelSlug, booking.dealer.name, delivery),
          '/me?tab=testdrives',
          tx,
        );
        await this.publishConfirmationEmail(tx, userId, booking, delivery.deliveryMode);
        await this.audit.record(tx, {
          actorId: userId,
          action: 'TEST_DRIVE_BOOKED',
          resource: 'TestDrive',
          resourceId: booking.id,
          meta: { deliveryMode: delivery.deliveryMode, rebooked: false },
        });
        await attachGrowth(tx,session,'test_drive_booked',booking.id,booking.modelSlug);
        return booking;
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          throw new ConflictException('You already have a booking for this slot');
        }
        throw error;
      }
    });
  }

  async cancel(userId: string, id: string) {
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const booking = await tx.testDrive.findUnique({ where: { id } });
      if (!booking) throw new NotFoundException('Booking not found');
      if (booking.userId !== userId) throw new ForbiddenException('Not your booking');

      // Claim the CONFIRMED -> CANCELLED transition atomically, so two concurrent
      // cancels cannot both pass the status check and decrement the slot twice.
      const claimed = await tx.testDrive.updateMany({ where: { id, status: 'CONFIRMED' }, data: { status: 'CANCELLED' } });
      if (claimed.count === 0) throw new ConflictException('Only confirmed bookings can be cancelled');

      await tx.$executeRaw`
        UPDATE "TestDriveSlot" SET "booked" = "booked" - 1 WHERE "id" = ${booking.slotId} AND "booked" > 0
      `;
      await this.audit.record(tx, {
        actorId: userId,
        action: 'TEST_DRIVE_CANCELLED',
        resource: 'TestDrive',
        resourceId: id,
        meta: { slotId: booking.slotId, dealerId: booking.dealerId },
      });
      return tx.testDrive.findUniqueOrThrow({ where: { id }, include: { slot: true } });
    });
  }

  listForUser(userId: string) {
    return this.prisma.testDrive.findMany({
      where: { userId },
      include: { dealer: true, slot: true },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }
}
