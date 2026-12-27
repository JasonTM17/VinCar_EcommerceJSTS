import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { DealerScorecardController } from './dealer-scorecard.controller';
import {
  DEALER_SCORECARD_CSV_HEADER,
  DealerScorecardService,
  dealerScoreBand,
  dealerScorecardCsv,
  type DealerScorecardDealer,
  type DealerScorecardResponse,
} from './dealer-scorecard.service';

const NOW = new Date('2026-06-01T00:00:00.000Z');
const DAY = 86_400_000;
const daysAgo = (days: number) => new Date(NOW.getTime() - days * DAY);

type DealerRowT = { id: string; name: string; province: string; city: string; status: string };
type OrderGroupRow = {
  dealerId: string;
  status: string;
  _count?: { _all: number };
  _sum?: { amountVnd?: bigint | null; depositVnd?: bigint | null };
};
type CountGroupRow = { dealerId: string; status: string; _count?: { _all: number } };
type OverdueGroupRow = { dealerId: string; _count?: { _all: number } };
type UnitRow = { dealerId: string; status: string; createdAt: Date; trim: { basePriceVnd: bigint } | null };

function dealer(overrides: Partial<DealerRowT> & { id: string }): DealerRowT {
  return {
    name: overrides.id,
    province: 'Hồ Chí Minh',
    city: 'TP. Hồ Chí Minh',
    status: 'ACTIVE',
    ...overrides,
  };
}

function orderGroup(
  dealerId: string,
  status: string,
  count: number,
  amountVnd: bigint,
  depositVnd = 0n,
): OrderGroupRow {
  return { dealerId, status, _count: { _all: count }, _sum: { amountVnd, depositVnd } };
}

function countGroup(dealerId: string, status: string, count: number): CountGroupRow {
  return { dealerId, status, _count: { _all: count } };
}

function makePrisma(
  data: {
    dealers?: DealerRowT[];
    orderGroups?: OrderGroupRow[];
    testDriveGroups?: CountGroupRow[];
    serviceGroups?: CountGroupRow[];
    overdueGroups?: OverdueGroupRow[];
    units?: UnitRow[];
  } = {},
) {
  const dealerFindMany = jest.fn().mockResolvedValue(data.dealers ?? []);
  const orderGroupBy = jest.fn().mockResolvedValue(data.orderGroups ?? []);
  const testDriveGroupBy = jest.fn().mockResolvedValue(data.testDriveGroups ?? []);
  const serviceGroupBy = jest.fn().mockImplementation(async (args: { by?: string[] }) =>
    args.by?.includes('status') ? (data.serviceGroups ?? []) : (data.overdueGroups ?? []),
  );
  const vehicleFindMany = jest.fn().mockResolvedValue(data.units ?? []);
  const prisma = {
    dealer: { findMany: dealerFindMany },
    order: { groupBy: orderGroupBy },
    testDrive: { groupBy: testDriveGroupBy },
    serviceAppointment: { groupBy: serviceGroupBy },
    vehicleUnit: { findMany: vehicleFindMany },
  } as unknown as PrismaService;
  return { prisma, dealerFindMany, orderGroupBy, testDriveGroupBy, serviceGroupBy, vehicleFindMany };
}

function emptyResponse(): DealerScorecardResponse {
  return {
    generatedAt: NOW.toISOString(),
    window: { fromIso: daysAgo(30).toISOString(), toIso: NOW.toISOString() },
    staleDays: 90,
    weights: { salesScore: 40, orderHealthScore: 15, leadScore: 15, serviceScore: 15, inventoryScore: 15 },
    definitions: { scoring: 'formula' },
    summary: {
      dealerCount: 0,
      avgScore: 0,
      totalGmvVnd: '0',
      totalOrders: 0,
      bandCounts: { A: 0, B: 0, C: 0, D: 0 },
      topDealerId: null,
      topDealerName: null,
    },
    truncated: false,
    dealers: [],
  };
}

