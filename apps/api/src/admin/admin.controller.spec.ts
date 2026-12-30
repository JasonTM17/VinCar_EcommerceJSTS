import { ForbiddenException } from '@nestjs/common';

import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';

import { AdminController } from './admin.controller';

function makeController() {
  const orderFindMany = jest.fn().mockResolvedValue([]);
  const orderCount = jest.fn().mockResolvedValue(0);
  const orderFindUnique = jest.fn();
  const slotCreate = jest.fn().mockResolvedValue({});
  const refundFindMany = jest.fn().mockResolvedValue([]);
  const refundCount = jest.fn().mockResolvedValue(0);
  const refundFindUnique = jest.fn();
  const refundUpdateMany = jest.fn();
  const paymentUpdateMany = jest.fn();
  const userFindUnique = jest.fn();
  const userFindMany = jest.fn().mockResolvedValue([]);
  const userCreate = jest.fn();
  const dealerFindUnique = jest.fn();
  const record = jest.fn().mockResolvedValue(undefined);
  const publish = jest.fn().mockResolvedValue(undefined);

  // One shared transaction client: mutations under test must run through it so
  // the audit row commits or rolls back with the mutation it describes. The
  // delegate mocks are the same jest functions as the top-level prisma ones,
  // so existing call assertions keep working unchanged.
  const tx = {
    order: { findUnique: orderFindUnique },
    refund: { findUnique: refundFindUnique, updateMany: refundUpdateMany },
    payment: { updateMany: paymentUpdateMany },
    testDriveSlot: { create: slotCreate },
    user: { findUnique: userFindUnique, create: userCreate },
    dealer: { findUnique: dealerFindUnique },
  };
  const transaction = jest.fn((cb: (client: unknown) => unknown) => cb(tx));
  const prisma = {
    order: { findMany: orderFindMany, count: orderCount },
    testDriveSlot: { create: slotCreate },
    refund: { findMany: refundFindMany, count: refundCount },
    user: { findUnique: userFindUnique, findMany: userFindMany, create: userCreate },
    dealer: { findUnique: dealerFindUnique },
    $transaction: transaction,
  } as unknown as PrismaService;

  const controller = new AdminController(
    prisma,
    { record } as unknown as AuditService,
    { publish } as unknown as NotificationsService,
  );
  return {
    controller,
    mocks: {
      orderFindMany,
      orderCount,
      orderFindUnique,
      slotCreate,
      refundFindMany,
      refundCount,
      refundFindUnique,
      refundUpdateMany,
      paymentUpdateMany,
      userFindUnique,
      userFindMany,
      userCreate,
      dealerFindUnique,
      record,
      publish,
      tx,
      transaction,
    },
  };
}

const ADMIN = { sub: 'admin-1', role: 'ADMIN' };
const MANAGER = { sub: 'mgr-1', role: 'DEALER_MANAGER' };

describe('AdminController roles', () => {
  it('denies CUSTOMER/SELLER on every staff surface', async () => {
    const { controller, mocks } = makeController();
    for (const role of ['CUSTOMER', 'SELLER']) {
      const user = { sub: 'u1', role };
      // orders/refunds/sellers are async, so the guard rejects the promise.
      await expect(controller.orders(user)).rejects.toBeInstanceOf(ForbiddenException);
      await expect(controller.listRefunds(user)).rejects.toBeInstanceOf(ForbiddenException);
      await expect(controller.listSellers(user)).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        controller.createSlot(user, { dealerId: 'd1', date: '2026-03-01', startTime: '09:00', capacity: 2 }),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        controller.createSeller(user, { email: 's@example.com', password: 'Password123!', name: 'Seller', dealerId: 'd1' }),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(controller.approveRefund(user, 'r1', {})).rejects.toBeInstanceOf(ForbiddenException);
      await expect(controller.rejectRefund(user, 'r1', {})).rejects.toBeInstanceOf(ForbiddenException);
    }
    expect(mocks.orderFindMany).not.toHaveBeenCalled();
    expect(mocks.refundFindMany).not.toHaveBeenCalled();
    expect(mocks.userFindMany).not.toHaveBeenCalled();
    expect(mocks.slotCreate).not.toHaveBeenCalled();
    expect(mocks.userCreate).not.toHaveBeenCalled();
    expect(mocks.refundUpdateMany).not.toHaveBeenCalled();
  });
});

