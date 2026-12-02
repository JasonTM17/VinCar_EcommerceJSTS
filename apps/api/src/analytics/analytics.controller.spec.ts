import { BadRequestException, ForbiddenException } from '@nestjs/common';

import { AnalyticsController } from './analytics.controller';

import { AnalyticsService } from './analytics.service';

describe('AnalyticsController', () => {
  const dashboard = jest.fn();
  const exportOrders = jest.fn();
  const analytics = { dashboard, exportOrders } as unknown as AnalyticsService;
  const controller = new AnalyticsController(analytics);

  beforeEach(() => {
    dashboard.mockReset();
    exportOrders.mockReset();
  });

  it.each(['CUSTOMER', 'SELLER', 'DEALER_MANAGER'])('denies %s on every route and reads nothing', async (role) => {
    expect(() => controller.dashboard({ role })).toThrow(ForbiddenException);
    await expect(controller.exportOrders({ role })).rejects.toBeInstanceOf(ForbiddenException);
    expect(dashboard).not.toHaveBeenCalled();
    expect(exportOrders).not.toHaveBeenCalled();
  });

  it('serves the dashboard to ADMIN', async () => {
    dashboard.mockResolvedValue({ orders: 3 });
    await expect(controller.dashboard({ role: 'ADMIN' })).resolves.toEqual({ orders: 3 });
    expect(dashboard).toHaveBeenCalled();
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
    const lines = csv.split('\n');
    expect(lines[0]).toBe('order_id,status,amount_vnd,deposit_vnd,dealer_id,created_at');
    expect(lines[1]).toBe('o1,DEPOSIT_PAID,900000000,90000000,d1,2026-01-02T00:00:00.000Z');
    expect(exportOrders).toHaveBeenCalledWith('DEPOSIT_PAID');
  });
});