function sampleDealer(overrides: Partial<DealerScorecardDealer> = {}): DealerScorecardDealer {
  return {
    id: 'dealer-a',
    name: 'Showroom A',
    province: 'Hồ Chí Minh',
    city: 'TP. Hồ Chí Minh',
    status: 'ACTIVE',
    metrics: {
      sales: {
        orderCount: 0,
        paidOrderCount: 0,
        deliveredOrderCount: 0,
        cancelledOrderCount: 0,
        gmvVnd: '0',
        deliveredGmvVnd: '0',
        depositCollectedVnd: '0',
        avgOrderValueVnd: '0',
        cancelRateBps: 0,
      },
      testDrives: { total: 0, completed: 0, cancelled: 0, bookedActive: 0, completionRateBps: 0, cancelRateBps: 0 },
      service: { total: 0, completed: 0, cancelled: 0, inProgress: 0, completionRateBps: 0, overdueServiceCount: 0 },
      inventory: { inStock: 0, inTransit: 0, preorder: 0, reserved: 0, allocated: 0, staleCount: 0, inStockValueVnd: '0' },
    },
    scores: {
      salesScore: 0,
      orderHealthScore: 0,
      leadScore: 0,
      serviceScore: 0,
      inventoryScore: 0,
      totalScore: 0,
      band: 'D',
      rank: 1,
    },
    alerts: [],
    ...overrides,
  };
}

describe('DealerScorecardController', () => {
  function setup() {
    const scorecard = jest.fn().mockResolvedValue(emptyResponse());
    const service = { scorecard } as unknown as DealerScorecardService;
    return { controller: new DealerScorecardController(service), scorecard };
  }

  it('denies non-ADMIN roles on both endpoints fail-closed with 403 and never calls the service', async () => {
    const { controller, scorecard } = setup();
    for (const role of ['CUSTOMER', 'SELLER', 'DEALER_MANAGER', '']) {
      expect(() => controller.scorecard({ sub: 'u', role }, '2026-01-01', '2026-01-31')).toThrow(ForbiddenException);
      await expect(controller.scorecardCsv({ sub: 'u', role })).rejects.toThrow(ForbiddenException);
    }
    expect(scorecard).not.toHaveBeenCalled();
  });

  it('forwards validated query fields for ADMIN on the scorecard endpoint', async () => {
    const { controller, scorecard } = setup();
    await expect(controller.scorecard({ sub: 'admin-1', role: 'ADMIN' }, '2026-01-01', '2026-01-31', 'dealer-1', '120')).resolves.toEqual(
      emptyResponse(),
    );
    expect(scorecard).toHaveBeenCalledWith({
      from: '2026-01-01',
      to: '2026-01-31',
      dealerId: 'dealer-1',
      staleDays: '120',
    });
  });

  it('exports the ranked CSV for ADMIN using the same service result', async () => {
    const { controller, scorecard } = setup();
    const response = {
      ...emptyResponse(),
      dealers: [sampleDealer({ name: 'Showroom A' })],
    };
    scorecard.mockResolvedValue(response);
    const csv = await controller.scorecardCsv({ sub: 'admin-1', role: 'ADMIN' }, '2026-01-01', '2026-01-31', undefined, '60');
    expect(scorecard).toHaveBeenCalledWith({
      from: '2026-01-01',
      to: '2026-01-31',
      dealerId: undefined,
      staleDays: '60',
    });
    expect(csv.startsWith(`\uFEFF${DEALER_SCORECARD_CSV_HEADER}`)).toBe(true);
    expect(csv).toContain('1,dealer-a,Showroom A,Hồ Chí Minh,0,D,0,0,0,0,0,0,0,0,');
  });
});