describe('AdminController audit-logs route', () => {
  it('no longer declares GET /admin/audit-logs — AuditController is the single owner', () => {
    // Nest stores the @Get()/() path in the 'path' metadata key on each handler.
    // The duplicate admin controller route made the answer depend on module
    // registration order, so no method here may carry the audit-logs path.
    const proto = AdminController.prototype as unknown as Record<string, unknown>;
    const declaredPaths = Object.getOwnPropertyNames(proto)
      .filter((name) => name !== 'constructor' && typeof proto[name] === 'function')
      .map((name) => Reflect.getMetadata('path', proto[name] as object))
      .filter((path): path is string => typeof path === 'string');
    // Positive control: the scan must really see the surviving routes,
    // otherwise the negative assertion below could pass on an empty scan.
    expect(declaredPaths).toEqual(expect.arrayContaining(['orders', 'sellers', 'refunds']));
    expect(declaredPaths).not.toContain('audit-logs');
    expect((AdminController.prototype as { audit?: unknown }).audit).toBeUndefined();
  });
});

describe('AdminController dealer scoping', () => {
  it('ADMIN lists orders across the platform', async () => {
    const { controller, mocks } = makeController();
    await controller.orders(ADMIN);
    const args = mocks.orderFindMany.mock.calls[0][0];
    expect(args.where).toEqual({});
    expect(args.take).toBe(100);
    // The user relation must stay reduced to non-sensitive fields.
    expect(args.include.user).toEqual({ select: { id: true, email: true, name: true, role: true } });
    expect(JSON.stringify(args.include.user)).not.toContain('passwordHash');
    expect(mocks.userFindUnique).not.toHaveBeenCalled();
  });

  it('paginates orders with strict skip/take and keeps the legacy default', async () => {
    const { controller, mocks } = makeController();
    await controller.orders(ADMIN, '120', '200');
    expect(mocks.orderFindMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: 120,
        take: 200,
      }),
    );
    await controller.orders(ADMIN);
    expect(mocks.orderFindMany).toHaveBeenLastCalledWith(expect.objectContaining({ skip: 0, take: 100 }));
    await controller.orders(ADMIN, '0', '1');
    expect(mocks.orderFindMany).toHaveBeenLastCalledWith(expect.objectContaining({ skip: 0, take: 1 }));
  });

  it('allows skip beyond 20k so older orders stay reachable', async () => {
    const { controller, mocks } = makeController();
    await controller.orders(ADMIN, '25000', '100');
    expect(mocks.orderFindMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ skip: 25_000, take: 100, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] }),
    );
  });

  it('rejects malformed or out-of-range skip/take with 400 instead of silently rewriting them', async () => {
    const { controller, mocks } = makeController();
    for (const [skip, take] of [
      ['12abc', undefined],
      ['-5', undefined],
      ['1.5', undefined],
      ['', undefined],
      [' ', undefined],
      [undefined, '12abc'],
      [undefined, '-1'],
      [undefined, '1.5'],
      [undefined, ''],
      [undefined, '0'],
      [undefined, '201'],
      ['1000001', undefined],
    ] as Array<[string | undefined, string | undefined]>) {
      await expect(controller.orders(ADMIN, skip, take)).rejects.toMatchObject({ status: 400 });
    }
    expect(mocks.orderFindMany).not.toHaveBeenCalled();
  });

  it('keeps dealer scope when paging deep into the order book', async () => {
    const { controller, mocks } = makeController();
    mocks.userFindUnique.mockResolvedValue({ dealerId: 'dealer-hcm' });
    await controller.orders(MANAGER, '25000', '100');
    expect(mocks.orderFindMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { dealerId: 'dealer-hcm' },
        skip: 25_000,
        take: 100,
      }),
    );
  });

  it('summarises the order count for the same scope the list uses', async () => {
    const { controller, mocks } = makeController();
    mocks.orderCount.mockResolvedValue(5_221);
    const adminSummary = await controller.ordersSummary(ADMIN);
    expect(mocks.orderCount).toHaveBeenCalledWith({ where: {} });
    expect(adminSummary).toEqual({ total: 5_221, scoped: false });

    mocks.userFindUnique.mockResolvedValue({ dealerId: 'dealer-hcm' });
    const managerSummary = await controller.ordersSummary(MANAGER);
    expect(mocks.orderCount).toHaveBeenLastCalledWith({ where: { dealerId: 'dealer-hcm' } });
    expect(managerSummary).toEqual({ total: 5_221, scoped: true });
  });

  it('a DEALER_MANAGER only sees orders of their own dealer', async () => {
    const { controller, mocks } = makeController();
    mocks.userFindUnique.mockResolvedValue({ dealerId: 'dealer-hcm' });
    await controller.orders(MANAGER);
    expect(mocks.orderFindMany.mock.calls[0][0].where).toEqual({ dealerId: 'dealer-hcm' });
  });

  it('an unbound DEALER_MANAGER fails closed instead of seeing everything', async () => {
    const { controller, mocks } = makeController();
    mocks.userFindUnique.mockResolvedValue({ dealerId: null });
    await controller.orders(MANAGER);
    expect(mocks.orderFindMany.mock.calls[0][0].where).toEqual({ dealerId: '__unbound_dealer__' });
  });

  it('ignores a dealerId query from a DEALER_MANAGER when listing sellers', async () => {
    const { controller, mocks } = makeController();
    mocks.userFindUnique.mockResolvedValue({ dealerId: 'dealer-hcm' });
    await controller.listSellers(MANAGER, 'dealer-hanoi');
    expect(mocks.userFindMany.mock.calls[0][0].where).toEqual({ role: 'SELLER', dealerId: 'dealer-hcm' });
  });

  it('ADMIN still filters sellers by the requested dealer', async () => {
    const { controller, mocks } = makeController();
    await controller.listSellers(ADMIN, 'dealer-hanoi');
    expect(mocks.userFindMany.mock.calls[0][0].where).toEqual({ role: 'SELLER', dealerId: 'dealer-hanoi' });
  });

  it('scopes the refund queue through the order relation', async () => {
    const { controller, mocks } = makeController();
    mocks.userFindUnique.mockResolvedValue({ dealerId: 'dealer-hcm' });
    await controller.listRefunds(MANAGER, 'REQUESTED');
    expect(mocks.refundFindMany.mock.calls[0][0].where).toEqual({
      status: 'REQUESTED',
      order: { dealerId: 'dealer-hcm' },
    });
    mocks.refundFindMany.mockClear();
    await controller.listRefunds(ADMIN, 'REQUESTED');
    expect(mocks.refundFindMany.mock.calls[0][0].where).toEqual({ status: 'REQUESTED' });
  });

  it('returns the refund queue with paging metadata so the oldest requests stay reachable', async () => {
    const { controller, mocks } = makeController();
    mocks.refundCount.mockResolvedValue(260);

    const result = await controller.listRefunds(ADMIN, 'REQUESTED', '3', '25');

    expect(mocks.refundFindMany.mock.calls[0][0]).toMatchObject({
      skip: 50,
      take: 25,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    expect(result.meta).toEqual({
      page: 3,
      limit: 25,
      total: 260,
      pages: 11,
      hasNext: true,
      truncated: true,
    });
  });

  it('reads the newest page with the documented defaults when nothing is asked', async () => {
    const { controller, mocks } = makeController();
    mocks.refundCount.mockResolvedValue(0);

    const result = await controller.listRefunds(ADMIN);

    expect(mocks.refundFindMany.mock.calls[0][0]).toMatchObject({ skip: 0, take: 50 });
    expect(result.meta).toMatchObject({ page: 1, limit: 50, total: 0, pages: 0, hasNext: false, truncated: false });
  });

  it('reports the last page honestly instead of pretending more rows exist', async () => {
    const { controller, mocks } = makeController();
    mocks.refundCount.mockResolvedValue(50);

    const result = await controller.listRefunds(ADMIN, undefined, '2', '25');

    expect(result.meta).toMatchObject({ page: 2, total: 50, pages: 2, hasNext: false, truncated: false });
  });

  it('rejects an unknown refund status instead of returning an empty queue with 200', async () => {
    const { controller, mocks } = makeController();

    await expect(controller.listRefunds(ADMIN, 'requested')).rejects.toMatchObject({ status: 400 });

    expect(mocks.refundCount).not.toHaveBeenCalled();
    expect(mocks.refundFindMany).not.toHaveBeenCalled();
  });

  it('rejects an invalid page or limit instead of silently rewriting it', async () => {
    const { controller, mocks } = makeController();

    await expect(controller.listRefunds(ADMIN, undefined, '0', '25')).rejects.toMatchObject({ status: 400 });
    await expect(controller.listRefunds(ADMIN, undefined, 'abc', '25')).rejects.toMatchObject({ status: 400 });
    await expect(controller.listRefunds(ADMIN, undefined, '1', '500')).rejects.toMatchObject({ status: 400 });

    expect(mocks.refundFindMany).not.toHaveBeenCalled();
  });

  it('forces a manager-created slot onto their own dealer', async () => {
    const { controller, mocks } = makeController();
    mocks.userFindUnique.mockResolvedValue({ dealerId: 'dealer-hcm' });
    await controller.createSlot(MANAGER, { dealerId: 'dealer-hanoi', date: '2026-03-01', startTime: '09:00', capacity: 3 });
    expect(mocks.slotCreate.mock.calls[0][0].data.dealerId).toBe('dealer-hcm');
  });

  it('forces a manager-created seller onto their own dealer', async () => {
    const { controller, mocks } = makeController();
    mocks.userFindUnique.mockResolvedValueOnce({ dealerId: 'dealer-hcm' }).mockResolvedValueOnce(null);
    mocks.dealerFindUnique.mockResolvedValue({ id: 'dealer-hcm', status: 'ACTIVE' });
    mocks.userCreate.mockResolvedValue({ id: 'seller-1' });
    await controller.createSeller(MANAGER, {
      email: 'new.seller@example.com',
      password: 'Password123!',
      name: 'Seller Mới',
      dealerId: 'dealer-hanoi',
    });
    expect(mocks.userCreate.mock.calls[0][0].data.dealerId).toBe('dealer-hcm');
  });
});

