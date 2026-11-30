import { PrismaService } from '../prisma/prisma.service';

import { DealersController } from './dealers.controller';

describe('DealersController', () => {
  const findMany = jest.fn().mockResolvedValue([]);
  const prisma = { dealer: { findMany } } as unknown as PrismaService;
  const controller = new DealersController(prisma);

  beforeEach(() => findMany.mockClear());

  it('only returns ACTIVE dealers and caps the list', async () => {
    await controller.list('Ha Noi');
    expect(findMany).toHaveBeenCalledWith({ where: { status: 'ACTIVE', province: 'Ha Noi' }, orderBy: { name: 'asc' }, take: 200 });
  });
});
