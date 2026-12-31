import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { resolveDealerId } from '../common/dealer-scope';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import type { CreateServiceBookingDto, ServiceAppointmentStatus } from './dto';

export interface AuthUser {
  sub: string;
  email: string;
  role: string;
}

export const SERVICE_BOOKING_WINDOW_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;
/** All dealers in this product operate in Vietnam, which has no daylight-saving transitions. */
const VIETNAM_UTC_OFFSET_HOURS = 7;
const CANCELLABLE_STATUSES = ['BOOKED', 'CONFIRMED'];

export const SERVICE_BOOKING_ERRORS = {
  dealerRequired: 'SERVICE_DEALER_REQUIRED: Vui lòng chọn đại lý.',
  invalidSlotDate: 'SERVICE_SLOT_DATE_INVALID: Ngày bảo dưỡng không hợp lệ.',
  dealerUnavailable: 'SERVICE_DEALER_UNAVAILABLE: Đại lý không tồn tại hoặc đang ngừng hoạt động.',
  slotNotFound: 'SERVICE_SLOT_NOT_FOUND: Không tìm thấy khung giờ bảo dưỡng của đại lý này.',
  slotInvalid: 'SERVICE_SLOT_INVALID: Khung giờ bảo dưỡng không hợp lệ.',
  slotPast: 'SERVICE_SLOT_PAST: Không thể đặt khung giờ đã qua.',
  slotTooFarAhead: `SERVICE_SLOT_TOO_FAR_AHEAD: Chỉ có thể đặt lịch trong ${SERVICE_BOOKING_WINDOW_DAYS} ngày tới.`,
  slotFull: 'SERVICE_SLOT_FULL: Khung giờ bảo dưỡng đã hết chỗ.',
  duplicate: 'SERVICE_BOOKING_EXISTS: Bạn đã có lịch bảo dưỡng cho khung giờ này.',
  notFound: 'SERVICE_BOOKING_NOT_FOUND: Không tìm thấy lịch bảo dưỡng.',
  forbidden: 'SERVICE_BOOKING_FORBIDDEN: Bạn không có quyền thao tác lịch bảo dưỡng này.',
  cancelTooLate: 'SERVICE_BOOKING_CANCEL_TOO_LATE: Không thể hủy khi đã đến hoặc qua giờ bảo dưỡng.',
  notCancellable: 'SERVICE_BOOKING_NOT_CANCELLABLE: Lịch bảo dưỡng hiện không thể hủy.',
  transitionIllegal: 'SERVICE_BOOKING_TRANSITION_ILLEGAL: Trạng thái lịch bảo dưỡng không cho phép thao tác này.',
  reasonRequired: 'SERVICE_BOOKING_REASON_REQUIRED: Cần ghi lý do huỷ lịch (tối thiểu 3 ký tự).',
  outOfScope: 'SERVICE_BOOKING_OUT_OF_SCOPE: Lịch bảo dưỡng không thuộc đại lý được phân quyền.',
} as const;

/** UTC instant of the most recent midnight in Vietnam's fixed UTC+7 timezone. */
function startOfVietnamTodayUtc(): Date {
  const shifted = new Date(Date.now() + VIETNAM_UTC_OFFSET_HOURS * 60 * 60 * 1000);
  return new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()) - VIETNAM_UTC_OFFSET_HOURS * 60 * 60 * 1000);
}