describe('AdminController refund review scoping', () => {
  it('refuses to process a refund whose order belongs to another dealer', async () => {
    const { controller, mocks } = makeController();
    mocks.userFindUnique.mockResolvedValue({ dealerId: 'dealer-hcm' });
    mocks.refundFindUnique.mockResolvedValue({ id: 'r1', orderId: 'o1', amountVnd: 100n });
    mocks.orderFindUnique.mockResolvedValue({ dealerId: 'dealer-hanoi' });
    await expect(controller.approveRefund(MANAGER, 'r1', {})).rejects.toBeInstanceOf(ForbiddenException);
    expect(mocks.refundUpdateMany).not.toHaveBeenCalled();
  });

  it('processes a refund for the manager own dealer and audits it', async () => {
    const { controller, mocks } = makeController();
    mocks.userFindUnique.mockResolvedValue({ dealerId: 'dealer-hcm' });
    mocks.refundFindUnique.mockResolvedValue({ id: 'r1', orderId: 'o1', amountVnd: 100n });
    mocks.orderFindUnique.mockResolvedValue({ dealerId: 'dealer-hcm', userId: 'u1' });
    mocks.refundUpdateMany.mockResolvedValue({ count: 1 });
    mocks.paymentUpdateMany.mockResolvedValue({ count: 1 });
    await controller.approveRefund(MANAGER, 'r1', { note: 'ok' });
    expect(mocks.refundUpdateMany).toHaveBeenCalled();
    expect(mocks.record).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'REFUND_PROCESSED' }));
  });
});

