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

interface MockOrder {
  id?: string;
  status?: string;
  amountVnd: bigint;
  discountVnd: bigint;
  commissionVnd: bigint;
  createdAt: Date;
}

interface ServiceMockData {
  user?: unknown;
  dealer?: unknown;
  orders?: MockOrder[];
  orderAggregate?: unknown;
  statusGroups?: unknown[];
  monthRows?: unknown[];
  ledgerGroups?: unknown[];
  payoutGroups?: unknown[];
  unitGroups?: unknown[];
  testDriveCount?: number;
  upcomingCount?: number;
}

function order(id: string, status: string, amountVnd: bigint, discountVnd: bigint, commissionVnd: bigint, createdAt: Date) {
  return { id, status, amountVnd, discountVnd, commissionVnd, createdAt };
}

function monthKey(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** Mirrors the order aggregate Postgres would compute over the scenario rows. */
function aggregateOrders(orders: MockOrder[]) {
  const rows = orders.filter((row) => row.status !== 'CANCELLED');
  if (!rows.length) return { _sum: { amountVnd: null, discountVnd: null, commissionVnd: null } };
  return {
    _sum: {
      amountVnd: rows.reduce((sum, row) => sum + row.amountVnd, 0n),
      discountVnd: rows.reduce((sum, row) => sum + row.discountVnd, 0n),
      commissionVnd: rows.reduce((sum, row) => sum + row.commissionVnd, 0n),
    },
  };
}

/** Mirrors the status GROUP BY Postgres would compute over the scenario rows. */
function groupOrdersByStatus(orders: MockOrder[]) {
  const counts = new Map<string, number>();
  for (const row of orders) counts.set(row.status ?? 'UNKNOWN', (counts.get(row.status ?? 'UNKNOWN') ?? 0) + 1);
  return [...counts.entries()].map(([status, count]) => ({ status, _count: { _all: count } }));
}

/** Mirrors the date_trunc month rows Postgres would compute over the scenario rows. */
function aggregateMonths(orders: MockOrder[], gte: Date, lt: Date) {
  const rows = new Map<string, { month: string; orders: number; gmvVnd: bigint; netRevenueVnd: bigint; commissionVnd: bigint }>();
  for (const orderRow of orders) {
    if (orderRow.status === 'CANCELLED' || orderRow.createdAt < gte || orderRow.createdAt >= lt) continue;
    const key = monthKey(orderRow.createdAt);
    const row = rows.get(key) ?? { month: key, orders: 0, gmvVnd: 0n, netRevenueVnd: 0n, commissionVnd: 0n };
    row.orders += 1;
    row.gmvVnd += orderRow.amountVnd;
    row.netRevenueVnd += orderRow.amountVnd - orderRow.discountVnd;
    row.commissionVnd += orderRow.commissionVnd;
    rows.set(key, row);
  }
  return [...rows.values()].sort((a, b) => a.month.localeCompare(b.month));
}

/**
 * Builds the service over a fully mocked PrismaService. The order delegate
 * exposes aggregate/groupBy plus only the small display findMany the overview
 * needs; aggregate results are derived from the same scenario rows so the
 * assertions below still prove every formula.
 */
function makeService(data: ServiceMockData = {}) {
  const orders = data.orders ?? [];
  const prisma = {
    user: { findUnique: jest.fn().mockResolvedValue(data.user ?? { dealerId: null }) },
    dealer: { findUnique: jest.fn().mockResolvedValue(data.dealer === undefined ? DEALER : data.dealer) },
    order: {
      aggregate: jest.fn().mockImplementation(async () => data.orderAggregate ?? aggregateOrders(orders)),
      groupBy: jest.fn().mockImplementation(async () => data.statusGroups ?? groupOrdersByStatus(orders)),
      findMany: jest.fn().mockImplementation(async (args?: { take?: number }) => {
        const sorted = [...orders].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        return typeof args?.take === 'number' ? sorted.slice(0, args.take) : sorted;
      }),
    },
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
    $queryRaw: jest.fn().mockImplementation(async (_strings: TemplateStringsArray, ...values: unknown[]) =>
      data.monthRows ?? aggregateMonths(orders, values[1] as Date, values[2] as Date),
    ),
  } as unknown as PrismaService;
  return { service: new SellingService(prisma), prisma };
}

function rawCalls(prisma: PrismaService): unknown[][] {
  return (prisma.$queryRaw as unknown as jest.Mock).mock.calls;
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

    expect(prisma.order.aggregate).toHaveBeenCalledWith({
      where: { dealerId: 'd1', status: { not: 'CANCELLED' } },
      _sum: { amountVnd: true, discountVnd: true, commissionVnd: true },
    });
    expect(prisma.order.groupBy).toHaveBeenCalledWith({ by: ['status'], where: { dealerId: 'd1' }, _count: { _all: true } });
    expect(prisma.order.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { dealerId: 'd1' }, orderBy: { createdAt: 'desc' }, take: 5 }),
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

  it('keeps recentOrders to the newest five while totals come from the aggregates', async () => {
    const { service, prisma } = makeService({
      orders: [1, 2, 3, 4, 5, 6].map((i) =>
        order(`o${i}`, 'DELIVERED', BigInt(i * 1_000), 0n, 10n, new Date(`2025-06-${String(i).padStart(2, '0')}T08:00:00Z`)),
      ),
    });

    const result = await service.overview(ADMIN, 'd1');

    expect(result.orders.total).toBe(6);
    expect(result.money.gmvVnd).toBe(21_000n);
    expect(result.recentOrders.map((row) => row.id)).toEqual(['o6', 'o5', 'o4', 'o3', 'o2']);
    expect(prisma.order.findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 5 }));
  });

  it('builds overview totals exclusively from aggregate/groupBy plus the bounded display findMany', async () => {
    // The double deliberately rejects the pre-fix take:10_000 row slice. A
    // count of 10_001 proves the grouped total is exact beyond the old cap,
    // and the mocked sums must reach money in full.
    const displayOrder = order('o-display', 'DELIVERED', 1_000n, 0n, 10n, new Date('2025-06-20T09:00:00Z'));
    const displayFindMany = jest.fn().mockImplementation(async (args?: { take?: number }) => {
      if (args?.take !== 5) throw new Error('only the bounded display findMany is available');
      return [displayOrder];
    });
    const prisma = {
      dealer: { findUnique: jest.fn().mockResolvedValue(DEALER) },
      order: {
        aggregate: jest.fn().mockResolvedValue({
          _sum: { amountVnd: 10_001_000_000n, discountVnd: 1_000_000n, commissionVnd: 500_000n },
        }),
        groupBy: jest.fn().mockResolvedValue([{ status: 'DELIVERED', _count: { _all: 10_001 } }]),
        findMany: displayFindMany,
      },
      ledgerEntry: { groupBy: jest.fn().mockResolvedValue([]) },
      payout: { groupBy: jest.fn().mockResolvedValue([]) },
      vehicleUnit: { groupBy: jest.fn().mockResolvedValue([]) },
      testDrive: { count: jest.fn().mockResolvedValue(0) },
    } as unknown as PrismaService;
    const service = new SellingService(prisma);

    const result = await service.overview(ADMIN, 'd1');

    expect(result.orders).toEqual({ total: 10_001, byStatus: { DELIVERED: 10_001 }, depositPaid: 0, delivered: 10_001, cancelled: 0 });
    expect(result.money.gmvVnd).toBe(10_001_000_000n);
    expect(result.money.netRevenueVnd).toBe(10_000_000_000n);
    expect(result.money.commissionVnd).toBe(500_000n);
    expect(result.recentOrders.map((row) => row.id)).toEqual(['o-display']);
    expect(prisma.order.aggregate).toHaveBeenCalledTimes(1);
    expect(prisma.order.groupBy).toHaveBeenCalledTimes(1);
    expect(displayFindMany).toHaveBeenCalledWith(expect.objectContaining({ take: 5 }));
    expect(displayFindMany).not.toHaveBeenCalledWith(expect.objectContaining({ take: 10_000 }));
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

    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    expect(rawCalls(prisma)[0].slice(1)).toEqual([
      'd1',
      new Date('2025-04-01T00:00:00.000Z'),
      new Date('2025-07-01T00:00:00.000Z'),
    ]);
    const sql = (rawCalls(prisma)[0][0] as TemplateStringsArray).join(' ');
    expect(sql).toContain("date_trunc('month'");
    expect(series).toEqual([
      { month: '2025-04', orders: 1, gmvVnd: 1000n, netRevenueVnd: 900n, commissionVnd: 50n },
      { month: '2025-05', orders: 0, gmvVnd: 0n, netRevenueVnd: 0n, commissionVnd: 0n },
      { month: '2025-06', orders: 2, gmvVnd: 5000n, netRevenueVnd: 4800n, commissionVnd: 250n },
    ]);
  });

  it('builds revenue exclusively from $queryRaw, ascending and exact beyond the old row cap', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2025-06-15T10:30:00.000Z'));
    // No order.findMany exists on this double at all: the pre-aggregation
    // implementation cannot even start its take:10_000 slice here.
    const prisma = {
      order: {},
      $queryRaw: jest.fn().mockResolvedValue([
        { month: '2025-05', orders: 2, gmvVnd: 2_000n, netRevenueVnd: 1_900n, commissionVnd: 100n },
        { month: '2025-06', orders: 10_001, gmvVnd: 10_001_000_000n, netRevenueVnd: 10_000_000_000n, commissionVnd: 500_000n },
      ]),
    } as unknown as PrismaService;
    const service = new SellingService(prisma);

    const series = await service.revenue(ADMIN, 'd1', 2);

    expect((prisma.order as never as Record<string, unknown>).findMany).toBeUndefined();
    expect(series.map((row) => row.month)).toEqual(['2025-05', '2025-06']);
    expect(series[1]).toEqual({
      month: '2025-06',
      orders: 10_001,
      gmvVnd: 10_001_000_000n,
      netRevenueVnd: 10_000_000_000n,
      commissionVnd: 500_000n,
    });
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
  });

  it('defaults to a 12-month window and rejects months outside 1..24', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2025-06-15T10:30:00.000Z'));
    const { service, prisma } = makeService();

    await service.revenue(ADMIN, 'd1');
    expect(rawCalls(prisma)[0].slice(1)).toEqual([
      'd1',
      new Date('2024-07-01T00:00:00.000Z'),
      new Date('2025-07-01T00:00:00.000Z'),
    ]);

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

  it('passes the home test-drive delivery fields through to the staff queue unchanged', async () => {
    const { service, prisma } = makeService({ user: { dealerId: 'd-own' } });
    const row = {
      id: 'td-1',
      deliveryMode: 'AT_HOME',
      homeAddress: 'Số 12 ngõ 34 đường Láng',
      homeWard: 'Phường Láng Thượng',
      homeDistrict: 'Quận Đống Đa',
      homeCity: 'Hà Nội',
      slot: { date: new Date('2030-01-01T00:00:00.000Z'), startTime: '09:00' },
      user: { id: 'u1', name: 'Khách A' },
    };
    (prisma.testDrive.findMany as unknown as jest.Mock).mockResolvedValue([row]);

    const drives = await service.listTestDrives(SELLER);

    expect(drives).toHaveLength(1);
    expect(drives[0]).toEqual(expect.objectContaining({
      deliveryMode: 'AT_HOME',
      homeAddress: 'Số 12 ngõ 34 đường Láng',
      homeWard: 'Phường Láng Thượng',
      homeDistrict: 'Quận Đống Đa',
      homeCity: 'Hà Nội',
    }));
    // The root query must keep returning full rows (no select) so future
    // scalar fields keep flowing to the staff UI without a service change.
    const call = (prisma.testDrive.findMany as unknown as jest.Mock).mock.calls[0]?.[0] as { select?: unknown };
    expect(call.select).toBeUndefined();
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
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    expect(rawCalls(prisma)[0][1]).toBe('d-own');
  });
});
