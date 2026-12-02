import { ForbiddenException } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';

import { AdminOutboxController } from './admin-outbox.controller';

import { NotificationsService } from './notifications.service';

describe('AdminOutboxController', () => {
  const dispatch = jest.fn();
  const findMany = jest.fn();
  const notifications = { dispatch } as unknown as NotificationsService;
  const prisma = { outboxEvent: { findMany } } as unknown as PrismaService;
  const controller = new AdminOutboxController(notifications, prisma);

  beforeEach(() => {
    dispatch.mockReset();
    findMany.mockReset();
  });

  it.each(['CUSTOMER', 'SELLER', 'DEALER_MANAGER'])('denies %s on list and dispatch', async (role) => {
    expect(() => controller.list({ role })).toThrow(ForbiddenException);
    expect(() => controller.dispatch({ role })).toThrow(ForbiddenException);
    expect(findMany).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('lists the newest 100 events for ADMIN', () => {
    findMany.mockReturnValue([]);
    controller.list({ role: 'ADMIN' });
    expect(findMany).toHaveBeenCalledWith({ orderBy: { createdAt: 'desc' }, take: 100 });
  });

  it('triggers a dispatch for ADMIN', () => {
    dispatch.mockReturnValue({ dispatched: 2 });
    expect(controller.dispatch({ role: 'ADMIN' })).toEqual({ dispatched: 2 });
  });
});
