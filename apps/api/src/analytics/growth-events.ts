import { BadRequestException, Body, Controller, NotFoundException, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export const growthKeys: string[] = [
  'growthEvents',
  'guidedFinder',
  'costPreview',
  'garageDrafts',
  'priceAlerts',
  'homeResume',
  'funnelDashboard',
];

export const GROWTH_SESSION_IDLE_MS = 30 * 60 * 1000;
export const GROWTH_MAX_BATCH = 20;
export const GROWTH_MAX_DETAIL_POSITION = 100;
export const GROWTH_MAX_DETAIL_DURATION = 3_600_000;
export const GROWTH_MAX_DETAIL_COUNT = 100;
export const GROWTH_MAX_DETAIL_VALUE = 120_000;
export const GROWTH_VITAL_METRICS = ['lcp', 'inp', 'cls', 'fcp', 'ttfb'] as const;
export const GROWTH_VITAL_RATINGS = ['good', 'needs_improvement', 'poor'] as const;

const EVENT_KINDS = new Set([
  'session_start',
  'vehicle_view',
  'showroom_3d_open',
  'finance_calculated',
  'test_drive_start',
  'finder_start',
  'finder_complete',
  'finder_step',
  'finder_result_click',
  'tco_calculated',
  'tco_share',
  'garage_saved',
  'alert_enabled',
  'resume_impression',
  'resume_click',
  'pdp_cta_impression',
  'pdp_cta_click',
  'voucher_offer_impression',
  'voucher_offer_click',
  'price_alert_open',
  'price_alert_test_drive_click',
  'web_vital',
]);
const RESULT_VALUES = new Set([
  'draft',
  'compare',
  'recent',
  'default',
  'guided',
  'text',
  'energy',
  'full',
  'control',
  'personal',
]);
const GROUP_VALUES = new Set(['control', 'personal', 'variant']);
const VITAL_METRIC_VALUES = new Set<string>(GROWTH_VITAL_METRICS);
const VITAL_RATING_VALUES = new Set<string>(GROWTH_VITAL_RATINGS);
const UUID_PATTERN = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const SAFE_TOKEN = /^[a-z][a-z0-9_-]{0,63}$/i;

/** Fail-closed feature gate: unknown/missing/disabled flags reject the surface. */
export async function requireGrowth(db: Prisma.TransactionClient, key: string) {
  const flag = await db.featureFlag.findUnique({ where: { key } }).catch(() => null);
  if (!flag?.enabled) throw new NotFoundException();
}

function safeToken(value: unknown): string {
  return typeof value === 'string' && SAFE_TOKEN.test(value) ? value : '';
}

function detailValue(event: Record<string, unknown>, field: string, max: number): number | undefined {
  const value = event[field];
  return Number.isInteger(value) && (value as number) >= 0 && (value as number) <= max ? (value as number) : undefined;
}

export function parseGrowth(data: unknown) {
  const body = data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : null;
  if (
    !body ||
    typeof body.session !== 'string' ||
    !UUID_PATTERN.test(body.session) ||
    !Array.isArray(body.events) ||
    body.events.length === 0 ||
    body.events.length > GROWTH_MAX_BATCH
  ) {
    throw new BadRequestException();
  }

  const session = body.session;
  const ids = new Set<string>();
  const rows = body.events.map((rawEvent: unknown, index: number) => {
    const event =
      rawEvent && typeof rawEvent === 'object' && !Array.isArray(rawEvent)
        ? (rawEvent as Record<string, unknown>)
        : null;
    const kind = event?.kind;
    if (
      !event ||
      typeof kind !== 'string' ||
      !EVENT_KINDS.has(kind) ||
      typeof event.id !== 'string' ||
      !UUID_PATTERN.test(event.id) ||
      (kind === 'session_start' && index !== 0) ||
      ids.has(event.id)
    ) {
      throw new BadRequestException();
    }
    ids.add(event.id);

    const detail: Record<string, string | number> = {};
    const position = detailValue(event, 'position', GROWTH_MAX_DETAIL_POSITION);
    if (position !== undefined) detail.position = position;
    const duration = detailValue(event, 'duration', GROWTH_MAX_DETAIL_DURATION);
    if (duration !== undefined) detail.duration = duration;
    const count = detailValue(event, 'count', GROWTH_MAX_DETAIL_COUNT);
    if (count !== undefined) detail.count = count;
    if (typeof event.result === 'string' && RESULT_VALUES.has(event.result)) detail.result = event.result;
    if (typeof event.group === 'string' && GROUP_VALUES.has(event.group)) detail.group = event.group;
    if (kind === 'web_vital') {
      // Mirror the client allowlist exactly: only metric/rating enums and an
      // integer value bounded to 0..120000 (CLS in milli-units) survive; free
      // text, floats, out-of-range values and unknown keys are dropped.
      if (typeof event.metric === 'string' && VITAL_METRIC_VALUES.has(event.metric)) detail.metric = event.metric;
      const vitalValue = detailValue(event, 'value', GROWTH_MAX_DETAIL_VALUE);
      if (vitalValue !== undefined) detail.value = vitalValue;
      if (typeof event.rating === 'string' && VITAL_RATING_VALUES.has(event.rating)) detail.rating = event.rating;
    }

    return {
      id: kind === 'session_start' ? `start:${session}` : event.id,
      kind,
      sessionId: session,
      model: safeToken(event.model) || null,
      trimId: safeToken(event.trimId) || null,
      detail,
    } satisfies Prisma.GrowthEventCreateManyInput;
  });

  return {
    id: session,
    rows,
    source: safeToken(body.source) || 'direct',
    medium: safeToken(body.medium),
    campaign: safeToken(body.campaign).toUpperCase(),
    device: body.device === 'mobile' ? 'mobile' : 'desktop',
  };
}

/**
 * Attaches a server-side transaction event to an active, consented session.
 * Missing/expired sessions or a disabled flag keep the commerce transaction
 * intact and leave the event unlinked rather than rejecting the request.
 */
export async function attachGrowth(
  tx: Prisma.TransactionClient,
  sessionId: string | undefined,
  kind: 'order_created' | 'test_drive_booked',
  id: string,
  model: string | null,
  trimId: string | null = null,
) {
  if (!sessionId || !UUID_PATTERN.test(sessionId)) return;
  await tx.$executeRaw`
    INSERT INTO "GrowthEvent"(id, "sessionId", kind, model, "trimId")
    SELECT ${kind + ':' + id}, s.id, ${kind}, coalesce(${model}::text, m.slug), ${trimId}::text
    FROM "GrowthSession" s
    LEFT JOIN "VehicleTrim" t ON t.id = ${trimId}::text
    LEFT JOIN "VehicleModel" m ON m.id = t."modelId"
    WHERE s.id = ${sessionId}
      AND s."lastSeen" > now() - interval '30 minutes'
      AND EXISTS(SELECT FROM "FeatureFlag" WHERE key = 'growthEvents' AND enabled)
    ON CONFLICT (id) DO UPDATE SET
      "sessionId" = EXCLUDED."sessionId",
      model = EXCLUDED.model,
      "trimId" = EXCLUDED."trimId",
      "createdAt" = CURRENT_TIMESTAMP
    WHERE ${kind} = 'test_drive_booked'
  `;
}

@Controller('growth')
export class GrowthController {
  constructor(private readonly db: PrismaService) {}

  @Post('events')
  @Throttle({ default: { limit: 90, ttl: 60_000 } })
  async ingest(@Body() body: unknown) {
    const { id, rows, ...attrs } = parseGrowth(body);
    await requireGrowth(this.db, 'growthEvents');

    // A campaign dimension is only useful when it names a real campaign;
    // unknown/expired/crafted codes are discarded while the rest of the
    // session still records its verified source/medium/device.
    let campaign = attrs.campaign;
    if (campaign) {
      const verified = await this.db.marketingCampaign
        .findUnique({ where: { code: campaign }, select: { code: true } })
        .catch(() => null);
      campaign = verified?.code ?? '';
    }

    await this.db.$transaction(async (tx) => {
      const now = new Date();
      if (rows[0].kind === 'session_start') {
        await tx.growthSession.createMany({
          data: [{ id, ...attrs, campaign }],
          skipDuplicates: true,
        });
      }
      // An existing session is accepted only while it has been active within
      // the last 30 minutes; an expired/reused id must rotate client-side.
      const active = await tx.growthSession.updateMany({
        where: { id, lastSeen: { gte: new Date(now.getTime() - GROWTH_SESSION_IDLE_MS) } },
        data: { lastSeen: now },
      });
      if (!active.count) throw new BadRequestException();
      await tx.growthEvent.createMany({ data: rows, skipDuplicates: true });
    });

    return { ok: true };
  }
}
