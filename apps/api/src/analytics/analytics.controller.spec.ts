import 'reflect-metadata';
import {
  BadRequestException,
  ExecutionContext,
  ForbiddenException,
  INestApplication,
  RequestMethod,
  UnauthorizedException,
} from '@nestjs/common';
import { GUARDS_METADATA, HEADERS_METADATA, METHOD_METADATA } from '@nestjs/common/constants';
import { Test } from '@nestjs/testing';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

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
    expect(ANALYTICS_CACHE_CONTROL).toBe('private, no-cache');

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

describe('AnalyticsController conditional revalidation (Nest + Express)', () => {
  const dashboard = jest.fn();
  const exportOrders = jest.fn();
  const series = jest.fn();
  const journey = jest.fn();
  const experiments = jest.fn();
  let authState: 'admin' | 'anonymous' | 'customer' = 'admin';
  let app: INestApplication;
  let server: http.Server;

  interface HttpResult {
    status: number;
    headers: http.IncomingHttpHeaders;
    body: string;
  }

  function get(path: string, headers: Record<string, string> = {}): Promise<HttpResult> {
    const { port } = server.address() as AddressInfo;
    return new Promise((resolve, reject) => {
      const req = http.get({ host: '127.0.0.1', port, path, headers }, (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          body += chunk;
        });
        res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
      });
      req.on('error', reject);
    });
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [AnalyticsController],
      providers: [
        {
          provide: AnalyticsService,
          useValue: { dashboard, exportOrders, series, journey, experiments },
        },
      ],
    })
      .overrideGuard(AuthGuard)
      .useValue({
        canActivate: (ctx: ExecutionContext) => {
          if (authState === 'anonymous') throw new UnauthorizedException('Missing token');
          ctx.switchToHttp().getRequest().user = {
            sub: authState === 'admin' ? 'admin-1' : 'customer-1',
            role: authState === 'admin' ? 'ADMIN' : 'CUSTOMER',
          };
          return true;
        },
      })
      .overrideGuard(RolesGuard)
      .useValue({
        canActivate: (ctx: ExecutionContext) => {
          const user = ctx.switchToHttp().getRequest().user as { role?: string } | undefined;
          if (user?.role !== 'ADMIN') throw new ForbiddenException('Admin only');
          return true;
        },
      })
      .compile();

    app = moduleRef.createNestApplication();
    await app.listen(0, '127.0.0.1');
    server = app.getHttpServer();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    authState = 'admin';
    jest.clearAllMocks();
    dashboard.mockResolvedValue({ orders: 3, revenue: 100 });
    series.mockResolvedValue({ days: 30, series: [1, 2, 3] });
    journey.mockResolvedValue({ days: 7, steps: [] });
    experiments.mockResolvedValue({ experiment: 'home_resume', arms: [] });
  });

  it('serves private, no-cache + weak ETag, then 304 for a matching If-None-Match after the handler succeeds', async () => {
    const first = await get('/admin/analytics');
    expect(first.status).toBe(200);
    expect(first.headers['cache-control']).toBe(ANALYTICS_CACHE_CONTROL);
    expect(first.headers['cache-control']).toBe('private, no-cache');
    expect(first.headers.etag).toMatch(/^W\//);
    expect(JSON.parse(first.body)).toEqual({ orders: 3, revenue: 100 });
    expect(dashboard).toHaveBeenCalledTimes(1);

    const revalidated = await get('/admin/analytics', { 'If-None-Match': String(first.headers.etag) });
    expect(revalidated.status).toBe(304);
    expect(revalidated.body).toBe('');
    expect(revalidated.headers['cache-control']).toBe('private, no-cache');
    expect(revalidated.headers.etag).toBe(first.headers.etag);
    // Guards and handler still run before Express converts a fresh 200 into 304.
    expect(dashboard).toHaveBeenCalledTimes(2);
  });

  it('revalidates every JSON analytics route with private, no-cache', async () => {
    for (const [path, body] of [
      ['/admin/analytics/series?days=7', { days: 30, series: [1, 2, 3] }],
      ['/admin/analytics/journey?days=7', { days: 7, steps: [] }],
      ['/admin/analytics/experiments?days=7', { experiment: 'home_resume', arms: [] }],
    ] as const) {
      const first = await get(path);
      expect(first.status).toBe(200);
      expect(first.headers['cache-control']).toBe('private, no-cache');
      expect(JSON.parse(first.body)).toEqual(body);

      const cached = await get(path, { 'If-None-Match': String(first.headers.etag) });
      expect(cached.status).toBe(304);
      expect(cached.body).toBe('');
      expect(cached.headers['cache-control']).toBe('private, no-cache');
    }
  });

  it('returns 200 with the full body for an absent or stale ETag', async () => {
    const first = await get('/admin/analytics');
    expect(first.status).toBe(200);

    const stale = await get('/admin/analytics', { 'If-None-Match': 'W/"stale-etag"' });
    expect(stale.status).toBe(200);
    expect(stale.headers['cache-control']).toBe('private, no-cache');
    expect(JSON.parse(stale.body)).toEqual({ orders: 3, revenue: 100 });

    const absent = await get('/admin/analytics');
    expect(absent.status).toBe(200);
    expect(JSON.parse(absent.body)).toEqual({ orders: 3, revenue: 100 });
  });

  it('returns 200 after a mutation changes the payload even with the old ETag', async () => {
    const first = await get('/admin/analytics');
    dashboard.mockResolvedValue({ orders: 4, revenue: 150 });

    const afterMutation = await get('/admin/analytics', { 'If-None-Match': String(first.headers.etag) });
    expect(afterMutation.status).toBe(200);
    expect(JSON.parse(afterMutation.body)).toEqual({ orders: 4, revenue: 150 });
    expect(afterMutation.headers.etag).not.toBe(first.headers.etag);
  });

  it('never returns 304 for auth, forbidden role, flag-off, or validation errors even with the old ETag', async () => {
    const first = await get('/admin/analytics');
    const etag = String(first.headers.etag);

    authState = 'anonymous';
    const unauthorized = await get('/admin/analytics', { 'If-None-Match': etag });
    expect(unauthorized.status).toBe(401);
    expect(unauthorized.body).not.toBe('');
    expect(unauthorized.headers['cache-control']).toBeUndefined();
    expect(dashboard).toHaveBeenCalledTimes(1);

    authState = 'customer';
    const forbidden = await get('/admin/analytics', { 'If-None-Match': etag });
    expect(forbidden.status).toBe(403);
    expect(forbidden.body).not.toBe('');
    expect(forbidden.headers['cache-control']).toBeUndefined();
    expect(dashboard).toHaveBeenCalledTimes(1);

    authState = 'admin';
    dashboard.mockRejectedValueOnce(new ForbiddenException('Feature disabled'));
    const flagOff = await get('/admin/analytics', { 'If-None-Match': etag });
    expect(flagOff.status).toBe(403);
    expect(flagOff.body).not.toBe('');
    expect(flagOff.headers.etag).not.toBe(etag);

    const validation = await get('/admin/analytics/series?days=abc', { 'If-None-Match': etag });
    expect(validation.status).toBe(400);
    expect(validation.body).not.toBe('');
    expect(series).not.toHaveBeenCalled();
  });

  it('leaves the CSV export without private JSON cache headers', async () => {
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

    const csv = await get('/admin/reports/orders.csv', { 'If-None-Match': 'W/"stale-csv-etag"' });
    expect(csv.status).toBe(200);
    expect(csv.headers['content-disposition']).toBe('attachment; filename="orders.csv"');
    expect(csv.headers['cache-control']).toBeUndefined();
    expect(csv.body.startsWith('\uFEFF')).toBe(true);
    expect(csv.body).toContain('o1,DEPOSIT_PAID,900000000,90000000,d1,2026-01-02T00:00:00.000Z');
  });
});
