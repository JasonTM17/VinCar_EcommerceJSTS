import { PrismaService } from '../prisma/prisma.service';

import { TestDriveService } from './test-drive.service';

describe('TestDriveService list caps', () => {
  const slotFindMany = jest.fn().mockResolvedValue([]);
  const bookingFindMany = jest.fn().mockResolvedValue([]);
  const prisma = {
    testDriveSlot: { findMany: slotFindMany },
    testDrive: { findMany: bookingFindMany },
  } as unknown as PrismaService;
  const notifications = { publish: jest.fn(), publishEmail: jest.fn(), notify: jest.fn() } as never;
  const audit = { record: jest.fn() } as never;
  const service = new TestDriveService(prisma, notifications, audit);

  beforeEach(() => {
    slotFindMany.mockClear();
    bookingFindMany.mockClear();
  });

  it('caps the public slot list', async () => {
    await service.listSlots('dealer-1', '2030-01-01');
    expect(slotFindMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ dealerId: 'dealer-1' }), take: 500 }));
  });

  it('only lists bookable days when no date is given, so a past slot can never be preselected', async () => {
    await service.listSlots('dealer-1');
    const call = slotFindMany.mock.calls[0][0] as { where: { date?: { gte?: Date; lt?: Date } } };
    expect(call.where.date?.gte).toBeInstanceOf(Date);
    expect(call.where.date?.lt).toBeUndefined();
    expect((call.where.date?.gte as Date).getTime()).toBeLessThanOrEqual(Date.now());
  });

  it('rejects malformed or impossible dates instead of normalizing them', async () => {
    for (const bad of ['2026-02-30', '2030-13-01', '01/01/2030', '2030-1-1', '']) {
      await expect(service.listSlots('dealer-1', bad)).rejects.toThrow('Invalid date');
    }
    expect(slotFindMany).not.toHaveBeenCalled();
  });

  it('keeps the exact half-open day window when a date is given', async () => {
    await service.listSlots('dealer-1', '2030-01-01');
    const call = slotFindMany.mock.calls[0][0] as { where: { date?: { gte?: Date; lt?: Date } } };
    expect(call.where.date?.gte?.toISOString()).toBe('2030-01-01T00:00:00.000Z');
    expect(call.where.date?.lt?.toISOString()).toBe('2030-01-02T00:00:00.000Z');
  });

  it('scopes bookings to the owner and caps them', async () => {
    await service.listForUser('u1');
    expect(bookingFindMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: 'u1' }, take: 100 }));
  });

  it('passes the delivery-mode and home-address fields through to the customer unchanged', async () => {
    const row = {
      id: 'td-1',
      userId: 'u1',
      deliveryMode: 'AT_HOME',
      homeAddress: 'Số 12 ngõ 34 đường Láng',
      homeWard: 'Phường Láng Thượng',
      homeDistrict: 'Quận Đống Đa',
      homeCity: 'Hà Nội',
      dealer: { name: 'Lạc Việt Hà Nội' },
      slot: { date: new Date('2030-01-01T00:00:00.000Z'), startTime: '09:00' },
    };
    bookingFindMany.mockResolvedValue([row]);

    const mine = await service.listForUser('u1');

    expect(mine[0]).toEqual(expect.objectContaining({
      deliveryMode: 'AT_HOME',
      homeAddress: 'Số 12 ngõ 34 đường Láng',
      homeWard: 'Phường Láng Thượng',
      homeDistrict: 'Quận Đống Đa',
      homeCity: 'Hà Nội',
    }));
    const call = bookingFindMany.mock.calls[0]?.[0] as { select?: unknown };
    expect(call.select).toBeUndefined();
  });
});