describe('DealerScorecardService validation and windowing', () => {
  it('rejects invalid dates, inverted ranges, over-long windows, bad staleDays and over-long dealerId with 400', async () => {
    const { prisma, dealerFindMany } = makePrisma();
    const service = new DealerScorecardService(prisma);
    const cases: Array<[Record<string, string>, RegExp]> = [
      [{ from: '2026-02-31' }, /from/],
      [{ to: '01/02/2026' }, /to/],
      [{ from: '2026-01-01T00:00:00' }, /from/],
      [{ from: '2026-01-01T25:00:00Z' }, /from/],
      [{ to: '2026-13-01' }, /to/],
      [{ from: '2026-02-01', to: '2026-01-01' }, /from must not be after to/],
      [{ from: '2024-01-01', to: '2025-01-02' }, /window must be at most 366 days/],
      [{ staleDays: '29' }, /staleDays/],
      [{ staleDays: '366' }, /staleDays/],
      [{ staleDays: 'abc' }, /staleDays/],
      [{ staleDays: '90.5' }, /staleDays/],
      [{ staleDays: '-5' }, /staleDays/],
      [{ dealerId: 'x'.repeat(65) }, /dealerId/],
    ];
    for (const [query, message] of cases) {
      await expect(service.scorecard(query, NOW)).rejects.toThrow(BadRequestException);
      await expect(service.scorecard(query, NOW)).rejects.toThrow(message);
    }
    expect(dealerFindMany).not.toHaveBeenCalled();
  });

  it('defaults to the last 30 UTC days ending now and accepts a full 366-day date-only window', async () => {
    const { prisma, dealerFindMany, orderGroupBy } = makePrisma();
    const service = new DealerScorecardService(prisma);
    const result = await service.scorecard({}, NOW);
    expect(result.window).toEqual({
      fromIso: new Date(NOW.getTime() - 30 * DAY).toISOString(),
      toIso: NOW.toISOString(),
    });
    expect(result.staleDays).toBe(90);
    expect(result.generatedAt).toBe(NOW.toISOString());
    expect(result.summary).toEqual({
      dealerCount: 0,
      avgScore: 0,
      totalGmvVnd: '0',
      totalOrders: 0,
      bandCounts: { A: 0, B: 0, C: 0, D: 0 },
      topDealerId: null,
      topDealerName: null,
    });
    expect(result.truncated).toBe(false);
    expect(dealerFindMany).toHaveBeenCalledWith({
      where: { status: 'ACTIVE' },
      select: { id: true, name: true, province: true, city: true, status: true },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      take: 1001,
    });
    expect(orderGroupBy).not.toHaveBeenCalled();

    // 2024 is a leap year: a 366-day inclusive date-only window (Jan 1..Dec 31) stays allowed.
    await expect(service.scorecard({ from: '2024-01-01', to: '2024-12-31' }, NOW)).resolves.toBeDefined();
    // Exact 366-day ISO datetime span is allowed; one millisecond more is rejected.
    await expect(
      service.scorecard({ from: '2024-01-01T00:00:00.000Z', to: '2025-01-01T00:00:00.000Z' }, NOW),
    ).resolves.toBeDefined();
    await expect(
      service.scorecard({ from: '2024-01-01T00:00:00.000Z', to: '2025-01-01T00:00:00.001Z' }, NOW),
    ).rejects.toThrow(BadRequestException);
  });

  it('parses date-only bounds as whole UTC days and keeps ISO datetimes with timezone', async () => {
    const prismaData = { dealers: [dealer({ id: 'd1' })] };
    const { prisma, orderGroupBy } = makePrisma(prismaData);
    const service = new DealerScorecardService(prisma);
    await service.scorecard({ from: '2026-01-01', to: '2026-01-31' }, NOW);
    const dateOnlyWhere = orderGroupBy.mock.calls[0][0].where;
    expect(dateOnlyWhere.createdAt).toEqual({
      gte: new Date('2026-01-01T00:00:00.000Z'),
      lte: new Date('2026-01-31T23:59:59.999Z'),
    });
    expect(dateOnlyWhere.dealerId).toEqual({ in: ['d1'] });

    await service.scorecard({ from: '2026-01-01T08:30:00+07:00', to: '2026-01-02T00:00:00Z' }, NOW);
    const isoWhere = orderGroupBy.mock.calls[1][0].where;
    expect(isoWhere.createdAt).toEqual({
      gte: new Date('2026-01-01T08:30:00+07:00'),
      lte: new Date('2026-01-02T00:00:00Z'),
    });
  });

  it('filters a single dealer by trimmed dealerId regardless of active status', async () => {
    const { prisma, dealerFindMany } = makePrisma({
      dealers: [{ ...dealer({ id: 'd1', name: 'Paused' }), status: 'INACTIVE' }],
    });
    const service = new DealerScorecardService(prisma);
    const result = await service.scorecard({ dealerId: '  d1  ', staleDays: '60' }, NOW);
    expect(dealerFindMany).toHaveBeenCalledWith({
      where: { id: 'd1' },
      select: { id: true, name: true, province: true, city: true, status: true },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      take: 1001,
    });
    expect(result.staleDays).toBe(60);
    expect(result.dealers[0].status).toBe('INACTIVE');
  });
});

