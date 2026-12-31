import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';

import { ServiceBookingModule } from './service-booking.module';
import { SERVICE_BOOKING_ERRORS, SERVICE_BOOKING_WINDOW_DAYS, ServiceBookingService } from './service-booking.service';

const DAY_MS = 24 * 60 * 60 * 1000;
const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000;

const SELLER = { sub: 'u-seller', email: 'seller@example.vn', role: 'SELLER' };
const MANAGER = { sub: 'u-manager', email: 'manager@example.vn', role: 'DEALER_MANAGER' };
const ADMIN = { sub: 'u-admin', email: 'admin@example.vn', role: 'ADMIN' };
const CUSTOMER = { sub: 'u-customer', email: 'customer@example.vn', role: 'CUSTOMER' };

const bookingInput = {
  dealerId: 'dealer-1',
  slotId: 'slot-1',
  serviceType: 'MAINTENANCE' as const,
  vehiclePlate: '30A-123.45',
  modelSlug: 'lv-5-suv',
  note: 'Xe hay báo rung ở chân ga',
};

function vietnamServiceDay(offsetDays: number): Date {
  const shifted = new Date(Date.now() + VIETNAM_OFFSET_MS);
  return new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate() + offsetDays));
}

function slotInDays(offsetDays: number, startTime = '09:00') {
  return {
    id: 'slot-1',
    dealerId: 'dealer-1',
    date: vietnamServiceDay(offsetDays),
    startTime,
    capacity: 3,
    booked: 0,
  };
}

function expectedScheduledAt(slot: { date: Date; startTime: string }): Date {
  const [hour, minute] = slot.startTime.split(':').map(Number);
  return new Date(Date.UTC(slot.date.getUTCFullYear(), slot.date.getUTCMonth(), slot.date.getUTCDate(), hour - 7, minute));
}

function makeService() {
  const tx = {
    dealer: { findUnique: jest.fn() },
    dealerServiceSlot: { findUnique: jest.fn() },
    serviceAppointment: {
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      findUniqueOrThrow: jest.fn(),
    },
    $executeRaw: jest.fn(),
  };
  const prisma = {
    user: { findUnique: jest.fn() },
    dealerServiceSlot: { findMany: jest.fn().mockResolvedValue([]) },
    serviceAppointment: { findMany: jest.fn().mockResolvedValue([]) },
    $transaction: jest.fn((callback: (txArg: typeof tx) => unknown) => callback(tx)),
  } as unknown as PrismaService;
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const notifications = {
    notify: jest.fn().mockResolvedValue({}),
    publish: jest.fn().mockResolvedValue(undefined),
    publishEmail: jest.fn().mockResolvedValue(undefined),
  };
  const service = new ServiceBookingService(prisma, audit as never, notifications as never);
  return { service, prisma, tx, audit, notifications };
}

function arrangeBookable(tx: ReturnType<typeof makeService>['tx'], slot = slotInDays(1)) {
  tx.dealer.findUnique.mockResolvedValue({ id: 'dealer-1', status: 'ACTIVE' });
  tx.dealerServiceSlot.findUnique.mockResolvedValue(slot);
  tx.serviceAppointment.findUnique.mockResolvedValue(null);
  tx.$executeRaw.mockResolvedValue(1);
  return slot;
}

