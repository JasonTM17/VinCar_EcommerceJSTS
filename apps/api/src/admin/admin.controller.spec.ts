import { ForbiddenException, NotFoundException } from '@nestjs/common';

import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';

import { AdminController } from './admin.controller';

function makeController() {
  const orderFindMany = jest.fn().mockResolvedValue([]);
  const orderFindFirst = jest.fn();
  const orderCount = jest.fn().mockResolvedValue(0);
  const orderAggregate = jest.fn().mockResolvedValue({
    _sum: { amountVnd: 0n, depositVnd: 0n, discountVnd: 0n },
  });
  const orderGroupBy = jest.fn().mockResolvedValue([]);
  const orderFindUnique = jest.fn();
  const ledgerEntryFindMany = jest.fn().mockResolvedValue([]);
  const auditLogFindMany = jest.fn().mockResolvedValue([]);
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
    order: {
      findMany: orderFindMany,
      findFirst: orderFindFirst,
      count: orderCount,
      aggregate: orderAggregate,
      groupBy: orderGroupBy,
    },
    ledgerEntry: { findMany: ledgerEntryFindMany },
    auditLog: { findMany: auditLogFindMany },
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
      orderFindFirst,
      orderCount,
      orderAggregate,
      orderGroupBy,
      orderFindUnique,
      ledgerEntryFindMany,
      auditLogFindMany,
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
      await expect(controller.orderDetail(user, 'order-1')).rejects.toBeInstanceOf(ForbiddenException);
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
    expect(mocks.orderFindFirst).not.toHaveBeenCalled();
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
    expect(adminSummary).toEqual({
      total: 5_221,
      scoped: false,
      gmvVnd: '0',
      depositVnd: '0',
      discountVnd: '0',
      byStatus: [],
    });

    mocks.userFindUnique.mockResolvedValue({ dealerId: 'dealer-hcm' });
    const managerSummary = await controller.ordersSummary(MANAGER);
    expect(mocks.orderCount).toHaveBeenLastCalledWith({ where: { dealerId: 'dealer-hcm' } });
    expect(managerSummary).toEqual({
      total: 5_221,
      scoped: true,
      gmvVnd: '0',
      depositVnd: '0',
      discountVnd: '0',
      byStatus: [],
    });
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

const at = (iso: string) => new Date(iso);

function makeOrderDetail(overrides: Record<string, unknown> = {}) {
  return {
    id: 'order-1',
    userId: 'customer-1',
    quoteId: 'quote-1',
    dealerId: 'dealer-hcm',
    amountVnd: 100_000_000n,
    discountVnd: 5_000_000n,
    tradeInCreditVnd: 10_000_000n,
    tradeInRequestId: 'tradein-1',
    depositVnd: 9_500_000n,
    campaignCode: 'TET2026',
    referralCode: 'LV-ABC123',
    commissionRateBps: 300,
    commissionVnd: 2_850_000n,
    status: 'DEPOSIT_PAID',
    idempotencyKey: 'secret-idem-key',
    createdAt: at('2026-01-10T08:00:00.000Z'),
    user: {
      id: 'customer-1',
      email: 'buyer@example.com',
      name: 'Nguyễn Văn A',
      role: 'CUSTOMER',
      createdAt: at('2025-12-01T00:00:00.000Z'),
      passwordHash: 'do-not-leak-hash',
      tokenVersion: 7,
    },
    dealer: {
      id: 'dealer-hcm',
      name: 'AutoNova HCM',
      province: 'TP.HCM',
      city: 'HCM',
      address: '1 Lê Lợi',
      phone: '0900000000',
      status: 'ACTIVE',
    },
    quote: {
      id: 'quote-1',
      config: { trimId: 'trim-1', colorId: 'color-1' },
      snapshot: { configuration: { modelName: 'VF 8' } },
      totalVnd: 110_000_000n,
      expiresAt: at('2026-01-11T08:00:00.000Z'),
      status: 'ORDERED',
      createdAt: at('2026-01-10T07:00:00.000Z'),
    },
    payments: [
      {
        id: 'pay-1',
        provider: 'mock',
        amountVnd: 9_500_000n,
        status: 'SUCCEEDED',
        providerRef: 'mock_ref',
        createdAt: at('2026-01-10T08:05:00.000Z'),
        events: [
          {
            id: 'evt-1',
            type: 'payment.succeeded',
            providerEventId: 'mock-checkout-pay-1',
            createdAt: at('2026-01-10T08:06:00.000Z'),
            raw: { secret: 'raw-provider-secret' },
          },
        ],
      },
      {
        id: 'pay-2',
        provider: 'vnpay',
        amountVnd: 100_000_000n,
        status: 'FAILED',
        providerRef: null,
        createdAt: at('2026-01-10T08:10:00.000Z'),
        events: [],
      },
    ],
    refunds: [
      {
        id: 'refund-1',
        amountVnd: 2_000_000n,
        reason: 'Hủy đơn',
        status: 'PROCESSED',
        createdAt: at('2026-01-10T09:00:00.000Z'),
      },
    ],
    reservation: {
      id: 'res-1',
      status: 'CONVERTED',
      expiresAt: at('2026-01-10T08:30:00.000Z'),
      createdAt: at('2026-01-10T08:01:00.000Z'),
      vehicleUnitId: 'unit-1',
      vehicleUnit: {
        id: 'unit-1',
        status: 'ALLOCATED',
        vin: 'VIN123',
        modelId: 'model-1',
        trimId: 'trim-1',
        createdAt: at('2025-12-20T00:00:00.000Z'),
        model: { id: 'model-1', name: 'VF 8', slug: 'vf-8' },
        trim: { id: 'trim-1', name: 'Eco', basePriceVnd: 105_000_000n },
      },
    },
    couponRedemption: {
      id: 'cr-1',
      discountVnd: 5_000_000n,
      createdAt: at('2026-01-10T08:00:30.000Z'),
      coupon: {
        id: 'coupon-1',
        code: 'TET',
        name: 'Tết',
        description: 'Giảm',
        discountType: 'FIXED',
        discountValue: 5_000_000n,
        maxDiscountVnd: null,
        minOrderVnd: 50_000_000n,
        status: 'ACTIVE',
      },
    },
    referral: {
      id: 'ref-1',
      code: 'LV-ABC123',
      status: 'QUALIFIED',
      rewardType: 'CREDIT',
      rewardVnd: 500_000n,
      qualifiedAt: at('2026-01-10T08:06:00.000Z'),
      rewardedAt: null,
      cancelledAt: null,
      createdAt: at('2026-01-10T08:00:00.000Z'),
      updatedAt: at('2026-01-10T08:06:00.000Z'),
    },
    tradeInRequest: {
      id: 'tradein-1',
      brand: 'VinFast',
      model: 'VFe34',
      year: 2022,
      mileageKm: 30000,
      plate: '51A-12345',
      conditionNotes: 'Tốt',
      status: 'ACCEPTED',
      offerVnd: 10_000_000n,
      offerNote: 'OK',
      rejectionReason: null,
      appliedOrderId: 'order-1',
      appliedAt: at('2026-01-10T08:00:00.000Z'),
      createdAt: at('2026-01-05T00:00:00.000Z'),
      updatedAt: at('2026-01-10T08:00:00.000Z'),
    },
    appliedTradeInRequest: null,
    ...overrides,
  };
}

const LEDGER_ROWS = [
  {
    id: 'led-1',
    dealerId: 'dealer-hcm',
    orderId: 'order-1',
    type: 'COMMISSION_ACCRUAL',
    direction: 'CREDIT',
    amountVnd: 2_850_000n,
    marker: 'ACCRUAL:order-1',
    note: null,
    payoutId: null,
    createdAt: at('2026-01-10T08:07:00.000Z'),
  },
  {
    id: 'led-2',
    dealerId: 'dealer-hcm',
    orderId: 'order-1',
    type: 'REVERSAL',
    direction: 'DEBIT',
    amountVnd: 500_000n,
    marker: 'REVERSAL:order-1',
    note: 'Hủy đơn',
    payoutId: null,
    createdAt: at('2026-01-10T09:01:00.000Z'),
  },
];

const AUDIT_ROWS = [
  {
    id: 'audit-cancel',
    actorId: 'admin-1',
    action: 'ORDER_CANCELLED',
    resource: 'Order',
    resourceId: 'order-1',
    meta: { orderId: 'order-1', reason: 'test' },
    createdAt: at('2026-01-10T09:30:00.000Z'),
  },
  {
    id: 'audit-pay',
    actorId: 'customer-1',
    action: 'PAYMENT_SUCCEEDED',
    resource: 'Payment',
    resourceId: 'pay-1',
    meta: { orderId: 'order-1', amountVnd: '9500000' },
    createdAt: at('2026-01-10T08:06:00.000Z'),
  },
];

describe('AdminController order detail', () => {
  it('declares the static orders/summary route before orders/:id', () => {
    const proto = AdminController.prototype as unknown as Record<string, unknown>;
    const methods = Object.getOwnPropertyNames(proto).filter(
      (name) => name !== 'constructor' && typeof proto[name] === 'function',
    );
    expect(methods.indexOf('ordersSummary')).toBeGreaterThanOrEqual(0);
    expect(methods.indexOf('orderDetail')).toBeGreaterThanOrEqual(0);
    expect(methods.indexOf('ordersSummary')).toBeLessThan(methods.indexOf('orderDetail'));
    expect(Reflect.getMetadata('path', proto.ordersSummary as object)).toBe('orders/summary');
    expect(Reflect.getMetadata('path', proto.orderDetail as object)).toBe('orders/:id');
  });

  it('returns comprehensive, safe detail for an ADMIN with BigInt money serialized as strings', async () => {
    const { controller, mocks } = makeController();
    mocks.orderFindFirst.mockResolvedValue(makeOrderDetail());
    mocks.ledgerEntryFindMany.mockResolvedValue(LEDGER_ROWS);
    mocks.auditLogFindMany.mockResolvedValue(AUDIT_ROWS);

    const result = await controller.orderDetail(ADMIN, 'order-1');

    const findArgs = mocks.orderFindFirst.mock.calls[0][0];
    expect(findArgs.where).toEqual({ id: 'order-1' });
    expect(JSON.stringify(findArgs.include)).not.toContain('passwordHash');
    expect(JSON.stringify(findArgs.include)).not.toContain('tokenVersion');
    expect(findArgs.include.user).toEqual({
      select: { id: true, email: true, name: true, role: true, createdAt: true },
    });

    expect(mocks.ledgerEntryFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { orderId: 'order-1' },
        take: 50,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
    );
    expect(mocks.auditLogFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          OR: [
            { resourceId: 'order-1' },
            { meta: { path: ['orderId'], equals: 'order-1' } },
          ],
        },
        take: 50,
      }),
    );

    expect(result.id).toBe('order-1');
    expect(result.status).toBe('DEPOSIT_PAID');
    expect(result.amountVnd).toBe('100000000');
    expect(result.discountVnd).toBe('5000000');
    expect(result.tradeInCreditVnd).toBe('10000000');
    expect(result.depositVnd).toBe('9500000');
    expect(result.campaignCode).toBe('TET2026');
    expect(result.referralCode).toBe('LV-ABC123');
    expect(result.commissionRateBps).toBe(300);
    expect(result.commissionVnd).toBe('2850000');
    expect(result.user).toEqual({
      id: 'customer-1',
      email: 'buyer@example.com',
      name: 'Nguyễn Văn A',
      role: 'CUSTOMER',
      createdAt: at('2025-12-01T00:00:00.000Z'),
    });
    expect(result.dealer).toMatchObject({ id: 'dealer-hcm', name: 'AutoNova HCM' });
    expect(result.quote).toMatchObject({
      id: 'quote-1',
      totalVnd: '110000000',
      status: 'ORDERED',
      config: { trimId: 'trim-1', colorId: 'color-1' },
      snapshot: { configuration: { modelName: 'VF 8' } },
    });
    expect(result.payments[0]).toMatchObject({ id: 'pay-1', amountVnd: '9500000', status: 'SUCCEEDED' });
    expect(result.payments[0].events).toEqual([
      {
        id: 'evt-1',
        type: 'payment.succeeded',
        providerEventId: 'mock-checkout-pay-1',
        createdAt: at('2026-01-10T08:06:00.000Z'),
      },
    ]);
    expect(result.refunds[0]).toMatchObject({ id: 'refund-1', amountVnd: '2000000', status: 'PROCESSED' });
    expect(result.reservation).toMatchObject({
      id: 'res-1',
      status: 'CONVERTED',
      vehicleUnitId: 'unit-1',
      vehicleUnit: {
        id: 'unit-1',
        status: 'ALLOCATED',
        vin: 'VIN123',
        model: { id: 'model-1', name: 'VF 8', slug: 'vf-8' },
        trim: { id: 'trim-1', name: 'Eco', basePriceVnd: '105000000' },
      },
    });
    expect(result.couponRedemption).toMatchObject({
      id: 'cr-1',
      discountVnd: '5000000',
      coupon: {
        id: 'coupon-1',
        code: 'TET',
        name: 'Tết',
        discountType: 'FIXED',
        discountValue: '5000000',
        maxDiscountVnd: null,
        minOrderVnd: '50000000',
      },
    });
    expect(result.referral).toMatchObject({ id: 'ref-1', code: 'LV-ABC123', rewardVnd: '500000' });
    expect(result.tradeInRequest).toMatchObject({
      id: 'tradein-1',
      brand: 'VinFast',
      offerVnd: '10000000',
      appliedOrderId: 'order-1',
    });
    expect(result.appliedTradeInRequest).toBeNull();

    expect(result.summary).toEqual({
      netPayableVnd: '95000000',
      paidTotalVnd: '9500000',
      refundedTotalVnd: '2000000',
      remainingVnd: '85500000',
    });
    expect(result.ledgerEntries).toEqual([
      expect.objectContaining({ id: 'led-1', amountVnd: '2850000', type: 'COMMISSION_ACCRUAL' }),
      expect.objectContaining({ id: 'led-2', amountVnd: '500000', type: 'REVERSAL' }),
    ]);
    expect(result.auditLogs.map((row) => row.id)).toEqual(['audit-cancel', 'audit-pay']);

    const times = result.timeline.map((entry) => entry.at);
    expect(times).toEqual([...times].sort());
    expect(result.timeline[0]).toMatchObject({
      at: '2026-01-10T08:00:00.000Z',
      kind: 'ORDER',
      type: 'ORDER_CREATED',
      label: 'Đơn hàng được tạo',
    });
    expect(result.timeline.map((entry) => entry.kind)).toEqual(
      expect.arrayContaining(['ORDER', 'PAYMENT', 'PAYMENT_EVENT', 'REFUND', 'RESERVATION', 'AUDIT']),
    );
    expect(result.timeline.find((entry) => entry.kind === 'PAYMENT_EVENT')).toMatchObject({
      at: '2026-01-10T08:06:00.000Z',
      type: 'payment.succeeded',
      label: 'Thanh toán thành công',
      data: {
        paymentId: 'pay-1',
        eventId: 'evt-1',
        providerEventId: 'mock-checkout-pay-1',
        type: 'payment.succeeded',
      },
    });
    expect(result.timeline[result.timeline.length - 1]).toMatchObject({
      at: '2026-01-10T09:30:00.000Z',
      kind: 'AUDIT',
      type: 'ORDER_CANCELLED',
      label: 'Đơn hàng đã hủy',
    });

    // No BigInt leaks through JSON, and no sensitive fields reach the response.
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain('passwordHash');
    expect(serialized).not.toContain('do-not-leak-hash');
    expect(serialized).not.toContain('tokenVersion');
    expect(serialized).not.toContain('raw-provider-secret');
    expect(serialized).not.toContain('idempotencyKey');
    expect(serialized).not.toContain('secret-idem-key');
  });

  it('allows a manager to read an order of their own dealer', async () => {
    const { controller, mocks } = makeController();
    mocks.userFindUnique.mockResolvedValue({ dealerId: 'dealer-hcm' });
    mocks.orderFindFirst.mockResolvedValue(makeOrderDetail());

    const result = await controller.orderDetail(MANAGER, 'order-1');

    expect(mocks.orderFindFirst.mock.calls[0][0].where).toEqual({
      id: 'order-1',
      dealerId: 'dealer-hcm',
    });
    expect(result.id).toBe('order-1');
  });

  it('rejects a manager reading a foreign-dealer order without fetching related rows', async () => {
    const { controller, mocks } = makeController();
    mocks.userFindUnique.mockResolvedValue({ dealerId: 'dealer-hcm' });
    // Even if the query guard were bypassed, the handler re-checks the dealer.
    mocks.orderFindFirst.mockResolvedValue(makeOrderDetail({ dealerId: 'dealer-hanoi' }));

    await expect(controller.orderDetail(MANAGER, 'order-1')).rejects.toBeInstanceOf(NotFoundException);
    expect(mocks.ledgerEntryFindMany).not.toHaveBeenCalled();
    expect(mocks.auditLogFindMany).not.toHaveBeenCalled();

    mocks.orderFindFirst.mockResolvedValue(null);
    await expect(controller.orderDetail(MANAGER, 'order-1')).rejects.toMatchObject({ status: 404 });
  });

  it('fails closed for an unbound manager', async () => {
    const { controller, mocks } = makeController();
    mocks.userFindUnique.mockResolvedValue({ dealerId: null });
    mocks.orderFindFirst.mockResolvedValue(null);

    await expect(controller.orderDetail(MANAGER, 'order-1')).rejects.toBeInstanceOf(NotFoundException);
    expect(mocks.orderFindFirst.mock.calls[0][0].where).toEqual({
      id: 'order-1',
      dealerId: '__unbound_dealer__',
    });

    mocks.orderFindFirst.mockResolvedValue(makeOrderDetail());
    await expect(controller.orderDetail(MANAGER, 'order-1')).rejects.toBeInstanceOf(NotFoundException);
    expect(mocks.auditLogFindMany).not.toHaveBeenCalled();
  });

  it('returns 404 for a missing order', async () => {
    const { controller, mocks } = makeController();
    mocks.orderFindFirst.mockResolvedValue(null);

    await expect(controller.orderDetail(ADMIN, 'order-missing')).rejects.toMatchObject({ status: 404 });
    expect(mocks.ledgerEntryFindMany).not.toHaveBeenCalled();
    expect(mocks.auditLogFindMany).not.toHaveBeenCalled();
  });

  it('rejects malformed ids with 400 before touching the database', async () => {
    const { controller, mocks } = makeController();
    for (const id of ['', ' ', '../secret', 'bad id', 'a'.repeat(81), undefined as unknown as string]) {
      await expect(controller.orderDetail(ADMIN, id)).rejects.toMatchObject({ status: 400 });
    }
    expect(mocks.orderFindFirst).not.toHaveBeenCalled();
  });

  it('handles missing optional relations gracefully and keeps zero totals coherent', async () => {
    const { controller, mocks } = makeController();
    const minimal = makeOrderDetail({
      tradeInCreditVnd: null,
      tradeInRequestId: null,
      tradeInRequest: null,
      appliedTradeInRequest: null,
      payments: [],
      refunds: [],
      reservation: null,
      couponRedemption: null,
      referral: null,
      quote: null,
      user: null,
      dealer: null,
    });
    mocks.orderFindFirst.mockResolvedValue(minimal);

    const result = await controller.orderDetail(ADMIN, 'order-1');

    expect(result.user).toBeNull();
    expect(result.dealer).toBeNull();
    expect(result.quote).toBeNull();
    expect(result.payments).toEqual([]);
    expect(result.refunds).toEqual([]);
    expect(result.reservation).toBeNull();
    expect(result.couponRedemption).toBeNull();
    expect(result.referral).toBeNull();
    expect(result.tradeInRequest).toBeNull();
    expect(result.appliedTradeInRequest).toBeNull();
    expect(result.tradeInCreditVnd).toBeNull();
    expect(result.summary).toEqual({
      netPayableVnd: '95000000',
      paidTotalVnd: '0',
      refundedTotalVnd: '0',
      remainingVnd: '95000000',
    });
    expect(result.timeline).toEqual([
      expect.objectContaining({ kind: 'ORDER', type: 'ORDER_CREATED', label: 'Đơn hàng được tạo' }),
    ]);
  });
});

