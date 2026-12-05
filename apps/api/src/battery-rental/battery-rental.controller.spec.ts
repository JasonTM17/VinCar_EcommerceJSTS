import { ForbiddenException } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';

import { BatteryRentalController } from './battery-rental.controller';

describe('BatteryRentalController', () => {
  const findMany = jest.fn().mockResolvedValue([]);
  const prisma = {
    batteryRentalPlan: { findMany },
  } as unknown as PrismaService;
  const controller = new BatteryRentalController(prisma);

  beforeEach(() => {
    findMany.mockClear();
  });

  it('serves only ACTIVE plans to the public storefront picker, cheapest fee first', () => {
    controller.listActive();
    expect(findMany).toHaveBeenCalledWith({
      where: { status: 'ACTIVE' },
      orderBy: { monthlyFeeVnd: 'asc' },
      take: 100,
    });
  });

  it('denies non-ADMIN roles on the admin plan list before touching the database', () => {
    expect(() => controller.listAll({ role: 'CUSTOMER' })).toThrow(ForbiddenException);
    expect(() => controller.listAll({ role: 'SELLER' })).toThrow(ForbiddenException);
    expect(() => controller.listAll({ role: 'DEALER_MANAGER' })).toThrow(ForbiddenException);
    expect(findMany).not.toHaveBeenCalled();
  });

  it('lists every plan regardless of status for ADMIN', () => {
    controller.listAll({ role: 'ADMIN' });
    // No status filter: the admin console is the management view and must see
    // DISABLED plans too; newest first, matching the promotions admin list.
    expect(findMany).toHaveBeenCalledWith({ orderBy: { createdAt: 'desc' }, take: 100 });
    expect(findMany).toHaveBeenCalledTimes(1);
    const arg = findMany.mock.calls[0][0];
    expect(arg).not.toHaveProperty('where');
  });
});
