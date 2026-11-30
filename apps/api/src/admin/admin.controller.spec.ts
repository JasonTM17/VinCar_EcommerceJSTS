import { ForbiddenException } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';

import { AdminController } from './admin.controller';

describe('AdminController', () => {
  const findMany = jest.fn();
  const prisma = { order: { findMany }, auditLog: { findMany: jest.fn() }, testDriveSlot: { create: jest.fn() } } as unknown as PrismaService;
  const audit = { record: jest.fn().mockResolvedValue(undefined) } as never;
  const notifications = { publish: jest.fn().mockResolvedValue(undefined) } as never;
  const controller = new AdminController(prisma, audit, notifications);

  beforeEach(() => {
    findMany.mockReset().mockResolvedValue([]);
  });

  it('denies non-admin roles on GET admin/orders', () => {
    expect(() => controller.orders({ sub: 'u1', role: 'CUSTOMER' })).toThrow(ForbiddenException);
    expect(findMany).not.toHaveBeenCalled();
  });

  it('never selects the password hash when listing orders for staff', () => {
    controller.orders({ sub: 'admin-1', role: 'ADMIN' });

    const args = findMany.mock.calls[0][0];
    expect(args.take).toBe(100);
    // The user relation must be reduced to non-sensitive fields.
    expect(args.include.user).toEqual({ select: { id: true, email: true, name: true, role: true } });
    expect(JSON.stringify(args.include.user)).not.toContain('passwordHash');
    expect(args.include.user).not.toBe(true);
  });

  it('denies non-admin roles on GET admin/audit-logs', () => {
    expect(() => controller.audit({ sub: 'u1', role: 'DEALER_MANAGER' })).not.toThrow();
    expect(() => controller.audit({ sub: 'u2', role: 'CUSTOMER' })).toThrow(ForbiddenException);
  });
});
