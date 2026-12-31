import {journey, period} from "./journey";
import { BadRequestException, Injectable, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { RedisService } from '../common/redis.service';
import { eventBatchCount, MARKETING_EVENT_TYPES, windowedMarketingTotals } from '../marketing/windowed-marketing';
import { PrismaService } from '../prisma/prisma.service';
import { requireGrowth } from './growth-events';
import {
  DEFAULT_ALPHA,
  DEFAULT_MDE_RELATIVE,
  DEFAULT_POWER,
  evaluateExperiment,
  getExperimentDefinition,
  type ExperimentName,
} from './experiments';

export type ExperimentRequestOptions = {
  experiment?: ExperimentName;
  baselineRate?: number;
  mdeRelative?: number;
  alpha?: number;
  power?: number;
  end?: string;
};

type ExperimentArmRow = { groupKey: string; visitors: number | bigint; conversions: number | bigint };

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** No analytics read ever scans an unbounded result set. */
const ROW_LIMIT = 100_000;

/** Rows per keyset page of the orders CSV export — bounded memory per round-trip, never a cap on the total. */
const EXPORT_BATCH_SIZE = 10_000;

/**
 * Short-lived, per-instance in-memory cache for the expensive read-only admin
 * aggregates. Kept deliberately small so an admin refreshing filters reuses
 * the warmed aggregate instead of running the whole parallel query fan-out,
 * while data freshness stays bounded to seconds.
 */
export const ANALYTICS_DASHBOARD_CACHE_TTL_MS = 15_000;
export const ANALYTICS_SERIES_CACHE_TTL_MS = 15_000;
export const ANALYTICS_JOURNEY_CACHE_TTL_MS = 10_000;
export const ANALYTICS_EXPERIMENTS_CACHE_TTL_MS = 10_000;
export const ANALYTICS_CACHE_MAX_ENTRIES = 32;

/** Namespaced Redis keys and invalidation channel shared across replicas. */
export const ANALYTICS_REDIS_CACHE_PREFIX = 'autonova:analytics:cache:v1:';
export const ANALYTICS_REDIS_EPOCH_KEY = `${ANALYTICS_REDIS_CACHE_PREFIX}epoch`;
export const ANALYTICS_REDIS_CACHE_VERSION = 1;
export const ANALYTICS_INVALIDATION_CHANNEL = 'autonova:analytics:invalidate';

const JOURNEY_FILTER_PATTERN = /^[-a-z0-9_]{1,64}$/i;
const REDIS_DATE_MARKER = '__autonovaDate';
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

type CacheEntry = { value: unknown; expiresAt: number; epoch?: string };

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** Defensive copy so a cached response can never be mutated by a caller. */
function cloneCachedValue<T>(value: T): T {
  return structuredClone(value);
}

/**
 * Cached analytics payloads contain Date instances (`journey.updatedAt`,
 * `from`, `toExclusive` on journey/experiments) on top of plain JSON values.
 * Only plain JSON + finite numbers + valid Dates go to Redis; anything else
 * stays local-only so a shared entry can never change the response shape.
 */
function isRedisCacheable(value: unknown, seen = new Set<unknown>()): boolean {
  if (value === null) return true;
  const kind = typeof value;
  if (kind === 'string' || kind === 'boolean') return true;
  if (kind === 'number') return Number.isFinite(value as number);
  if (kind === 'bigint' || kind === 'function' || kind === 'symbol' || kind === 'undefined') return false;
  if (value instanceof Date) return !Number.isNaN(value.getTime());
  if (kind !== 'object') return false;
  if (seen.has(value)) return false;
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      return value.every((item) => item !== undefined && isRedisCacheable(item, seen));
    }
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) return false;
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (key === REDIS_DATE_MARKER || item === undefined) return false;
      if (!isRedisCacheable(item, seen)) return false;
    }
    return true;
  } finally {
    seen.delete(value);
  }
}

function redisCacheKey(epoch: string, key: string): string {
  return `${ANALYTICS_REDIS_CACHE_PREFIX}${epoch}:${key}`;
}

function serializeForRedis(value: unknown): string | null {
  if (!isRedisCacheable(value)) return null;
  try {
    // JSON.stringify calls Date.prototype.toJSON before the replacer, so the
    // original value must be read from the holder (`this[key]`) to tag Dates.
    const envelope = { v: ANALYTICS_REDIS_CACHE_VERSION, data: value };
    return JSON.stringify(envelope, function (this: Record<string, unknown>, key: string, item: unknown) {
      const original = this[key];
      if (original instanceof Date) return { [REDIS_DATE_MARKER]: original.toISOString() };
      return item;
    });
  } catch {
    return null;
  }
}

function deserializeFromRedis<T>(raw: string): T | undefined {
  try {
    const parsed: unknown = JSON.parse(raw, (_key, item: unknown) => {
      if (item && typeof item === 'object' && !Array.isArray(item) && Object.prototype.hasOwnProperty.call(item, REDIS_DATE_MARKER)) {
        const record = item as Record<string, unknown>;
        if (Object.keys(record).length !== 1) throw new Error('malformed date marker');
        const iso = record[REDIS_DATE_MARKER];
        if (typeof iso !== 'string' || !ISO_DATE_PATTERN.test(iso)) throw new Error('malformed date marker');
        const date = new Date(iso);
        if (Number.isNaN(date.getTime()) || date.toISOString() !== iso) throw new Error('invalid date marker');
        return date;
      }
      return item;
    });
    if (!isPlainRecord(parsed)) return undefined;
    const keys = Object.keys(parsed);
    if (keys.length !== 2 || parsed.v !== ANALYTICS_REDIS_CACHE_VERSION || !Object.prototype.hasOwnProperty.call(parsed, 'data')) {
      return undefined;
    }
    // Every cached analytics payload is a JSON object; arrays/strings/null are
    // rejected so a corrupted shared entry can never reach an admin response.
    if (!isPlainRecord(parsed.data)) return undefined;
    return parsed.data as T;
  } catch {
    return undefined;
  }
}

