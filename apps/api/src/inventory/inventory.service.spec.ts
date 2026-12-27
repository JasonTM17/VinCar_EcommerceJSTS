import { PrismaService } from '../prisma/prisma.service';

import { InventoryService } from './inventory.service';

function makeService(expired: unknown[], tx: Record<string, any>) {
  const reservationFindMany = jest.fn().mockResolvedValue(expired);
  const reservationCount = jest.fn().mockResolvedValue(0);
  const vehicleUnitFindMany = jest.fn().mockResolvedValue([]);
  const prisma = {
    inventoryReservation: { findMany: reservationFindMany, count: reservationCount },
    vehicleUnit: { findMany: vehicleUnitFindMany },
    $transaction: jest.fn(async (cb: (tx: unknown) => unknown) => {
      if (tx && !('$queryRaw' in tx)) tx.$queryRaw = jest.fn().mockResolvedValue([]);
      return cb(tx);
    }),
  } as unknown as PrismaService;
  const referrals = { cancelForOrder: jest.fn().mockResolvedValue({ cancelled: false }) };
  const notifications = { notify: jest.fn().mockResolvedValue({}), publishEmail: jest.fn().mockResolvedValue(undefined) };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  return { service: new InventoryService(prisma, audit as never, referrals as never, notifications as never), audit, referrals, notifications, vehicleUnitFindMany, reservationFindMany, reservationCount };
}

