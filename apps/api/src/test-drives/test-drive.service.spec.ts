import { PrismaService } from '../prisma/prisma.service';

import { TestDriveService } from './test-drive.service';

describe('TestDriveService list caps', () => {
  const slotFindMany = jest.fn().mockResolvedValue([]);
  const bookingFindMany = jest.fn().mockResolvedValue([]);
  const prisma = {
    testDriveSlot: { findMany: slotFindMany },
    testDrive: { findMany: bookingFindMany },
  } as unknown as PrismaService;
  const notifications = { publish: jest.fn(), notify: jest.fn() } as never;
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

  it('scopes bookings to the owner and caps them', async () => {
    await service.listForUser('u1');
    expect(bookingFindMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: 'u1' }, take: 100 }));
  });
});

describe('TestDriveService transactional flows', () => {
  const tx = {
    testDriveSlot: { findUnique: jest.fn() },
    testDrive: {
      findUnique: jest.fn(),
      create: jest.fn(),
      updateMany: jest.fn(),
      findUniqueOrThrow: jest.fn(),
    },
    $executeRaw: jest.fn(),
  };
  const prisma = {
    $transaction: jest.fn((cb: (txArg: typeof tx) => unknown) => cb(tx)),
  } as unknown as PrismaService;
  const notifications = { publish: jest.fn(), notify: jest.fn() } as never;
  const audit = { record: jest.fn() } as never;
  const service = new TestDriveService(prisma, notifications, audit);

  const startOfTodayUtc = () => {
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('books a slot stamped at UTC midnight today', async () => {
    tx.testDriveSlot.findUnique.mockResolvedValue({ id: 'slot-1', dealerId: 'dealer-1', date: startOfTodayUtc() });
    tx.testDrive.findUnique.mockResolvedValue(null);
    tx.$executeRaw.mockResolvedValue(1);
    tx.testDrive.create.mockResolvedValue({ id: 'booking-1', status: 'CONFIRMED', modelSlug: 'nova-gt', dealer: { name: 'Lạc Việt Hà Nội' } });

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
    expect(cancelled).toEqual(expect.objectContaining({ id: 'b1', status: 'CANCELLED' }));
  });
});