/** Same filter validation `journey()` applies, run before any cache lookup. */
function validateJourneyFilters(query: Record<string, string>) {
  for (const key of ['source', 'campaign', 'device', 'model', 'end'] as const) {
    const value = query[key];
    if (value !== undefined && (typeof value !== 'string' || !JOURNEY_FILTER_PATTERN.test(value))) {
      throw new BadRequestException();
    }
  }
  if (query.device && !['mobile', 'desktop'].includes(query.device)) throw new BadRequestException();
}

function journeyCacheKey(days: number, query: Record<string, string>): string {
  return `journey:${days}:${JSON.stringify([
    query.source ?? null,
    query.campaign ? query.campaign.toUpperCase() : null,
    query.device ?? null,
    query.model ?? null,
    query.end ?? null,
  ])}`;
}

function experimentsCacheKey(
  days: number,
  experiment: string,
  baselineRate: number | undefined,
  mdeRelative: number,
  alpha: number,
  power: number,
  end: string | undefined,
): string {
  return `experiments:${JSON.stringify([
    days,
    experiment,
    baselineRate === undefined ? null : String(baselineRate),
    String(mdeRelative),
    String(alpha),
    String(power),
    end ?? null,
  ])}`;
}

/** UTC calendar day key ('YYYY-MM-DD') so buckets never drift with the server timezone. */
function dayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

type DayCountRow = { day: string; count: number };
type DaySumRow = { day: string; totalVnd: bigint };
type DayOrderRow = { day: string; count: number; revenueVnd?: bigint | null; discountsVnd?: bigint | null };
type DayRefundRow = { day: string; count: number; totalVnd: bigint };
type PreviousTotalsRow = { orderCount: number; revenueVnd: bigint; depositsVnd: bigint; newCustomers: number };
type VehicleGroupRow = { modelName: string; modelSlug: string | null; orders: number; revenueVnd: bigint };

/**
 * Percentage change of `current` against `previous`, rounded to two decimals.
 * A zero previous value has no defensible percentage, so the delta is null
 * instead of a fabricated 0%/100%/Infinity.
 */
function percentDelta(current: bigint, previous: bigint): number | null {
  if (previous === 0n) return null;
  const diff = current - previous;
  const absolute = diff < 0n ? -diff : diff;
  const scaled = (absolute * 10_000n) / previous;
  const remainder = (absolute * 10_000n) % previous;
  const rounded = remainder * 2n >= previous ? scaled + 1n : scaled;
  const value = Number(rounded) / 100;
  if (!Number.isFinite(value)) return null;
  const signed = diff < 0n ? -value : value;
  return signed === 0 ? 0 : signed;
}