describe('ServiceBookingService list caps and ownership isolation', () => {
  it('caps the public slot list and scopes it to the requested dealer/day', async () => {
    const { service, prisma } = makeService();
    await service.listSlots('dealer-1', '2030-01-01');

    expect(prisma.dealerServiceSlot.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          dealerId: 'dealer-1',
          date: { gte: new Date('2030-01-01T00:00:00.000Z'), lt: new Date('2030-01-02T00:00:00.000Z') },
        },
        orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
        take: 500,
      }),
    );
  });

  it('rejects malformed and impossible slot dates before querying', async () => {
    const { service, prisma } = makeService();
    await expect(service.listSlots('dealer-1', '01/01/2030')).rejects.toThrow(SERVICE_BOOKING_ERRORS.invalidSlotDate);
    await expect(service.listSlots('dealer-1', '2030-02-30')).rejects.toThrow(SERVICE_BOOKING_ERRORS.invalidSlotDate);
    expect(prisma.dealerServiceSlot.findMany).not.toHaveBeenCalled();
  });

  it('scopes customer bookings to the owner and caps them', async () => {
    const { service, prisma } = makeService();
    await service.listForUser('customer-1');
    expect(prisma.serviceAppointment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'customer-1' }, orderBy: { createdAt: 'desc' }, take: 100 }),
    );
  });

  it('pins a seller agenda to their bound dealer, applies the status filter, and caps it', async () => {
    const { service, prisma } = makeService();
    (prisma.user.findUnique as jest.Mock).mockResolvedValue({ dealerId: 'dealer-own' });

    await service.listForDealer(SELLER, 'dealer-other', 'BOOKED');

    expect(prisma.user.findUnique).toHaveBeenCalledWith({ where: { id: SELLER.sub }, select: { dealerId: true } });
    expect(prisma.serviceAppointment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ dealerId: 'dealer-own', status: 'BOOKED' }),
        orderBy: [{ scheduledAt: 'asc' }, { createdAt: 'asc' }],
        take: 100,
      }),
    );
    const where = (prisma.serviceAppointment.findMany as jest.Mock).mock.calls[0][0].where;
    expect(where.scheduledAt.gte).toBeInstanceOf(Date);
  });

  it('fails closed for a customer role before reading any dealer agenda', async () => {
    const { service, prisma } = makeService();
    await expect(service.listForDealer(CUSTOMER, 'dealer-1')).rejects.toThrow(ForbiddenException);
    expect(prisma.serviceAppointment.findMany).not.toHaveBeenCalled();
  });

  it('fails closed for a dealer manager naming another dealer', async () => {
    const { service, prisma } = makeService();
    (prisma.user.findUnique as jest.Mock).mockResolvedValue({ dealerId: 'dealer-own' });
    await expect(service.listForDealer(MANAGER, 'dealer-other')).rejects.toThrow('Dealer scope mismatch');
    expect(prisma.serviceAppointment.findMany).not.toHaveBeenCalled();
  });
});