describe('AdminController order list filters', () => {
  it('builds a combined search/status/dealer/date where and applies the allowlisted sort', async () => {
    const { controller, mocks } = makeController();
    await controller.orders(
      ADMIN,
      '0',
      '50',
      '  abc  ',
      'DEPOSIT_PAID',
      'dealer-hcm',
      '2026-01-01',
      '2026-01-31',
      'amount_desc',
    );

    const args = mocks.orderFindMany.mock.calls[0][0];
    expect(args.skip).toBe(0);
    expect(args.take).toBe(50);
    expect(args.orderBy).toEqual([
      { amountVnd: 'desc' },
      { createdAt: 'desc' },
      { id: 'desc' },
    ]);
    expect(args.where).toEqual({
      dealerId: 'dealer-hcm',
      status: 'DEPOSIT_PAID',
      createdAt: {
        gte: new Date('2026-01-01T00:00:00.000Z'),
        lte: new Date('2026-01-31T23:59:59.999Z'),
      },
      OR: [
        { id: { contains: 'abc', mode: 'insensitive' } },
        {
          user: {
            is: {
              OR: [
                { name: { contains: 'abc', mode: 'insensitive' } },
                { email: { contains: 'abc', mode: 'insensitive' } },
              ],
            },
          },
        },
        { dealer: { is: { name: { contains: 'abc', mode: 'insensitive' } } } },
        { reservation: { is: { vehicleUnit: { is: { vin: { contains: 'abc', mode: 'insensitive' } } } } } },
      ],
    });
    expect(args.include.user).toEqual({ select: { id: true, email: true, name: true, role: true } });
    expect(JSON.stringify(args.include)).not.toContain('passwordHash');
  });

  it('parses exact ISO-with-timezone bounds and supports every sort key', async () => {
    const { controller, mocks } = makeController();
    await controller.orders(
      ADMIN,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      '2026-01-01T03:00:00+07:00',
      '2026-01-02T00:00:00Z',
      'deposit_asc',
    );
    const args = mocks.orderFindMany.mock.calls[0][0];
    expect(args.where.createdAt).toEqual({
      gte: new Date('2026-01-01T03:00:00+07:00'),
      lte: new Date('2026-01-02T00:00:00Z'),
    });
    expect(args.orderBy).toEqual([
      { depositVnd: 'asc' },
      { createdAt: 'desc' },
      { id: 'desc' },
    ]);

    const sorts: Array<[string, unknown]> = [
      ['createdAt_desc', [{ createdAt: 'desc' }, { id: 'desc' }]],
      ['createdAt_asc', [{ createdAt: 'asc' }, { id: 'asc' }]],
      ['amount_asc', [{ amountVnd: 'asc' }, { createdAt: 'desc' }, { id: 'desc' }]],
      ['deposit_desc', [{ depositVnd: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }]],
    ];
    for (const [sort, expected] of sorts) {
      mocks.orderFindMany.mockClear();
      await controller.orders(ADMIN, undefined, undefined, undefined, undefined, undefined, undefined, undefined, sort);
      expect(mocks.orderFindMany.mock.calls[0][0].orderBy).toEqual(expected);
    }
  });

  it('pins a DEALER_MANAGER filter to their own dealer and ignores a foreign dealerId', async () => {
    const { controller, mocks } = makeController();
    mocks.userFindUnique.mockResolvedValue({ dealerId: 'dealer-hcm' });

    await controller.orders(
      MANAGER,
      '0',
      '100',
      'vin123',
      'ALLOCATED',
      'dealer-hanoi',
      '2026-01-01',
      undefined,
      'deposit_desc',
    );
    const args = mocks.orderFindMany.mock.calls[0][0];
    expect(args.where.dealerId).toBe('dealer-hcm');
    expect(args.where.status).toBe('ALLOCATED');
    expect(args.where.createdAt).toEqual({ gte: new Date('2026-01-01T00:00:00.000Z') });
    expect(args.where.OR[0]).toEqual({ id: { contains: 'vin123', mode: 'insensitive' } });

    mocks.orderCount.mockResolvedValue(4);
    await controller.ordersSummary(MANAGER, 'vin123', 'ALLOCATED', 'dealer-hanoi');
    expect(mocks.orderCount).toHaveBeenLastCalledWith({
      where: expect.objectContaining({ dealerId: 'dealer-hcm', status: 'ALLOCATED' }),
    });
  });

  it('rejects malformed filters with 400 before any database read (list and summary)', async () => {
    const invalidCases: Array<{
      q?: string;
      status?: string;
      dealerId?: string;
      from?: string;
      to?: string;
      sort?: string;
    }> = [
      { status: 'paid' },
      { status: 'UNKNOWN' },
      { status: '' },
      { sort: 'createdAt' },
      { sort: '' },
      { q: 'a'.repeat(121) },
      { q: 'bad\u0000value' },
      { dealerId: 'bad id' },
      { dealerId: '/' },
      { dealerId: 'd'.repeat(81) },
      { dealerId: '' },
      { from: '2026-13-01' },
      { from: '2026-02-30' },
      { from: '2026-01-01T00:00:00' },
      { to: '01/01/2026' },
      { from: '' },
      { from: '2026-02-01', to: '2026-01-01' },
      { from: '2026-01-02T00:00:00Z', to: '2026-01-01T23:59:59Z' },
    ];
    for (const filters of invalidCases) {
      const { controller, mocks } = makeController();
      await expect(
        controller.orders(
          ADMIN,
          '0',
          '100',
          filters.q,
          filters.status,
          filters.dealerId,
          filters.from,
          filters.to,
          filters.sort,
        ),
      ).rejects.toMatchObject({ status: 400 });
      await expect(
        controller.ordersSummary(
          ADMIN,
          filters.q,
          filters.status,
          filters.dealerId,
          filters.from,
          filters.to,
          filters.sort,
        ),
      ).rejects.toMatchObject({ status: 400 });
      expect(mocks.orderFindMany).not.toHaveBeenCalled();
      expect(mocks.orderCount).not.toHaveBeenCalled();
      expect(mocks.orderAggregate).not.toHaveBeenCalled();
      expect(mocks.orderGroupBy).not.toHaveBeenCalled();
      expect(mocks.userFindUnique).not.toHaveBeenCalled();
    }
  });

  it('validates filters before the manager scope lookup too', async () => {
    const { controller, mocks } = makeController();
    await expect(controller.ordersSummary(MANAGER, undefined, 'nope')).rejects.toMatchObject({ status: 400 });
    expect(mocks.userFindUnique).not.toHaveBeenCalled();
    expect(mocks.orderCount).not.toHaveBeenCalled();
  });

  it('keeps the default newest-first no-filter query backward compatible', async () => {
    const { controller, mocks } = makeController();
    await controller.orders(ADMIN);
    const args = mocks.orderFindMany.mock.calls[0][0];
    expect(args.where).toEqual({});
    expect(args.orderBy).toEqual([{ createdAt: 'desc' }, { id: 'desc' }]);
    expect(args.skip).toBe(0);
    expect(args.take).toBe(100);
  });
});

