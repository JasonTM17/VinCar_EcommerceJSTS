import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { AnalyticsController } from './analytics.controller';
import { journey, journeySummary, period } from './journey';

const DAY = 86_400_000;
const events = (...kinds: string[]) => {
  const rows = kinds.map((kind, index) => ({
    id: kind + '-' + index,
    kind,
    createdAt: new Date(index + 1),
    detail: {} as { parent?: string },
  }));
  const order = rows.find((row) => row.kind === 'order_created');
  for (const row of rows) {
    if (row.kind === 'deposit_paid' && order) row.detail.parent = order.id;
  }
  return rows;
};

describe('journeySummary', () => {
  it('matches the 10/8/5/3 + 1 direct fixture and separates orders, paid, cancel and refund', () => {
    const summary = journeySummary();
    for (let index = 0; index < 10; index += 1) {
      summary.add({
        source: index < 8 ? 'fb' : 'direct',
        events: events(
          ...(index < 8 ? ['vehicle_view'] : []),
          ...(index < 5 ? ['test_drive_start'] : []),
          ...(index < 3 || index === 8 ? ['test_drive_booked'] : []),
          ...(index < 2 ? ['order_created'] : []),
          ...(index === 0 ? ['deposit_paid', 'deposit_paid'] : []),
          ...(index === 1 ? ['order_cancelled'] : []),
          ...(index === 2 ? ['refund_processed'] : []),
        ),
      });
    }
    const result = summary.result();
    expect(result.total).toMatchObject({
      sessions: 10,
      views: 8,
      starts: 5,
      booked: 3,
      bookings: 4,
      orders: 2,
      paid: 1,
      cancellations: 1,
      refunds: 1,
    });
    // Funnel rates: 3/5 booked after start, 4/10 overall bookings, 1/10 paid.
    expect(result.total.booked / result.total.starts).toBe(0.6);
    expect(result.total.bookings / result.total.sessions).toBe(0.4);
    expect(result.total.paid / result.total.sessions).toBe(0.1);
    expect(result.sources.map((row) => [row.name, row.sessions])).toEqual([
      ['fb', 8],
      ['direct', 2],
    ]);
  });

  it('excludes reversed path and deposits outside the 7-day window', () => {
    const summary = journeySummary();
    const rows = events('test_drive_start', 'vehicle_view', 'test_drive_booked', 'order_created', 'deposit_paid');
    rows[4].createdAt = new Date(8 * DAY);
    summary.add({ source: 'fb', events: rows });
    expect(summary.result().total).toMatchObject({ booked: 0, bookings: 1, paid: 0, orders: 1 });

    const late = journeySummary();
    const valid = events('vehicle_view', 'order_created', 'deposit_paid');
    valid[2].createdAt = new Date(Date.now());
    valid[1].createdAt = new Date(Date.now());
    late.add({ source: 'direct', events: valid });
    expect(late.result().total.paid).toBe(1);
  });

  it('marks immature orders and bounds feature interaction rows to one per session/key', () => {
    const summary = journeySummary();
    const now = Date.now();
    const orderAt = new Date(now - 2 * DAY);
    summary.add(
      {
        source: 'direct',
        events: [
          { id: 'v', kind: 'vehicle_view', createdAt: new Date(now - 3 * DAY), detail: {} },
          { id: 'o', kind: 'order_created', createdAt: orderAt, detail: {} },
          { id: 'f1', kind: 'finder_start', createdAt: new Date(now - 3 * DAY), detail: { result: 'guided' } },
          { id: 'f2', kind: 'finder_start', createdAt: new Date(now - 2 * DAY), detail: { result: 'guided' } },
          { id: 's1', kind: 'finder_step', createdAt: new Date(now - 2 * DAY), detail: { position: 1 } },
          { id: 's2', kind: 'finder_step', createdAt: new Date(now - DAY), detail: { position: 2 } },
        ],
      },
      now,
    );
    const result = summary.result();
    expect(result.total.immature).toBe(1);
    expect(result.features.map((row) => [row.name, row.sessions])).toEqual([
      ['vehicle_view', 1],
      ['finder_start · guided', 1],
      ['finder_step 1', 1],
      ['finder_step 2', 1],
    ]);
  });
});

describe('period', () => {
  it('uses Vietnam day boundaries and rejects impossible dates', () => {
    expect(period(1, '2026-12-30').gte.toISOString()).toBe('2026-12-29T17:00:00.000Z');
    expect(period(30, '2026-12-30')).toEqual({
      gte: new Date('2026-11-30T17:00:00.000Z'),
      lt: new Date('2026-12-30T17:00:00.000Z'),
    });
    expect(() => period(1, '2026-02-30')).toThrow(BadRequestException);
    expect(() => period(1, '2026-2-3')).toThrow(BadRequestException);
  });
});

describe('journey endpoint/service', () => {
  function makeDb() {
    return {
      featureFlag: { findUnique: jest.fn().mockResolvedValue({ enabled: true }) },
      growthSession: { findMany: jest.fn().mockResolvedValue([]) },
      $queryRaw: jest.fn().mockResolvedValue([
        { day: '2026-12-30', orders: 2, bookings: 1, cancellations: 1, refunds: 0 },
      ]),
    };
  }

  it('rejects callers without admin role and validates filters before querying sessions', async () => {
    expect(() => new AnalyticsController({} as never).journey({ role: 'SELLER' } as never, {})).toThrow(
      ForbiddenException,
    );
    const db = makeDb();
    await expect(journey(db as never, 30, { source: 'bad source!' })).rejects.toThrow(BadRequestException);
    await expect(journey(db as never, 30, { device: 'tablet' })).rejects.toThrow(BadRequestException);
    expect(db.growthSession.findMany).not.toHaveBeenCalled();
  });

  it('fails closed when funnelDashboard is disabled', async () => {
    const db = makeDb();
    db.featureFlag.findUnique.mockResolvedValue({ enabled: false });
    await expect(journey(db as never, 30, {})).rejects.toThrow(NotFoundException);
    expect(db.growthSession.findMany).not.toHaveBeenCalled();
  });

  it('applies model/source/campaign filters and returns unlinked totals by Vietnam day', async () => {
    const db = makeDb();
    const report = await journey(db as never, 30, {
      model: 'lv-5-suv',
      source: 'fb',
      campaign: 'launch',
      device: 'mobile',
      end: '2026-12-30',
    });
    const query = db.growthSession.findMany.mock.calls[0][0] as {
      where: { campaign?: string; source?: string; device?: string; events?: unknown };
      select: { events: { where?: { OR?: unknown[] } } };
    };
    expect(query.where).toMatchObject({
      source: 'fb',
      campaign: 'LAUNCH',
      device: 'mobile',
      events: { some: { model: 'lv-5-suv' } },
    });
    expect(query.select.events.where?.OR).toEqual(
      expect.arrayContaining([
        { model: 'lv-5-suv' },
        { kind: { in: ['session_start', 'finder_start', 'finder_complete', 'finder_step'] } },
      ]),
    );
    expect(report.unlinked).toEqual({
      orders: 2,
      bookings: 1,
      cancellations: 1,
      refunds: 0,
      byDay: [{ day: '2026-12-30', orders: 2, bookings: 1, cancellations: 1, refunds: 0 }],
    });
  });
});