describe('ServiceBookingService booking transaction', () => {
  it('books a future active dealer slot atomically as BOOKED, audits it and queues the confirmation event', async () => {
    const { service, tx, audit, notifications } = makeService();
    const slot = arrangeBookable(tx);
    tx.serviceAppointment.create.mockImplementation(async (args: { data: Record<string, unknown> }) => ({
      id: 'booking-1',
      ...args.data,
      dealer: { name: 'Lạc Việt Hà Nội', address: '1 Đường Láng', city: 'Hà Nội' },
      slot: { date: slot.date, startTime: slot.startTime },
    }));

    const booking = await service.book('customer-1', bookingInput);

    expect(booking).toEqual(expect.objectContaining({ id: 'booking-1', status: 'BOOKED' }));
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(tx.serviceAppointment.create).toHaveBeenCalledTimes(1);
    const createArgs = tx.serviceAppointment.create.mock.calls[0][0];
    expect(createArgs.data).toEqual(
      expect.objectContaining({
        userId: 'customer-1',
        dealerId: 'dealer-1',
        slotId: 'slot-1',
        serviceType: 'MAINTENANCE',
        vehiclePlate: '30A-123.45',
        modelSlug: 'lv-5-suv',
        status: 'BOOKED',
        note: bookingInput.note,
      }),
    );
    expect(createArgs.data.scheduledAt).toEqual(expectedScheduledAt(slot));
    expect(audit.record).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ actorId: 'customer-1', action: 'SERVICE_BOOKING_BOOKED', resource: 'ServiceAppointment', resourceId: 'booking-1' }),
    );
    expect(notifications.publish).toHaveBeenCalledWith(
      tx,
      'SERVICE_BOOKING_BOOKED',
      expect.objectContaining({
        userId: 'customer-1',
        bookingId: 'booking-1',
        serviceType: 'MAINTENANCE',
        vehiclePlate: '30A-123.45',
        modelSlug: 'lv-5-suv',
        dealerName: 'Lạc Việt Hà Nội',
        slotDate: slot.date.toISOString(),
        startTime: slot.startTime,
      }),
    );
  });

  it.each([null, { id: 'dealer-1', status: 'INACTIVE' }])('rejects a missing or inactive dealer before touching capacity', async (dealer) => {
    const { service, tx } = makeService();
    tx.dealer.findUnique.mockResolvedValue(dealer);

    await expect(service.book('customer-1', bookingInput)).rejects.toThrow(SERVICE_BOOKING_ERRORS.dealerUnavailable);
    expect(tx.dealerServiceSlot.findUnique).not.toHaveBeenCalled();
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });

  it('rejects a slot belonging to another dealer without touching capacity', async () => {
    const { service, tx } = makeService();
    tx.dealer.findUnique.mockResolvedValue({ id: 'dealer-1', status: 'ACTIVE' });
    tx.dealerServiceSlot.findUnique.mockResolvedValue({ ...slotInDays(1), dealerId: 'dealer-2' });

    await expect(service.book('customer-1', bookingInput)).rejects.toThrow(SERVICE_BOOKING_ERRORS.slotNotFound);
    await expect(service.book('customer-1', bookingInput)).rejects.toThrow(NotFoundException);
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });

  it('rejects a past slot before touching capacity', async () => {
    const { service, tx } = makeService();
    arrangeBookable(tx, slotInDays(-1));

    await expect(service.book('customer-1', bookingInput)).rejects.toThrow(SERVICE_BOOKING_ERRORS.slotPast);
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });

  it('rejects a slot beyond the booking window before touching capacity', async () => {
    const { service, tx } = makeService();
    arrangeBookable(tx, slotInDays(SERVICE_BOOKING_WINDOW_DAYS + 1));

    await expect(service.book('customer-1', bookingInput)).rejects.toThrow(BadRequestException);
    await expect(service.book('customer-1', bookingInput)).rejects.toThrow(SERVICE_BOOKING_ERRORS.slotTooFarAhead);
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });

  it('fails closed when stored slot time data is corrupt', async () => {
    const { service, tx } = makeService();
    arrangeBookable(tx, slotInDays(1, 'nine-ish'));

    await expect(service.book('customer-1', bookingInput)).rejects.toThrow(SERVICE_BOOKING_ERRORS.slotInvalid);
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });

  it.each(['BOOKED', 'CONFIRMED', 'IN_SERVICE', 'COMPLETED'])('rejects a duplicate active/terminal booking in status %s', async (status) => {
    const { service, tx } = makeService();
    arrangeBookable(tx);
    tx.serviceAppointment.findUnique.mockResolvedValue({ id: 'existing-1', status });

    await expect(service.book('customer-1', bookingInput)).rejects.toThrow(SERVICE_BOOKING_ERRORS.duplicate);
    expect(tx.$executeRaw).not.toHaveBeenCalled();
    expect(tx.serviceAppointment.create).not.toHaveBeenCalled();
  });

  it('rejects a full slot after the atomic capacity claim affects no row', async () => {
    const { service, tx } = makeService();
    arrangeBookable(tx);
    tx.$executeRaw.mockResolvedValue(0);

    await expect(service.book('customer-1', bookingInput)).rejects.toThrow(SERVICE_BOOKING_ERRORS.slotFull);
    expect(tx.serviceAppointment.create).not.toHaveBeenCalled();
    expect(tx.serviceAppointment.update).not.toHaveBeenCalled();
  });

  it('reactivates a cancelled row instead of violating the slot/user unique key', async () => {
    const { service, tx, audit, notifications } = makeService();
    const slot = arrangeBookable(tx);
    tx.serviceAppointment.findUnique.mockResolvedValue({ id: 'old-booking', status: 'CANCELLED' });
    tx.serviceAppointment.updateMany.mockResolvedValue({ count: 1 });
    tx.serviceAppointment.findUniqueOrThrow.mockResolvedValue({
      id: 'old-booking',
      status: 'BOOKED',
      serviceType: 'MAINTENANCE',
      vehiclePlate: '30A-123.45',
      modelSlug: 'lv-5-suv',
      note: bookingInput.note,
      dealer: { name: 'Lạc Việt Hà Nội', address: '1 Đường Láng', city: 'Hà Nội' },
      slot: { date: slot.date, startTime: slot.startTime },
    });

    const booking = await service.book('customer-1', bookingInput);

    expect(booking).toEqual(expect.objectContaining({ id: 'old-booking', status: 'BOOKED' }));
    expect(tx.serviceAppointment.updateMany).toHaveBeenCalledWith({
      where: { id: 'old-booking', status: 'CANCELLED' },
      data: expect.objectContaining({ status: 'BOOKED', serviceType: 'MAINTENANCE', vehiclePlate: '30A-123.45' }),
    });
    expect(tx.serviceAppointment.create).not.toHaveBeenCalled();
    expect(audit.record).toHaveBeenCalledWith(tx, expect.objectContaining({ action: 'SERVICE_BOOKING_BOOKED', meta: expect.objectContaining({ rebooked: true }) }));
    expect(notifications.publish).toHaveBeenCalledWith(
      tx,
      'SERVICE_BOOKING_BOOKED',
      expect.objectContaining({ userId: 'customer-1', bookingId: 'old-booking', serviceType: 'MAINTENANCE' }),
    );
  });

  it('aborts service reactivation when a concurrent rebook wins the CANCELLED claim', async () => {
    const { service, tx, audit } = makeService();
    arrangeBookable(tx);
    tx.serviceAppointment.findUnique.mockResolvedValue({ id: 'old-booking', status: 'CANCELLED' });
    tx.serviceAppointment.updateMany.mockResolvedValue({ count: 0 });

    await expect(service.book('customer-1', bookingInput)).rejects.toThrow(SERVICE_BOOKING_ERRORS.duplicate);
    expect(tx.serviceAppointment.findUniqueOrThrow).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });
});

