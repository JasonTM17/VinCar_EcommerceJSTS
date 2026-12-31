import { BadRequestException, ForbiddenException, RequestMethod } from '@nestjs/common';
import { GUARDS_METADATA, HEADERS_METADATA, METHOD_METADATA } from '@nestjs/common/constants';

import { AuthGuard } from '../auth/auth.guard';
import { ROLES_KEY } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { ANALYTICS_CACHE_CONTROL, AnalyticsController, parseExperimentQuery } from './analytics.controller';

import { AnalyticsService } from './analytics.service';

describe('AnalyticsController', () => {
  const dashboard = jest.fn();
  const exportOrders = jest.fn();
  const series = jest.fn();
  const experiments = jest.fn();
  const analytics = { dashboard, exportOrders, series, experiments } as unknown as AnalyticsService;
  const controller = new AnalyticsController(analytics);

  beforeEach(() => {
    dashboard.mockReset();
    exportOrders.mockReset();
    series.mockReset();
    experiments.mockReset();
  });

  it.each(['CUSTOMER', 'SELLER', 'DEALER_MANAGER'])('denies %s on every route and reads nothing', async (role) => {
    expect(() => controller.dashboard({ role })).toThrow(ForbiddenException);
    await expect(controller.exportOrders({ role })).rejects.toBeInstanceOf(ForbiddenException);
    expect(() => controller.series({ role }, '30')).toThrow(ForbiddenException);
    expect(() => controller.experiments({ role }, {})).toThrow(ForbiddenException);
    expect(dashboard).not.toHaveBeenCalled();
    expect(exportOrders).not.toHaveBeenCalled();
    expect(series).not.toHaveBeenCalled();
    expect(experiments).not.toHaveBeenCalled();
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

  it('denies non-admin experiment requests with any experiment query and reads nothing', () => {
    expect(() =>
      controller.experiments({ role: 'SELLER' }, { experiment: 'pdp_cta', days: '7' }),
    ).toThrow(ForbiddenException);
    expect(experiments).not.toHaveBeenCalled();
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

  it('serves experiments to ADMIN with clamped days and parsed defaults', async () => {
    experiments.mockResolvedValue({ experiment: 'home_resume', days: 7, arms: [] });
    const result = await controller.experiments({ role: 'ADMIN' }, { days: '7' });
    expect(result).toEqual({ experiment: 'home_resume', days: 7, arms: [] });
    expect(experiments).toHaveBeenCalledWith(7, {
      experiment: 'home_resume',
      baselineRate: undefined,
      mdeRelative: 0.1,
      alpha: 0.05,
      power: 0.8,
      end: undefined,
    });
  });

  it('clamps out-of-range days for experiments before querying', async () => {
    experiments.mockResolvedValue({ days: 90 });
    await controller.experiments({ role: 'ADMIN' }, { days: '999' });
    expect(experiments).toHaveBeenCalledWith(90, expect.objectContaining({ experiment: 'home_resume' }));
    experiments.mockResolvedValue({ days: 1 });
    await controller.experiments({ role: 'ADMIN' }, { days: '0' });
    expect(experiments).toHaveBeenCalledWith(1, expect.objectContaining({ experiment: 'home_resume' }));
  });

  it.each(['home_resume', 'pdp_cta', 'voucher_offer'])(
    'sends the allowlisted experiment %s to the service',
    async (experiment) => {
      experiments.mockResolvedValue({ experiment, arms: [] });
      await controller.experiments({ role: 'ADMIN' }, { experiment });
      expect(experiments).toHaveBeenCalledWith(
        30,
        expect.objectContaining({ experiment }),
      );
    },
  );

  it('parses bounded decimals and a validated end day', async () => {
    experiments.mockResolvedValue({ ok: true });
    await controller.experiments(
      { role: 'ADMIN' },
      {
        days: '30',
        experiment: 'home_resume',
        baselineRate: '0.05',
        mdeRelative: '0.25',
        alpha: '0.01',
        power: '0.9',
        end: '2026-12-30',
      },
    );
    expect(experiments).toHaveBeenCalledWith(30, {
      experiment: 'home_resume',
      baselineRate: 0.05,
      mdeRelative: 0.25,
      alpha: 0.01,
      power: 0.9,
      end: '2026-12-30',
    });
  });

  it.each([
    ['unknown experiment', { experiment: 'pricing' }],
    ['baseline 0', { baselineRate: '0' }],
    ['baseline 1', { baselineRate: '1' }],
    ['baseline negative', { baselineRate: '-0.1' }],
    ['baseline junk', { baselineRate: 'abc' }],
    ['baseline exponent', { baselineRate: '1e-2' }],
    ['mde 0', { mdeRelative: '0' }],
    ['mde above bound', { mdeRelative: '2.01' }],
    ['mde junk', { mdeRelative: 'ten-percent' }],
    ['alpha 0', { alpha: '0' }],
    ['alpha 0.5', { alpha: '0.5' }],
    ['alpha junk', { alpha: 'x' }],
    ['power 0.5', { power: '0.5' }],
    ['power 1', { power: '1' }],
    ['variant rate 1 with default mde', { baselineRate: '0.95' }],
    ['variant rate above 1', { baselineRate: '0.8', mdeRelative: '0.5' }],
    ['malformed end date', { end: '2026-2-3' }],
    ['impossible end pattern', { end: '30/12/2026' }],
    ['repeated experiment', { experiment: ['home_resume', 'pricing'] }],
    ['repeated baselineRate', { baselineRate: ['0.05', '0.1'] }],
    ['repeated mdeRelative', { mdeRelative: ['0.1', '0.2'] }],
    ['repeated alpha', { alpha: ['0.05', '0.1'] }],
    ['repeated power', { power: ['0.8', '0.9'] }],
    ['repeated end', { end: ['2026-12-30', '2026-12-29'] }],
    ['object-valued alpha', { alpha: { value: '0.05' } }],
  ])('rejects %s before querying the service', (_label, query) => {
    expect(() => controller.experiments({ role: 'ADMIN' }, query as unknown as Record<string, string>)).toThrow(
      BadRequestException,
    );
    expect(experiments).not.toHaveBeenCalled();
  });

  it('rejects repeated days params on analytics routes before querying while keeping valid journey behavior', () => {
    expect(() => controller.series({ role: 'ADMIN' }, ['7', '30'] as unknown as string)).toThrow(
      BadRequestException,
    );
    expect(series).not.toHaveBeenCalled();

    expect(() =>
      controller.experiments({ role: 'ADMIN' }, { days: ['1', '2'] } as unknown as Record<string, string>),
    ).toThrow(BadRequestException);
    expect(experiments).not.toHaveBeenCalled();

    const journey = jest.fn().mockReturnValue({ ok: true });
    const journeyController = new AnalyticsController({ journey } as unknown as AnalyticsService);
    expect(() =>
      journeyController.journey({ role: 'ADMIN' }, { days: ['1', '2'] } as unknown as Record<string, string>),
    ).toThrow(BadRequestException);
    expect(journey).not.toHaveBeenCalled();

    const query = { days: '7', source: 'fb' };
    expect(journeyController.journey({ role: 'ADMIN' }, query)).toEqual({ ok: true });
    expect(journey).toHaveBeenCalledWith(7, query);
  });

  it('exposes a defensive assertRole for the experiments route (controller guard is not enough)', async () => {
    experiments.mockResolvedValue({});
    const result = await controller.experiments({ role: 'ADMIN' }, {});
    expect(result).toEqual({});
    expect(experiments).toHaveBeenCalledTimes(1);
    expect(() => parseExperimentQuery({ experiment: 'home_resume' })).not.toThrow();
  });

  it('keeps every admin analytics route ADMIN-gated and marks only the JSON reports private-cacheable', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, AnalyticsController)).toEqual(
      expect.arrayContaining([AuthGuard, RolesGuard]),
    );
    expect(Reflect.getMetadata(ROLES_KEY, AnalyticsController)).toEqual(['ADMIN']);
    expect(ANALYTICS_CACHE_CONTROL).toBe('private, no-store');

    for (const handler of [
      AnalyticsController.prototype.dashboard,
      AnalyticsController.prototype.series,
      AnalyticsController.prototype.journey,
      AnalyticsController.prototype.experiments,
    ]) {
      expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(RequestMethod.GET);
      expect(Reflect.getMetadata(HEADERS_METADATA, handler)).toEqual(
        expect.arrayContaining([expect.objectContaining({ name: 'Cache-Control', value: ANALYTICS_CACHE_CONTROL })]),
      );
    }

    // The CSV export keeps its attachment headers and must not be cached as JSON analytics.
    const exportHeaders = (Reflect.getMetadata(HEADERS_METADATA, AnalyticsController.prototype.exportOrders) ?? []) as Array<{
      name: string;
      value: string;
    }>;
    expect(exportHeaders.some((header) => header.name === 'Cache-Control')).toBe(false);
  });
});
