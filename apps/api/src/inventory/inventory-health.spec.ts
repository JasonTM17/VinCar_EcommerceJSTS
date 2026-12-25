import { BadRequestException } from '@nestjs/common';
import { buildInventoryHealth, type HealthReservationRow, type HealthUnitRow } from './inventory-health';
import { InventoryService } from './inventory.service';
import { PrismaService } from '../prisma/prisma.service';

const NOW = new Date('2026-06-01T00:00:00.000Z');
const DAY = 86_400_000;
const daysAgo = (days: number) => new Date(NOW.getTime() - days * DAY);

function unit(overrides: Partial<HealthUnitRow> & { id: string; dealerId: string; modelId: string }): HealthUnitRow {
  const dealerNames: Record<string, string> = { dealerA: 'Showroom A', dealerB: 'Showroom B' };
  const modelNames: Record<string, string> = { modelA: 'LV-Sedan S8', modelB: 'LV-SUV V9' };
  return {
    trimId: `trim-${overrides.id}`,
    vin: `VIN-${overrides.id}`,
    status: 'IN_STOCK',
    createdAt: daysAgo(10),
    dealer: { id: overrides.dealerId, name: dealerNames[overrides.dealerId] ?? overrides.dealerId, province: 'HCM' },
    model: { id: overrides.modelId, name: modelNames[overrides.modelId] ?? overrides.modelId, slug: `slug-${overrides.modelId}` },
    trim: { id: `trim-${overrides.id}`, name: 'Plus', basePriceVnd: 800_000_000n },
    ...overrides,
  };
}

function reservation(overrides: Partial<HealthReservationRow> & { id: string }): HealthReservationRow {
  return {
    orderId: `order-${overrides.id}`,
    expiresAt: new Date(NOW.getTime() + 3 * 60 * 60 * 1000),
    createdAt: new Date(NOW.getTime() - 60 * 60 * 1000),
    order: { id: `order-${overrides.id}`, status: 'PENDING_DEPOSIT', dealerId: 'dealerA' },
    vehicleUnit: { id: 'u1', vin: 'VIN-u1', modelId: 'modelA', model: { name: 'LV-Sedan S8' } },
    ...overrides,
  };
}

