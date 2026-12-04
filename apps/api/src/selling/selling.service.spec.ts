import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';

import { SellingController } from './selling.controller';
import { SellingModule } from './selling.module';
import { SellingService } from './selling.service';

const SELLER = { sub: 'u-seller', email: 'seller@autonova.vn', role: 'SELLER' };
const ADMIN = { sub: 'u-admin', email: 'admin@autonova.vn', role: 'ADMIN' };
const MANAGER = { sub: 'u-manager', email: 'manager@autonova.vn', role: 'DEALER_MANAGER' };
const CUSTOMER = { sub: 'u-customer', email: 'customer@autonova.vn', role: 'CUSTOMER' };

const DEALER = { id: 'd1', name: 'AutoNova Saigon', province: 'Ho Chi Minh', city: 'Ho Chi Minh', status: 'ACTIVE' };

interface ServiceMockData {
  user?: unknown;
  dealer?: unknown;
  orders?: unknown[];
  ledgerGroups?: unknown[];
  payoutGroups?: unknown[];
  unitGroups?: unknown[];
  testDriveCount?: number;
  upcomingCount?: number;
}

function order(id: string, status: string, amountVnd: bigint, discountVnd: bigint, commissionVnd: bigint, createdAt: Date) {
  return { id, status, amountVnd, discountVnd, commissionVnd, createdAt };
}

/**
 * Builds the service over a fully mocked PrismaService; every delegate method
 * the service touches gets its own jest.fn so call assertions stay precise.
 */
function makeService(data: ServiceMockData = {}) {
  const prisma = {
    user: { findUnique: jest.fn().mockResolvedValue(data.user ?? { dealerId: null }) },
    dealer: { findUnique: jest.fn().mockResolvedValue(data.dealer === undefined ? DEALER : data.dealer) },
    order: { findMany: jest.fn().mockResolvedValue(data.orders ?? []) },
    ledgerEntry: { groupBy: jest.fn().mockResolvedValue(data.ledgerGroups ?? []) },
    payout: { groupBy: jest.fn().mockResolvedValue(data.payoutGroups ?? []), findMany: jest.fn().mockResolvedValue([]) },
    vehicleUnit: { groupBy: jest.fn().mockResolvedValue(data.unitGroups ?? []), findMany: jest.fn().mockResolvedValue([]) },
    testDrive: {
      // The overview runs two counts: unfiltered (total) and slot-filtered (upcoming).
      count: jest.fn((args?: { where?: { slot?: unknown } }) =>
        Promise.resolve(args?.where?.slot ? (data.upcomingCount ?? 0) : (data.testDriveCount ?? 0)),
      ),
      findMany: jest.fn().mockResolvedValue([]),
    },
  } as unknown as PrismaService;
  return { service: new SellingService(prisma), prisma };
}

describe('SellingService.requireSeller', () => {
  it('binds a seller to their own dealer and ignores any dealerId query', async () => {
    const { service, prisma } = makeService({ user: { dealerId: 'd-own' } });
    await expect(service.requireSeller(SELLER, 'd-other')).resolves.toBe('d-own');
    expect(prisma.user.findUnique).toHaveBeenCalledWith({ where: { id: 'u-seller' }, select: { dealerId: true } });
  });

  it('rejects a seller whose account has no dealer bound', async () => {
    const { service } = makeService(); // user record without dealerId
    await expect(service.requireSeller(SELLER)).rejects.toThrow(ForbiddenException);
    await expect(service.requireSeller(SELLER)).rejects.toThrow('Seller has no dealer bound');
  });

  it('rejects a seller whose user record no longer exists', async () => {
    const { service } = makeService({ user: null });
    await expect(service.requireSeller(SELLER)).rejects.toThrow('Seller has no dealer bound');
  });

  it('requires an explicit dealerId from ADMIN, resolved without a user lookup', async () => {
    const { service, prisma } = makeService();
    await expect(service.requireSeller(ADMIN)).rejects.toThrow(BadRequestException);
    await expect(service.requireSeller(ADMIN)).rejects.toThrow('dealerId required');

    await expect(service.requireSeller(ADMIN, 'd-admin-pick')).resolves.toBe('d-admin-pick');
    expect(prisma.user.findUnique).not.toHaveBeenCalled(); // platform-wide admins name the dealer, no DB lookup
  });

  it('pins DEALER_MANAGER to the dealer bound on their user record', async () => {
    const { service } = makeService({ user: { dealerId: 'd-own' } });
    // An absent query defaults to the bound dealer; naming it is accepted.
    await expect(service.requireSeller(MANAGER)).resolves.toBe('d-own');
    await expect(service.requireSeller(MANAGER, 'd-own')).resolves.toBe('d-own');
  });

  it('rejects a DEALER_MANAGER naming another dealer, before any data is read', async () => {
    const { service, prisma } = makeService({ user: { dealerId: 'd-own' } });
    await expect(service.requireSeller(MANAGER, 'd-other')).rejects.toThrow(ForbiddenException);
    await expect(service.requireSeller(MANAGER, 'd-other')).rejects.toThrow('Dealer scope mismatch');
    // The scope resolution is the only lookup allowed: no dealer data may load.
    expect(prisma.order.findMany).not.toHaveBeenCalled();
    expect(prisma.payout.findMany).not.toHaveBeenCalled();
  });

  it('fails closed for an unbound DEALER_MANAGER', async () => {
    const { service } = makeService({ user: { dealerId: null } });
    await expect(service.requireSeller(MANAGER)).rejects.toThrow('Dealer scope mismatch');
    await expect(service.requireSeller(MANAGER, 'd-any')).rejects.toThrow('Dealer scope mismatch');
  });

  it('rejects every other role', async () => {
    const { service } = makeService();
    await expect(service.requireSeller(CUSTOMER)).rejects.toThrow(ForbiddenException);
    await expect(service.requireSeller(CUSTOMER, 'd1')).rejects.toThrow(ForbiddenException);
  });
});