@Injectable()
export class AnalyticsService implements OnModuleInit, OnModuleDestroy {
  private readonly cache = new Map<string, CacheEntry>();
  private readonly instanceId = randomUUID();
  private unsubscribe: (() => void) | null = null;
  /** Monotonic generation bumped by every local/remote invalidation. */
  private cacheGeneration = 0;
  private journeyGateSatisfiedPrisma: PrismaService | null = null;

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly redis?: RedisService,
  ) {}

  onModuleInit(): void {
    this.unsubscribe =
      this.redis?.subscribe(ANALYTICS_INVALIDATION_CHANNEL, (message) => {
        let origin: unknown;
        try {
          const parsed = JSON.parse(message) as { origin?: unknown } | null;
          origin = parsed && typeof parsed === 'object' ? parsed.origin : undefined;
        } catch {
          return;
        }
        if (origin === this.instanceId) return;
        this.clearForInvalidation();
      }) ?? null;
  }

  onModuleDestroy(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  /**
   * Explicit shared invalidation: clears this replica's local map, advances the
   * Redis epoch so every replica ignores previously cached shared keys, and
   * notifies peers over pub/sub. There are no production callers wired to
   * mutations today; the 10–15s TTL remains the freshness bound, and callers
   * may invoke this method when an immediate cross-replica flush is required.
   */
  invalidateCache(): void {
    this.cache.clear();
    this.cacheGeneration += 1;
    if (!this.redis) return;
    // Advance the shared epoch before publishing so peers see it immediately.
    this.bumpSharedEpoch();
    this.publishInvalidation();
  }

  private clearForInvalidation(): void {
    this.cache.clear();
    this.cacheGeneration += 1;
    // A peer's message may arrive from a directly simulated channel; bumping
    // the shared epoch here guarantees no replica serves the old epoch's keys.
    this.bumpSharedEpoch();
  }

  private bumpSharedEpoch(): void {
    const client = this.redisClient();
    if (!client) return;
    try {
      const incremented = client.incr(ANALYTICS_REDIS_EPOCH_KEY);
      if (incremented && typeof incremented.catch === 'function') {
        void incremented.catch(() => undefined);
      }
    } catch {
      // Best-effort shared invalidation; Redis unavailability falls back to TTL.
    }
  }

  private publishInvalidation(): void {
    if (!this.redis) return;
    try {
      const published = this.redis.publish(ANALYTICS_INVALIDATION_CHANNEL, JSON.stringify({ origin: this.instanceId }));
      if (published && typeof published.catch === 'function') {
        void published.catch(() => undefined);
      }
    } catch {
      // Best-effort cross-replica notification; never break the caller.
    }
  }

  private readLocalCache<T>(key: string, epoch?: string): T | undefined {
    const entry = this.cache.get(key);
    if (!entry) return undefined;
    if (Date.now() >= entry.expiresAt) {
      this.cache.delete(key);
      return undefined;
    }
    if (epoch !== undefined && entry.epoch !== undefined && entry.epoch !== epoch) {
      this.cache.delete(key);
      return undefined;
    }
    return entry.value as T;
  }

  private redisClient() {
    if (!this.redis) return null;
    try {
      return this.redis.getClient();
    } catch {
      return null;
    }
  }

  private async readRedisEpoch(client: { get(key: string): Promise<string | null> }): Promise<string> {
    const raw = await client.get(ANALYTICS_REDIS_EPOCH_KEY);
    if (raw === null || raw === undefined) return '0';
    const value = typeof raw === 'string' ? raw : String(raw);
    return /^\d+$/.test(value) ? value : '0';
  }

  private async readCache<T>(key: string): Promise<T | undefined> {
    const client = this.redisClient();
    if (!client) return this.readLocalCache<T>(key);
    let epoch: string;
    try {
      epoch = await this.readRedisEpoch(client);
    } catch {
      return this.readLocalCache<T>(key);
    }
    let raw: string | null;
    try {
      raw = await client.get(redisCacheKey(epoch, key));
    } catch {
      return this.readLocalCache<T>(key, epoch);
    }
    if (typeof raw === 'string' && raw.length > 0) {
      const parsed = deserializeFromRedis<T>(raw);
      if (parsed !== undefined) return parsed;
      // Invalid shared payload is treated as a miss: drop the local copy and
      // force a fresh load that overwrites the corrupted entry.
      this.cache.delete(key);
      return undefined;
    }
    return this.readLocalCache<T>(key, epoch);
  }

  private writeLocalCache<T>(key: string, ttlMs: number, value: T, epoch?: string): void {
    const now = Date.now();
    // Drop expired entries first, then evict oldest insertion order so the
    // cache stays strictly bounded even when admins vary filter combinations.
    for (const [entryKey, entry] of this.cache) {
      if (entry.expiresAt <= now) this.cache.delete(entryKey);
    }
    if (this.cache.has(key)) this.cache.delete(key);
    while (this.cache.size >= ANALYTICS_CACHE_MAX_ENTRIES) {
      const oldest = this.cache.keys().next().value as string | undefined;
      if (oldest === undefined) break;
      this.cache.delete(oldest);
    }
    this.cache.set(key, { value: cloneCachedValue(value), expiresAt: now + ttlMs, epoch });
  }

  private async writeCache<T>(key: string, ttlMs: number, value: T, generation: number): Promise<void> {
    if (generation !== this.cacheGeneration) return;
    const serialized = serializeForRedis(value);
    const client = this.redisClient();
    if (!client || serialized === null) {
      this.writeLocalCache(key, ttlMs, value);
      return;
    }
    let epoch: string;
    try {
      epoch = await this.readRedisEpoch(client);
    } catch {
      if (generation === this.cacheGeneration) this.writeLocalCache(key, ttlMs, value);
      return;
    }
    if (generation !== this.cacheGeneration) return;
    this.writeLocalCache(key, ttlMs, value, epoch);
    try {
      const seconds = Math.max(1, Math.ceil(ttlMs / 1000));
      await client.setex(redisCacheKey(epoch, key), seconds, serialized);
    } catch {
      // Redis write failed; the local copy already covers this replica.
    }
  }

  /** Caches only successful resolutions; thrown errors never enter the map. */
  private async cachedLoad<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
    const generation = this.cacheGeneration;
    const hit = await this.readCache<T>(key);
    if (hit !== undefined) return cloneCachedValue(hit);
    const value = await load();
    if (generation === this.cacheGeneration) await this.writeCache(key, ttlMs, value, generation);
    return cloneCachedValue(value);
  }

  /**
   * Runs the fail-closed feature gate before any local/Redis cache lookup so a
   * disabled `funnelDashboard` flag can never read or return a cached report.
   * Generation is captured before the read/load so an invalidation that lands
   * while a query is in flight prevents stale write-back to local + Redis.
   */
  private async cachedGatedLoad<T>(
    key: string,
    ttlMs: number,
    load: () => Promise<T>,
    gate: () => Promise<void>,
  ): Promise<T> {
    await gate();
    const generation = this.cacheGeneration;
    const hit = await this.readCache<T>(key);
    if (hit !== undefined) return cloneCachedValue(hit);
    const value = await load();
    if (generation === this.cacheGeneration) await this.writeCache(key, ttlMs, value, generation);
    return cloneCachedValue(value);
  }

  /**
   * `journey()` itself calls `requireGrowth`; cachedGatedLoad already ran the
   * gate before any cache read, so this proxy satisfies that inner check without
   * a second DB query while delegating all real reads to PrismaService.
   */
  private journeyLoadPrisma(): PrismaService {
    if (!this.journeyGateSatisfiedPrisma) {
      const target = this.prisma;
      this.journeyGateSatisfiedPrisma = new Proxy(target, {
        get: (obj, prop, receiver) => {
          if (prop === 'featureFlag') return { findUnique: async () => ({ enabled: true }) };
          const value = Reflect.get(obj, prop, receiver);
          return typeof value === 'function' ? value.bind(obj) : value;
        },
      });
    }
    return this.journeyGateSatisfiedPrisma;
  }

  /**
   * Every figure here is derived from the database with an explicit formula, so the
   * dashboard cannot drift from the underlying orders.
   */
  async journey(days: number, q: Record<string, string>) {
    // Validation runs before any cache lookup or feature gate so an invalid
    // filter can never be served from (or stored in) the cache.
    validateJourneyFilters(q);
    period(days, q.end);
    const key = journeyCacheKey(days, q);
    return this.cachedGatedLoad(
      key,
      ANALYTICS_JOURNEY_CACHE_TTL_MS,
      () => journey(this.journeyLoadPrisma(), days, q),
      () => requireGrowth(this.prisma, 'funnelDashboard'),
    );
  }

  /**
   * Cohort experiment evaluation for an allowlisted A/B test in a bounded
   * Vietnam-day window (`days` clamped by the controller, `end` optional).
   * Gated by `funnelDashboard` like the journey report. One aggregate SQL
   * query joins `GrowthEvent` to its `GrowthSession` and counts, per group,
   * distinct sessions with the experiment's impression event (visitors) and
   * distinct sessions that also have the click event (conversions, restricted
   * to sessions with an impression in the same group). The raw SQL result is
   * at most two rows, so the read stays bounded.
   */
  async experiments(days: number, options: ExperimentRequestOptions = {}) {
    const experiment = options.experiment ?? 'home_resume';
    const definition = getExperimentDefinition(experiment);
    if (!definition) throw new BadRequestException('Unsupported experiment');
    const mdeRelative = options.mdeRelative ?? DEFAULT_MDE_RELATIVE;
    const alpha = options.alpha ?? DEFAULT_ALPHA;
    const power = options.power ?? DEFAULT_POWER;
    // Validate the Vietnam-day window before reading the cache so invalid
    // dates always reject instead of hitting a warmed entry.
    period(days, options.end);
    const key = experimentsCacheKey(
      days,
      experiment,
      options.baselineRate,
      mdeRelative,
      alpha,
      power,
      options.end,
    );
    return this.cachedGatedLoad(
      key,
      ANALYTICS_EXPERIMENTS_CACHE_TTL_MS,
      () => this.loadExperiments(days, options),
      () => requireGrowth(this.prisma, 'funnelDashboard'),
    );
  }

  private async loadExperiments(days: number, options: ExperimentRequestOptions) {
    const experiment = options.experiment ?? 'home_resume';
    const definition = getExperimentDefinition(experiment);
    if (!definition) throw new BadRequestException('Unsupported experiment');
    const mdeRelative = options.mdeRelative ?? DEFAULT_MDE_RELATIVE;
    const alpha = options.alpha ?? DEFAULT_ALPHA;
    const power = options.power ?? DEFAULT_POWER;

    const window = period(days, options.end);
    const [controlGroup, treatmentGroup] = definition.groups;

    const rows = await this.prisma.$queryRaw<ExperimentArmRow[]>`
      WITH exposure AS (
        SELECT
          e."sessionId" AS "sessionId",
          e.detail ->> 'group' AS "groupKey",
          bool_or(e.kind = ${definition.impressionKind}) AS impressed,
          bool_or(e.kind = ${definition.clickKind}) AS clicked
        FROM "GrowthEvent" e
        JOIN "GrowthSession" s ON s.id = e."sessionId"
        WHERE e."createdAt" >= ${window.gte}
          AND e."createdAt" < ${window.lt}
          AND e.kind IN (${definition.impressionKind}, ${definition.clickKind})
          AND e.detail ->> 'group' IN (${controlGroup}, ${treatmentGroup})
        GROUP BY e."sessionId", e.detail ->> 'group'
      )
      SELECT
        "groupKey",
        COUNT(*) FILTER (WHERE impressed)::int AS visitors,
        COUNT(*) FILTER (WHERE impressed AND clicked)::int AS conversions
      FROM exposure
      GROUP BY "groupKey"
    `;

    const observed = new Map<string, { visitors: number; conversions: number }>();
    for (const row of rows) {
      observed.set(row.groupKey, {
        visitors: Number(row.visitors) || 0,
        conversions: Number(row.conversions) || 0,
      });
    }

    const arms = ([controlGroup, treatmentGroup] as const).map((group) => {
      const counts = observed.get(group) ?? { visitors: 0, conversions: 0 };
      return {
        group,
        visitors: counts.visitors,
        conversions: counts.conversions,
        rate: counts.visitors === 0 ? 0 : counts.conversions / counts.visitors,
      };
    });

    const evaluation = evaluateExperiment({
      control: { visitors: arms[0].visitors, conversions: arms[0].conversions },
      variant: { visitors: arms[1].visitors, conversions: arms[1].conversions },
      baselineRate: options.baselineRate,
      mdeRelative,
      alpha,
      power,
    });

    return {
      experiment,
      days,
      from: window.gte,
      toExclusive: window.lt,
      baselineRate: evaluation.baselineRate,
      baselineSource: evaluation.baselineSource,
      mdeRelative,
      alpha,
      power,
      requiredPerArm: evaluation.requiredPerArm,
      totalRequired: evaluation.totalRequired,
      arms,
      evaluation,
    };
  }

  async dashboard() {
    return this.cachedLoad('dashboard', ANALYTICS_DASHBOARD_CACHE_TTL_MS, () => this.loadDashboard());
  }

  private async loadDashboard() {
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const [orderGroups, paymentGroups, testDriveGroups, dealerGroups, refundGroups, campaignGroups, redemptionGroups, subscriberGroups, commissionTotals, ledgerDirectionGroups, payoutGroups, marketingByType] = await Promise.all([
      this.prisma.order.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.payment.groupBy({ by: ['status'], _sum: { amountVnd: true } }),
      this.prisma.testDrive.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.order.groupBy({ by: ['dealerId'], _count: { _all: true }, _sum: { amountVnd: true }, where: { status: { not: 'CANCELLED' } } }),
      this.prisma.refund.groupBy({ by: ['status'], _count: { _all: true }, _sum: { amountVnd: true } }),
      this.prisma.marketingCampaign.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.couponRedemption.aggregate({
        where: { createdAt: { gte: thirtyDaysAgo }, coupon: { assignedUserId: null } },
        _count: { _all: true },
        _sum: { discountVnd: true },
      }),
      this.prisma.newsletterSubscriber.groupBy({ by: ['status'], _count: { _all: true } }),
      // Platform commission comes from the order snapshots, never from the
      // ledger: a COMMISSION_ACCRUAL row stores the dealer's EARNING.
      this.prisma.order.aggregate({ where: { status: { not: 'CANCELLED' } }, _sum: { commissionVnd: true } }),
      this.prisma.ledgerEntry.groupBy({ by: ['direction'], _sum: { amountVnd: true } }),
      this.prisma.payout.aggregate({ where: { status: { in: ['PENDING', 'APPROVED'] } }, _sum: { amountVnd: true } }),
      // The dashboard only ever sums valueVnd by type inside the window, so
      // the database aggregates it exactly — a row slice would silently
      // truncate past ROW_LIMIT with no truncated flag on this surface.
      this.prisma.marketingEvent.groupBy({
        by: ['type'],
        where: { type: { in: ['SPEND', 'CONVERTED'] }, createdAt: { gte: thirtyDaysAgo } },
        _sum: { valueVnd: true },
      }),
    ]);

    const ordersByStatus = Object.fromEntries(orderGroups.map((row) => [row.status, row._count._all]));
    const totalOrders = orderGroups.reduce((sum, row) => sum + row._count._all, 0);
    const paidOrders = ordersByStatus.DEPOSIT_PAID ?? 0;
    const allocatedOrders = ordersByStatus.ALLOCATED ?? 0;
    const deliveredOrders = ordersByStatus.DELIVERED ?? 0;
    const cancelledOrders = ordersByStatus.CANCELLED ?? 0;

    const depositsVnd = paymentGroups
      .filter((row) => row.status === 'SUCCEEDED')
      .reduce((sum, row) => sum + (row._sum.amountVnd ?? 0n), 0n);

    const refundsVnd = refundGroups
      .filter((row) => row.status === 'REQUESTED')
      .reduce((sum, row) => sum + (row._sum.amountVnd ?? 0n), 0n);

    const campaignsByStatus = Object.fromEntries(campaignGroups.map((row) => [row.status, row._count._all]));
    const subscribersByStatus = Object.fromEntries(subscriberGroups.map((row) => [row.status, row._count._all]));
    // One synthetic in-window row per type carries the exact server-side sum
    // into the shared totals helper — the money is aggregated, never sliced.
    const windowedMarketing = windowedMarketingTotals(
      marketingByType.map((row) => ({ type: row.type, valueVnd: row._sum.valueVnd ?? 0n, createdAt: thirtyDaysAgo })),
      thirtyDaysAgo,
    );

    return {
      orders: {
        total: totalOrders,
        byStatus: ordersByStatus,
        // Conversion = every order that passed the deposit (DEPOSIT_PAID,
        // ALLOCATED, DELIVERED) — a delivered order has obviously converted.
        conversionRate:
          totalOrders === 0 ? 0 : Number((((paidOrders + allocatedOrders + deliveredOrders) / totalOrders) * 100).toFixed(2)),
        completionRate: totalOrders === 0 ? 0 : Number(((deliveredOrders / totalOrders) * 100).toFixed(2)),
        cancelled: cancelledOrders,
      },
      money: {
        depositsCollectedVnd: depositsVnd.toString(),
        refundsPendingVnd: refundsVnd.toString(),
      },
      marketing: {
        campaignsByStatus,
        couponRedemptions30d: redemptionGroups._count._all,
        couponDiscountVnd30d: (redemptionGroups._sum.discountVnd ?? 0n).toString(),
        newsletterSubscribers: subscribersByStatus.SUBSCRIBED ?? 0,
        spendVnd30d: windowedMarketing.spendVnd.toString(),
        attributedValueVnd30d: windowedMarketing.attributedValueVnd.toString(),
        roas30d: windowedMarketing.roas,
      },
      finance: {
        // Realized platform commission over non-cancelled orders.
        commissionAccruedVnd: (commissionTotals._sum.commissionVnd ?? 0n).toString(),
        // What the platform currently owes dealers in total (ledger CREDIT - DEBIT).
        dealerEarningsVnd: (
          (ledgerDirectionGroups.find((group) => group.direction === 'CREDIT')?._sum.amountVnd ?? 0n) -
          (ledgerDirectionGroups.find((group) => group.direction === 'DEBIT')?._sum.amountVnd ?? 0n)
        ).toString(),
        pendingPayoutsVnd: (payoutGroups._sum.amountVnd ?? 0n).toString(),
      },
      testDrives: {
        total: testDriveGroups.reduce((sum, row) => sum + row._count._all, 0),
        byStatus: Object.fromEntries(testDriveGroups.map((row) => [row.status, row._count._all])),
      },
      dealers: dealerGroups.map((row) => ({
        dealerId: row.dealerId,
        orders: row._count._all,
        orderValueVnd: (row._sum.amountVnd ?? 0n).toString(),
      })),
    };
  }

  /**
   * Zero-filled per-day series for the last `days` UTC days (1..90, the
   * controller clamps): orders, non-cancelled order revenue/discounts,
   * succeeded deposits, refunds, new customers, booked test drives, newsletter
   * subscribes and marketing events by type — plus an equal-length preceding
   * window with deltas, the windowed segmentation (top vehicles, dealer
   * leaderboard) and the test-drive funnel.
   * Every figure is aggregated server-side (date_trunc GROUP BY in Postgres,
   * which matches the dayKey() UTC keys exactly), so the series is exact no
   * matter how many rows the window contains. The one exception is the
   * marketing-event scan: batch counts live in per-row metadata, so that row
   * read is inherent — it stays bounded by ROW_LIMIT and a count guard flips
   * the additive `truncated` flag when the cap actually hides rows.
   */
  async series(days: number) {
    return this.cachedLoad(`series:${days}`, ANALYTICS_SERIES_CACHE_TTL_MS, () => this.loadSeries(days));
  }

  private async loadSeries(days: number) {
    const to = new Date();
    const from = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate()) - (days - 1) * MS_PER_DAY);
    const window = { createdAt: { gte: from, lte: to } };
    // Equal-length preceding window. Current buckets start at UTC midnight of
    // `from` and run through `to`; the comparison window is the previous
    // `days * 24h` ending exactly at `from` (exclusive), so no order can land
    // in both windows and the span is the same length in milliseconds.
    const previousTo = from;
    const previousFrom = new Date(from.getTime() - days * MS_PER_DAY);

    const [
      orderDayRows,
      paymentDayRows,
      testDriveDayRows,
      subscriberDayRows,
      refundDayRows,
      newCustomerDayRows,
      vehicleRows,
      testDriveStatusGroups,
      dealerGroups,
      marketingEvents,
      marketingEventCount,
      previousTotalRows,
    ] = await Promise.all([
      // Per-day buckets cannot be expressed in the Prisma query API. date_trunc
      // buckets in Postgres over the stored UTC timestamps (timestamp(3), no
      // timezone conversion), which matches the old createdAt day keys exactly.
      // Revenue/discounts exclude CANCELLED orders (the same rule as
      // topVehicles/dealerLeaderboard); orders still counts every order.
      this.prisma.$queryRaw<DayOrderRow[]>`
        SELECT to_char(date_trunc('day', "createdAt"), 'YYYY-MM-DD') AS day,
               COUNT(*)::int AS count,
               COALESCE(SUM(CASE WHEN "status" <> 'CANCELLED' THEN "amountVnd" ELSE 0 END), 0)::bigint AS "revenueVnd",
               COALESCE(SUM(CASE WHEN "status" <> 'CANCELLED' THEN "discountVnd" ELSE 0 END), 0)::bigint AS "discountsVnd"
        FROM "Order"
        WHERE "createdAt" >= ${from} AND "createdAt" <= ${to}
        GROUP BY 1
      `,
      this.prisma.$queryRaw<DaySumRow[]>`
        SELECT to_char(date_trunc('day', "createdAt"), 'YYYY-MM-DD') AS day, SUM("amountVnd")::bigint AS "totalVnd"
        FROM "Payment"
        WHERE "status" = 'SUCCEEDED' AND "createdAt" >= ${from} AND "createdAt" <= ${to}
        GROUP BY 1
      `,
      // "Booked" per day counts confirmed bookings, the state a slot reservation reaches.
      this.prisma.$queryRaw<DayCountRow[]>`
        SELECT to_char(date_trunc('day', "createdAt"), 'YYYY-MM-DD') AS day, COUNT(*)::int AS count
        FROM "TestDrive"
        WHERE "status" IN ('CONFIRMED', 'BOOKED') AND "createdAt" >= ${from} AND "createdAt" <= ${to}
        GROUP BY 1
      `,
      this.prisma.$queryRaw<DayCountRow[]>`
        SELECT to_char(date_trunc('day', "createdAt"), 'YYYY-MM-DD') AS day, COUNT(*)::int AS count
        FROM "NewsletterSubscriber"
        WHERE "status" = 'SUBSCRIBED' AND "createdAt" >= ${from} AND "createdAt" <= ${to}
        GROUP BY 1
      `,
      // Refund activity by creation day (all statuses; status transitions are
      // not timestamped in the schema, so createdAt is the only honest day).
      this.prisma.$queryRaw<DayRefundRow[]>`
        SELECT to_char(date_trunc('day', "createdAt"), 'YYYY-MM-DD') AS day,
               COUNT(*)::int AS count,
               COALESCE(SUM("amountVnd"), 0)::bigint AS "totalVnd"
        FROM "Refund"
        WHERE "createdAt" >= ${from} AND "createdAt" <= ${to}
        GROUP BY 1
      `,
      // New customer accounts only (role = CUSTOMER), not staff/dealer/admin rows.
      this.prisma.$queryRaw<DayCountRow[]>`
        SELECT to_char(date_trunc('day', "createdAt"), 'YYYY-MM-DD') AS day, COUNT(*)::int AS count
        FROM "User"
        WHERE "role" = 'CUSTOMER' AND "createdAt" >= ${from} AND "createdAt" <= ${to}
        GROUP BY 1
      `,
      // The topVehicles grouping key lives inside the quote snapshot JSON, so
      // the aggregation extracts it in Postgres under exactly the rules the
      // old in-memory snapshotModel() applied: string-typed and trim-non-empty
      // or absent, modelName falling back to 'Không xác định', key = slug ?? name,
      // first row in createdAt order supplying the labels. Cancelled orders
      // never count as revenue.
      this.prisma.$queryRaw<VehicleGroupRow[]>`
        SELECT
          (array_agg(labeled."modelName" ORDER BY labeled."createdAt" ASC))[1] AS "modelName",
          (array_agg(labeled."modelSlug" ORDER BY labeled."createdAt" ASC))[1] AS "modelSlug",
          COUNT(*)::int AS "orders",
          SUM(labeled."amountVnd")::bigint AS "revenueVnd"
        FROM (
          SELECT
            o."createdAt" AS "createdAt",
            o."amountVnd" AS "amountVnd",
            CASE
              WHEN jsonb_typeof(q."snapshot" -> 'configuration' -> 'modelName') = 'string'
                   AND btrim(q."snapshot" -> 'configuration' ->> 'modelName') <> ''
              THEN btrim(q."snapshot" -> 'configuration' ->> 'modelName')
              ELSE 'Không xác định'
            END AS "modelName",
            COALESCE(
              CASE
                WHEN jsonb_typeof(q."snapshot" -> 'configuration' -> 'modelSlug') = 'string'
                     AND btrim(q."snapshot" -> 'configuration' ->> 'modelSlug') <> ''
                THEN btrim(q."snapshot" -> 'configuration' ->> 'modelSlug')
                ELSE NULL
              END,
              vm.slug
            ) AS "modelSlug"
          FROM "Order" o
          JOIN "Quote" q ON q."id" = o."quoteId"
          LEFT JOIN "VehicleTrim" vt ON vt.id = q."snapshot" -> 'configuration' ->> 'trimId'
          LEFT JOIN "VehicleModel" vm ON vm.id = vt."modelId"
          WHERE o."createdAt" >= ${from} AND o."createdAt" <= ${to} AND o."status" <> 'CANCELLED'
        ) labeled
        GROUP BY COALESCE(labeled."modelSlug", labeled."modelName")
      `,
      // Funnel counts across the window straight from the GROUP BY — exact at any scale.
      this.prisma.testDrive.groupBy({ by: ['status'], where: window, _count: { _all: true } }),
      this.prisma.order.groupBy({
        by: ['dealerId'],
        where: { ...window, status: { not: 'CANCELLED' } },
        _count: { _all: true },
        _sum: { amountVnd: true },
      }),
      // Funnel rows may represent a batch (metadata.batchCount), which no
      // aggregate can multiply out per row — this row read is inherent, so it
      // stays bounded and the count guard below proves whether rows were hidden.
      this.prisma.marketingEvent.findMany({
        where: window,
        select: { type: true, valueVnd: true, metadata: true, createdAt: true },
        take: ROW_LIMIT,
      }),
      this.prisma.marketingEvent.count({ where: window }),
      // One bounded, indexed aggregate for the equal-length previous window;
      // the current-window totals are summed from the zero-filled day buckets
      // below so the comparison uses exactly the same definitions.
      this.prisma.$queryRaw<PreviousTotalsRow[]>`
        SELECT
          (SELECT COUNT(*) FROM "Order"
            WHERE "createdAt" >= ${previousFrom} AND "createdAt" < ${previousTo})::int AS "orderCount",
          (SELECT COALESCE(SUM("amountVnd"), 0) FROM "Order"
            WHERE "createdAt" >= ${previousFrom} AND "createdAt" < ${previousTo}
              AND "status" <> 'CANCELLED')::bigint AS "revenueVnd",
          (SELECT COALESCE(SUM("amountVnd"), 0) FROM "Payment"
            WHERE "status" = 'SUCCEEDED'
              AND "createdAt" >= ${previousFrom} AND "createdAt" < ${previousTo})::bigint AS "depositsVnd",
          (SELECT COUNT(*) FROM "User"
            WHERE "role" = 'CUSTOMER'
              AND "createdAt" >= ${previousFrom} AND "createdAt" < ${previousTo})::int AS "newCustomers"
      `,
    ]);

    const buckets = new Map<
      string,
      {
        date: string;
        orders: number;
        revenueVnd: bigint;
        discountsVnd: bigint;
        depositsVnd: bigint;
        refundsVnd: bigint;
        refundsCount: number;
        newCustomers: number;
        testDrives: number;
        newsletterSubscribes: number;
        marketingEvents: Record<string, number>;
      }
    >();
    for (let cursor = new Date(from); dayKey(cursor) <= dayKey(to); cursor = new Date(cursor.getTime() + MS_PER_DAY)) {
      const key = dayKey(cursor);
      buckets.set(key, {
        date: key,
        orders: 0,
        revenueVnd: 0n,
        discountsVnd: 0n,
        depositsVnd: 0n,
        refundsVnd: 0n,
        refundsCount: 0,
        newCustomers: 0,
        testDrives: 0,
        newsletterSubscribes: 0,
        marketingEvents: Object.fromEntries(MARKETING_EVENT_TYPES.map((type) => [type, 0])),
      });
    }

    for (const row of orderDayRows) {
      const bucket = buckets.get(row.day);
      if (!bucket) continue;
      bucket.orders += row.count;
      bucket.revenueVnd += row.revenueVnd ?? 0n;
      bucket.discountsVnd += row.discountsVnd ?? 0n;
    }
    for (const row of paymentDayRows) {
      const bucket = buckets.get(row.day);
      if (bucket) bucket.depositsVnd += row.totalVnd;
    }
    for (const row of testDriveDayRows) {
      const bucket = buckets.get(row.day);
      if (bucket) bucket.testDrives += row.count;
    }
    for (const row of subscriberDayRows) {
      const bucket = buckets.get(row.day);
      if (bucket) bucket.newsletterSubscribes += row.count;
    }
    for (const row of refundDayRows) {
      const bucket = buckets.get(row.day);
      if (!bucket) continue;
      bucket.refundsCount += row.count;
      bucket.refundsVnd += row.totalVnd ?? 0n;
    }
    for (const row of newCustomerDayRows) {
      const bucket = buckets.get(row.day);
      if (bucket) bucket.newCustomers += row.count;
    }
    for (const event of marketingEvents) {
      const bucket = buckets.get(dayKey(event.createdAt));
      if (!bucket) continue;
      // Funnel rows may represent a batch (metadata.batchCount); money rows count once.
      const count = event.type === 'SPEND' || event.type === 'CONVERTED' ? 1 : eventBatchCount(event.metadata);
      bucket.marketingEvents[event.type] = (bucket.marketingEvents[event.type] ?? 0) + count;
    }

    let currentOrderCount = 0;
    let currentRevenueVnd = 0n;
    let currentDepositsVnd = 0n;
    let currentNewCustomers = 0;
    for (const bucket of buckets.values()) {
      currentOrderCount += bucket.orders;
      currentRevenueVnd += bucket.revenueVnd;
      currentDepositsVnd += bucket.depositsVnd;
      currentNewCustomers += bucket.newCustomers;
    }
    const previousRow = previousTotalRows[0];
    const previousPeriodTotals = {
      orderCount: Number(previousRow?.orderCount ?? 0) || 0,
      revenueVnd: previousRow?.revenueVnd ?? 0n,
      depositsVnd: previousRow?.depositsVnd ?? 0n,
      newCustomers: Number(previousRow?.newCustomers ?? 0) || 0,
    };

    // Segmentation over the same window, aggregated server-side. Cancelled
    // orders never count as revenue (folded into both queries).
    const topVehiclesList = vehicleRows.map((row) => ({
      modelName: row.modelName,
      modelSlug: row.modelSlug,
      orders: row.orders,
      revenueVnd: row.revenueVnd,
    }));
    const topVehicles = {
      byOrders: [...topVehiclesList]
        .sort((a, b) => b.orders - a.orders || (b.revenueVnd > a.revenueVnd ? 1 : b.revenueVnd < a.revenueVnd ? -1 : 0))
        .slice(0, 5)
        .map((entry) => ({ ...entry, revenueVnd: entry.revenueVnd.toString() })),
      byRevenue: [...topVehiclesList]
        .sort((a, b) => (b.revenueVnd > a.revenueVnd ? 1 : b.revenueVnd < a.revenueVnd ? -1 : b.orders - a.orders))
        .slice(0, 5)
        .map((entry) => ({ ...entry, revenueVnd: entry.revenueVnd.toString() })),
    };

    const dealerLeaderboard = dealerGroups
      .map((group) => ({ dealerId: group.dealerId, orders: group._count._all, revenueVnd: group._sum.amountVnd ?? 0n }))
      .sort((a, b) => (b.revenueVnd > a.revenueVnd ? 1 : b.revenueVnd < a.revenueVnd ? -1 : b.orders - a.orders))
      .slice(0, 20)
      .map((entry) => ({ ...entry, revenueVnd: entry.revenueVnd.toString() }));

    // Test-drive funnel across the window. The booking states in the schema are
    // CONFIRMED (booked) and CANCELLED; REQUESTED/COMPLETED are counted too so a
    // future status change shows up instead of vanishing.
    let requested = 0;
    let booked = 0;
    let completed = 0;
    let cancelled = 0;
    for (const group of testDriveStatusGroups) {
      if (group.status === 'REQUESTED') requested += group._count._all;
      else if (group.status === 'CONFIRMED' || group.status === 'BOOKED') booked += group._count._all;
      else if (group.status === 'COMPLETED') completed += group._count._all;
      else if (group.status === 'CANCELLED') cancelled += group._count._all;
    }
    // booked -> order conversion: windowed orders placed by users who booked a
    // test drive in the window. The EXISTS filter inside the count is exactly
    // the old bookedUserIds set membership, without transferring a single row.
    const bookedToOrder =
      booked === 0
        ? 0
        : await this.prisma.order.count({
            where: {
              ...window,
              user: { testDrives: { some: { createdAt: window.createdAt, status: { in: ['CONFIRMED', 'BOOKED'] } } } },
            },
          });
    const testDriveFunnel = {
      requested,
      booked,
      completed,
      cancelled,
      bookedToOrder,
      conversionRate: booked === 0 ? 0 : Number(((bookedToOrder / booked) * 100).toFixed(2)),
    };

    return {
      days,
      from: from.toISOString(),
      to: to.toISOString(),
      series: [...buckets.values()].map((bucket) => ({
        ...bucket,
        revenueVnd: bucket.revenueVnd.toString(),
        discountsVnd: bucket.discountsVnd.toString(),
        depositsVnd: bucket.depositsVnd.toString(),
        refundsVnd: bucket.refundsVnd.toString(),
      })),
      previousPeriod: {
        from: previousFrom.toISOString(),
        to: previousTo.toISOString(),
        orderCount: previousPeriodTotals.orderCount,
        revenueVnd: previousPeriodTotals.revenueVnd.toString(),
        depositsVnd: previousPeriodTotals.depositsVnd.toString(),
        newCustomers: previousPeriodTotals.newCustomers,
      },
      deltaPct: {
        orderCount: percentDelta(BigInt(currentOrderCount), BigInt(previousPeriodTotals.orderCount)),
        revenueVnd: percentDelta(currentRevenueVnd, previousPeriodTotals.revenueVnd),
        depositsVnd: percentDelta(currentDepositsVnd, previousPeriodTotals.depositsVnd),
        newCustomers: percentDelta(BigInt(currentNewCustomers), BigInt(previousPeriodTotals.newCustomers)),
      },
      definitions: {
        dayBoundary: 'UTC calendar day (YYYY-MM-DD), date_trunc on stored UTC timestamps',
        orders: 'all orders created in the day, including cancelled',
        revenueVnd: 'sum of Order.amountVnd for non-cancelled orders created in the day (booked GMV, not cash); discountsVnd is reported separately and not subtracted here',
        discountsVnd: 'sum of Order.discountVnd for non-cancelled orders created in the day (coupon discount deducted at checkout)',
        depositsVnd: 'sum of SUCCEEDED Payment.amountVnd created in the day (cash collected)',
        refundsVnd: 'sum of Refund.amountVnd for refunds created in the day, any status',
        refundsCount: 'count of Refund rows created in the day, any status',
        newCustomers: "count of User rows with role 'CUSTOMER' created in the day",
        previousPeriod:
          'equal-length window immediately before the current window: [from - days*24h, from), same metric definitions',
        deltaPct: 'percent change vs previousPeriod, rounded to 2 decimals; null when the previous value is 0',
      },
      topVehicles,
      dealerLeaderboard,
      testDriveFunnel,
      // Only the marketing-event scan is row-based (batch counts live in
      // per-row metadata); everything else is aggregated server-side and exact
      // at any scale. The flag flips when the window actually overflows the cap.
      truncated: marketingEventCount > ROW_LIMIT,
    };
  }

  /**
   * Complete export: keyset-paginates the whole filtered set over
   * (createdAt, id) in bounded pages, so every matching row reaches the CSV
   * no matter how large the result grows — a hard row cap would silently
   * truncate a report an operator treats as the full ledger. Memory stays
   * flat per round-trip and the row order matches the old createdAt-desc
   * export exactly (the id tiebreak only orders rows sharing one millisecond;
   * createdAt is timestamp(3), so the boundary Date round-trips exactly).
   */
  async exportOrders(status?: string) {
    const select = { id: true, status: true, amountVnd: true, depositVnd: true, dealerId: true, createdAt: true } as const;
    type ExportRow = { id: string; status: string; amountVnd: bigint; depositVnd: bigint; dealerId: string; createdAt: Date };
    const orders: ExportRow[] = [];
    let cursor: { createdAt: Date; id: string } | null = null;
    for (;;) {
      const batch: ExportRow[] = await this.prisma.order.findMany({
        where: {
          ...(status ? { status } : {}),
          ...(cursor
            ? {
                OR: [
                  { createdAt: { lt: cursor.createdAt } },
                  { createdAt: cursor.createdAt, id: { lt: cursor.id } },
                ],
              }
            : {}),
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: EXPORT_BATCH_SIZE,
        select,
      });
      orders.push(...batch);
      if (batch.length < EXPORT_BATCH_SIZE) return orders;
      const last = batch[batch.length - 1];
      cursor = { createdAt: last.createdAt, id: last.id };
    }
  }
}