describe('TestDriveService transactional flows', () => {
  const tx = {
    dealer: { findUnique: jest.fn() },
    vehicleModel: { findUnique: jest.fn() },
    testDriveSlot: { findUnique: jest.fn() },
    testDrive: {
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      findUniqueOrThrow: jest.fn(),
    },
    notification: { deleteMany: jest.fn() },
    outboxEvent: { deleteMany: jest.fn() },
    $executeRaw: jest.fn(),
  };
  const prisma = {
    $transaction: jest.fn((cb: (txArg: typeof tx) => unknown) => cb(tx)),
  } as unknown as PrismaService;
  const notifications = { publish: jest.fn(), publishEmail: jest.fn(), notify: jest.fn() } as never;
  const audit = { record: jest.fn() } as never;
  const service = new TestDriveService(prisma, notifications, audit);

  const startOfTodayUtc = () => {
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  };

  beforeEach(() => {
    jest.clearAllMocks();
    tx.dealer.findUnique.mockResolvedValue({ id: 'dealer-1', status: 'ACTIVE' });
    tx.vehicleModel.findUnique.mockResolvedValue({ status: 'PUBLISHED' });
  });

  it('rejects hidden or unknown vehicle models before claiming a seat', async () => {
    tx.vehicleModel.findUnique.mockResolvedValue({ status: 'HIDDEN' });
    await expect(
      service.book('u1', { dealerId: 'dealer-1', slotId: 'slot-1', modelSlug: 'hidden-model' }),
    ).rejects.toThrow('Vehicle model unavailable');
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });

  it('books a slot stamped at UTC midnight today', async () => {
    tx.testDriveSlot.findUnique.mockResolvedValue({ id: 'slot-1', dealerId: 'dealer-1', date: startOfTodayUtc() });
    tx.testDrive.findUnique.mockResolvedValue(null);
    tx.$executeRaw.mockResolvedValue(1);
    tx.testDrive.create.mockResolvedValue({
      id: 'booking-1',
      status: 'CONFIRMED',
      modelSlug: 'nova-gt',
      dealer: { name: 'Lạc Việt Hà Nội', address: '1 Đường Láng', city: 'Hà Nội' },
      slot: { date: new Date('2030-01-01T00:00:00.000Z'), startTime: '09:00' },
    });

    const booking = await service.book('u1', { dealerId: 'dealer-1', slotId: 'slot-1', modelSlug: 'nova-gt' });

    expect(booking).toEqual(expect.objectContaining({ id: 'booking-1' }));
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(tx.testDrive.create).toHaveBeenCalledTimes(1);
    expect((notifications as unknown as { notify: jest.Mock }).notify).toHaveBeenCalledWith(
      'u1',
      'TEST_DRIVE_CONFIRMED',
      'Lịch lái thử đã xác nhận',
      'Lịch lái thử nova-gt tại Lạc Việt Hà Nội đã được xác nhận.',
      '/me?tab=testdrives',
      tx,
    );
    expect((notifications as unknown as { publishEmail: jest.Mock }).publishEmail).toHaveBeenCalledWith(
      tx,
      'TEST_DRIVE_BOOKED',
      expect.objectContaining({
        userId: 'u1',
        bookingId: 'booking-1',
        modelSlug: 'nova-gt',
        dealerName: 'Lạc Việt Hà Nội',
        deliveryMode: 'AT_DEALER',
      }),
    );
  });

  it('still rejects a slot dated yesterday', async () => {
    const yesterdayUtc = new Date(startOfTodayUtc().getTime() - 24 * 60 * 60 * 1000);
    tx.testDriveSlot.findUnique.mockResolvedValue({ id: 'slot-1', dealerId: 'dealer-1', date: yesterdayUtc });

    await expect(service.book('u1', { dealerId: 'dealer-1', slotId: 'slot-1', modelSlug: 'nova-gt' })).rejects.toThrow('Cannot book a past slot');
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });

  it('throws without decrementing when the cancel claim affects no row', async () => {
    tx.testDrive.findUnique.mockResolvedValue({ id: 'b1', userId: 'u1', slotId: 'slot-1', status: 'CANCELLED' });
    tx.testDrive.updateMany.mockResolvedValue({ count: 0 });

    await expect(service.cancel('u1', 'b1')).rejects.toThrow('Only confirmed bookings can be cancelled');
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });

  it('performs exactly one guarded decrement when the cancel claim succeeds', async () => {
    tx.testDrive.findUnique.mockResolvedValue({ id: 'b1', userId: 'u1', slotId: 'slot-1', status: 'CONFIRMED' });
    tx.testDrive.updateMany.mockResolvedValue({ count: 1 });
    tx.$executeRaw.mockResolvedValue(1);
    tx.testDrive.findUniqueOrThrow.mockResolvedValue({ id: 'b1', status: 'CANCELLED' });

    const cancelled = await service.cancel('u1', 'b1');

    expect(tx.testDrive.updateMany).toHaveBeenCalledWith({ where: { id: 'b1', status: 'CONFIRMED' }, data: { status: 'CANCELLED' } });
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect((audit as unknown as { record: jest.Mock }).record).toHaveBeenCalledWith(tx, {
      actorId: 'u1',
      action: 'TEST_DRIVE_CANCELLED',
      resource: 'TestDrive',
      resourceId: 'b1',
      meta: { slotId: 'slot-1', dealerId: undefined },
    });
    expect(cancelled).toEqual(expect.objectContaining({ id: 'b1', status: 'CANCELLED' }));
  });

  it('rejects booking at an inactive or missing dealer before touching slot capacity', async () => {
    tx.dealer.findUnique.mockResolvedValueOnce({ id: 'dealer-1', status: 'INACTIVE' });

    await expect(service.book('u1', { dealerId: 'dealer-1', slotId: 'slot-1', modelSlug: 'nova-gt' })).rejects.toThrow('Dealer unavailable');
    expect(tx.testDriveSlot.findUnique).not.toHaveBeenCalled();
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });

  it.each(['CONFIRMED', 'COMPLETED', 'NO_SHOW'])('rejects rebooking over non-cancelled status %s', async (status) => {
    tx.testDriveSlot.findUnique.mockResolvedValue({ id: 'slot-1', dealerId: 'dealer-1', date: startOfTodayUtc() });
    tx.testDrive.findUnique.mockResolvedValue({ id: 'b1', userId: 'u1', slotId: 'slot-1', status });

    await expect(service.book('u1', { dealerId: 'dealer-1', slotId: 'slot-1', modelSlug: 'nova-gt' })).rejects.toThrow(
      'You already have a booking for this slot',
    );
    expect(tx.$executeRaw).not.toHaveBeenCalled();
    expect(tx.testDrive.updateMany).not.toHaveBeenCalled();
  });

  it('aborts reactivation with conflict when a concurrent rebook wins the CANCELLED claim', async () => {
    tx.testDriveSlot.findUnique.mockResolvedValue({ id: 'slot-1', dealerId: 'dealer-1', date: startOfTodayUtc() });
    tx.testDrive.findUnique.mockResolvedValue({ id: 'b1', userId: 'u1', slotId: 'slot-1', status: 'CANCELLED' });
    tx.$executeRaw.mockResolvedValue(1);
    tx.testDrive.updateMany.mockResolvedValue({ count: 0 });

    await expect(service.book('u1', { dealerId: 'dealer-1', slotId: 'slot-1', modelSlug: 'nova-gt' })).rejects.toThrow(
      'You already have a booking for this slot',
    );
    expect(tx.testDrive.findUniqueOrThrow).not.toHaveBeenCalled();
  });
});