describe('AdminController order summary aggregates', () => {
  it('aggregates filtered GMV/deposit/discount and status counts as BigInt-safe strings', async () => {
    const { controller, mocks } = makeController();
    mocks.orderCount.mockResolvedValue(7);
    mocks.orderAggregate.mockResolvedValue({
      _sum: {
        amountVnd: 900_000_000_000_000_000n,
        depositVnd: 95_000_000n,
        discountVnd: null,
      },
    });
    mocks.orderGroupBy.mockResolvedValue([
      { status: 'CANCELLED', _count: { _all: 1 } },
      { status: 'DEPOSIT_PAID', _count: { _all: 3 } },
      { status: 'LEGACY_STATUS', _count: { _all: 1 } },
    ]);

    const result = await controller.ordersSummary(
      ADMIN,
      '  nguyen  ',
      'DEPOSIT_PAID',
      'dealer-hcm',
      '2026-01-01',
      '2026-01-31',
    );

    const where = {
      dealerId: 'dealer-hcm',
      status: 'DEPOSIT_PAID',
      createdAt: {
        gte: new Date('2026-01-01T00:00:00.000Z'),
        lte: new Date('2026-01-31T23:59:59.999Z'),
      },
      OR: expect.any(Array),
    };
    expect(mocks.orderCount).toHaveBeenCalledWith({ where });
    expect(mocks.orderAggregate).toHaveBeenCalledWith({
      where,
      _sum: { amountVnd: true, depositVnd: true, discountVnd: true },
    });
    expect(mocks.orderGroupBy).toHaveBeenCalledWith({
      by: ['status'],
      where,
      _count: { _all: true },
    });
    expect(result).toEqual({
      total: 7,
      scoped: false,
      gmvVnd: '900000000000000000',
      depositVnd: '95000000',
      discountVnd: '0',
      byStatus: [
        { status: 'DEPOSIT_PAID', count: 3 },
        { status: 'CANCELLED', count: 1 },
        { status: 'LEGACY_STATUS', count: 1 },
      ],
    });
    expect(() => JSON.stringify(result)).not.toThrow();
    expect(JSON.parse(JSON.stringify(result)).gmvVnd).toBe('900000000000000000');
  });

  it('returns zero aggregates when no rows match instead of null', async () => {
    const { controller, mocks } = makeController();
    mocks.orderCount.mockResolvedValue(0);
    mocks.orderAggregate.mockResolvedValue({
      _sum: { amountVnd: null, depositVnd: null, discountVnd: null },
    });
    mocks.orderGroupBy.mockResolvedValue([]);

    const result = await controller.ordersSummary(ADMIN, undefined, 'DELIVERED');

    expect(result).toEqual({
      total: 0,
      scoped: false,
      gmvVnd: '0',
      depositVnd: '0',
      discountVnd: '0',
      byStatus: [],
    });
  });

  it('scopes summary aggregates for a DEALER_MANAGER and fails closed when unbound', async () => {
    const { controller, mocks } = makeController();
    mocks.userFindUnique.mockResolvedValue({ dealerId: 'dealer-hcm' });
    await controller.ordersSummary(MANAGER, 'abc', 'ALLOCATED', 'dealer-hanoi');
    const scopedWhere = { dealerId: 'dealer-hcm', status: 'ALLOCATED', OR: expect.any(Array) };
    expect(mocks.orderCount).toHaveBeenLastCalledWith({ where: scopedWhere });
    expect(mocks.orderAggregate).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: scopedWhere }),
    );
    expect(mocks.orderGroupBy).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: scopedWhere }),
    );

    mocks.userFindUnique.mockResolvedValue({ dealerId: null });
    await controller.ordersSummary(MANAGER);
    expect(mocks.orderCount).toHaveBeenLastCalledWith({ where: { dealerId: '__unbound_dealer__' } });
  });
});
