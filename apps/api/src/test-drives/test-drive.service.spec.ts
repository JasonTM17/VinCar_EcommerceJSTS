import { PrismaService } from '../prisma/prisma.service';

import { TestDriveService } from './test-drive.service';

describe('TestDriveService list caps', () => {
  const slotFindMany = jest.fn().mockResolvedValue([]);
  const bookingFindMany = jest.fn().mockResolvedValue([]);
  const prisma = {
    testDriveSlot: { findMany: slotFindMany },
    testDrive: { findMany: bookingFindMany },
  } as unknown as PrismaService;
  const notifications = { publish: jest.fn() } as never;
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