describe('ServiceBookingService cancellation', () => {
  function arrangeBooking(tx: ReturnType<typeof makeService>['tx'], overrides: Record<string, unknown> = {}) {
    const booking = {
      id: 'booking-1',
      userId: 'customer-1',
      slotId: 'slot-1',
      status: 'BOOKED',
      scheduledAt: new Date(Date.now() + 2 * 60 * 60 * 1000),
      ...overrides,
    };
    tx.serviceAppointment.findUnique.mockResolvedValue(booking);
    return booking;
  }

  it('cancels only through one atomic pre-start claim and decrements capacity once', async () => {
    const { service, tx, audit } = makeService();
    arrangeBooking(tx, { status: 'CONFIRMED' });
    tx.serviceAppointment.updateMany.mockResolvedValue({ count: 1 });
    tx.$executeRaw.mockResolvedValue(1);
    tx.serviceAppointment.findUniqueOrThrow.mockResolvedValue({ id: 'booking-1', status: 'CANCELLED' });

    const cancelled = await service.cancel('customer-1', 'booking-1');

    expect(tx.serviceAppointment.updateMany).toHaveBeenCalledWith({
      where: { id: 'booking-1', status: { in: ['BOOKED', 'CONFIRMED'] }, scheduledAt: { gt: expect.any(Date) } },
      data: { status: 'CANCELLED' },
    });
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(audit.record).toHaveBeenCalledWith(tx, expect.objectContaining({ action: 'SERVICE_BOOKING_CANCELLED', meta: { previousStatus: 'CONFIRMED' } }));
    expect(cancelled).toEqual(expect.objectContaining({ id: 'booking-1', status: 'CANCELLED' }));
  });

  it('does not expose or mutate another customer booking', async () => {
    const { service, tx } = makeService();
    arrangeBooking(tx, { userId: 'customer-2' });

    await expect(service.cancel('customer-1', 'booking-1')).rejects.toThrow(ForbiddenException);
    await expect(service.cancel('customer-1', 'booking-1')).rejects.toThrow(SERVICE_BOOKING_ERRORS.forbidden);
    expect(tx.serviceAppointment.updateMany).not.toHaveBeenCalled();
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });

  it('rejects cancellation at or after the service start without decrementing capacity', async () => {
    const { service, tx } = makeService();
    arrangeBooking(tx, { scheduledAt: new Date(Date.now() - 1000) });

    await expect(service.cancel('customer-1', 'booking-1')).rejects.toThrow(SERVICE_BOOKING_ERRORS.cancelTooLate);
    expect(tx.serviceAppointment.updateMany).not.toHaveBeenCalled();
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });

  it.each(['IN_SERVICE', 'COMPLETED', 'CANCELLED'])('rejects cancellation from terminal/in-service status %s', async (status) => {
    const { service, tx } = makeService();
    arrangeBooking(tx, { status });

    await expect(service.cancel('customer-1', 'booking-1')).rejects.toThrow(SERVICE_BOOKING_ERRORS.notCancellable);
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });

  it('lets staff cancel a booking past its start time, with a mandatory audited reason', async () => {
    const { service, tx, audit, notifications } = makeService();
    arrangeBooking(tx, { status: 'CONFIRMED', scheduledAt: new Date(Date.now() - 3 * 60 * 60 * 1000), dealerId: 'dealer-1', vehiclePlate: '30A-123.45' });
    tx.serviceAppointment.updateMany.mockResolvedValue({ count: 1 });
    tx.$executeRaw.mockResolvedValue(1);
    tx.serviceAppointment.findUniqueOrThrow.mockResolvedValue({ id: 'booking-1', status: 'CANCELLED' });

    await service.cancelByStaff({ sub: 'admin-1', role: 'ADMIN' } as never, 'booking-1', '  Đại lý đóng cửa bảo dưỡng  ' , 'dealer-1');

    // No scheduledAt cut-off (unlike the customer path), the status claim still applies.
    expect(tx.serviceAppointment.updateMany).toHaveBeenCalledWith({
      where: { id: 'booking-1', dealerId: 'dealer-1', status: { in: ['BOOKED', 'CONFIRMED'] } },
      data: { status: 'CANCELLED' },
    });
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(audit.record).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        actorId: 'admin-1',
        action: 'SERVICE_BOOKING_CANCELLED_BY_STAFF',
        meta: expect.objectContaining({ previousStatus: 'CONFIRMED', reason: 'Đại lý đóng cửa bảo dưỡng', dealerId: 'dealer-1' }),
      }),
    );
    expect(notifications.notify).toHaveBeenCalledWith(
      'customer-1',
      'SERVICE_CANCELLED',
      expect.any(String),
      expect.stringContaining('Đại lý đóng cửa bảo dưỡng'),
      '/me?tab=service',
      tx,
    );
  });

  it('refuses a staff cancellation without a reason and never touches the booking', async () => {
    const { service, tx } = makeService();
    arrangeBooking(tx, { dealerId: 'dealer-1' });
    for (const reason of ['', '   ', 'ab']) {
      await expect(
        service.cancelByStaff({ sub: 'admin-1', role: 'ADMIN' } as never, 'booking-1', reason, 'dealer-1'),
      ).rejects.toThrow(SERVICE_BOOKING_ERRORS.reasonRequired);
    }
    expect(tx.serviceAppointment.updateMany).not.toHaveBeenCalled();
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });

  it('refuses staff cancellation for a terminal/in-service booking of another dealer', async () => {
    const { service, tx } = makeService();
    arrangeBooking(tx, { status: 'COMPLETED', dealerId: 'dealer-2' });
    await expect(
      service.cancelByStaff({ sub: 'admin-1', role: 'ADMIN' } as never, 'booking-1', 'Đóng cửa', 'dealer-1'),
    ).rejects.toThrow(SERVICE_BOOKING_ERRORS.outOfScope);
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });

  it('does not decrement capacity when a concurrent transition wins the atomic claim', async () => {
    const { service, tx } = makeService();
    arrangeBooking(tx);
    tx.serviceAppointment.updateMany.mockResolvedValue({ count: 0 });

    await expect(service.cancel('customer-1', 'booking-1')).rejects.toThrow(SERVICE_BOOKING_ERRORS.notCancellable);
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });

  it('returns a machine-prefixed Vietnamese 404 for a missing booking', async () => {
    const { service, tx } = makeService();
    tx.serviceAppointment.findUnique.mockResolvedValue(null);

    await expect(service.cancel('customer-1', 'missing')).rejects.toThrow(NotFoundException);
    await expect(service.cancel('customer-1', 'missing')).rejects.toThrow(SERVICE_BOOKING_ERRORS.notFound);
  });
});

