import { BadRequestException, ForbiddenException } from '@nestjs/common';

import { AnalyticsController } from './analytics.controller';

import { AnalyticsService } from './analytics.service';

describe('AnalyticsController', () => {
  const dashboard = jest.fn();
  const exportOrders = jest.fn();
  const series = jest.fn();
  const analytics = { dashboard, exportOrders, series } as unknown as AnalyticsService;
  const controller = new AnalyticsController(analytics);

  beforeEach(() => {
    dashboard.mockReset();
    exportOrders.mockReset();
    series.mockReset();
  });

  it.each(['CUSTOMER', 'SELLER', 'DEALER_MANAGER'])('denies %s on every route and reads nothing', async (role) => {
    expect(() => controller.dashboard({ role })).toThrow(ForbiddenException);
    await expect(controller.exportOrders({ role })).rejects.toBeInstanceOf(ForbiddenException);
    expect(() => controller.series({ role }, '30')).toThrow(ForbiddenException);
    expect(dashboard).not.toHaveBeenCalled();
    expect(exportOrders).not.toHaveBeenCalled();
    expect(series).not.toHaveBeenCalled();
  });

  it('serves the dashboard to ADMIN', async () => {
    dashboard.mockResolvedValue({ orders: 3 });
    await expect(controller.dashboard({ role: 'ADMIN' })).resolves.toEqual({ orders: 3 });
    expect(dashboard).toHaveBeenCalled();
  });

  it('serves the series to ADMIN with the default 30 days', async () => {
    series.mockResolvedValue({ days: 30, series: [] });
    await expect(controller.series({ role: 'ADMIN' })).resolves.toEqual({ days: 30, series: [] });
    expect(series).toHaveBeenCalledWith(30);
  });

  it.each([
    ['0', 1],
    ['1', 1],
    ['45', 45],
    ['90', 90],
    ['999', 90],
  ])('clamps days=%s to %i before querying', async (raw, expected) => {
    series.mockResolvedValue({ days: expected });
    await controller.series({ role: 'ADMIN' }, raw);
    expect(series).toHaveBeenCalledWith(expected);
  });

  it('rejects a non-numeric days filter before querying rows', () => {
    expect(() => controller.series({ role: 'ADMIN' }, 'abc')).toThrow(BadRequestException);
    expect(() => controller.series({ role: 'ADMIN' }, '30;drop')).toThrow(BadRequestException);
    expect(() => controller.series({ role: 'ADMIN' }, '-5')).toThrow(BadRequestException);
    expect(series).not.toHaveBeenCalled();
  });

  it('rejects an invalid status filter before querying rows', async () => {
    await expect(controller.exportOrders({ role: 'ADMIN' }, 'drop; table')).rejects.toBeInstanceOf(BadRequestException);
    expect(exportOrders).not.toHaveBeenCalled();
  });

  it('exports a CSV header plus one row per order', async () => {
    exportOrders.mockResolvedValue([
      {
        id: 'o1',
        status: 'DEPOSIT_PAID',
        amountVnd: 900_000_000n,
        depositVnd: 90_000_000n,
        dealerId: 'd1',
        createdAt: new Date('2026-01-02T00:00:00.000Z'),
      },
    ]);
    const csv = await controller.exportOrders({ role: 'ADMIN' }, 'DEPOSIT_PAID');
    // Excel vi-VN needs the UTF-8 BOM in front of the header row.
    expect(csv.startsWith('\uFEFF')).toBe(true);
    const lines = csv.replace(/^\uFEFF/, '').split('\n');
    expect(lines[0]).toBe('order_id,status,amount_vnd,deposit_vnd,dealer_id,created_at');
    expect(lines[1]).toBe('o1,DEPOSIT_PAID,900000000,90000000,d1,2026-01-02T00:00:00.000Z');
    expect(exportOrders).toHaveBeenCalledWith('DEPOSIT_PAID');
  });
});
