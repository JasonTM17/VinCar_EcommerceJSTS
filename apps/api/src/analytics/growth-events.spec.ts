import { BadRequestException, NotFoundException } from '@nestjs/common';
import {
  GROWTH_MAX_DETAIL_VALUE,
  GROWTH_VITAL_METRICS,
  GROWTH_VITAL_RATINGS,
  GrowthController,
  parseGrowth,
} from './growth-events';

const session = 'fcd7aa01-97a4-4859-ae91-b71329ea3570';
const eventId = '11111111-2222-4333-8444-555555555555';
const event = (kind = 'vehicle_view', extra: Record<string, unknown> = {}) => ({
  session,
  events: [{ id: eventId, kind, model: 'lv-a', chat: 'secret text', position: 2, ...extra }],
  source: 'private@example.test',
  medium: 'cpc',
  campaign: 'launch',
  device: 'mobile',
});

describe('parseGrowth', () => {
  it('drops free text, unverified fields and normalizes allowed metadata', () => {
    const parsed = parseGrowth(event());
    expect(parsed.source).toBe('direct');
    expect(parsed.campaign).toBe('LAUNCH');
    expect(parsed.rows[0].detail).toEqual({ position: 2 });
    expect(parsed.rows[0].id).toBe(eventId);
    expect(JSON.stringify(parsed)).not.toContain('secret text');
    expect(JSON.stringify(parsed)).not.toContain('private@example.test');
  });

  it('normalizes session_start to one stable id and ignores client free-form result/group values', () => {
    const parsed = parseGrowth(
      event('session_start', {
        kind: 'session_start',
        id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
        result: 'malicious',
        group: 'hacker',
      }),
    );
    expect(parsed.rows[0].id).toBe('start:' + session);
    expect(parsed.rows[0].detail).toEqual({ position: 2 });
  });

  it.each(['deposit_paid', 'test_drive_booked', 'order_created', 'order_cancelled', ''])(
    'rejects server-only or unknown event kind %s from the browser',
    (kind) => expect(() => parseGrowth(event(kind))).toThrow(BadRequestException),
  );

  it('accepts price-alert return kinds and keeps only allowlisted metadata', () => {
    const parsed = parseGrowth({
      session,
      events: [
        { id: eventId, kind: 'price_alert_open', model: 'lv-5-suv', trimId: 'trim_1', note: 'free text' },
        {
          id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
          kind: 'price_alert_test_drive_click',
          model: 'lv-5-suv',
          trimId: 'trim_1',
          result: 'malicious',
          url: 'https://example.test/?phone=0900000000',
        },
      ],
    });
    expect(parsed.rows.map((row) => row.kind)).toEqual(['price_alert_open', 'price_alert_test_drive_click']);
    expect(parsed.rows[0]).toEqual(expect.objectContaining({ model: 'lv-5-suv', trimId: 'trim_1', detail: {} }));
    expect(parsed.rows[1]).toEqual(expect.objectContaining({ model: 'lv-5-suv', trimId: 'trim_1', detail: {} }));
    expect(JSON.stringify(parsed)).not.toContain('free text');
    expect(JSON.stringify(parsed)).not.toContain('malicious');
    expect(JSON.stringify(parsed)).not.toContain('0900000000');
  });

  it('accepts CTA and voucher experiment kinds with control/variant group and drops unknown groups', () => {
    const parsed = parseGrowth({
      session,
      events: [
        { id: eventId, kind: 'pdp_cta_impression', model: 'lv-5-suv', group: 'variant', note: 'free text' },
        { id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', kind: 'pdp_cta_click', model: 'lv-5-suv', group: 'control' },
        { id: 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff', kind: 'voucher_offer_impression', group: 'variant' },
        { id: 'cccccccc-dddd-4eee-8fff-aaaaaaaaaaaa', kind: 'voucher_offer_click', group: 'hacker' },
      ],
    });
    expect(parsed.rows.map((row) => row.kind)).toEqual([
      'pdp_cta_impression',
      'pdp_cta_click',
      'voucher_offer_impression',
      'voucher_offer_click',
    ]);
    expect(parsed.rows[0]).toEqual(expect.objectContaining({ model: 'lv-5-suv', detail: { group: 'variant' } }));
    expect(parsed.rows[1]).toEqual(expect.objectContaining({ model: 'lv-5-suv', detail: { group: 'control' } }));
    expect(parsed.rows[2].detail).toEqual({ group: 'variant' });
    expect(parsed.rows[3].detail).toEqual({});
    expect(JSON.stringify(parsed)).not.toContain('free text');
    expect(JSON.stringify(parsed)).not.toContain('hacker');
  });

  it('accepts web_vital and mirrors the client allowlist for metric/value/rating', () => {
    expect(GROWTH_VITAL_METRICS).toEqual(['lcp', 'inp', 'cls', 'fcp', 'ttfb']);
    expect(GROWTH_VITAL_RATINGS).toEqual(['good', 'needs_improvement', 'poor']);
    expect(GROWTH_MAX_DETAIL_VALUE).toBe(120000);

    const webVital = (extra: Record<string, unknown>) => ({
      session,
      events: [{ id: eventId, kind: 'web_vital', ...extra }],
    });
    const parsed = parseGrowth({
      session,
      events: [
        {
          id: eventId,
          kind: 'web_vital',
          metric: 'lcp',
          value: 4200,
          rating: 'poor',
          note: 'free text',
          url: 'https://example.test/?phone=0900000000',
        },
        {
          id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
          kind: 'web_vital',
          metric: 'cls',
          value: 300,
          rating: 'poor',
          chat: '0900000000',
        },
      ],
    });
    expect(parsed.rows[0].kind).toBe('web_vital');
    expect(parsed.rows[0].detail).toEqual({ metric: 'lcp', value: 4200, rating: 'poor' });
    expect(parsed.rows[1].detail).toEqual({ metric: 'cls', value: 300, rating: 'poor' });
    expect(JSON.stringify(parsed)).not.toContain('free text');
    expect(JSON.stringify(parsed)).not.toContain('0900000000');

    expect(parseGrowth(webVital({ metric: 'ttfb', value: 120000, rating: 'good' })).rows[0].detail).toEqual({
      metric: 'ttfb',
      value: 120000,
      rating: 'good',
    });
    expect(parseGrowth(webVital({ metric: 'inp', value: 0, rating: 'good' })).rows[0].detail).toEqual({
      metric: 'inp',
      value: 0,
      rating: 'good',
    });
  });

  it('strips unknown web_vital enums, floats, out-of-range values and vital fields on other kinds', () => {
    const webVital = (extra: Record<string, unknown>) => ({
      session,
      events: [{ id: eventId, kind: 'web_vital', ...extra }],
    });
    expect(
      parseGrowth(webVital({ metric: 'evil', value: 100, rating: 'good' })).rows[0].detail,
    ).toEqual({ value: 100, rating: 'good' });
    expect(
      parseGrowth(webVital({ metric: 'lcp', value: 12.5, rating: 'good' })).rows[0].detail,
    ).toEqual({ metric: 'lcp', rating: 'good' });
    expect(
      parseGrowth(webVital({ metric: 'inp', value: -1, rating: 'good' })).rows[0].detail,
    ).toEqual({ metric: 'inp', rating: 'good' });
    expect(
      parseGrowth(webVital({ metric: 'ttfb', value: 120001, rating: 'good' })).rows[0].detail,
    ).toEqual({ metric: 'ttfb', rating: 'good' });
    expect(
      parseGrowth(webVital({ metric: 'fcp', value: 1800, rating: 'excellent' })).rows[0].detail,
    ).toEqual({ metric: 'fcp', value: 1800 });
    expect(
      parseGrowth(webVital({ metric: 'cls', value: '300', rating: 'poor' })).rows[0].detail,
    ).toEqual({ metric: 'cls', rating: 'poor' });
    expect(
      parseGrowth(webVital({ metric: 'unknown', value: 'x', rating: 'bad', phone: '0900000000' })).rows[0].detail,
    ).toEqual({});
    // Vital fields are only recognized on web_vital, never leak into other kinds.
    expect(
      parseGrowth(event('vehicle_view', { metric: 'lcp', value: 100, rating: 'good' })).rows[0].detail,
    ).toEqual({ position: 2 });
  });

  it('bounds batch size, detail counters and event ids', () => {
    const row = event().events[0];
    expect(() => parseGrowth({ session, events: Array(21).fill(row) })).toThrow(BadRequestException);
    expect(parseGrowth(event('finder_result_click', { position: 101 })).rows[0].detail).toEqual({});
    expect(parseGrowth(event('finder_complete', { count: 101, duration: 500 })).rows[0].detail).toEqual({
      position: 2,
      duration: 500,
    });
    expect(() => parseGrowth(event('vehicle_view', { id: 'not-a-uuid' }))).toThrow(BadRequestException);
    expect(() =>
      parseGrowth({
        session,
        events: [
          { id: eventId, kind: 'vehicle_view' },
          { id: eventId, kind: 'finance_calculated' },
        ],
      }),
    ).toThrow(BadRequestException);
  });

  it('requires session_start to be the first event when present and rejects unknown devices as desktop', () => {
    expect(() =>
      parseGrowth({
        session,
        events: [
          { id: eventId, kind: 'vehicle_view' },
          { id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', kind: 'session_start' },
        ],
      }),
    ).toThrow(BadRequestException);
    expect(parseGrowth({ ...event(), device: 'tablet' }).device).toBe('desktop');
    expect(parseGrowth({ ...event(), device: 'mobile' }).device).toBe('mobile');
    expect(parseGrowth(event('vehicle_view', { model: 'bad slug!' })).rows[0].model).toBeNull();
  });
});

describe('GrowthController.ingest', () => {
  function makeDb(options: { enabled?: boolean; campaign?: { code: string } | null; active?: number } = {}) {
    const tx = {
      growthSession: {
        createMany: jest.fn().mockResolvedValue({ count: 1 }),
        updateMany: jest.fn().mockResolvedValue({ count: options.active ?? 1 }),
      },
      growthEvent: { createMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    const db = {
      featureFlag: {
        findUnique: jest.fn().mockResolvedValue({ enabled: options.enabled ?? true }),
      },
      marketingCampaign: {
        findUnique: jest.fn().mockResolvedValue(options.campaign ?? null),
      },
      $transaction: jest.fn(async (fn: (client: unknown) => Promise<unknown>) => fn(tx)),
    };
    return { db, tx };
  }

  it('fails closed with 404 when growthEvents is disabled and writes nothing', async () => {
    const { db, tx } = makeDb({ enabled: false });
    const controller = new GrowthController(db as never);
    await expect(controller.ingest(event())).rejects.toBeInstanceOf(NotFoundException);
    expect(db.marketingCampaign.findUnique).not.toHaveBeenCalled();
    expect(tx.growthEvent.createMany).not.toHaveBeenCalled();
  });

  it('keeps a session without a known campaign and records only verified campaign codes', async () => {
    const { db, tx } = makeDb({ campaign: null });
    const controller = new GrowthController(db as never);
    await expect(controller.ingest(event())).resolves.toEqual({ ok: true });
    expect(tx.growthSession.createMany).not.toHaveBeenCalled(); // no session_start first
    expect(tx.growthSession.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: session, lastSeen: expect.objectContaining({ gte: expect.any(Date) }) }),
      }),
    );

    const verified = makeDb({ campaign: { code: 'LAUNCH' } });
    const start = new GrowthController(verified.db as never);
    await start.ingest(event('session_start'));
    expect(verified.tx.growthSession.createMany).toHaveBeenCalledWith({
      data: [expect.objectContaining({ id: session, campaign: 'LAUNCH', device: 'mobile', source: 'direct' })],
      skipDuplicates: true,
    });
  });

  it('rotates expired sessions instead of accepting events into an inactive id', async () => {
    const { db } = makeDb({ active: 0 });
    const controller = new GrowthController(db as never);
    await expect(controller.ingest(event())).rejects.toBeInstanceOf(BadRequestException);
  });

  it('is idempotent through createMany skipDuplicates with the same event id', async () => {
    const { db, tx } = makeDb();
    const controller = new GrowthController(db as never);
    await controller.ingest(event());
    await controller.ingest(event());
    expect(tx.growthEvent.createMany).toHaveBeenCalledWith({
      data: [expect.objectContaining({ id: eventId, sessionId: session, kind: 'vehicle_view' })],
      skipDuplicates: true,
    });
  });
});