@Injectable()
export class ServiceBookingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  /**
   * Slots keep the proven test-drive display shape (UTC service day + local
   * HH:mm wall time). The booking row additionally snapshots the exact instant
   * in Vietnam's fixed UTC+7 timezone so time-based rules never depend on the
   * API host's local timezone.
   */
  private scheduledAtForSlot(slot: { date: Date; startTime: string }): Date {
    const match = /^(\d{2}):(\d{2})$/.exec(slot.startTime);
    const hour = match ? Number(match[1]) : Number.NaN;
    const minute = match ? Number(match[2]) : Number.NaN;
    if (!match || hour > 23 || minute > 59) throw new ConflictException(SERVICE_BOOKING_ERRORS.slotInvalid);
    return new Date(
      Date.UTC(slot.date.getUTCFullYear(), slot.date.getUTCMonth(), slot.date.getUTCDate(), hour - VIETNAM_UTC_OFFSET_HOURS, minute),
    );
  }

  /**
   * Snapshots the booked facts into the outbox payload; the dispatcher writes
   * both the inbox row (TITLES) and the confirmation email template from it.
   */
  private async publishBookingConfirmation(
    tx: Prisma.TransactionClient,
    userId: string,
    booking: {
      id: string;
      serviceType: string;
      vehiclePlate: string;
      modelSlug: string;
      note: string | null;
      dealer: { name: string; address: string; city: string };
      slot: { date: Date; startTime: string };
    },
  ) {
    await this.notifications.publish(tx, 'SERVICE_BOOKING_BOOKED', {
      userId,
      bookingId: booking.id,
      serviceType: booking.serviceType,
      vehiclePlate: booking.vehiclePlate,
      modelSlug: booking.modelSlug,
      dealerName: booking.dealer.name,
      dealerAddress: booking.dealer.address,
      dealerCity: booking.dealer.city,
      slotDate: booking.slot.date.toISOString(),
      startTime: booking.slot.startTime,
      note: booking.note,
    });
  }

  private parseSlotDate(date?: string): { day?: Date; nextDay?: Date } {
    if (!date) return {};
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequestException(SERVICE_BOOKING_ERRORS.invalidSlotDate);
    const [year, month, dayOfMonth] = date.split('-').map(Number);
    const day = new Date(Date.UTC(year, month - 1, dayOfMonth));
    // Date.UTC normalizes impossible calendar dates (2026-02-30 becomes March),
    // so the round-trip check is what makes the trust boundary strict.
    if (day.getUTCFullYear() !== year || day.getUTCMonth() !== month - 1 || day.getUTCDate() !== dayOfMonth) {
      throw new BadRequestException(SERVICE_BOOKING_ERRORS.invalidSlotDate);
    }
    return { day, nextDay: new Date(day.getTime() + DAY_MS) };
  }

  async listSlots(dealerId: string, date?: string) {
    const { day, nextDay } = this.parseSlotDate(date);
    return this.prisma.dealerServiceSlot.findMany({
      where: {
        dealerId,
        ...(day && nextDay ? { date: { gte: day, lt: nextDay } } : {}),
      },
      orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
      take: 500,
    });
  }

  /**
   * Capacity is enforced by one atomic conditional UPDATE, so concurrent
   * customers cannot both take the final seat. The (slotId,userId) unique key
   * blocks duplicate active rows; a cancelled row can be reactivated instead of
   * inserting a duplicate.
   */
  async book(userId: string, input: CreateServiceBookingDto) {
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const dealer = await tx.dealer.findUnique({ where: { id: input.dealerId }, select: { id: true, status: true } });
      if (!dealer || dealer.status !== 'ACTIVE') throw new BadRequestException(SERVICE_BOOKING_ERRORS.dealerUnavailable);

      const slot = await tx.dealerServiceSlot.findUnique({ where: { id: input.slotId } });
      if (!slot || slot.dealerId !== input.dealerId) throw new NotFoundException(SERVICE_BOOKING_ERRORS.slotNotFound);

      const scheduledAt = this.scheduledAtForSlot(slot);
      const now = new Date();
      if (scheduledAt <= now) throw new ConflictException(SERVICE_BOOKING_ERRORS.slotPast);
      if (scheduledAt.getTime() > now.getTime() + SERVICE_BOOKING_WINDOW_DAYS * DAY_MS) {
        throw new BadRequestException(SERVICE_BOOKING_ERRORS.slotTooFarAhead);
      }

      const existing = await tx.serviceAppointment.findUnique({ where: { slotId_userId: { slotId: input.slotId, userId } } });
      if (existing && existing.status !== 'CANCELLED') throw new ConflictException(SERVICE_BOOKING_ERRORS.duplicate);

      const claimedCapacity = await tx.$executeRaw`
        UPDATE "DealerServiceSlot"
        SET "booked" = "booked" + 1
        WHERE "id" = ${input.slotId}
          AND "dealerId" = ${input.dealerId}
          AND "booked" < "capacity"
      `;
      if (claimedCapacity === 0) throw new ConflictException(SERVICE_BOOKING_ERRORS.slotFull);

      const bookingData = {
        dealerId: input.dealerId,
        slotId: input.slotId,
        serviceType: input.serviceType,
        vehiclePlate: input.vehiclePlate,
        modelSlug: input.modelSlug,
        scheduledAt,
        status: 'BOOKED',
        note: input.note ?? null,
      };

      if (existing) {
        const claimed = await tx.serviceAppointment.updateMany({
          where: { id: existing.id, status: 'CANCELLED' },
          data: bookingData,
        });
        if (claimed.count === 0) throw new ConflictException(SERVICE_BOOKING_ERRORS.duplicate);
        const reactivated = await tx.serviceAppointment.findUniqueOrThrow({
          where: { id: existing.id },
          include: { slot: true, dealer: true },
        });
        await this.audit.record(tx, {
          actorId: userId,
          action: 'SERVICE_BOOKING_BOOKED',
          resource: 'ServiceAppointment',
          resourceId: reactivated.id,
          meta: { slotId: input.slotId, serviceType: input.serviceType, rebooked: true },
        });
        await this.publishBookingConfirmation(tx, userId, reactivated);
        return reactivated;
      }

      try {
        const booking = await tx.serviceAppointment.create({
          data: { userId, ...bookingData },
          include: { slot: true, dealer: true },
        });
        await this.audit.record(tx, {
          actorId: userId,
          action: 'SERVICE_BOOKING_BOOKED',
          resource: 'ServiceAppointment',
          resourceId: booking.id,
          meta: { slotId: input.slotId, serviceType: input.serviceType, rebooked: false },
        });
        await this.publishBookingConfirmation(tx, userId, booking);
        return booking;
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          throw new ConflictException(SERVICE_BOOKING_ERRORS.duplicate);
        }
        throw error;
      }
    });
  }

  async cancel(userId: string, id: string) {
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const booking = await tx.serviceAppointment.findUnique({ where: { id } });
      if (!booking) throw new NotFoundException(SERVICE_BOOKING_ERRORS.notFound);
      if (booking.userId !== userId) throw new ForbiddenException(SERVICE_BOOKING_ERRORS.forbidden);

      const now = new Date();
      if (!CANCELLABLE_STATUSES.includes(booking.status)) throw new ConflictException(SERVICE_BOOKING_ERRORS.notCancellable);
      if (booking.scheduledAt <= now) throw new ConflictException(SERVICE_BOOKING_ERRORS.cancelTooLate);

      // Atomically claim a cancellable state before the service start. The time
      // and status predicates ride in the UPDATE itself, so a concurrent seller
      // check-in or cancellation cannot make this path decrement capacity twice.
      const claimed = await tx.serviceAppointment.updateMany({
        where: { id, status: { in: CANCELLABLE_STATUSES }, scheduledAt: { gt: now } },
        data: { status: 'CANCELLED' },
      });
      if (claimed.count === 0) throw new ConflictException(SERVICE_BOOKING_ERRORS.notCancellable);

      await tx.$executeRaw`
        UPDATE "DealerServiceSlot" SET "booked" = "booked" - 1 WHERE "id" = ${booking.slotId} AND "booked" > 0
      `;
      await this.audit.record(tx, {
        actorId: userId,
        action: 'SERVICE_BOOKING_CANCELLED',
        resource: 'ServiceAppointment',
        resourceId: id,
        meta: { previousStatus: booking.status },
      });
      return tx.serviceAppointment.findUniqueOrThrow({ where: { id }, include: { slot: true, dealer: true } });
    });
  }

  listForUser(userId: string) {
    return this.prisma.serviceAppointment.findMany({
      where: { userId },
      include: { dealer: true, slot: true },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  /** Dealer-scoped staff agenda: upcoming appointments for exactly one dealer. */
  async listForDealer(user: AuthUser, dealerIdQuery?: string, status?: ServiceAppointmentStatus) {
    const dealerId = await resolveDealerId(this.prisma, user, dealerIdQuery);
    return this.prisma.serviceAppointment.findMany({
      where: {
        dealerId,
        scheduledAt: { gte: startOfVietnamTodayUtc() },
        ...(status ? { status } : {}),
      },
      include: {
        slot: { select: { date: true, startTime: true } },
        user: { select: { id: true, name: true } },
      },
      orderBy: [{ scheduledAt: 'asc' }, { createdAt: 'asc' }],
      take: 100,
    });
  }

  confirm(user: AuthUser, id: string, dealerIdQuery?: string) {
    return this.transition(user, id, 'BOOKED', 'CONFIRMED', 'SERVICE_BOOKING_CONFIRMED', dealerIdQuery);
  }

  start(user: AuthUser, id: string, dealerIdQuery?: string) {
    return this.transition(user, id, 'CONFIRMED', 'IN_SERVICE', 'SERVICE_BOOKING_STARTED', dealerIdQuery);
  }

  complete(user: AuthUser, id: string, dealerIdQuery?: string) {
    return this.transition(user, id, 'IN_SERVICE', 'COMPLETED', 'SERVICE_BOOKING_COMPLETED', dealerIdQuery);
  }

  /**
   * Staff cancellation (dealer closed, slot unusable, unreachable customer).
   * Unlike the customer path there is no "too late" cut-off — the appointment is
   * still BOOKED/CONFIRMED, so the slot seat has to be released no matter when
   * staff notice — but the reason is mandatory and the row is audited with the
   * previous status so the operations trail explains the loss.
   */
  async cancelByStaff(user: AuthUser, id: string, reason: string, dealerIdQuery?: string) {
    const trimmed = typeof reason === 'string' ? reason.trim() : '';
    if (trimmed.length < 3) throw new BadRequestException(SERVICE_BOOKING_ERRORS.reasonRequired);
    const scopedDealerId = await resolveDealerId(this.prisma, user, dealerIdQuery);
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const booking = await tx.serviceAppointment.findUnique({
        where: { id },
        select: { id: true, dealerId: true, status: true, userId: true, vehiclePlate: true, slotId: true, scheduledAt: true },
      });
      if (!booking) throw new NotFoundException(SERVICE_BOOKING_ERRORS.notFound);
      if (booking.dealerId !== scopedDealerId) throw new ForbiddenException(SERVICE_BOOKING_ERRORS.outOfScope);

      const claimed = await tx.serviceAppointment.updateMany({
        where: { id, dealerId: scopedDealerId, status: { in: CANCELLABLE_STATUSES } },
        data: { status: 'CANCELLED' },
      });
      if (claimed.count === 0) throw new ConflictException(SERVICE_BOOKING_ERRORS.notCancellable);

      // Release the seat exactly once; the double-guard keeps a repeated or
      // concurrent claim from pushing the counter below zero.
      await tx.$executeRaw`
        UPDATE "DealerServiceSlot" SET "booked" = "booked" - 1 WHERE "id" = ${booking.slotId} AND "booked" > 0
      `;
      await this.audit.record(tx, {
        actorId: user.sub,
        action: 'SERVICE_BOOKING_CANCELLED_BY_STAFF',
        resource: 'ServiceAppointment',
        resourceId: id,
        meta: {
          dealerId: scopedDealerId,
          userId: booking.userId,
          previousStatus: booking.status,
          scheduledAt: booking.scheduledAt.toISOString(),
          reason: trimmed,
        },
      });
      await this.notifications.notify(
        booking.userId,
        'SERVICE_CANCELLED',
        'Lịch bảo dưỡng đã bị huỷ',
        `Lịch bảo dưỡng xe ${booking.vehiclePlate} đã bị đại lý huỷ. Lý do: ${trimmed}.`,
        '/me?tab=service',
        tx,
      );
      return tx.serviceAppointment.findUniqueOrThrow({
        where: { id },
        include: {
          slot: { select: { date: true, startTime: true } },
          user: { select: { id: true, name: true } },
          dealer: true,
        },
      });
    });
  }

  /**
   * Every staff mutation names its dealer scope (explicitly for ADMIN, pinned
   * server-side for SELLER/DEALER_MANAGER) and then claims exactly one legal
   * status edge. Conditional updateMany keeps concurrent transitions linearizable.
   */
  private async transition(
    user: AuthUser,
    id: string,
    from: ServiceAppointmentStatus,
    to: ServiceAppointmentStatus,
    action: string,
    dealerIdQuery?: string,
  ) {
    const scopedDealerId = await resolveDealerId(this.prisma, user, dealerIdQuery);
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const booking = await tx.serviceAppointment.findUnique({
        where: { id },
        select: { id: true, dealerId: true, status: true, userId: true, vehiclePlate: true },
      });
      if (!booking) throw new NotFoundException(SERVICE_BOOKING_ERRORS.notFound);
      if (booking.dealerId !== scopedDealerId) throw new ForbiddenException(SERVICE_BOOKING_ERRORS.outOfScope);

      const claimed = await tx.serviceAppointment.updateMany({
        where: { id, dealerId: scopedDealerId, status: from },
        data: { status: to },
      });
      if (claimed.count === 0) throw new ConflictException(SERVICE_BOOKING_ERRORS.transitionIllegal);

      await this.audit.record(tx, {
        actorId: user.sub,
        action,
        resource: 'ServiceAppointment',
        resourceId: id,
        meta: { dealerId: scopedDealerId, from, to },
      });
      if (to === 'CONFIRMED' || to === 'COMPLETED') {
        await this.notifications.notify(
          booking.userId,
          to === 'CONFIRMED' ? 'SERVICE_CONFIRMED' : 'SERVICE_COMPLETED',
          to === 'CONFIRMED' ? 'Lịch bảo dưỡng đã xác nhận' : 'Bảo dưỡng hoàn tất',
          to === 'CONFIRMED'
            ? `Lịch bảo dưỡng xe ${booking.vehiclePlate} đã được xác nhận.`
            : `Lịch bảo dưỡng xe ${booking.vehiclePlate} đã hoàn tất.`,
          '/me?tab=service',
          tx,
        );
      }
      return tx.serviceAppointment.findUniqueOrThrow({
        where: { id },
        include: {
          slot: { select: { date: true, startTime: true } },
          user: { select: { id: true, name: true } },
          dealer: true,
        },
      });
    });
  }
}