describe('DealerScorecardService metrics, scoring and alerts', () => {
  it('returns a zero-activity ACTIVE dealer with zero metrics, D band, NO_ACTIVITY and minimal bounded queries', async () => {
    const { prisma, orderGroupBy, testDriveGroupBy, serviceGroupBy, vehicleFindMany } = makePrisma({
      dealers: [dealer({ id: 'd1', name: 'Empty Dealer' })],
    });
    const service = new DealerScorecardService(prisma);
    const result = await service.scorecard({ from: '2026-05-01', to: '2026-05-31' }, NOW);
    expect(result.dealers).toHaveLength(1);
    const row = result.dealers[0];
    expect(row).toMatchObject({
      id: 'd1',
      name: 'Empty Dealer',
      province: 'Hồ Chí Minh',
      city: 'TP. Hồ Chí Minh',
      status: 'ACTIVE',
    });
    expect(row.metrics).toEqual({
      sales: {
        orderCount: 0,
        paidOrderCount: 0,
        deliveredOrderCount: 0,
        cancelledOrderCount: 0,
        gmvVnd: '0',
        deliveredGmvVnd: '0',
        depositCollectedVnd: '0',
        avgOrderValueVnd: '0',
        cancelRateBps: 0,
      },
      testDrives: { total: 0, completed: 0, cancelled: 0, bookedActive: 0, completionRateBps: 0, cancelRateBps: 0 },
      service: { total: 0, completed: 0, cancelled: 0, inProgress: 0, completionRateBps: 0, overdueServiceCount: 0 },
      inventory: { inStock: 0, inTransit: 0, preorder: 0, reserved: 0, allocated: 0, staleCount: 0, inStockValueVnd: '0' },
    });
    expect(row.scores).toEqual({
      salesScore: 0,
      orderHealthScore: 0,
      leadScore: 0,
      serviceScore: 0,
      inventoryScore: 0,
      totalScore: 0,
      band: 'D',
      rank: 1,
    });
    expect(row.alerts).toEqual([
      { code: 'NO_ACTIVITY', severity: 'INFO', message: 'Không có đơn hàng, lái thử hay bảo dưỡng trong kỳ.' },
    ]);
    expect(result.summary).toEqual({
      dealerCount: 1,
      avgScore: 0,
      totalGmvVnd: '0',
      totalOrders: 0,
      bandCounts: { A: 0, B: 0, C: 0, D: 1 },
      topDealerId: 'd1',
      topDealerName: 'Empty Dealer',
    });

    const window = {
      gte: new Date('2026-05-01T00:00:00.000Z'),
      lte: new Date('2026-05-31T23:59:59.999Z'),
    };
    expect(orderGroupBy).toHaveBeenCalledWith({
      by: ['dealerId', 'status'],
      where: { dealerId: { in: ['d1'] }, createdAt: window },
      _count: { _all: true },
      _sum: { amountVnd: true, depositVnd: true },
    });
    expect(testDriveGroupBy).toHaveBeenCalledWith({
      by: ['dealerId', 'status'],
      where: { dealerId: { in: ['d1'] }, createdAt: window },
      _count: { _all: true },
    });
    expect(serviceGroupBy).toHaveBeenCalledWith({
      by: ['dealerId', 'status'],
      where: { dealerId: { in: ['d1'] }, createdAt: window },
      _count: { _all: true },
    });
    expect(serviceGroupBy).toHaveBeenCalledWith({
      by: ['dealerId'],
      where: {
        dealerId: { in: ['d1'] },
        scheduledAt: { lt: NOW },
        status: { in: ['BOOKED', 'CONFIRMED', 'IN_SERVICE'] },
      },
      _count: { _all: true },
    });
    expect(vehicleFindMany).toHaveBeenCalledWith({
      where: { dealerId: { in: ['d1'] }, status: { not: 'SOLD' } },
      orderBy: [{ dealerId: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      take: 5001,
      select: {
        dealerId: true,
        status: true,
        createdAt: true,
        trim: { select: { basePriceVnd: true } },
      },
    });
  });

  it('sums order money exactly with BigInt and derives sales metrics without float loss', async () => {
    const gmvExpected = 10_000_000_300_000_001n;
    const deliveredExpected = 1_000_000_000_000_000n;
    const depositExpected = 1_000_000_000_000_001n;
    const { prisma } = makePrisma({
      dealers: [dealer({ id: 'd1' })],
      orderGroups: [
        orderGroup('d1', 'DEPOSIT_PAID', 1, 9_000_000_000_000_001n, 900_000_000_000_001n),
        orderGroup('d1', 'DELIVERED', 1, deliveredExpected, 100_000_000_000_000n),
        orderGroup('d1', 'CANCELLED', 1, 400_000_000n, 0n),
        orderGroup('d1', 'PENDING_DEPOSIT', 1, 300_000_000n, 0n),
      ],
    });
    const service = new DealerScorecardService(prisma);
    const result = await service.scorecard({ from: '2026-05-01', to: '2026-05-31' }, NOW);
    const sales = result.dealers[0].metrics.sales;
    expect(sales).toEqual({
      orderCount: 4,
      paidOrderCount: 2,
      deliveredOrderCount: 1,
      cancelledOrderCount: 1,
      gmvVnd: gmvExpected.toString(),
      deliveredGmvVnd: deliveredExpected.toString(),
      depositCollectedVnd: depositExpected.toString(),
      avgOrderValueVnd: (gmvExpected / 3n).toString(),
      cancelRateBps: 2500,
    });
    expect(result.summary.totalGmvVnd).toBe(gmvExpected.toString());
    expect(result.summary.totalOrders).toBe(4);
  });

  it('computes weighted component scores, bands, ranks and inventory value edge cases', async () => {
    const { prisma } = makePrisma({
      dealers: [
        dealer({ id: 'dA', name: 'Alpha' }),
        dealer({ id: 'dB', name: 'Beta' }),
        dealer({ id: 'dC', name: 'Gamma' }),
      ],
      orderGroups: [
        orderGroup('dA', 'DELIVERED', 4, 4_000_000_000n),
        orderGroup('dA', 'CANCELLED', 1, 1_000_000_000n),
        orderGroup('dB', 'DELIVERED', 2, 2_000_000_000n),
        orderGroup('dC', 'DELIVERED', 1, 1_000_000_000n),
      ],
      testDriveGroups: [
        countGroup('dA', 'COMPLETED', 3),
        countGroup('dA', 'CANCELLED', 1),
        countGroup('dA', 'CONFIRMED', 2),
        countGroup('dB', 'CANCELLED', 1),
      ],
      serviceGroups: [
        countGroup('dC', 'COMPLETED', 4),
        countGroup('dC', 'CANCELLED', 1),
        countGroup('dC', 'IN_SERVICE', 1),
      ],
      overdueGroups: [{ dealerId: 'dC', _count: { _all: 3 } }],
      units: [
        { dealerId: 'dA', status: 'IN_STOCK', createdAt: daysAgo(5), trim: { basePriceVnd: 700_000_000n } },
        { dealerId: 'dA', status: 'IN_STOCK', createdAt: daysAgo(6), trim: { basePriceVnd: 700_000_000n } },
        { dealerId: 'dA', status: 'IN_STOCK', createdAt: daysAgo(7), trim: { basePriceVnd: 700_000_000n } },
        { dealerId: 'dA', status: 'IN_STOCK', createdAt: daysAgo(8), trim: { basePriceVnd: 700_000_000n } },
        { dealerId: 'dA', status: 'IN_TRANSIT', createdAt: daysAgo(1), trim: { basePriceVnd: 1n } },
        { dealerId: 'dB', status: 'IN_STOCK', createdAt: daysAgo(1), trim: { basePriceVnd: 500_000_000n } },
        { dealerId: 'dB', status: 'IN_STOCK', createdAt: daysAgo(200), trim: { basePriceVnd: 500_000_000n } },
        { dealerId: 'dB', status: 'RESERVED', createdAt: daysAgo(1), trim: null },
      ],
    });
    const service = new DealerScorecardService(prisma);
    const result = await service.scorecard({ from: '2026-05-01', to: '2026-05-31' }, NOW);

    const [first, second, third] = result.dealers;
    expect(first.id).toBe('dA');
    expect(first.scores).toEqual({
      salesScore: 40,
      orderHealthScore: 12,
      leadScore: 8,
      serviceScore: 0,
      inventoryScore: 15,
      totalScore: 75,
      band: 'B',
      rank: 1,
    });
    expect(first.metrics.sales).toMatchObject({
      orderCount: 5,
      cancelledOrderCount: 1,
      cancelRateBps: 2000,
      gmvVnd: '4000000000',
    });
    expect(first.metrics.testDrives).toEqual({
      total: 6,
      completed: 3,
      cancelled: 1,
      bookedActive: 2,
      completionRateBps: 5000,
      cancelRateBps: 1667,
    });
    expect(first.metrics.inventory).toMatchObject({ inStock: 4, inTransit: 1, staleCount: 0, inStockValueVnd: '2800000000' });
    expect(first.alerts).toEqual([]);

    expect(second.id).toBe('dB');
    expect(second.scores).toEqual({
      salesScore: 20,
      orderHealthScore: 15,
      leadScore: 0,
      serviceScore: 0,
      inventoryScore: 8,
      totalScore: 43,
      band: 'D',
      rank: 2,
    });
    expect(second.metrics.inventory).toMatchObject({ inStock: 2, reserved: 1, staleCount: 1, inStockValueVnd: '1000000000' });
    expect(second.metrics.testDrives).toMatchObject({ total: 1, completed: 0, cancelled: 1, cancelRateBps: 10000 });
    expect(second.alerts.map((alert) => alert.code)).toEqual(['STALE_INVENTORY']);

    expect(third.id).toBe('dC');
    // Service base = round(15 * 4 / 6) = 10; overdue penalty = min(10, 3 * 2) = 6 -> 4.
    expect(third.scores).toEqual({
      salesScore: 10,
      orderHealthScore: 15,
      leadScore: 0,
      serviceScore: 4,
      inventoryScore: 0,
      totalScore: 29,
      band: 'D',
      rank: 3,
    });
    expect(third.metrics.service).toEqual({
      total: 6,
      completed: 4,
      cancelled: 1,
      inProgress: 1,
      completionRateBps: 6667,
      overdueServiceCount: 3,
    });
    expect(third.alerts.map((alert) => alert.code)).toEqual(['OVERDUE_SERVICE']);

    expect(result.summary).toEqual({
      dealerCount: 3,
      avgScore: 49,
      totalGmvVnd: '7000000000',
      totalOrders: 8,
      bandCounts: { A: 0, B: 1, C: 0, D: 2 },
      topDealerId: 'dA',
      topDealerName: 'Alpha',
    });
  });

  it('maps band thresholds exactly (A >= 80, B >= 65, C >= 50, D < 50)', () => {
    expect(dealerScoreBand(100)).toBe('A');
    expect(dealerScoreBand(80)).toBe('A');
    expect(dealerScoreBand(79)).toBe('B');
    expect(dealerScoreBand(65)).toBe('B');
    expect(dealerScoreBand(64)).toBe('C');
    expect(dealerScoreBand(50)).toBe('C');
    expect(dealerScoreBand(49)).toBe('D');
    expect(dealerScoreBand(0)).toBe('D');
  });

  it('breaks score ties by GMV descending and then dealer name ascending', async () => {
    const { prisma } = makePrisma({
      dealers: [
        dealer({ id: 'z', name: 'Zeta' }),
        dealer({ id: 'b', name: 'Beta' }),
        dealer({ id: 'a', name: 'Alpha' }),
      ],
      orderGroups: [
        orderGroup('z', 'DELIVERED', 1, 1_000_000_000n),
        orderGroup('z', 'CANCELLED', 1, 0n),
        orderGroup('a', 'DELIVERED', 1, 500_000_000n),
        orderGroup('b', 'DELIVERED', 1, 500_000_000n),
      ],
      serviceGroups: [
        countGroup('a', 'COMPLETED', 6),
        countGroup('a', 'CANCELLED', 1),
        countGroup('b', 'COMPLETED', 6),
        countGroup('b', 'CANCELLED', 1),
      ],
    });
    const service = new DealerScorecardService(prisma);
    const result = await service.scorecard({ from: '2026-05-01', to: '2026-05-31' }, NOW);
    expect(result.dealers.map((row) => [row.id, row.scores.totalScore, row.scores.rank])).toEqual([
      ['z', 48, 1],
      ['a', 48, 2],
      ['b', 48, 3],
    ]);
    expect(result.summary.topDealerId).toBe('z');
  });

  it('keeps overdue service as current-state (no createdAt bound) and clamps the penalty at zero', async () => {
    const { prisma, serviceGroupBy } = makePrisma({
      dealers: [dealer({ id: 'd1' })],
      serviceGroups: [countGroup('d1', 'COMPLETED', 1)],
      overdueGroups: [{ dealerId: 'd1', _count: { _all: 10 } }],
    });
    const service = new DealerScorecardService(prisma);
    const result = await service.scorecard({ from: '2026-05-01', to: '2026-05-31' }, NOW);
    expect(result.dealers[0].metrics.service).toMatchObject({
      total: 1,
      completed: 1,
      completionRateBps: 10000,
      overdueServiceCount: 10,
    });
    expect(result.dealers[0].scores.serviceScore).toBe(0);
    const overdueCall = serviceGroupBy.mock.calls.find((call) => call[0].by.length === 1);
    expect(overdueCall?.[0].where).toEqual({
      dealerId: { in: ['d1'] },
      scheduledAt: { lt: NOW },
      status: { in: ['BOOKED', 'CONFIRMED', 'IN_SERVICE'] },
    });
    expect(overdueCall?.[0].where).not.toHaveProperty('createdAt');
  });

  it('classifies inventory staleness strictly by age > staleDays, counts null trim value as 0 and all active statuses', async () => {
    const { prisma, vehicleFindMany } = makePrisma({
      dealers: [dealer({ id: 'd1' })],
      units: [
        { dealerId: 'd1', status: 'IN_STOCK', createdAt: new Date(NOW.getTime() - 60 * DAY - 1), trim: { basePriceVnd: 900n } },
        { dealerId: 'd1', status: 'IN_STOCK', createdAt: new Date(NOW.getTime() - 60 * DAY), trim: { basePriceVnd: 500n } },
        { dealerId: 'd1', status: 'IN_STOCK', createdAt: new Date(NOW.getTime() - 100 * DAY), trim: null },
        { dealerId: 'd1', status: 'IN_TRANSIT', createdAt: daysAgo(1), trim: { basePriceVnd: 100n } },
        { dealerId: 'd1', status: 'PREORDER', createdAt: daysAgo(1), trim: null },
        { dealerId: 'd1', status: 'RESERVED', createdAt: daysAgo(1), trim: null },
        { dealerId: 'd1', status: 'ALLOCATED', createdAt: daysAgo(1), trim: null },
      ],
    });
    const service = new DealerScorecardService(prisma);
    const result = await service.scorecard({ from: '2026-05-01', to: '2026-05-31', staleDays: '60' }, NOW);
    expect(result.dealers[0].metrics.inventory).toEqual({
      inStock: 3,
      inTransit: 1,
      preorder: 1,
      reserved: 1,
      allocated: 1,
      staleCount: 2,
      inStockValueVnd: '1400',
    });
    // round(15 * (1 - 2/3)) = round(5) = 5.
    expect(result.dealers[0].scores.inventoryScore).toBe(5);
    expect(vehicleFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        take: 5001,
        where: { dealerId: { in: ['d1'] }, status: { not: 'SOLD' } },
      }),
    );
  });

  it('flags truncated when the inventory or dealer fetch hits its cap', async () => {
    const { prisma, vehicleFindMany } = makePrisma({ dealers: [dealer({ id: 'd1' })] });
    vehicleFindMany.mockResolvedValue(
      Array.from({ length: 5001 }, (_, index) => ({
        dealerId: 'd1',
        status: 'IN_STOCK',
        createdAt: daysAgo(1 + index),
        trim: { basePriceVnd: 1n },
      })),
    );
    const service = new DealerScorecardService(prisma);
    const inventoryTruncated = await service.scorecard({ from: '2026-05-01', to: '2026-05-31' }, NOW);
    expect(inventoryTruncated.truncated).toBe(true);
    expect(inventoryTruncated.dealers[0].metrics.inventory.inStock).toBe(5000);

    const dealerMock = makePrisma({
      dealers: Array.from({ length: 1001 }, (_, index) => dealer({ id: `d${index}`, name: `Dealer ${index}` })),
    });
    const dealerTruncated = await new DealerScorecardService(dealerMock.prisma).scorecard({}, NOW);
    expect(dealerTruncated.truncated).toBe(true);
    expect(dealerTruncated.dealers).toHaveLength(1000);
  });

  it('emits deterministic alert codes with thresholds and ordering', async () => {
    const { prisma } = makePrisma({
      dealers: [
        dealer({ id: 'd1', name: 'Many cancels' }),
        dealer({ id: 'd2', name: 'Two cancels' }),
        dealer({ id: 'd3', name: 'Idle' }),
      ],
      orderGroups: [
        // 1/3 cancelled = 3333 bps >= 3000 with >= 3 orders -> HIGH_ORDER_CANCEL_RATE.
        orderGroup('d1', 'DELIVERED', 2, 1_000n),
        orderGroup('d1', 'CANCELLED', 1, 0n),
        // 2 orders cancelled: orderCount < 3 -> no HIGH_ORDER_CANCEL_RATE.
        orderGroup('d2', 'CANCELLED', 2, 0n),
      ],
      serviceGroups: [countGroup('d1', 'BOOKED', 1)],
      overdueGroups: [{ dealerId: 'd1', _count: { _all: 2 } }],
      units: [{ dealerId: 'd1', status: 'IN_STOCK', createdAt: daysAgo(120), trim: null }],
    });
    const service = new DealerScorecardService(prisma);
    const result = await service.scorecard({ from: '2026-05-01', to: '2026-05-31' }, NOW);
    const byId = new Map(result.dealers.map((row) => [row.id, row]));
    expect(byId.get('d1')?.alerts.map((alert) => alert.code)).toEqual([
      'HIGH_ORDER_CANCEL_RATE',
      'OVERDUE_SERVICE',
      'STALE_INVENTORY',
    ]);
    expect(byId.get('d1')?.alerts[0]).toEqual({
      code: 'HIGH_ORDER_CANCEL_RATE',
      severity: 'WARNING',
      message: 'Tỷ lệ hủy đơn 33.3% (1/3 đơn).',
    });
    expect(byId.get('d1')?.alerts[1]?.message).toBe('2 lịch bảo dưỡng quá hạn chưa hoàn tất.');
    expect(byId.get('d1')?.alerts[2]?.message).toBe('1 xe tồn kho quá 90 ngày.');
    expect(byId.get('d2')?.alerts).toEqual([]);
    expect(byId.get('d3')?.alerts.map((alert) => alert.code)).toEqual(['NO_ACTIVITY']);
  });

  it('returns weights and definitions explaining every score component', async () => {
    const { prisma } = makePrisma();
    const service = new DealerScorecardService(prisma);
    const result = await service.scorecard({}, NOW);
    expect(result.weights).toEqual({
      salesScore: 40,
      orderHealthScore: 15,
      leadScore: 15,
      serviceScore: 15,
      inventoryScore: 15,
    });
    expect(Object.values(result.weights).reduce((sum, value) => sum + value, 0)).toBe(100);
    expect(Object.keys(result.definitions)).toEqual(
      expect.arrayContaining(['window', 'sales', 'testDrives', 'service', 'inventory', 'scoring', 'bands', 'ranking', 'alerts']),
    );
  });
});