describe('SellingService.overview aggregation', () => {
  it('derives order money, status funnel, ledger balance and payouts from the dealer data', async () => {
    const { service, prisma } = makeService({
      orders: [
        order('o-new', 'PENDING_DEPOSIT', 3000n, 200n, 150n, new Date('2025-06-20T09:00:00Z')),
        order('o-paid', 'DEPOSIT_PAID', 1000n, 100n, 50n, new Date('2025-06-19T09:00:00Z')),
        order('o-done', 'DELIVERED', 2000n, 0n, 100n, new Date('2025-06-18T09:00:00Z')),
        order('o-cancel', 'CANCELLED', 5000n, 0n, 0n, new Date('2025-06-17T09:00:00Z')),
      ],
      ledgerGroups: [
        { direction: 'CREDIT', _sum: { amountVnd: 10_000n } },
        { direction: 'DEBIT', _sum: { amountVnd: 4_000n } },
      ],
      payoutGroups: [
        { status: 'PENDING', _sum: { amountVnd: 2_000n } },
        { status: 'APPROVED', _sum: { amountVnd: 500n } },
      ],
      unitGroups: [
        { status: 'IN_STOCK', _count: { _all: 3 } },
        { status: 'SOLD', _count: { _all: 2 } },
      ],
      testDriveCount: 9,
      upcomingCount: 4,
    });

    const result = await service.overview(ADMIN, 'd1');

    expect(prisma.order.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { dealerId: 'd1' }, orderBy: { createdAt: 'desc' }, take: 10_000 }),
    );
    expect(prisma.payout.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({ where: { dealerId: 'd1', status: { in: ['PENDING', 'APPROVED'] } } }),
    );
    expect(prisma.ledgerEntry.groupBy).toHaveBeenCalledWith(expect.objectContaining({ where: { dealerId: 'd1' } }));

    expect(result.dealer).toEqual(DEALER);
    expect(result.orders).toEqual({
      total: 4,
      byStatus: { PENDING_DEPOSIT: 1, DEPOSIT_PAID: 1, DELIVERED: 1, CANCELLED: 1 },
      depositPaid: 1,
      delivered: 1,
      cancelled: 1,
    });
    // gmv/net/commission exclude the cancelled 5000 order; net subtracts discounts.
    expect(result.money).toEqual({
      gmvVnd: 6000n,
      netRevenueVnd: 5700n,
      commissionVnd: 300n,
      balanceVnd: 6000n,
      pendingPayoutsVnd: 2500n,
    });
    expect(result.inventory).toEqual({ inStock: 3, inTransit: 0, preorder: 0, reserved: 0, allocated: 0, sold: 2 });
    expect(result.testDrives).toEqual({ upcoming: 4, total: 9 });
    expect(result.recentOrders.map((o) => o.id)).toEqual(['o-new', 'o-paid', 'o-done', 'o-cancel']);
    expect(result.recentOrders[0]).toEqual({
      id: 'o-new',
      status: 'PENDING_DEPOSIT',
      amountVnd: 3000n,
      discountVnd: 200n,
      createdAt: new Date('2025-06-20T09:00:00Z'),
    });
  });

  it('counts upcoming test drives from the start of today', async () => {
    const { service, prisma } = makeService({ testDriveCount: 9, upcomingCount: 4 });
    const result = await service.overview(ADMIN, 'd1');

    const todayStart = new Date();
    todayStart.setUTCHours(0, 0, 0, 0);
    expect(prisma.testDrive.count).toHaveBeenCalledWith({ where: { dealerId: 'd1' } });
    expect(prisma.testDrive.count).toHaveBeenCalledWith({
      where: { dealerId: 'd1', slot: { date: { gte: todayStart } } },
    });
    expect(result.testDrives).toEqual({ upcoming: 4, total: 9 });
  });

  it('refuses to render a dashboard for an unknown dealer', async () => {
    const { service } = makeService({ dealer: null });
    await expect(service.overview(ADMIN, 'd-nope')).rejects.toThrow(NotFoundException);
  });

  it('returns zeroed money for a dealer with no activity', async () => {
    const { service } = makeService();
    const result = await service.overview(ADMIN, 'd1');
    expect(result.orders).toEqual({ total: 0, byStatus: {}, depositPaid: 0, delivered: 0, cancelled: 0 });
    expect(result.money).toEqual({ gmvVnd: 0n, netRevenueVnd: 0n, commissionVnd: 0n, balanceVnd: 0n, pendingPayoutsVnd: 0n });
    expect(result.recentOrders).toEqual([]);
  });
});

