import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaService } from '../prisma/prisma.service';
import { NOTIFICATION_ERRORS } from './notifications.constants';
import { NotificationsModule } from './notifications.module';
import { NotificationsService } from './notifications.service';

function makeService() {
  const prisma = {
    notification: {
      create: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      updateMany: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      findFirst: jest.fn(),
    },
  };
  const emailSender = { send: jest.fn().mockResolvedValue({ provider: 'test' }) };
  return { service: new NotificationsService(prisma as unknown as PrismaService, emailSender), prisma, emailSender };
}

const row = {
  id: 'n1',
  type: 'ORDER_DEPOSIT_PAID',
  title: 'Đặt cọc thành công',
  body: 'Đơn hàng ord-1 đã được xác nhận đặt cọc 100.000 ₫.',
  href: '/me?tab=orders',
  readAt: null,
  createdAt: new Date('2026-12-05T10:00:00.000Z'),
};

describe('NotificationsService inbox reads', () => {
  it('creates a notification inside a caller transaction when one is supplied', async () => {
    const { service } = makeService();
    const tx = { notification: { create: jest.fn().mockResolvedValue(row) } };

    await service.notify('u1', 'ORDER_DEPOSIT_PAID', row.title, row.body, '/me?tab=orders', tx as never);

    expect(tx.notification.create).toHaveBeenCalledWith({
      data: { userId: 'u1', type: 'ORDER_DEPOSIT_PAID', title: row.title, body: row.body, href: '/me?tab=orders' },
    });
  });

  it('publishes email-only lifecycle events without letting a caller override the channel envelope', async () => {
    const { service } = makeService();
    const tx = { outboxEvent: { create: jest.fn().mockResolvedValue({}) } };

    await service.publishEmail(tx as never, 'PAYMENT_SUCCEEDED', { userId: 'u1', orderId: 'ord-1', amountVnd: '100000' });

    expect(tx.outboxEvent.create).toHaveBeenCalledWith({
      data: {
        type: 'PAYMENT_SUCCEEDED',
        payload: { userId: 'u1', orderId: 'ord-1', amountVnd: '100000', channels: ['email'] },
      },
    });
  });

  it('paginates newest first with a deterministic tie-breaker and returns the cross-page unread count', async () => {
    const { service, prisma } = makeService();
    prisma.notification.findMany.mockResolvedValue([row]);
    prisma.notification.count.mockResolvedValueOnce(23).mockResolvedValueOnce(7);

    const result = await service.listForUser('u1', 2, 10);

    expect(prisma.notification.findMany).toHaveBeenCalledWith({
      where: { userId: 'u1' },
      select: expect.objectContaining({ href: true, readAt: true }),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: 10,
      take: 10,
    });
    expect(prisma.notification.count).toHaveBeenNthCalledWith(1, { where: { userId: 'u1' } });
    expect(prisma.notification.count).toHaveBeenNthCalledWith(2, { where: { userId: 'u1', readAt: null, read: false } });
    expect(result).toEqual({
      data: [row],
      unreadCount: 7,
      meta: { page: 2, limit: 10, total: 23, pages: 3 },
    });
    expect(result.data[0]).not.toHaveProperty('userId');
    expect(result.data[0]).not.toHaveProperty('read');
  });

  it.each([
    [0, 20],
    [1, 0],
    [1, 51],
    [1.5, 20],
  ])('rejects invalid pagination page=%s limit=%s with the machine-prefixed Vietnamese error', async (page, limit) => {
    const { service, prisma } = makeService();
    await expect(service.listForUser('u1', page, limit)).rejects.toThrow(BadRequestException);
    await expect(service.listForUser('u1', page, limit)).rejects.toThrow(NOTIFICATION_ERRORS.paginationInvalid);
    expect(prisma.notification.findMany).not.toHaveBeenCalled();
  });
});

describe('NotificationsService read semantics and ownership', () => {
  it('marks exactly one owner-scoped unread row and mirrors the legacy boolean in the same write', async () => {
    const { service, prisma } = makeService();
    prisma.notification.updateMany.mockResolvedValue({ count: 1 });
    prisma.notification.findUniqueOrThrow.mockResolvedValue({ ...row, readAt: new Date('2026-12-05T11:00:00.000Z') });

    const result = await service.markRead('u1', 'n1');

    expect(prisma.notification.updateMany).toHaveBeenCalledWith({
      where: { id: 'n1', userId: 'u1', readAt: null, read: false },
      data: { readAt: expect.any(Date), read: true },
    });
    expect(result.readAt).toBeInstanceOf(Date);
  });

  it('returns the already-read row idempotently without rewriting readAt', async () => {
    const existing = { ...row, readAt: new Date('2026-12-05T09:00:00.000Z') };
    const { service, prisma } = makeService();
    prisma.notification.updateMany.mockResolvedValue({ count: 0 });
    prisma.notification.findFirst.mockResolvedValue(existing);

    await expect(service.markRead('u1', 'n1')).resolves.toEqual(existing);
    expect(prisma.notification.findFirst).toHaveBeenCalledWith({ where: { id: 'n1', userId: 'u1' }, select: expect.any(Object) });
    expect(prisma.notification.findUniqueOrThrow).not.toHaveBeenCalled();
  });

  it('uses the same machine-prefixed 404 for missing and foreign notifications', async () => {
    const { service, prisma } = makeService();
    prisma.notification.updateMany.mockResolvedValue({ count: 0 });
    prisma.notification.findFirst.mockResolvedValue(null);

    await expect(service.markRead('intruder', 'n1')).rejects.toThrow(NotFoundException);
    await expect(service.markRead('intruder', 'n1')).rejects.toThrow(NOTIFICATION_ERRORS.notFound);
    expect(prisma.notification.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'n1', userId: 'intruder', readAt: null, read: false } }),
    );
  });

  it('marks all unread rows for exactly one owner and is safe to replay', async () => {
    const { service, prisma } = makeService();
    prisma.notification.updateMany.mockResolvedValueOnce({ count: 3 }).mockResolvedValueOnce({ count: 0 });

    await expect(service.markAllRead('u1')).resolves.toEqual({ updatedCount: 3, unreadCount: 0 });
    await expect(service.markAllRead('u1')).resolves.toEqual({ updatedCount: 0, unreadCount: 0 });
    expect(prisma.notification.updateMany).toHaveBeenCalledWith({
      where: { userId: 'u1', readAt: null, read: false },
      data: { readAt: expect.any(Date), read: true },
    });
  });
});

describe('NotificationsModule wiring', () => {
  it('boots the module graph without touching the database lifecycle', async () => {
    const moduleRef = await Test.createTestingModule({ imports: [NotificationsModule] }).compile();
    expect(moduleRef).toBeDefined();
  });
});
