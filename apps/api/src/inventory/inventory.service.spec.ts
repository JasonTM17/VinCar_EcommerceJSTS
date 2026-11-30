import { PrismaService } from '../prisma/prisma.service';

import { InventoryService } from './inventory.service';

function makeService(expired: unknown[], tx: Record<string, any>) {
  const reservationFindMany = jest.fn().mockResolvedValue(expired);
  const vehicleUnitFindMany = jest.fn().mockResolvedValue([]);
  const prisma = {
    inventoryReservation: { findMany: reservationFindMany },
    vehicleUnit: { findMany: vehicleUnitFindMany },
    $transaction: jest.fn(async (cb: (tx: unknown) => unknown) => cb(tx)),
  } as unknown as PrismaService;
  return { service: new InventoryService(prisma), vehicleUnitFindMany };
}

describe('InventoryService.releaseExpired race guard', () => {
  const reservation = { id: 'res-1', orderId: 'ord-1', vehicleUnitId: 'unit-1', status: 'HELD', expiresAt: new Date(Date.now() - 1000) };

  it('releases the hold and unit only when the order was still PENDING_DEPOSIT', async () => {
    const tx = { order: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) }, $executeRaw: jest.fn().mockResolvedValue(1) };
    const { service } = makeService([reservation], tx);

    const result = await service.releaseExpired();

    expect(tx.order.updateMany).toHaveBeenCalledWith({ where: { id: 'ord-1', status: 'PENDING_DEPOSIT' }, data: { status: 'CANCELLED' } });
    expect(tx.$executeRaw).toHaveBeenCalledTimes(2); // reservation RELEASED + unit back IN_STOCK
    expect(result).toEqual({ expired: 1, released: 1 });
  });

  it('does not touch the reservation or unit when the order already moved on (e.g. paid concurrently)', async () => {
    const tx = { order: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) }, $executeRaw: jest.fn().mockResolvedValue(1) };
    const { service } = makeService([reservation], tx);

    const result = await service.releaseExpired();

    expect(tx.order.updateMany).toHaveBeenCalledWith({ where: { id: 'ord-1', status: 'PENDING_DEPOSIT' }, data: { status: 'CANCELLED' } });
    expect(tx.$executeRaw).not.toHaveBeenCalled();
    expect(result).toEqual({ expired: 1, released: 0 });
  });

  it('caps the admin unit list', async () => {
    const { service, vehicleUnitFindMany } = makeService([], {});
    await service.listUnits('dealer-1');
    expect(vehicleUnitFindMany).toHaveBeenCalledWith(expect.objectContaining({ where: { dealerId: 'dealer-1' }, take: 500 }));
  });
});