describe('SellingService.revenue monthly series', () => {
  afterEach(() => jest.useRealTimers());

  it('builds an ascending window and fills empty months with zeros', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2025-06-15T10:30:00.000Z'));
    const { service, prisma } = makeService({
      orders: [
        { createdAt: new Date('2025-06-20T08:00:00Z'), amountVnd: 3000n, discountVnd: 200n, commissionVnd: 150n },
        { createdAt: new Date('2025-06-05T08:00:00Z'), amountVnd: 2000n, discountVnd: 0n, commissionVnd: 100n },
        { createdAt: new Date('2025-04-10T08:00:00Z'), amountVnd: 1000n, discountVnd: 100n, commissionVnd: 50n },
      ],
    });

    const series = await service.revenue(ADMIN, 'd1', 3);

    expect(prisma.order.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { dealerId: 'd1', status: { not: 'CANCELLED' }, createdAt: { gte: new Date('2025-04-01T00:00:00.000Z') } },
        orderBy: { createdAt: 'desc' },
        take: 10_000,
      }),
    );
    expect(series).toEqual([
      { month: '2025-04', orders: 1, gmvVnd: 1000n, netRevenueVnd: 900n, commissionVnd: 50n },
      { month: '2025-05', orders: 0, gmvVnd: 0n, netRevenueVnd: 0n, commissionVnd: 0n },
      { month: '2025-06', orders: 2, gmvVnd: 5000n, netRevenueVnd: 4800n, commissionVnd: 250n },
    ]);
  });

  it('defaults to a 12-month window and rejects months outside 1..24', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2025-06-15T10:30:00.000Z'));
    const { service, prisma } = makeService();

    await service.revenue(ADMIN, 'd1');
    expect(prisma.order.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ createdAt: { gte: new Date('2024-07-01T00:00:00.000Z') } }) }),
    );

    await expect(service.revenue(ADMIN, 'd1', 0)).rejects.toThrow(BadRequestException);
    await expect(service.revenue(ADMIN, 'd1', 25)).rejects.toThrow(BadRequestException);
    await expect(service.revenue(ADMIN, 'd1', 1.5)).rejects.toThrow(BadRequestException);
  });
});

describe('SellingService list scoping', () => {
  it('scopes every list to the resolved dealer and caps the result size', async () => {
    const { service, prisma } = makeService({ user: { dealerId: 'd-own' } });

    await service.listOrders(SELLER, 'ignored', 'DELIVERED');
    expect(prisma.order.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { dealerId: 'd-own', status: 'DELIVERED' }, take: 100 }),
    );

    await service.listPayouts(SELLER);
    expect(prisma.payout.findMany).toHaveBeenCalledWith({ where: { dealerId: 'd-own' }, orderBy: { createdAt: 'desc' }, take: 100 });

    await service.inventory(SELLER);
    expect(prisma.vehicleUnit.groupBy).toHaveBeenCalledWith(expect.objectContaining({ where: { dealerId: 'd-own' } }));
    expect(prisma.vehicleUnit.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { dealerId: 'd-own' }, take: 50 }));

    await service.listTestDrives(SELLER);
    expect(prisma.testDrive.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ dealerId: 'd-own' }), orderBy: { slot: { date: 'asc' } }, take: 50 }),
    );
  });

  it('does not filter by status when no status is given', async () => {
    const { service, prisma } = makeService({ user: { dealerId: 'd-own' } });
    await service.listOrders(SELLER);
    expect(prisma.order.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { dealerId: 'd-own' } }));
  });
});

describe('Selling module and controller wiring', () => {
  it('exports the module and forwards the dealer scope plus filters to the service', async () => {
    expect(SellingModule).toBeDefined();

    const { service, prisma } = makeService({ user: { dealerId: 'd-own' } });
    const controller = new SellingController(service);

    // A seller's dealerId query is carried but ignored by requireSeller.
    await controller.orders(SELLER, { dealerId: 'd-other', status: 'DELIVERED' });
    expect(prisma.order.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { dealerId: 'd-own', status: 'DELIVERED' }, take: 100 }),
    );

    // A DEALER_MANAGER is pinned to their bound dealer exactly like a seller:
    // the query may name it but can never widen the scope.
    await controller.revenue(MANAGER, { dealerId: 'd-own', months: 6 });
    expect(prisma.order.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ dealerId: 'd-own' }) }),
    );
  });
});
