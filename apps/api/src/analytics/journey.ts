import { BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { requireGrowth } from './growth-events';

const DAY_MS = 86_400_000;
/** Events that describe the session/feature rather than a specific vehicle model. */
const MODEL_AGNOSTIC_KINDS = ['session_start', 'finder_start', 'finder_complete', 'finder_step'] as const;
const FILTER_PATTERN = /^[-a-z0-9_]{1,64}$/i;

type EventRow = { id: string; kind: string; createdAt: Date; detail: unknown; model?: string | null };
type Session = { source: string; events: EventRow[] };
const emptyStats = () => ({
  sessions: 0,
  views: 0,
  starts: 0,
  booked: 0,
  bookings: 0,
  orders: 0,
  paid: 0,
  cancellations: 0,
  refunds: 0,
  immature: 0,
});
type Stats = ReturnType<typeof emptyStats>;

/**
 * Session-cohort metrics: a session counts at most once per step, starts must
 * follow a view for the funnel, while top-level bookings include direct
 * bookings that skipped the funnel. Paid attribution is bounded to 7 days
 * after the creating order (`detail.parent`), cancellations and refunds are
 * reported separately. Feature rows are interaction correlations, not causal
 * lift.
 */
export function journeySummary() {
  const total = emptyStats();
  const sources = new Map<string, Stats>();
  const features = new Map<string, Stats>();

  function add({ source, events }: Session, now = Date.now()) {
    const first = (kind: string, after = 0) =>
      events.find((event) => event.kind === kind && +event.createdAt >= after);
    const view = first('vehicle_view');
    const start = view ? first('test_drive_start', +view.createdAt) : undefined;
    const booking = first('test_drive_booked');
    const orders = new Map(
      events.filter((event) => event.kind === 'order_created').map((event) => [event.id, +event.createdAt] as const),
    );
    const paid = events.find((event) => {
      if (event.kind !== 'deposit_paid') return false;
      const parent = (event.detail as { parent?: string } | null)?.parent ?? '';
      const orderCreatedAt = orders.get(parent);
      return (
        orderCreatedAt !== undefined &&
        +event.createdAt >= orderCreatedAt &&
        +event.createdAt - orderCreatedAt <= 7 * DAY_MS
      );
    });

    const row = sources.get(source) ?? emptyStats();
    sources.set(source, row);
    for (const stats of [total, row]) {
      stats.sessions += 1;
      stats.views += Number(Boolean(view));
      stats.starts += Number(Boolean(start));
      stats.booked += Number(Boolean(start && first('test_drive_booked', +start.createdAt)));
      stats.bookings += Number(Boolean(booking));
      stats.orders += Number(orders.size > 0);
      stats.paid += Number(Boolean(paid));
      stats.cancellations += Number(Boolean(first('order_cancelled') || first('booking_cancelled')));
      stats.refunds += Number(Boolean(first('refund_processed')));
      stats.immature += Number([...orders.values()].some((createdAt) => createdAt > now - 7 * DAY_MS));
    }

    const seen = new Set<string>();
    for (const event of events) {
      if (
        [
          'session_start',
          'test_drive_booked',
          'order_created',
          'deposit_paid',
          'order_cancelled',
          'booking_cancelled',
          'refund_processed',
        ].includes(event.kind)
      ) {
        continue;
      }
      const detail = event.detail as { group?: string; result?: string; position?: number; count?: number } | null;
      const key =
        event.kind +
        (detail?.result ? ` · ${detail.result}` : '') +
        (detail?.group ? ` · ${detail.group}` : '') +
        (event.kind === 'finder_step' ? ` ${detail?.position ?? ''}` : '') +
        (event.kind === 'finder_complete' && detail?.count === 0 ? ' · 0 xe' : '');
      if (seen.has(key)) continue;
      seen.add(key);
      const rowStats = features.get(key) ?? emptyStats();
      features.set(key, rowStats);
      rowStats.sessions += 1;
      rowStats.bookings += Number(Boolean(first('test_drive_booked', +event.createdAt)));
      rowStats.paid += Number(Boolean(paid && +paid.createdAt >= +event.createdAt));
    }
  }

  const list = (map: Map<string, Stats>) =>
    Array.from(map, ([name, row]) => ({ name, ...row })).sort((a, b) => b.sessions - a.sessions);

  return {
    add,
    result: () => ({
      total,
      sources: list(sources).slice(0, 100),
      features: list(features),
      sourcesTruncated: sources.size > 100,
    }),
  };
}

/** Vietnam (UTC+7) calendar-day boundary helper; invalid impossible dates are rejected. */
export function period(days: number, end?: string) {
  const last = end ?? new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
  const startOfLast = Date.parse(last + 'T00:00:00+07:00');
  if (
    !/^\d{4}-\d\d-\d\d$/.test(last) ||
    !Number.isFinite(startOfLast) ||
    new Date(startOfLast + 7 * 3_600_000).toISOString().slice(0, 10) !== last
  ) {
    throw new BadRequestException();
  }
  return { gte: new Date(startOfLast - (days - 1) * DAY_MS), lt: new Date(startOfLast + DAY_MS) };
}

type UnlinkedRow = {
  day: string;
  orders: number;
  bookings: number;
  cancellations: number;
  refunds: number;
};

export async function journey(db: PrismaService, days: number, query: Record<string, string>) {
  await requireGrowth(db, 'funnelDashboard');
  for (const key of ['source', 'campaign', 'device', 'model', 'end'] as const) {
    const value = query[key];
    if (value !== undefined && (typeof value !== 'string' || !FILTER_PATTERN.test(value))) {
      throw new BadRequestException();
    }
  }
  if (query.device && !['mobile', 'desktop'].includes(query.device)) throw new BadRequestException();

  const createdAt = period(days, query.end);
  const summary = journeySummary();
  let cursor = '';
  for (;;) {
    const sessions = await db.growthSession.findMany({
      where: {
        createdAt,
        id: { gt: cursor },
        source: query.source,
        campaign: query.campaign?.toUpperCase(),
        device: query.device,
        ...(query.model ? { events: { some: { model: query.model } } } : {}),
      },
      orderBy: { id: 'asc' },
      take: 250,
      select: {
        id: true,
        source: true,
        events: {
          // With a model filter keep model-agnostic session/feature events for
          // the selected cohort, but every outcome event must belong to the model.
          where: query.model
            ? { OR: [{ model: query.model }, { kind: { in: [...MODEL_AGNOSTIC_KINDS] } }] }
            : undefined,
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          select: { id: true, kind: true, detail: true, createdAt: true },
        },
      },
    });
    sessions.forEach((session) => summary.add(session));
    if (sessions.length < 250) break;
    cursor = sessions[sessions.length - 1].id;
  }

  // Unlinked business rows are counted by the Vietnam day the underlying record
  // was created (Status change timestamps are not stored for orders/bookings).
  const unlinkedRows = await db.$queryRaw<UnlinkedRow[]>`
    SELECT day,
           SUM(orders)::int AS orders,
           SUM(bookings)::int AS bookings,
           SUM(cancellations)::int AS cancellations,
           SUM(refunds)::int AS refunds
    FROM (
      SELECT to_char(((o."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, 'YYYY-MM-DD') AS day,
             1 AS orders, 0 AS bookings, 0 AS cancellations, 0 AS refunds
      FROM "Order" o
      WHERE o."createdAt" >= ${createdAt.gte} AND o."createdAt" < ${createdAt.lt}
        AND NOT EXISTS (SELECT FROM "GrowthEvent" e WHERE e.id = 'order_created:' || o.id)
      UNION ALL
      SELECT to_char(((t."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, 'YYYY-MM-DD'),
             0, 1, 0, 0
      FROM "TestDrive" t
      WHERE t."createdAt" >= ${createdAt.gte} AND t."createdAt" < ${createdAt.lt}
        AND NOT EXISTS (SELECT FROM "GrowthEvent" e WHERE e.id = 'test_drive_booked:' || t.id)
      UNION ALL
      SELECT to_char(((o."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, 'YYYY-MM-DD'),
             0, 0, 1, 0
      FROM "Order" o
      WHERE o."createdAt" >= ${createdAt.gte} AND o."createdAt" < ${createdAt.lt}
        AND o.status = 'CANCELLED'
        AND NOT EXISTS (SELECT FROM "GrowthEvent" e WHERE e.id = 'order_cancelled:' || o.id)
      UNION ALL
      SELECT to_char(((t."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, 'YYYY-MM-DD'),
             0, 0, 1, 0
      FROM "TestDrive" t
      WHERE t."createdAt" >= ${createdAt.gte} AND t."createdAt" < ${createdAt.lt}
        AND t.status = 'CANCELLED'
        AND NOT EXISTS (SELECT FROM "GrowthEvent" e WHERE e.id = 'booking_cancelled:' || t.id)
      UNION ALL
      SELECT to_char(((r."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, 'YYYY-MM-DD'),
             0, 0, 0, 1
      FROM "Refund" r
      WHERE r."createdAt" >= ${createdAt.gte} AND r."createdAt" < ${createdAt.lt}
        AND r.status = 'PROCESSED'
        AND NOT EXISTS (SELECT FROM "GrowthEvent" e WHERE e.id = 'refund_processed:' || r.id)
    ) facts
    GROUP BY day
    ORDER BY day
  `;

  const sum = (field: keyof Omit<UnlinkedRow, 'day'>) =>
    unlinkedRows.reduce((totalCount, row) => totalCount + Number(row[field] ?? 0), 0);
  const unlinked = {
    orders: sum('orders'),
    bookings: sum('bookings'),
    cancellations: sum('cancellations'),
    refunds: sum('refunds'),
    byDay: unlinkedRows.map((row) => ({
      day: row.day,
      orders: Number(row.orders ?? 0),
      bookings: Number(row.bookings ?? 0),
      cancellations: Number(row.cancellations ?? 0),
      refunds: Number(row.refunds ?? 0),
    })),
  };

  return {
    ...summary.result(),
    unlinked,
    updatedAt: new Date(),
    from: createdAt.gte,
    toExclusive: createdAt.lt,
  };
}