describe('ServiceBookingService dealer status machine', () => {
  function arrangeTransition(
    prisma: PrismaService,
    tx: ReturnType<typeof makeService>['tx'],
    options: { userRecord?: unknown; booking?: unknown; claimCount?: number } = {},
  ) {
    (prisma.user.findUnique as jest.Mock).mockResolvedValue(options.userRecord === undefined ? { dealerId: 'dealer-own' } : options.userRecord);
    const defaultBooking = { id: 'booking-1', dealerId: 'dealer-own', status: 'BOOKED', userId: 'customer-1', vehiclePlate: '30A-123.45' };
    tx.serviceAppointment.findUnique.mockResolvedValue(
      options.booking === undefined ? defaultBooking : options.booking && { ...defaultBooking, ...(options.booking as Record<string, unknown>) },
    );
    tx.serviceAppointment.updateMany.mockResolvedValue({ count: options.claimCount ?? 1 });
    tx.serviceAppointment.findUniqueOrThrow.mockImplementation(async () => ({ id: 'booking-1' }));
  }

  it.each([
    ['confirm', 'BOOKED', 'CONFIRMED', 'SERVICE_BOOKING_CONFIRMED'],
    ['start', 'CONFIRMED', 'IN_SERVICE', 'SERVICE_BOOKING_STARTED'],
    ['complete', 'IN_SERVICE', 'COMPLETED', 'SERVICE_BOOKING_COMPLETED'],
  ] as const)('claims the legal %s transition exactly once and audits it', async (method, from, to, action) => {
    const { service, prisma, tx, audit, notifications } = makeService();
    arrangeTransition(prisma, tx, { booking: { id: 'booking-1', dealerId: 'dealer-own', status: from } });
    tx.serviceAppointment.findUniqueOrThrow.mockResolvedValue({ id: 'booking-1', status: to });

    const updated = await service[method](SELLER, 'booking-1', 'dealer-other');

    expect(prisma.user.findUnique).toHaveBeenCalledWith({ where: { id: SELLER.sub }, select: { dealerId: true } });
    expect(tx.serviceAppointment.updateMany).toHaveBeenCalledWith({ where: { id: 'booking-1', dealerId: 'dealer-own', status: from }, data: { status: to } });
    expect(audit.record).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ actorId: SELLER.sub, action, resource: 'ServiceAppointment', resourceId: 'booking-1', meta: { dealerId: 'dealer-own', from, to } }),
    );
    expect(updated).toEqual(expect.objectContaining({ id: 'booking-1', status: to }));
    if (to === 'CONFIRMED') {
      expect(notifications.notify).toHaveBeenCalledWith('customer-1', 'SERVICE_CONFIRMED', 'Lịch bảo dưỡng đã xác nhận', 'Lịch bảo dưỡng xe 30A-123.45 đã được xác nhận.', '/me?tab=service', tx);
    } else if (to === 'COMPLETED') {
      expect(notifications.notify).toHaveBeenCalledWith('customer-1', 'SERVICE_COMPLETED', 'Bảo dưỡng hoàn tất', 'Lịch bảo dưỡng xe 30A-123.45 đã hoàn tất.', '/me?tab=service', tx);
    } else {
      expect(notifications.notify).not.toHaveBeenCalled();
    }
  });

  it.each(['confirm', 'start', 'complete'] as const)('rejects an illegal %s transition without auditing or mutating further', async (method) => {
    const { service, prisma, tx, audit } = makeService();
    arrangeTransition(prisma, tx, { booking: { id: 'booking-1', dealerId: 'dealer-own', status: 'COMPLETED' }, claimCount: 0 });

    await expect(service[method](SELLER, 'booking-1')).rejects.toThrow(SERVICE_BOOKING_ERRORS.transitionIllegal);
    expect(audit.record).not.toHaveBeenCalled();
    expect(tx.serviceAppointment.findUniqueOrThrow).not.toHaveBeenCalled();
  });

  it('requires ADMIN to name a dealer scope before any mutation transaction starts', async () => {
    const { service, prisma, tx } = makeService();

    await expect(service.confirm(ADMIN, 'booking-1')).rejects.toThrow(BadRequestException);
    await expect(service.confirm(ADMIN, 'booking-1')).rejects.toThrow('dealerId required');
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.serviceAppointment.findUnique).not.toHaveBeenCalled();
  });

  it('rejects a row outside the ADMIN dealer scope before claiming a transition', async () => {
    const { service, prisma, tx } = makeService();
    arrangeTransition(prisma, tx, { booking: { id: 'booking-1', dealerId: 'dealer-own', status: 'BOOKED' } });

    await expect(service.confirm(ADMIN, 'booking-1', 'dealer-other')).rejects.toThrow(ForbiddenException);
    await expect(service.confirm(ADMIN, 'booking-1', 'dealer-other')).rejects.toThrow(SERVICE_BOOKING_ERRORS.outOfScope);
    expect(tx.serviceAppointment.updateMany).not.toHaveBeenCalled();
  });

  it('rejects a DEALER_MANAGER naming another dealer before opening the mutation transaction', async () => {
    const { service, prisma, tx } = makeService();
    (prisma.user.findUnique as jest.Mock).mockResolvedValue({ dealerId: 'dealer-own' });

    await expect(service.start(MANAGER, 'booking-1', 'dealer-other')).rejects.toThrow('Dealer scope mismatch');
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.serviceAppointment.findUnique).not.toHaveBeenCalled();
  });

  it('fails closed for an unbound SELLER before opening the mutation transaction', async () => {
    const { service, prisma, tx } = makeService();
    (prisma.user.findUnique as jest.Mock).mockResolvedValue({ dealerId: null });

    await expect(service.complete(SELLER, 'booking-1')).rejects.toThrow('Seller has no dealer bound');
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.serviceAppointment.updateMany).not.toHaveBeenCalled();
  });

  it('rejects a CUSTOMER before opening the mutation transaction', async () => {
    const { service, prisma, tx } = makeService();

    await expect(service.confirm(CUSTOMER, 'booking-1', 'dealer-own')).rejects.toThrow(ForbiddenException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.serviceAppointment.findUnique).not.toHaveBeenCalled();
  });

  it('returns the machine-prefixed Vietnamese 404 for an unknown appointment inside scope', async () => {
    const { service, prisma, tx } = makeService();
    arrangeTransition(prisma, tx, { booking: null });

    await expect(service.confirm(ADMIN, 'missing', 'dealer-own')).rejects.toThrow(NotFoundException);
    await expect(service.confirm(ADMIN, 'missing', 'dealer-own')).rejects.toThrow(SERVICE_BOOKING_ERRORS.notFound);
    expect(tx.serviceAppointment.updateMany).not.toHaveBeenCalled();
  });
});

describe('ServiceBookingModule wiring', () => {
  it('exports the module registered in the API application module', () => {
    expect(ServiceBookingModule).toBeDefined();
  });
});