describe('buildInventoryHealth', () => {
  const units: HealthUnitRow[] = [
    unit({
      id: 'u1',
      dealerId: 'dealerA',
      modelId: 'modelA',
      createdAt: daysAgo(10),
      trim: { id: 't1', name: 'Plus', basePriceVnd: 800_000_000n },
    }),
    unit({
      id: 'u2',
      dealerId: 'dealerA',
      modelId: 'modelB',
      createdAt: daysAgo(45),
      trim: { id: 't2', name: 'Premium', basePriceVnd: 900_000_000n },
    }),
    unit({
      id: 'u3',
      dealerId: 'dealerA',
      modelId: 'modelA',
      createdAt: daysAgo(100),
      trim: { id: 't3', name: 'Plus', basePriceVnd: 1_000_000_000n },
    }),
    unit({ id: 'u4', dealerId: 'dealerA', modelId: 'modelA', status: 'RESERVED', createdAt: daysAgo(5) }),
    unit({
      id: 'u6',
      dealerId: 'dealerB',
      modelId: 'modelB',
      createdAt: daysAgo(200),
      trim: null,
    }),
    unit({ id: 'u7', dealerId: 'dealerB', modelId: 'modelB', status: 'IN_TRANSIT', createdAt: daysAgo(1) }),
  ];
  const statusCounts = [
    { status: 'IN_STOCK', count: 4 },
    { status: 'RESERVED', count: 1 },
    { status: 'IN_TRANSIT', count: 1 },
    { status: 'SOLD', count: 4 },
  ];
  const heldReservations: HealthReservationRow[] = [
    reservation({ id: 'r3' }),
    reservation({ id: 'r1', expiresAt: new Date(NOW.getTime() - 5 * 60_000) }),
    reservation({ id: 'r2', expiresAt: new Date(NOW.getTime() + 30 * 60_000) }),
  ];

  function build(overrides: Partial<Parameters<typeof buildInventoryHealth>[0]> = {}) {
    return buildInventoryHealth({
      now: NOW,
      staleDays: 90,
      units,
      statusCounts,
      reservationCounts: { held: 3, expired: 1, expiringSoon: 1 },
      heldReservations,
      truncated: false,
      ...overrides,
    });
  }

  it('aggregates exact status counts, stock value, aging buckets and stale stock', () => {
    const health = build();
    expect(health.summary.totalUnits).toBe(10);
    expect(health.summary.activeUnits).toBe(6);
    expect(health.summary.byStatus).toMatchObject({
      IN_STOCK: 4,
      IN_TRANSIT: 1,
      PREORDER: 0,
      RESERVED: 1,
      ALLOCATED: 0,
      SOLD: 4,
    });
    expect(health.summary.inStock).toBe(4);
    expect(health.summary.inStockValueVnd).toBe('2700000000');
    expect(health.summary.aging.avgInStockAgeDays).toBe(88.8);
    expect(health.summary.aging.oldestAgeDays).toBe(200);
    expect(health.summary.aging.staleCount).toBe(2);
    expect(health.summary.aging.staleValueVnd).toBe('1000000000');
    expect(health.summary.aging.buckets).toEqual([
      { key: '0_30', label: '0–30 ngày', minDays: 0, maxDays: 30, count: 1, valueVnd: '800000000' },
      { key: '31_60', label: '31–60 ngày', minDays: 31, maxDays: 60, count: 1, valueVnd: '900000000' },
      { key: '61_90', label: '61–90 ngày', minDays: 61, maxDays: 90, count: 0, valueVnd: '0' },
      { key: 'over_90', label: 'Trên 90 ngày', minDays: 91, maxDays: null, count: 2, valueVnd: '1000000000' },
    ]);
  });

  it('builds dealer and model breakdowns sorted by in-stock value with per-group aging', () => {
    const health = build();
    expect(health.byDealer).toEqual([
      {
        dealerId: 'dealerA',
        dealerName: 'Showroom A',
        province: 'HCM',
        inStock: 3,
        inTransit: 0,
        preorder: 0,
        reserved: 1,
        allocated: 0,
        staleCount: 1,
        inStockValueVnd: '2700000000',
        oldestInStockAgeDays: 100,
        avgInStockAgeDays: 51.7,
      },
      {
        dealerId: 'dealerB',
        dealerName: 'Showroom B',
        province: 'HCM',
        inStock: 1,
        inTransit: 1,
        preorder: 0,
        reserved: 0,
        allocated: 0,
        staleCount: 1,
        inStockValueVnd: '0',
        oldestInStockAgeDays: 200,
        avgInStockAgeDays: 200,
      },
    ]);
    expect(health.byModel.map((row) => [row.modelId, row.inStock, row.inStockValueVnd, row.staleCount])).toEqual([
      ['modelA', 2, '1800000000', 1],
      ['modelB', 2, '900000000', 1],
    ]);
  });

  it('returns the oldest in-stock units first, capped at 20', () => {
    const health = build();
    expect(health.agingUnits.map((row) => [row.id, row.ageDays, row.valueVnd])).toEqual([
      ['u6', 200, '0'],
      ['u3', 100, '1000000000'],
      ['u2', 45, '900000000'],
      ['u1', 10, '800000000'],
    ]);
  });

  it('classifies held reservations and derives expiry alerts', () => {
    const health = build();
    expect(health.summary.reservations).toEqual({
      held: 3,
      expired: 1,
      expiringSoon: 1,
      earliestExpiryAt: new Date(NOW.getTime() - 5 * 60_000).toISOString(),
    });
    expect(health.heldReservations.map((row) => [row.id, row.state, row.minutesUntilExpiry])).toEqual([
      ['r1', 'EXPIRED', -5],
      ['r2', 'EXPIRING_SOON', 30],
      ['r3', 'ACTIVE', 180],
    ]);
    expect(health.alerts.map((alert) => [alert.code, alert.severity, alert.count])).toEqual([
      ['EXPIRED_HOLDS', 'CRITICAL', 1],
      ['EXPIRING_HOLDS', 'WARNING', 1],
      ['STALE_STOCK', 'WARNING', 2],
    ]);
    expect(health.alerts.find((alert) => alert.code === 'STALE_STOCK')?.valueVnd).toBe('1000000000');
  });

  it('honors a custom stale threshold, escalates large stale piles and flags truncation', () => {
    const fiveStale = Array.from({ length: 5 }, (_, index) =>
      unit({ id: `s${index}`, dealerId: 'dealerA', modelId: 'modelA', createdAt: daysAgo(65) }),
    );
    const health = build({
      staleDays: 60,
      units: fiveStale,
      statusCounts: [{ status: 'IN_STOCK', count: 5 }],
      truncated: true,
      reservationCounts: { held: 0, expired: 0, expiringSoon: 0 },
      heldReservations: [],
    });
    expect(health.summary.aging.staleCount).toBe(5);
    expect(health.alerts.find((alert) => alert.code === 'STALE_STOCK')?.severity).toBe('CRITICAL');
    expect(health.alerts.find((alert) => alert.code === 'TRUNCATED')).toMatchObject({ severity: 'INFO', count: 5 });
    expect(health.summary.reservations.earliestExpiryAt).toBeNull();
    expect(health.heldReservations).toEqual([]);
  });
});