describe('dealerScorecardCsv', () => {
  it('writes the ranked header and escapes quotes/newlines while neutralizing spreadsheet formulas', () => {
    const dealerWithAlerts = sampleDealer({
      id: 'dealer-1',
      name: '=HYPERLINK("https://evil","x")',
      province: 'Hồ Chí Minh, "Q1"',
      alerts: [
        { code: 'STALE_INVENTORY', severity: 'WARNING', message: 'x' },
        { code: 'OVERDUE_SERVICE', severity: 'WARNING', message: 'y' },
      ],
      metrics: {
        ...sampleDealer().metrics,
        sales: {
          ...sampleDealer().metrics.sales,
          orderCount: 4,
          cancelledOrderCount: 1,
          gmvVnd: '1000000000',
        },
        testDrives: { ...sampleDealer().metrics.testDrives, total: 3 },
        service: { ...sampleDealer().metrics.service, total: 2, overdueServiceCount: 1 },
        inventory: { ...sampleDealer().metrics.inventory, inStock: 5, staleCount: 2 },
      },
      scores: { ...sampleDealer().scores, totalScore: 75, band: 'B', rank: 1 },
    });
    const plusDealer = sampleDealer({
      id: 'dealer-2',
      name: '+SUM(A1)',
      province: '@cmd',
      scores: { ...sampleDealer().scores, rank: 2 },
    });
    const minusDealer = sampleDealer({
      id: 'dealer-3',
      name: '-2+3',
      province: 'Bình Dương',
      scores: { ...sampleDealer().scores, rank: 3 },
    });
    const csv = dealerScorecardCsv({
      ...emptyResponse(),
      dealers: [dealerWithAlerts, plusDealer, minusDealer],
    });
    const lines = csv.split('\n');
    expect(lines[0]).toBe(DEALER_SCORECARD_CSV_HEADER);
    expect(lines[1]).toBe(
      `1,dealer-1,"'=HYPERLINK(""https://evil"",""x"")","Hồ Chí Minh, ""Q1""",75,B,1000000000,4,1,3,2,1,5,2,STALE_INVENTORY;OVERDUE_SERVICE`,
    );
    expect(lines[1]).toContain("'=HYPERLINK");
    expect(lines[1]).toContain('""Q1""');
    expect(lines[2]).toBe("2,dealer-2,'+SUM(A1),'@cmd,0,D,0,0,0,0,0,0,0,0,");
    expect(lines[3]).toBe("3,dealer-3,'-2+3,Bình Dương,0,D,0,0,0,0,0,0,0,0,");

    const newlineCsv = dealerScorecardCsv({
      ...emptyResponse(),
      dealers: [sampleDealer({ name: 'Line\nBreak' })],
    });
    expect(newlineCsv).toContain('"Line\nBreak"');
  });
});