describe('TestDriveService home delivery validation matrix', () => {
  const tx = {
    dealer: { findUnique: jest.fn() },
    vehicleModel: { findUnique: jest.fn() },
    testDriveSlot: { findUnique: jest.fn() },
    testDrive: {
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      findUniqueOrThrow: jest.fn(),
    },
    notification: { deleteMany: jest.fn() },
    outboxEvent: { deleteMany: jest.fn() },
    $executeRaw: jest.fn(),
  };
  const transaction = jest.fn((cb: (txArg: typeof tx) => unknown) => cb(tx));
  const prisma = { $transaction: transaction } as unknown as PrismaService;
  const notifications = { publish: jest.fn(), publishEmail: jest.fn(), notify: jest.fn() } as never;
  const audit = { record: jest.fn() } as never;
  const service = new TestDriveService(prisma, notifications, audit);

  const startOfTodayUtc = () => {
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  };

  const baseInput = { dealerId: 'dealer-1', slotId: 'slot-1', modelSlug: 'nova-gt' };
  const homeInput = {
    ...baseInput,
    deliveryMode: 'AT_HOME',
    homeAddress: 'Số 12 ngõ 34 đường Láng',
    homeWard: 'Phường Láng Thượng',
    homeDistrict: 'Quận Đống Đa',
    homeCity: 'Hà Nội',
  };

  function arrangeBookableSlot() {
    tx.dealer.findUnique.mockResolvedValue({ id: 'dealer-1', status: 'ACTIVE' });
    tx.testDriveSlot.findUnique.mockResolvedValue({ id: 'slot-1', dealerId: 'dealer-1', date: startOfTodayUtc() });
    tx.testDrive.findUnique.mockResolvedValue(null);
    tx.$executeRaw.mockResolvedValue(1);
  }

  beforeEach(() => {
    jest.clearAllMocks();
    tx.dealer.findUnique.mockResolvedValue({ id: 'dealer-1', status: 'ACTIVE' });
    tx.vehicleModel.findUnique.mockResolvedValue({ status: 'PUBLISHED' });
  });

  it('rejects hidden or unknown vehicle models before claiming a seat', async () => {
    tx.vehicleModel.findUnique.mockResolvedValue({ status: 'HIDDEN' });
    await expect(
      service.book('u1', { dealerId: 'dealer-1', slotId: 'slot-1', modelSlug: 'hidden-model' }),
    ).rejects.toThrow('Vehicle model unavailable');
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });

  it('rejects AT_HOME without a street address with the machine-prefixed code and never opens a transaction', async () => {
    const input = { ...homeInput, homeAddress: undefined };
    await expect(service.book('u1', input)).rejects.toThrow('TEST_DRIVE_HOME_ADDRESS_REQUIRED');
    expect(transaction).not.toHaveBeenCalled();
  });

  it('rejects AT_HOME with a whitespace-only street address', async () => {
    await expect(service.book('u1', { ...homeInput, homeAddress: '   ' })).rejects.toThrow('TEST_DRIVE_HOME_ADDRESS_REQUIRED');
    expect(transaction).not.toHaveBeenCalled();
  });

  it.each([
    ['homeWard', 'TEST_DRIVE_HOME_WARD_REQUIRED'],
    ['homeDistrict', 'TEST_DRIVE_HOME_DISTRICT_REQUIRED'],
    ['homeCity', 'TEST_DRIVE_HOME_CITY_REQUIRED'],
  ])('rejects AT_HOME missing %s with %s', async (field, code) => {
    const input = { ...homeInput, [field]: '' };
    await expect(service.book('u1', input)).rejects.toThrow(code);
    expect(transaction).not.toHaveBeenCalled();
  });

  it('rejects an unknown delivery mode defensively even though the DTO guards the edge', async () => {
    await expect(service.book('u1', { ...baseInput, deliveryMode: 'BY_DRONE' })).rejects.toThrow('TEST_DRIVE_DELIVERY_MODE_INVALID');
    expect(transaction).not.toHaveBeenCalled();
  });

  it('persists a trimmed AT_HOME booking with all four address parts', async () => {
    arrangeBookableSlot();
    tx.testDrive.create.mockResolvedValue({
      id: 'booking-1',
      status: 'CONFIRMED',
      modelSlug: 'nova-gt',
      dealer: { name: 'Lạc Việt Hà Nội', address: '1 Đường Láng', city: 'Hà Nội' },
      slot: { date: new Date('2030-01-01T00:00:00.000Z'), startTime: '09:00' },
    });

    await service.book('u1', { ...homeInput, homeAddress: '  Số 12 ngõ 34 đường Láng  ' });

    expect(tx.testDrive.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          deliveryMode: 'AT_HOME',
          homeAddress: 'Số 12 ngõ 34 đường Láng',
          homeWard: 'Phường Láng Thượng',
          homeDistrict: 'Quận Đống Đa',
          homeCity: 'Hà Nội',
        }),
      }),
    );
    expect((notifications as unknown as { notify: jest.Mock }).notify).toHaveBeenCalledWith(
      'u1',
      'TEST_DRIVE_CONFIRMED',
      'Lịch lái thử đã xác nhận',
      'Lịch lái thử nova-gt tại nhà đã được ghi nhận. Nhân viên Lạc Việt Hà Nội sẽ liên hệ xác nhận thời gian và khu vực phục vụ.',
      '/me?tab=testdrives',
      tx,
    );
  });

  it('strips every address part to null when AT_DEALER is explicit but an address was sent anyway', async () => {
    arrangeBookableSlot();
    tx.testDrive.create.mockResolvedValue({
      id: 'booking-1',
      status: 'CONFIRMED',
      modelSlug: 'nova-gt',
      dealer: { name: 'Lạc Việt Hà Nội', address: '1 Đường Láng', city: 'Hà Nội' },
      slot: { date: new Date('2030-01-01T00:00:00.000Z'), startTime: '09:00' },
    });

    await service.book('u1', { ...homeInput, deliveryMode: 'AT_DEALER' });

    expect(tx.testDrive.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          deliveryMode: 'AT_DEALER',
          homeAddress: null,
          homeWard: null,
          homeDistrict: null,
          homeCity: null,
        }),
      }),
    );
    // The confirmation copy must not claim a home delivery that will not happen.
    expect((notifications as unknown as { notify: jest.Mock }).notify).toHaveBeenCalledWith(
      'u1',
      'TEST_DRIVE_CONFIRMED',
      'Lịch lái thử đã xác nhận',
      'Lịch lái thử nova-gt tại Lạc Việt Hà Nội đã được xác nhận.',
      '/me?tab=testdrives',
      tx,
    );
  });

  it('defaults a legacy payload without deliveryMode to AT_DEALER with null address parts', async () => {
    arrangeBookableSlot();
    tx.testDrive.create.mockResolvedValue({
      id: 'booking-1',
      status: 'CONFIRMED',
      modelSlug: 'nova-gt',
      dealer: { name: 'Lạc Việt Hà Nội', address: '1 Đường Láng', city: 'Hà Nội' },
      slot: { date: new Date('2030-01-01T00:00:00.000Z'), startTime: '09:00' },
    });

    await service.book('u1', baseInput);

    expect(tx.testDrive.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          deliveryMode: 'AT_DEALER',
          homeAddress: null,
          homeWard: null,
          homeDistrict: null,
          homeCity: null,
        }),
      }),
    );
  });

  it('rewrites the delivery fields when reactivating a cancelled booking', async () => {
    arrangeBookableSlot();
    tx.testDrive.findUnique.mockResolvedValue({ id: 'b-old', userId: 'u1', slotId: 'slot-1', status: 'CANCELLED' });
    tx.testDrive.updateMany.mockResolvedValue({ count: 1 });
    tx.testDrive.findUniqueOrThrow.mockResolvedValue({
      id: 'b-old',
      status: 'CONFIRMED',
      modelSlug: 'nova-gt',
      dealer: { name: 'Lạc Việt Hà Nội', address: '1 Đường Láng', city: 'Hà Nội' },
      slot: { date: new Date('2030-01-01T00:00:00.000Z'), startTime: '09:00' },
    });

    await service.book('u1', homeInput);

    expect(tx.testDrive.updateMany).toHaveBeenCalledWith({
      where: { id: 'b-old', status: 'CANCELLED' },
      data: expect.objectContaining({
        status: 'CONFIRMED',
        modelSlug: 'nova-gt',
        reminderSentAt: null,
        deliveryMode: 'AT_HOME',
        homeAddress: 'Số 12 ngõ 34 đường Láng',
        homeWard: 'Phường Láng Thượng',
        homeDistrict: 'Quận Đống Đa',
        homeCity: 'Hà Nội',
      }),
    });
  });

  it('clears a previously stored home address when the customer rebooks AT_DEALER', async () => {
    arrangeBookableSlot();
    tx.testDrive.findUnique.mockResolvedValue({ id: 'b-old', userId: 'u1', slotId: 'slot-1', status: 'CANCELLED' });
    tx.testDrive.updateMany.mockResolvedValue({ count: 1 });
    tx.testDrive.findUniqueOrThrow.mockResolvedValue({
      id: 'b-old',
      status: 'CONFIRMED',
      modelSlug: 'nova-gt',
      dealer: { name: 'Lạc Việt Hà Nội', address: '1 Đường Láng', city: 'Hà Nội' },
      slot: { date: new Date('2030-01-01T00:00:00.000Z'), startTime: '09:00' },
    });

    await service.book('u1', baseInput);

    expect(tx.testDrive.updateMany).toHaveBeenCalledWith({
      where: { id: 'b-old', status: 'CANCELLED' },
      data: expect.objectContaining({
        status: 'CONFIRMED',
        modelSlug: 'nova-gt',
        reminderSentAt: null,
        deliveryMode: 'AT_DEALER',
        homeAddress: null,
        homeWard: null,
        homeDistrict: null,
        homeCity: null,
      }),
    });
  });

  it('resets reminderSentAt and removes old deterministic reminder rows when reactivating', async () => {
    arrangeBookableSlot();
    tx.testDrive.findUnique.mockResolvedValue({ id: 'b-old', userId: 'u1', slotId: 'slot-1', status: 'CANCELLED' });
    tx.testDrive.updateMany.mockResolvedValue({ count: 1 });
    tx.testDrive.findUniqueOrThrow.mockResolvedValue({
      id: 'b-old',
      status: 'CONFIRMED',
      modelSlug: 'nova-gt',
      dealer: { name: 'Lạc Việt Hà Nội', address: '1 Đường Láng', city: 'Hà Nội' },
      slot: { date: new Date('2030-01-01T00:00:00.000Z'), startTime: '09:00' },
    });

    await service.book('u1', baseInput);

    expect(tx.testDrive.updateMany).toHaveBeenCalledWith({
      where: { id: 'b-old', status: 'CANCELLED' },
      data: expect.objectContaining({ reminderSentAt: null }),
    });
    expect(tx.notification.deleteMany).toHaveBeenCalledWith({
      where: { id: 'test_drive_reminder:b-old' },
    });
    expect(tx.outboxEvent.deleteMany).toHaveBeenCalledWith({
      where: { id: 'test_drive_reminder:b-old:email' },
    });
  });
});