describe('InventoryService.inventoryHealth', () => {
  function makeService() {
    const vehicleUnitGroupBy = jest.fn().mockResolvedValue([
      { status: 'IN_STOCK', _count: { _all: 1 } },
      { status: 'SOLD', _count: { _all: 2 } },
    ]);
    const vehicleUnitFindMany = jest.fn().mockResolvedValue([
      {
        id: 'u1',
        dealerId: 'dealer-hcm',
        modelId: 'model-1',
        trimId: 'trim-1',
        vin: 'VIN-1',
        status: 'IN_STOCK',
        createdAt: new Date(Date.now() - 150 * DAY),
        dealer: { id: 'dealer-hcm', name: 'Showroom HCM', province: 'HCM' },
        model: { id: 'model-1', name: 'LV-Sedan S8', slug: 'lv-sedan-s8' },
        trim: { id: 'trim-1', name: 'Eco', basePriceVnd: 500_000_000n },
      },
    ]);
    const reservationCount = jest
      .fn()
      .mockResolvedValueOnce(3)
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(1);
    const reservationFindMany = jest.fn().mockResolvedValue([]);
    const prisma = {
      vehicleUnit: { groupBy: vehicleUnitGroupBy, findMany: vehicleUnitFindMany },
      inventoryReservation: { count: reservationCount, findMany: reservationFindMany },
    } as unknown as PrismaService;
    const service = new InventoryService(prisma, {} as never, {} as never, {} as never);
    return { service, vehicleUnitGroupBy, vehicleUnitFindMany, reservationCount, reservationFindMany };
  }

  it('queries active units oldest-first and passes exact reservation counts to the builder', async () => {
    const { service, vehicleUnitGroupBy, vehicleUnitFindMany, reservationCount, reservationFindMany } = makeService();
    const health = await service.inventoryHealth({});
    expect(vehicleUnitGroupBy).toHaveBeenCalledWith({ by: ['status'], where: {}, _count: { _all: true } });
    expect(vehicleUnitFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: { not: 'SOLD' } },
        orderBy: { createdAt: 'asc' },
        take: 5001,
      }),
    );
    expect(reservationCount).toHaveBeenCalledTimes(3);
    expect(reservationFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: 'HELD' },
        orderBy: { expiresAt: 'asc' },
        take: 50,
      }),
    );
    expect(health.summary.inStock).toBe(1);
    expect(health.summary.inStockValueVnd).toBe('500000000');
    expect(health.summary.aging.staleCount).toBe(1);
    expect(health.summary.reservations).toMatchObject({ held: 3, expired: 1, expiringSoon: 1 });
    expect(health.alerts.map((alert) => alert.code)).toEqual(['EXPIRED_HOLDS', 'EXPIRING_HOLDS', 'STALE_STOCK']);
    expect(health.byDealer[0]).toMatchObject({ dealerId: 'dealer-hcm', inStock: 1, avgInStockAgeDays: 150 });
  });

  it('scopes units and reservations by dealerId and honors custom staleDays', async () => {
    const { service, vehicleUnitFindMany, reservationFindMany } = makeService();
    const health = await service.inventoryHealth({ dealerId: ' dealer-hcm ', staleDays: '120' });
    expect(vehicleUnitFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { dealerId: 'dealer-hcm', status: { not: 'SOLD' } } }),
    );
    expect(reservationFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { status: 'HELD', order: { dealerId: 'dealer-hcm' } } }),
    );
    expect(health.staleDays).toBe(120);
    expect(health.summary.aging.staleCount).toBe(1);
  });

  it.each(['abc', '0', '29', '366', '1.5'])('rejects invalid staleDays %s before querying', async (staleDays) => {
    const { service, vehicleUnitGroupBy } = makeService();
    await expect(service.inventoryHealth({ staleDays })).rejects.toThrow(BadRequestException);
    expect(vehicleUnitGroupBy).not.toHaveBeenCalled();
  });

  it('rejects an oversized dealerId', async () => {
    const { service, vehicleUnitFindMany } = makeService();
    await expect(service.inventoryHealth({ dealerId: 'x'.repeat(65) })).rejects.toThrow(BadRequestException);
    expect(vehicleUnitFindMany).not.toHaveBeenCalled();
  });
});