describe('AdminController seller/slot audits', () => {
  it('createSlot writes SLOT_CREATED inside one transaction with the admin actor', async () => {
    const { controller, mocks } = makeController();
    mocks.slotCreate.mockResolvedValue({ id: 'slot-1' });
    await controller.createSlot(ADMIN, { dealerId: 'dealer-1', date: '2026-03-01', startTime: '09:00', capacity: 3 });
    expect(mocks.transaction).toHaveBeenCalledTimes(1);
    expect(mocks.slotCreate).toHaveBeenCalledTimes(1);
    expect(mocks.record).toHaveBeenCalledTimes(1);
    expect(mocks.record).toHaveBeenCalledWith(
      mocks.tx,
      expect.objectContaining({
        actorId: 'admin-1',
        action: 'SLOT_CREATED',
        resource: 'TestDriveSlot',
        resourceId: 'slot-1',
        meta: expect.objectContaining({ dealerId: 'dealer-1', startTime: '09:00', capacity: 3 }),
      }),
    );
  });

  it('stores the slot on UTC midnight of the service day, not an arbitrary instant', async () => {
    const { controller, mocks } = makeController();
    mocks.slotCreate.mockResolvedValue({ id: 'slot-2' });

    await controller.createSlot(ADMIN, { dealerId: 'dealer-1', date: '2026-03-01', startTime: '09:00', capacity: 2 });

    expect(mocks.slotCreate).toHaveBeenCalledWith({
      data: { dealerId: 'dealer-1', date: new Date('2026-03-01T00:00:00.000Z'), startTime: '09:00', capacity: 2 },
    });
  });

  it('rejects a full datetime for the slot date instead of silently mis-stamping the service day', async () => {
    const { controller, mocks } = makeController();

    await expect(
      controller.createSlot(ADMIN, {
        dealerId: 'dealer-1',
        date: '2027-01-01T00:00:00+07:00',
        startTime: '09:00',
        capacity: 2,
      }),
    ).rejects.toMatchObject({ status: 400 });

    expect(mocks.slotCreate).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it('rejects an impossible calendar day', async () => {
    const { controller, mocks } = makeController();

    await expect(
      controller.createSlot(ADMIN, { dealerId: 'dealer-1', date: '2027-02-30', startTime: '09:00', capacity: 2 }),
    ).rejects.toMatchObject({ status: 400 });

    expect(mocks.slotCreate).not.toHaveBeenCalled();
  });

  it('createSeller writes SELLER_CREATED inside one transaction with the admin actor and the normalized email', async () => {    const { controller, mocks } = makeController();
    mocks.dealerFindUnique.mockResolvedValue({ id: 'dealer-1', status: 'ACTIVE' });
    mocks.userFindUnique.mockResolvedValue(null);
    mocks.userCreate.mockResolvedValue({ id: 'seller-1' });
    await controller.createSeller(ADMIN, {
      email: 'New.Seller@example.com',
      password: 'Password123!',
      name: 'Seller Mới',
      dealerId: 'dealer-1',
    });
    expect(mocks.transaction).toHaveBeenCalledTimes(1);
    expect(mocks.record).toHaveBeenCalledTimes(1);
    expect(mocks.record).toHaveBeenCalledWith(
      mocks.tx,
      expect.objectContaining({
        actorId: 'admin-1',
        action: 'SELLER_CREATED',
        resource: 'User',
        resourceId: 'seller-1',
        meta: { email: 'new.seller@example.com', role: 'SELLER', dealerId: 'dealer-1' },
      }),
    );
    // The audit trail must never carry the password or its hash.
    expect(JSON.stringify(mocks.record.mock.calls[0][1].meta)).not.toContain('Password123!');
    expect(JSON.stringify(mocks.record.mock.calls[0][1])).not.toContain('passwordHash');
  });

  it('audits nothing when the dealer is unavailable or the email is already registered', async () => {
    const { controller, mocks } = makeController();
    const dto = { email: 'seller@example.com', password: 'Password123!', name: 'Seller', dealerId: 'dealer-1' };

    mocks.dealerFindUnique.mockResolvedValue(null);
    await expect(controller.createSeller(ADMIN, dto)).rejects.toThrow('Dealer unavailable');
    expect(mocks.record).not.toHaveBeenCalled();
    expect(mocks.userCreate).not.toHaveBeenCalled();

    mocks.dealerFindUnique.mockResolvedValue({ id: 'dealer-1', status: 'INACTIVE' });
    await expect(controller.createSeller(ADMIN, dto)).rejects.toThrow('Dealer unavailable');
    expect(mocks.record).not.toHaveBeenCalled();

    mocks.dealerFindUnique.mockResolvedValue({ id: 'dealer-1', status: 'ACTIVE' });
    mocks.userFindUnique.mockResolvedValue({ id: 'existing-user' });
    await expect(controller.createSeller(ADMIN, dto)).rejects.toThrow('Email already registered');
    expect(mocks.record).not.toHaveBeenCalled();
    expect(mocks.userCreate).not.toHaveBeenCalled();
  });
});