describe('InventoryService.releaseExpired race guard', () => {
  const reservation = { id: 'res-1', orderId: 'ord-1', vehicleUnitId: 'unit-1', status: 'HELD', expiresAt: new Date(Date.now() - 1000), order: { userId: 'u1' } };

  it('releases the hold and unit only when the order was still PENDING_DEPOSIT', async () => {
    const tx = {
      order: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      couponRedemption: { deleteMany: jest.fn().mockResolvedValue({ count: 1 }) },
      marketingEvent: { deleteMany: jest.fn().mockResolvedValue({ count: 1 }) },
      outboxEvent: { create: jest.fn().mockResolvedValue({}) },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
      $executeRaw: jest.fn().mockResolvedValue(1),
    };
    const { service, referrals, notifications } = makeService([reservation], tx);

    const result = await service.releaseExpired();

    expect(tx.order.updateMany).toHaveBeenCalledWith({ where: { id: 'ord-1', status: 'PENDING_DEPOSIT' }, data: { status: 'CANCELLED' } });
    expect(tx.$executeRaw).toHaveBeenCalledTimes(2); // reservation RELEASED + unit back IN_STOCK
    expect(referrals.cancelForOrder).toHaveBeenCalledWith(tx, 'ord-1', 'Deposit reservation expired', null);
    expect(tx.couponRedemption.deleteMany).toHaveBeenCalledWith({ where: { orderId: 'ord-1' } });
    expect(tx.marketingEvent.deleteMany).toHaveBeenCalledWith({ where: { orderId: 'ord-1', type: 'CONVERTED' } });
    expect(notifications.notify).toHaveBeenCalledWith('u1', 'ORDER_CANCELLED', 'Đơn hàng đã hủy', 'Đơn hàng ord-1 đã được hủy vì hết thời gian giữ xe.', '/me?tab=orders', tx);
    expect(notifications.publishEmail).toHaveBeenCalledWith(tx, 'ORDER_CANCELLED', { userId: 'u1', orderId: 'ord-1' });
    expect(tx.auditLog.create).toHaveBeenCalled();
    expect(result).toEqual({ expired: 1, released: 1, remaining: 0 });
  });

  it('expiry cancellation releases the consumed trade-in credit in the same claimed transaction', async () => {
    const creditReservation = {
      ...reservation,
      order: { userId: 'u1', tradeInRequestId: 'trade-1', tradeInCreditVnd: 150_000_000n },
    };
    const tx = {
      order: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      tradeInRequest: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      couponRedemption: { deleteMany: jest.fn().mockResolvedValue({ count: 1 }) },
      marketingEvent: { deleteMany: jest.fn().mockResolvedValue({ count: 1 }) },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
      $executeRaw: jest.fn().mockResolvedValue(1),
    };
    const { service, audit } = makeService([creditReservation], tx);

    const result = await service.releaseExpired();

    expect(result.released).toBe(1);
    expect(tx.tradeInRequest.updateMany).toHaveBeenCalledWith({
      where: { id: 'trade-1', appliedOrderId: 'ord-1' },
      data: { appliedOrderId: null, appliedAt: null },
    });
    expect(audit.record).toHaveBeenCalledWith(tx, expect.objectContaining({ action: 'TRADE_IN_CREDIT_RELEASED', resourceId: 'trade-1' }));
    expect(tx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        meta: expect.objectContaining({ tradeInCreditReleased: true, tradeInCreditVnd: '150000000' }),
      }),
    }));
  });

  it('threads an admin actorId through expiry audits and referral cancellation', async () => {
    const creditReservation = {
      ...reservation,
      order: { userId: 'u1', tradeInRequestId: 'trade-1', tradeInCreditVnd: 150_000_000n },
    };
    const tx = {
      order: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      tradeInRequest: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      couponRedemption: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
      marketingEvent: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
      $executeRaw: jest.fn().mockResolvedValue(1),
    };
    const { service, audit, referrals } = makeService([creditReservation], tx);

    await service.releaseExpired('admin-1');

    expect(referrals.cancelForOrder).toHaveBeenCalledWith(tx, 'ord-1', 'Deposit reservation expired', 'admin-1');
    expect(audit.record).toHaveBeenCalledWith(tx, expect.objectContaining({ actorId: 'admin-1', action: 'TRADE_IN_CREDIT_RELEASED' }));
    expect(tx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ actorId: 'admin-1', action: 'ORDER_CANCELLED' }) }));
  });

  it('does not touch the reservation or unit when the order already moved on (e.g. paid concurrently)', async () => {
    const tx = { order: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) }, $executeRaw: jest.fn().mockResolvedValue(1) };
    const { service, referrals } = makeService([reservation], tx);

    const result = await service.releaseExpired();

    expect(tx.order.updateMany).toHaveBeenCalledWith({ where: { id: 'ord-1', status: 'PENDING_DEPOSIT' }, data: { status: 'CANCELLED' } });
    expect(tx.$executeRaw).not.toHaveBeenCalled();
    expect(referrals.cancelForOrder).not.toHaveBeenCalled();
    expect(result).toEqual({ expired: 1, released: 0, remaining: 0 });
  });

  it('bounds each expiry sweep and reports the expired backlog still remaining', async () => {
    const { service, reservationFindMany, reservationCount } = makeService([], {});
    reservationCount.mockResolvedValue(7);

    const result = await service.releaseExpired();

    expect(reservationFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: { expiresAt: 'asc' },
        take: 500,
      }),
    );
    const where = (reservationFindMany.mock.calls[0][0] as { where: unknown }).where;
    expect(where).toEqual(expect.objectContaining({ status: 'HELD', order: { status: 'PENDING_DEPOSIT' } }));
    expect(reservationCount).toHaveBeenCalledWith({ where });
    expect(result).toEqual({ expired: 0, released: 0, remaining: 7 });
  });

  it('caps the admin unit list', async () => {
    const { service, vehicleUnitFindMany } = makeService([], {});
    await service.listUnits('dealer-1');
    expect(vehicleUnitFindMany).toHaveBeenCalledWith(expect.objectContaining({ where: { dealerId: 'dealer-1' }, take: 500 }));
  });
});


describe('InventoryService.allocate race guard', () => {
  function allocateTx(unitStatus: string, rawCount: number, reservation: Record<string, unknown> | null = null) {
    return {
      order: {
        findUnique: jest.fn().mockResolvedValue({ id: 'ord-1', userId: 'u1', dealerId: 'dealer-1', status: 'DEPOSIT_PAID', reservation }),
        update: jest.fn().mockResolvedValue({}),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 'ord-1', status: 'ALLOCATED' }),
      },
      vehicleUnit: { findUnique: jest.fn().mockResolvedValue({ id: 'unit-1', dealerId: 'dealer-1', status: unitStatus }) },
      inventoryReservation: { update: jest.fn().mockResolvedValue({}), create: jest.fn().mockResolvedValue({}) },
      $executeRaw: jest.fn().mockResolvedValue(rawCount),
    };
  }

  function makeAllocateService(tx: Record<string, any>) {
    const audit = { record: jest.fn().mockResolvedValue(undefined) };
    const prisma = { $transaction: jest.fn(async (cb: (client: unknown) => unknown) => cb(tx)) } as unknown as PrismaService;
    const referrals = { cancelForOrder: jest.fn().mockResolvedValue({ cancelled: false }) };
    const notifications = { notify: jest.fn().mockResolvedValue({}), publishEmail: jest.fn().mockResolvedValue(undefined) };
    return { service: new InventoryService(prisma, audit as never, referrals as never, notifications as never), audit, prisma, referrals, notifications };
  }

  it('rejects a unit reserved by another order', async () => {
    const tx = allocateTx('RESERVED', 1, { id: 'res-1', status: 'HELD', vehicleUnitId: 'unit-other' });
    const { service } = makeAllocateService(tx);
    await expect(service.allocate('ord-1', 'unit-1')).rejects.toThrow('reserved for another order');
    expect(tx.$executeRaw).not.toHaveBeenCalled();
    expect(tx.order.update).not.toHaveBeenCalled();
  });

  it('aborts when the conditional unit update claims zero rows', async () => {
    const tx = allocateTx('IN_STOCK', 0);
    const { service } = makeAllocateService(tx);
    await expect(service.allocate('ord-1', 'unit-1')).rejects.toThrow('Unit state changed');
    expect(tx.inventoryReservation.update).not.toHaveBeenCalled();
    expect(tx.order.update).not.toHaveBeenCalled();
  });

  it('rejects without touching the unit when the order claim loses a concurrent cancel race', async () => {
    // The read returned DEPOSIT_PAID but a concurrent cancel committed first:
    // the conditional claim matches zero rows. No unit UPDATE may execute —
    // before the fix the raw unit UPDATE ran and the final order.update
    // unconditionally overwrote CANCELLED back to ALLOCATED.
    const tx = allocateTx('IN_STOCK', 1);
    tx.order.updateMany = jest.fn().mockResolvedValue({ count: 0 });
    const { service } = makeAllocateService(tx);
    await expect(service.allocate('ord-1', 'unit-1')).rejects.toThrow();
    expect(tx.$executeRaw).not.toHaveBeenCalled();
    expect(tx.inventoryReservation.update).not.toHaveBeenCalled();
    expect(tx.order.update).not.toHaveBeenCalled();
  });

  it('claims the order conditionally before touching stock on the happy path', async () => {
    const tx = allocateTx('RESERVED', 1, { id: 'res-1', status: 'HELD', vehicleUnitId: 'unit-1' });
    tx.order.updateMany = jest.fn().mockResolvedValue({ count: 1 });
    tx.order.findUniqueOrThrow = jest.fn().mockResolvedValue({ id: 'ord-1', status: 'ALLOCATED' });
    const { service } = makeAllocateService(tx);
    await service.allocate('ord-1', 'unit-1');
    expect(tx.order.updateMany).toHaveBeenCalledWith({ where: { id: 'ord-1', status: 'DEPOSIT_PAID' }, data: { status: 'ALLOCATED' } });
    expect(tx.inventoryReservation.update).toHaveBeenCalledWith({ where: { id: 'res-1' }, data: { status: 'CONVERTED', vehicleUnitId: 'unit-1' } });
  });

  it('tightens the raw unit claim so a foreign RESERVED unit cannot be stolen', async () => {
    const tx = allocateTx('IN_STOCK', 1);
    tx.order.updateMany = jest.fn().mockResolvedValue({ count: 1 });
    tx.order.findUniqueOrThrow = jest.fn().mockResolvedValue({ id: 'ord-1', status: 'ALLOCATED' });
    const { service } = makeAllocateService(tx);
    await service.allocate('ord-1', 'unit-1');
    const fragments = tx.$executeRaw.mock.calls[0][0];
    const sqlText = fragments.join ? fragments.join('') : String(fragments);
    expect(sqlText).toContain('InventoryReservation');
    expect(sqlText).toContain('HELD');
  });

  it('writes ORDER_ALLOCATED inside the same transaction with the admin actor', async () => {
    const tx = allocateTx('IN_STOCK', 1);
    const { service, audit, prisma, notifications } = makeAllocateService(tx);
    await service.allocate('ord-1', 'unit-1', 'admin-1');
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(audit.record).toHaveBeenCalledTimes(1);
    expect(audit.record).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        actorId: 'admin-1',
        action: 'ORDER_ALLOCATED',
        resource: 'Order',
        resourceId: 'ord-1',
        meta: { orderId: 'ord-1', vehicleUnitId: 'unit-1' },
      }),
    );
    expect(notifications.notify).toHaveBeenCalledWith('u1', 'ORDER_ALLOCATED', 'Xe đã được phân bổ', 'Đơn hàng ord-1 đã được phân bổ xe tại đại lý.', '/me?tab=orders', tx);
  });

  it('writes no audit row when the order claim loses the cancel race', async () => {
    const tx = allocateTx('IN_STOCK', 1);
    tx.order.updateMany = jest.fn().mockResolvedValue({ count: 0 });
    const { service, audit } = makeAllocateService(tx);
    await expect(service.allocate('ord-1', 'unit-1', 'admin-1')).rejects.toThrow();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('writes no audit row when the unit claim matches zero rows', async () => {
    const tx = allocateTx('IN_STOCK', 0);
    const { service, audit } = makeAllocateService(tx);
    await expect(service.allocate('ord-1', 'unit-1', 'admin-1')).rejects.toThrow('Unit state changed');
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('releases the previously held unit back to IN_STOCK when allocating a different unit', async () => {
    const tx = allocateTx('IN_STOCK', 1, { id: 'res-1', status: 'HELD', vehicleUnitId: 'unit-old' });
    const { service } = makeAllocateService(tx);

    await service.allocate('ord-1', 'unit-1', 'admin-1');

    expect(tx.$executeRaw).toHaveBeenCalledTimes(2);
    const releaseSql = tx.$executeRaw.mock.calls[1][0].join('');
    expect(releaseSql).toContain("SET \"status\" = 'IN_STOCK'");
    expect(tx.$executeRaw.mock.calls[1]).toContain('unit-old');
    expect(tx.inventoryReservation.update).toHaveBeenCalledWith({
      where: { id: 'res-1' },
      data: { status: 'CONVERTED', vehicleUnitId: 'unit-1' },
    });
  });

  it('rejects allocating a physical unit whose model does not match the ordered trim', async () => {
    const tx = {
      order: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'ord-1',
          userId: 'u1',
          dealerId: 'dealer-1',
          status: 'DEPOSIT_PAID',
          reservation: null,
          quote: { config: { trimId: 'trim-1' } },
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: jest.fn(),
      },
      vehicleUnit: { findUnique: jest.fn().mockResolvedValue({ id: 'unit-1', dealerId: 'dealer-1', modelId: 'model-wrong', status: 'IN_STOCK' }) },
      vehicleTrim: { findUnique: jest.fn().mockResolvedValue({ modelId: 'model-expected' }) },
      inventoryReservation: { update: jest.fn(), create: jest.fn() },
      $executeRaw: jest.fn(),
    };
    const { service, audit } = makeAllocateService(tx);

    await expect(service.allocate('ord-1', 'unit-1', 'admin-1')).rejects.toThrow('Unit model does not match');
    expect(tx.$executeRaw).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });
});
