import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Coupon } from '@prisma/client';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import type { CreateBannerDto, CreateCampaignDto, CreateCouponDto, UpdateBannerDto } from './dto';
import { selectPublicBanners } from './public-banners';
import { eventBatchCount } from './windowed-marketing';

const MS_PER_DAY = 24 * 60 * 60 * 1000;
/** Row cap for the 30-day daily series scan — the only remaining row read in campaign stats. */
const SERIES_EVENT_CAP = 10_000;

/** UTC calendar day key ('YYYY-MM-DD') so daily buckets never drift with the server timezone. */
function dayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Campaign codes are stored upper-cased at creation, and URLs commonly carry
 * lowercase utm_campaign values. Normalising before every lookup keeps
 * attribution (order conversion, newsletter signup, public tracking) working
 * regardless of the casing a marketer typed into the URL.
 */
function normalizeCampaignCode(code: string): string {
  return code.trim().toUpperCase();
}

function trimmedRequired(value: string, field: string): string {
  const trimmed = value.trim();
  if (!trimmed) throw new BadRequestException(`${field} must not be blank`);
  return trimmed;
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

/**
 * Deterministic MarketingEvent id derived from an admin idempotency key: a
 * retried write hits the same primary key instead of appending a duplicate
 * SPEND/funnel row, and the database is the arbiter (no race window).
 */
function idempotentEventId(campaignId: string, key: string, kind: string): string {
  return `idem_${kind}_${campaignId}_${key}`;
}

export interface CampaignStats {
  sent: number;
  opened: number;
  clicked: number;
  subscribed: number;
  converted: number;
  convertedValueVnd: string;
  spendVnd: string;
  ctr: number;
  cvr: number;
  roas: number | null;
}

@Injectable()
export class MarketingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ---------- Storefront ----------

  async listBanners(placement = 'HOME_HERO') {
    const now = new Date();
    const rows = await this.prisma.banner.findMany({
      where: {
        status: 'ACTIVE',
        placement,
        AND: [
          { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
          { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
        ],
      },
      orderBy: { priority: 'desc' },
      take: 20,
    });
    return selectPublicBanners(rows, placement, now);
  }

  async subscribeNewsletter(input: { email: string; campaignCode?: string }) {
    // Emails are stored lower-cased so the unique constraint dedupes case variants.
    const email = input.email.trim().toLowerCase();
    const campaignCode = input.campaignCode ? normalizeCampaignCode(input.campaignCode) : '';
    const campaign = campaignCode
      ? await this.prisma.marketingCampaign.findUnique({ where: { code: campaignCode } })
      : null;
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.newsletterSubscriber.findUnique({ where: { email }, select: { status: true } });
      const subscriber = await tx.newsletterSubscriber.upsert({
        where: { email },
        create: { email, status: 'SUBSCRIBED', source: 'storefront', campaignId: campaign?.id ?? null },
        // Re-subscribing after UNSUBSCRIBED flips the status back to SUBSCRIBED.
        update: { status: 'SUBSCRIBED', campaignId: campaign?.id ?? null },
      });
      // A first signup (or resubscribe after opt-out) is a real funnel event for
      // the campaign that earned it; an idempotent repeat submit is not.
      if (campaign && existing?.status !== 'SUBSCRIBED') {
        await tx.marketingEvent.create({ data: { campaignId: campaign.id, type: 'SUBSCRIBED' } });
      }
      return { email: subscriber.email, status: subscriber.status };
    });
  }

  /**
   * Public opt-out. Idempotent and enumeration-safe: an unknown or already
   * unsubscribed address returns the same success shape as a real change.
   */
  async unsubscribeNewsletter(input: { email: string }) {
    const email = input.email.trim().toLowerCase();
    await this.prisma.newsletterSubscriber.updateMany({
      where: { email, status: 'SUBSCRIBED' },
      data: { status: 'UNSUBSCRIBED' },
    });
    // The same public opt-out page also honors promotional-email unsubscribe
    // links: matching accounts stop receiving occasion campaigns immediately
    // (the outbox dispatcher additionally re-checks the flag at send time).
    await this.prisma.user.updateMany({
      where: { email, OR: [{ marketingEmail: true }, { cartDealEmail: true }] },
      data: { marketingEmail: false, cartDealEmail: false },
    });
    return { ok: true as const };
  }

  async trackEvent(input: { campaignCode: string; type: 'OPENED' | 'CLICKED' }) {
    const code = normalizeCampaignCode(input.campaignCode);
    const campaign = await this.prisma.marketingCampaign.findUnique({ where: { code } });
    if (!campaign || campaign.status !== 'RUNNING') throw new BadRequestException(`Campaign "${input.campaignCode}" is not running`);
    const now = new Date();
    // Public tracking must obey the same validity window as order attribution.
    if (campaign.startsAt > now || campaign.endsAt < now) {
      throw new BadRequestException(`Campaign "${input.campaignCode}" is not within its validity window`);
    }
    await this.prisma.marketingEvent.create({ data: { campaignId: campaign.id, type: input.type } });
    return { ok: true };
  }

  // ---------- Coupon preview (customer) ----------

  /**
   * Preview only: computes the discount a coupon would give on a quote without
   * recording a redemption. The order flow calls validateCoupon + recordRedemption
   * inside its own transaction instead.
   */
  async previewCoupon(userId: string, input: { code: string; quoteId: string }) {
    const quote = await this.prisma.quote.findUnique({ where: { id: input.quoteId } });
    if (!quote) throw new NotFoundException('Quote not found');
    if (quote.userId !== userId) throw new BadRequestException('Quote does not belong to user');
    if (quote.expiresAt < new Date()) throw new BadRequestException('Quote expired — re-price required');

    const { coupon, discountVnd } = await this.validateCoupon(this.prisma, {
      code: input.code,
      userId,
      grossAmountVnd: quote.totalVnd,
    });
    return {
      code: coupon.code,
      name: coupon.name,
      discountType: coupon.discountType,
      discountValueVnd: coupon.discountValue.toString(),
      discountVnd: discountVnd.toString(),
      grossAmountVnd: quote.totalVnd.toString(),
      netAmountVnd: (quote.totalVnd - discountVnd).toString(),
    };
  }

  // ---------- Coupon rules (shared with the order flow) ----------

  /**
   * Validates a coupon code against every rule and computes the discount for a
   * gross amount. Takes the caller's transaction client so the order flow can
   * validate and record atomically.
   */
  async validateCoupon(
    tx: Prisma.TransactionClient,
    input: { code: string; userId: string; grossAmountVnd: bigint },
  ): Promise<{ coupon: Coupon; discountVnd: bigint }> {
    // Codes are upper-cased at creation time, so redemption is case-insensitive:
    // normalise before every lookup. Rows written before normalisation existed
    // can still be lowercase — those fall back to the raw form exactly once, so a
    // legacy code keeps validating until it is retired. When both forms exist the
    // normalised (canonical) row wins.
    const code = input.code.trim().toUpperCase();
    // Serialize concurrent redemptions of the same coupon: the row lock is
    // held until the caller's transaction commits, so two racing orders can
    // never both pass the usage-limit probes below and over-issue discounts.
    await tx.$queryRaw`SELECT "id" FROM "Coupon" WHERE "code" = ${code} FOR UPDATE`;
    let coupon = await tx.coupon.findUnique({ where: { code } });
    if (!coupon && code !== input.code.trim()) {
      await tx.$queryRaw`SELECT "id" FROM "Coupon" WHERE "code" = ${input.code.trim()} FOR UPDATE`;
      coupon = await tx.coupon.findUnique({ where: { code: input.code.trim() } });
    }
    if (!coupon) throw new BadRequestException(`Unknown coupon code "${input.code}"`);
    if (coupon.status !== 'ACTIVE') throw new BadRequestException(`Coupon "${coupon.code}" is disabled`);
    const now = new Date();
    if (coupon.startsAt > now || coupon.endsAt < now) throw new BadRequestException(`Coupon "${coupon.code}" is not within its validity window`);
    // Personal vouchers (e.g. loyalty rewards) are bound to their assigned account.
    if (coupon.assignedUserId && coupon.assignedUserId !== input.userId) {
      throw new BadRequestException(`Coupon "${coupon.code}" is not available for this account`);
    }
    if (input.grossAmountVnd < coupon.minOrderVnd) {
      throw new BadRequestException(`Coupon "${coupon.code}" requires a minimum order of ${coupon.minOrderVnd.toString()} VND`);
    }
    const totalRedemptions = await tx.couponRedemption.count({ where: { couponId: coupon.id } });
    if (coupon.usageLimit !== null && totalRedemptions >= coupon.usageLimit) {
      throw new BadRequestException(`Coupon "${coupon.code}" has reached its usage limit`);
    }
    const userRedemptions = await tx.couponRedemption.count({ where: { couponId: coupon.id, userId: input.userId } });
    if (userRedemptions >= coupon.perUserLimit) throw new BadRequestException(`Coupon "${coupon.code}" has already been redeemed`);

    return { coupon, discountVnd: this.computeDiscount(coupon, input.grossAmountVnd) };
  }

  /** PERCENTAGE coupons carry basis points (1000 = 10%); FIXED coupons carry VND. */
  private computeDiscount(
    coupon: Pick<Coupon, 'discountType' | 'discountValue' | 'maxDiscountVnd'>,
    grossAmountVnd: bigint,
  ): bigint {
    if (coupon.discountType !== 'PERCENTAGE') {
      return coupon.discountValue > grossAmountVnd ? grossAmountVnd : coupon.discountValue;
    }
    let discount = (grossAmountVnd * coupon.discountValue) / 10_000n;
    if (coupon.maxDiscountVnd !== null && discount > coupon.maxDiscountVnd) discount = coupon.maxDiscountVnd;
    return discount > grossAmountVnd ? grossAmountVnd : discount;
  }

  /** One redemption per order; the unique orderId makes duplicate claims impossible. */
  recordRedemption(tx: Prisma.TransactionClient, input: { couponId: string; orderId: string; userId: string; discountVnd: bigint }) {
    return tx.couponRedemption.create({ data: input });
  }

  /**
   * Attributes an order to a campaign (utm_campaign code). Unknown, non-RUNNING
   * or out-of-window campaigns are silently ignored — attribution must never
   * break order placement.
   */
  async recordConversion(tx: Prisma.TransactionClient, campaignCode: string | null | undefined, orderId: string, valueVnd: bigint) {
    if (!campaignCode) return;
    const code = normalizeCampaignCode(campaignCode);
    if (!code) return;
    const campaign = await tx.marketingCampaign.findUnique({ where: { code } });
    if (!campaign || campaign.status !== 'RUNNING') return;
    const now = new Date();
    if (campaign.startsAt > now || campaign.endsAt < now) return;
    await tx.marketingEvent.create({ data: { campaignId: campaign.id, type: 'CONVERTED', orderId, valueVnd } });
  }

  // ---------- Campaign stats ----------

  /**
   * Counting contract for batched funnel events: when admin records more than
   * 50 funnel events at once, recordCampaignEvents stores ONE row with the
   * event count in `metadata.batchCount` and valueVnd left at 0 — single rows
   * keep metadata null. Only SPEND and CONVERTED rows carry money in valueVnd.
   * Funnel rows therefore count as `metadata.batchCount ?? 1` events each.
   * This helper and recordCampaignEvents must stay in sync.
   */
  buildCampaignStats(events: Array<{ type: string; valueVnd: bigint; metadata?: unknown }>): CampaignStats {
    const totals = { sent: 0, opened: 0, clicked: 0, subscribed: 0, converted: 0, convertedValueVnd: 0n, spendVnd: 0n };
    for (const event of events) {
      if (event.type === 'SPEND') {
        totals.spendVnd += event.valueVnd;
        continue;
      }
      if (event.type === 'CONVERTED') {
        totals.converted += 1;
        totals.convertedValueVnd += event.valueVnd;
        continue;
      }
      const count = this.batchCountOf(event.metadata);
      if (event.type === 'SENT') totals.sent += count;
      else if (event.type === 'OPENED') totals.opened += count;
      else if (event.type === 'CLICKED') totals.clicked += count;
      else if (event.type === 'SUBSCRIBED') totals.subscribed += count;
    }
    return this.finishCampaignStats(totals);
  }

  /**
   * Shared funnel-rate math for both counting paths (row-based buildCampaignStats
   * and the server-side aggregation in aggregateCampaignEvents) so the two can
   * never drift apart. Money stays BigInt until the final string conversion.
   */
  private finishCampaignStats(totals: {
    sent: number;
    opened: number;
    clicked: number;
    subscribed: number;
    converted: number;
    convertedValueVnd: bigint;
    spendVnd: bigint;
  }): CampaignStats {
    const ctr = totals.sent === 0 ? 0 : Math.round((totals.clicked / totals.sent) * 10_000) / 100;
    const cvr = totals.sent === 0 ? 0 : Math.round((totals.converted / totals.sent) * 10_000) / 100;
    // Scale before the bigint division so ROAS keeps two decimals of precision.
    const roas = totals.spendVnd === 0n ? null : Number((totals.convertedValueVnd * 100n) / totals.spendVnd) / 100;
    return {
      sent: totals.sent,
      opened: totals.opened,
      clicked: totals.clicked,
      subscribed: totals.subscribed,
      converted: totals.converted,
      convertedValueVnd: totals.convertedValueVnd.toString(),
      spendVnd: totals.spendVnd.toString(),
      ctr,
      cvr,
      roas,
    };
  }

  /**
   * Exact per-(campaign, type) event totals aggregated in Postgres — no row cap,
   * so funnel/money figures never silently truncate the way the old 10_000-row
   * slices did past the cap. Two queries:
   *  - groupBy counts rows and sums valueVnd per type (money is exact: funnel
   *    rows always carry valueVnd 0, SPEND/CONVERTED carry real money);
   *  - one $queryRaw over only the rare batch rows (metadata IS NOT NULL — one
   *    row per admin-recorded blast, never per recipient) adding back the events
   *    a batch represents beyond its single row count, because metadata.batchCount
   *    is opaque to Prisma's groupBy. The CASE mirrors eventBatchCount exactly:
   *    only a positive integer batchCount multiplies; anything malformed counts
   *    as one event, i.e. contributes zero extra.
   */
  private async aggregateCampaignEvents(campaignIds: string[]) {
    const [groups, batchExtras] = await Promise.all([
      this.prisma.marketingEvent.groupBy({
        by: ['campaignId', 'type'],
        where: { campaignId: { in: campaignIds } },
        _sum: { valueVnd: true },
        _count: { _all: true },
      }),
      this.prisma.$queryRaw<Array<{ campaignId: string; type: string; extraEvents: number }>>`
        SELECT
          "campaignId",
          "type",
          SUM(CASE
            WHEN jsonb_typeof("metadata" -> 'batchCount') = 'number'
             AND ("metadata" ->> 'batchCount') ~ '^[0-9]{1,9}$'
            THEN GREATEST(("metadata" ->> 'batchCount')::bigint, 1) - 1
            ELSE 0
          END)::int AS "extraEvents"
        FROM "MarketingEvent"
        WHERE "campaignId" IN (${Prisma.join(campaignIds)})
          AND "metadata" IS NOT NULL
        GROUP BY "campaignId", "type"
      `,
    ]);
    const totals = new Map<string, Map<string, { events: number; valueVnd: bigint }>>();
    for (const group of groups) {
      let byType = totals.get(group.campaignId);
      if (!byType) {
        byType = new Map();
        totals.set(group.campaignId, byType);
      }
      byType.set(group.type, { events: group._count._all, valueVnd: group._sum.valueVnd ?? 0n });
    }
    for (const extra of batchExtras) {
      let byType = totals.get(extra.campaignId);
      if (!byType) {
        byType = new Map();
        totals.set(extra.campaignId, byType);
      }
      const entry = byType.get(extra.type) ?? { events: 0, valueVnd: 0n };
      entry.events += extra.extraEvents;
      byType.set(extra.type, entry);
    }
    return totals;
  }

  /** Builds the stats shape from one campaign's aggregated per-type totals. */
  private statsFromAggregates(byType: Map<string, { events: number; valueVnd: bigint }> | undefined): CampaignStats {
    const countOf = (type: string) => byType?.get(type)?.events ?? 0;
    const valueOf = (type: string) => byType?.get(type)?.valueVnd ?? 0n;
    return this.finishCampaignStats({
      sent: countOf('SENT'),
      opened: countOf('OPENED'),
      clicked: countOf('CLICKED'),
      subscribed: countOf('SUBSCRIBED'),
      converted: countOf('CONVERTED'),
      convertedValueVnd: valueOf('CONVERTED'),
      spendVnd: valueOf('SPEND'),
    });
  }

  /** Reads the batch size a funnel row represents; anything malformed counts as one event. */
  private batchCountOf(metadata: unknown): number {
    return eventBatchCount(metadata);
  }

  // ---------- Admin: coupons ----------

  async listCoupons() {
    const coupons = await this.prisma.coupon.findMany({
      select: {
        id: true,
        code: true,
        name: true,
        description: true,
        discountType: true,
        discountValue: true,
        maxDiscountVnd: true,
        minOrderVnd: true,
        startsAt: true,
        endsAt: true,
        usageLimit: true,
        perUserLimit: true,
        status: true,
        createdById: true,
        assignedUserId: true,
        createdAt: true,
        _count: { select: { redemptions: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    // Personal vouchers stay visible to admins but are marked and never expose
    // the owning customer's id; public coupon stats/listings exclude them.
    return coupons.map(({ assignedUserId, ...coupon }) => ({
      ...coupon,
      assigned: assignedUserId !== null,
    }));
  }

  async createCoupon(dto: CreateCouponDto, createdById?: string) {
    const startsAt = new Date(dto.startsAt);
    const endsAt = new Date(dto.endsAt);
    if (endsAt <= startsAt) throw new BadRequestException('endsAt must be after startsAt');
    const name = trimmedRequired(dto.name, 'name');
    const code = trimmedRequired(dto.code, 'code');
    const discountValue = BigInt(dto.discountValue);
    if (discountValue <= 0n) {
      throw new BadRequestException('Discount value must be greater than 0');
    }
    if (dto.discountType === 'PERCENTAGE' && discountValue > 5_000n) {
      throw new BadRequestException('Percentage discounts are capped at 5000 basis points (50%)');
    }
    try {
      return await this.prisma.$transaction(async (tx) => {
        const coupon = await tx.coupon.create({
          data: {
            code,
            name,
            description: dto.description?.trim() || null,
            discountType: dto.discountType,
            discountValue,
            maxDiscountVnd: dto.maxDiscountVnd === undefined ? null : BigInt(dto.maxDiscountVnd),
            minOrderVnd: dto.minOrderVnd === undefined ? 0n : BigInt(dto.minOrderVnd),
            startsAt,
            endsAt,
            usageLimit: dto.usageLimit ?? null,
            perUserLimit: dto.perUserLimit ?? 1,
            createdById: createdById ?? null,
          },
        });
        await this.audit.record(tx, {
          actorId: createdById ?? null,
          action: 'COUPON_CREATED',
          resource: 'Coupon',
          resourceId: coupon.id,
          meta: {
            code: coupon.code,
            discountType: coupon.discountType,
            discountValue: coupon.discountValue.toString(),
            maxDiscountVnd: coupon.maxDiscountVnd?.toString() ?? null,
            minOrderVnd: coupon.minOrderVnd.toString(),
            startsAt: coupon.startsAt.toISOString(),
            endsAt: coupon.endsAt.toISOString(),
          },
        });
        return coupon;
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException(`Coupon code "${code}" already exists`);
      throw error;
    }
  }

  async setCouponStatus(id: string, status: 'ACTIVE' | 'DISABLED', actorId?: string) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.coupon.findUnique({ where: { id } });
      if (!existing) throw new NotFoundException('Coupon not found');
      const coupon = await tx.coupon.update({ where: { id }, data: { status } });
      await this.audit.record(tx, {
        actorId: actorId ?? null,
        action: 'COUPON_STATUS_UPDATED',
        resource: 'Coupon',
        resourceId: coupon.id,
        meta: { code: coupon.code, status },
      });
      return coupon;
    });
  }

  // ---------- Admin: campaigns ----------

  async listCampaigns() {
    const campaigns = await this.prisma.marketingCampaign.findMany({
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    if (campaigns.length === 0) return [];
    const [withStats, couponAttribution] = await Promise.all([
      this.attachCampaignStats(campaigns),
      this.couponAttributionByCode(campaigns.map((campaign) => campaign.code)),
    ]);
    return withStats.map((campaign) => {
      const coupon = couponAttribution.get(campaign.code);
      return {
        ...campaign,
        couponRedemptions: coupon?.redemptions ?? 0,
        couponDiscountVnd: (coupon?.discountVnd ?? 0n).toString(),
      };
    });
  }

  /**
   * Coupon redemptions attributed to each campaign in one grouped query
   * (redemptions join the order's campaignCode; there is no coupon FK). Keeps
   * the campaign list free of per-campaign N+1 statistic requests.
   */
  private async couponAttributionByCode(codes: string[]) {
    const attribution = new Map<string, { redemptions: number; discountVnd: bigint }>();
    if (codes.length === 0) return attribution;
    const rows = await this.prisma.$queryRaw<Array<{ campaignCode: string; redemptions: number; discountVnd: bigint | null }>>`
      SELECT
        o."campaignCode" AS "campaignCode",
        COUNT(*)::int AS "redemptions",
        COALESCE(SUM(cr."discountVnd"), 0)::bigint AS "discountVnd"
      FROM "CouponRedemption" cr
      JOIN "Order" o ON o."id" = cr."orderId"
      JOIN "Coupon" c ON c."id" = cr."couponId" AND c."assignedUserId" IS NULL
      WHERE o."campaignCode" IN (${Prisma.join(codes)})
      GROUP BY o."campaignCode"
    `;
    for (const row of rows) {
      if (!row.campaignCode) continue;
      attribution.set(row.campaignCode, {
        redemptions: Number(row.redemptions ?? 0),
        discountVnd: row.discountVnd ?? 0n,
      });
    }
    return attribution;
  }

  /**
   * Funnel stats for the selected campaigns, aggregated entirely in Postgres
   * (per-type GROUP BY plus the batch-row correction) so the totals are exact
   * at any scale — a row-capped read would silently under-report past the cap.
   */
  private async attachCampaignStats<T extends { id: string }>(campaigns: T[]) {
    if (campaigns.length === 0) return [];
    const totals = await this.aggregateCampaignEvents(campaigns.map((campaign) => campaign.id));
    return campaigns.map((campaign) => ({
      ...campaign,
      stats: this.statsFromAggregates(totals.get(campaign.id)),
    }));
  }

  async createCampaign(dto: CreateCampaignDto, actorId?: string) {
    const startsAt = new Date(dto.startsAt);
    const endsAt = new Date(dto.endsAt);
    if (endsAt <= startsAt) throw new BadRequestException('endsAt must be after startsAt');
    const code = trimmedRequired(dto.code, 'code');
    const name = trimmedRequired(dto.name, 'name');
    try {
      return await this.prisma.$transaction(async (tx) => {
        const campaign = await tx.marketingCampaign.create({
          data: {
            code,
            name,
            channel: dto.channel,
            objective: dto.objective ?? 'SALES',
            budgetVnd: BigInt(dto.budgetVnd),
            startsAt,
            endsAt,
          },
        });
        await this.audit.record(tx, {
          actorId: actorId ?? null,
          action: 'CAMPAIGN_CREATED',
          resource: 'MarketingCampaign',
          resourceId: campaign.id,
          meta: {
            code: campaign.code,
            name: campaign.name,
            channel: campaign.channel,
            objective: campaign.objective,
            budgetVnd: campaign.budgetVnd.toString(),
            startsAt: campaign.startsAt.toISOString(),
            endsAt: campaign.endsAt.toISOString(),
          },
        });
        return campaign;
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException(`Campaign code "${code}" already exists`);
      throw error;
    }
  }

  /**
   * Edits the two planning levers an operator actually pulls after a pacing
   * alert: the budget and the flight window. Status has its own endpoint.
   */
  async updateCampaign(
    id: string,
    dto: { budgetVnd?: string; startsAt?: string; endsAt?: string },
    actorId?: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.marketingCampaign.findUnique({ where: { id } });
      if (!existing) throw new NotFoundException('Campaign not found');
      const startsAt = dto.startsAt ? new Date(dto.startsAt) : existing.startsAt;
      const endsAt = dto.endsAt ? new Date(dto.endsAt) : existing.endsAt;
      if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime()) || startsAt >= endsAt) {
        throw new BadRequestException('Campaign endsAt must be after startsAt');
      }
      const data: Prisma.MarketingCampaignUpdateInput = {};
      if (dto.budgetVnd !== undefined) data.budgetVnd = BigInt(dto.budgetVnd);
      if (dto.startsAt !== undefined) data.startsAt = startsAt;
      if (dto.endsAt !== undefined) data.endsAt = endsAt;
      if (Object.keys(data).length === 0) throw new BadRequestException('No campaign fields to update');
      const campaign = await tx.marketingCampaign.update({ where: { id }, data });
      await this.audit.record(tx, {
        actorId: actorId ?? null,
        action: 'CAMPAIGN_UPDATED',
        resource: 'MarketingCampaign',
        resourceId: campaign.id,
        meta: {
          code: campaign.code,
          budgetVnd: dto.budgetVnd ?? null,
          startsAt: dto.startsAt ?? null,
          endsAt: dto.endsAt ?? null,
        },
      });
      return campaign;
    });
  }

  async setCampaignStatus(id: string, status: 'DRAFT' | 'RUNNING' | 'PAUSED' | 'COMPLETED', actorId?: string) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.marketingCampaign.findUnique({ where: { id } });
      if (!existing) throw new NotFoundException('Campaign not found');
      const campaign = await tx.marketingCampaign.update({ where: { id }, data: { status } });
      await this.audit.record(tx, {
        actorId: actorId ?? null,
        action: 'CAMPAIGN_STATUS',
        resource: 'MarketingCampaign',
        resourceId: campaign.id,
        meta: { code: campaign.code, status },
      });
      return campaign;
    });
  }

  /**
   * Records campaign spend as an immutable SPEND event so budget burn stays
   * derivable from the event log. With `idempotencyKey`, a retried request
   * resolves to the row it already wrote instead of appending a second SPEND
   * event — the row id is derived from the key so the DB enforces it.
   */
  async addCampaignSpend(id: string, dto: { amountVnd: string; note?: string; idempotencyKey?: string }, actorId?: string) {
    return this.prisma.$transaction(async (tx) => {
      const campaign = await tx.marketingCampaign.findUnique({ where: { id } });
      if (!campaign) throw new NotFoundException('Campaign not found');
      const key = dto.idempotencyKey?.trim();
      const eventId = key ? idempotentEventId(campaign.id, key, 'SPEND') : undefined;
      try {
        const event = await tx.marketingEvent.create({
          data: {
            ...(eventId ? { id: eventId } : {}),
            campaignId: campaign.id,
            type: 'SPEND',
            valueVnd: BigInt(dto.amountVnd),
            ...(key ? { metadata: { idempotencyKey: key } } : {}),
          },
        });
        await this.audit.record(tx, {
          actorId: actorId ?? null,
          action: 'CAMPAIGN_SPEND_RECORDED',
          resource: 'MarketingCampaign',
          resourceId: campaign.id,
          meta: { code: campaign.code, amountVnd: dto.amountVnd, eventId: event.id },
        });
        return event;
      } catch (error) {
        if (!eventId || !isUniqueViolation(error)) throw error;
        const existing = await tx.marketingEvent.findUnique({ where: { id: eventId } });
        if (!existing) throw error;
        // Replay: same key already recorded this spend. No second row, no audit.
        return existing;
      }
    });
  }

  /**
   * Records funnel events for a campaign. Counts of 50 or fewer become real
   * rows (per-event timestamps survive); anything larger collapses into ONE row
   * carrying the count in `metadata.batchCount` with valueVnd kept at 0 — see
   * the counting contract on buildCampaignStats. An optional idempotencyKey
   * makes a retried batch a no-op; the audit row records who ingested it.
   */
  async recordCampaignEvents(
    id: string,
    dto: { type: 'SENT' | 'OPENED' | 'CLICKED' | 'SUBSCRIBED'; count?: number; idempotencyKey?: string },
    actorId?: string,
  ) {
    const campaign = await this.ensureCampaign(id);
    const count = dto.count ?? 1;
    const key = dto.idempotencyKey?.trim();
    const batched = count > 50;
    const prefix = key ? idempotentEventId(campaign.id, key, `EVENT_${dto.type}`) : null;
    const metadata = {
      ...(batched ? { batchCount: count } : {}),
      ...(key ? { idempotencyKey: key } : {}),
    };
    try {
      if (batched) {
        await this.prisma.marketingEvent.create({
          data: {
            ...(prefix ? { id: prefix } : {}),
            campaignId: campaign.id,
            type: dto.type,
            valueVnd: 0n,
            metadata,
          },
        });
      } else {
        await this.prisma.marketingEvent.createMany({
          data: Array.from({ length: count }, (_, index) => ({
            ...(prefix ? { id: `${prefix}:${index}` } : {}),
            campaignId: campaign.id,
            type: dto.type,
            ...(key ? { metadata } : {}),
          })),
        });
      }
    } catch (error) {
      if (!prefix || !isUniqueViolation(error)) throw error;
      const existing = await this.prisma.marketingEvent.findUnique({ where: { id: batched ? prefix : `${prefix}:0` } });
      if (!existing) throw error;
      return { recorded: 0, batched, duplicate: true };
    }
    await this.prisma.$transaction(async (tx) => {
      await this.audit.record(tx, {
        actorId: actorId ?? null,
        action: 'CAMPAIGN_EVENTS_RECORDED',
        resource: 'MarketingCampaign',
        resourceId: campaign.id,
        meta: { code: campaign.code, type: dto.type, count, batched, idempotencyKey: key ?? null },
      });
    });
    return { recorded: count, batched };
  }

  private async ensureCampaign(id: string) {
    const campaign = await this.prisma.marketingCampaign.findUnique({ where: { id } });
    if (!campaign) throw new NotFoundException('Campaign not found');
    return campaign;
  }

  /**
   * Per-campaign deep dive for the admin marketing page: full funnel counts,
   * spend vs attributed conversion value (ROAS), coupon redemptions attributed
   * through Order.campaignCode, and a zero-filled 30-day daily series.
   * Funnel/money totals are aggregated in Postgres (exact at any scale — the
   * old all-time row slice silently truncated past 10_000 events). Only the
   * daily series still scans rows, because batch counts live in per-row
   * metadata: it stays bounded at SERIES_EVENT_CAP inside the 30-day window
   * and the additive `truncated` flag flips when the cap actually hides rows.
   */
  async campaignStats(id: string) {
    const campaign = await this.ensureCampaign(id);
    const now = new Date();
    // Buckets start at UTC midnight 29 days ago; using the same instant as the
    // query floor avoids counting rows that could never land in a bucket.
    const seriesStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - 29 * MS_PER_DAY);
    const seriesWindow = { campaignId: campaign.id, createdAt: { gte: seriesStart, lte: now } };
    const [totals, dailyEvents, seriesEventCount, redemptions] = await Promise.all([
      this.aggregateCampaignEvents([campaign.id]),
      this.prisma.marketingEvent.findMany({
        where: seriesWindow,
        select: { type: true, valueVnd: true, metadata: true, createdAt: true },
        // Newest first so a truncated scan still keeps the most recent days.
        orderBy: { createdAt: 'desc' },
        take: SERIES_EVENT_CAP,
      }),
      this.prisma.marketingEvent.count({ where: seriesWindow }),
      // A campaign has no coupon FK: redemptions attribute through the order's campaignCode.
      // Personal loyalty vouchers are not public campaign coupons and stay out of marketing ROI.
      this.prisma.couponRedemption.aggregate({
        where: { order: { campaignCode: campaign.code }, coupon: { assignedUserId: null } },
        _count: { _all: true },
        _sum: { discountVnd: true },
      }),
    ]);
    const stats = this.statsFromAggregates(totals.get(campaign.id));

    const buckets = new Map<
      string,
      { date: string; sent: number; opened: number; clicked: number; subscribed: number; converted: number; spendVnd: bigint; attributedValueVnd: bigint }
    >();
    for (let cursor = seriesStart; dayKey(cursor) <= dayKey(now); cursor = new Date(cursor.getTime() + MS_PER_DAY)) {
      const key = dayKey(cursor);
      buckets.set(key, { date: key, sent: 0, opened: 0, clicked: 0, subscribed: 0, converted: 0, spendVnd: 0n, attributedValueVnd: 0n });
    }
    for (const event of dailyEvents) {
      const bucket = buckets.get(dayKey(event.createdAt));
      if (!bucket) continue;
      if (event.type === 'SPEND') bucket.spendVnd += event.valueVnd;
      else if (event.type === 'CONVERTED') {
        bucket.converted += 1;
        bucket.attributedValueVnd += event.valueVnd;
      } else {
        const count = eventBatchCount(event.metadata);
        if (event.type === 'SENT') bucket.sent += count;
        else if (event.type === 'OPENED') bucket.opened += count;
        else if (event.type === 'CLICKED') bucket.clicked += count;
        else if (event.type === 'SUBSCRIBED') bucket.subscribed += count;
      }
    }

    return {
      campaignId: campaign.id,
      code: campaign.code,
      name: campaign.name,
      status: campaign.status,
      funnel: {
        sent: stats.sent,
        opened: stats.opened,
        clicked: stats.clicked,
        subscribed: stats.subscribed,
        converted: stats.converted,
      },
      spendVnd: stats.spendVnd,
      attributedValueVnd: stats.convertedValueVnd,
      roas: stats.roas,
      ctr: stats.ctr,
      cvr: stats.cvr,
      couponRedemptions: redemptions._count._all,
      couponDiscountVnd: (redemptions._sum.discountVnd ?? 0n).toString(),
      series30d: [...buckets.values()].map((bucket) => ({
        ...bucket,
        spendVnd: bucket.spendVnd.toString(),
        attributedValueVnd: bucket.attributedValueVnd.toString(),
      })),
      // Additive: true only when the 30-day window holds more rows than the
      // series scan cap, so the daily buckets (never the totals) are partial.
      truncated: seriesEventCount > dailyEvents.length,
    };
  }

  // ---------- Admin: newsletter + overview ----------

  listSubscribers(status?: string) {
    return this.prisma.newsletterSubscriber.findMany({
      where: status ? { status } : {},
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  // ---------- Admin: storefront banners ----------

  listAdminBanners() {
    return this.prisma.banner.findMany({
      orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }],
      take: 200,
    });
  }

  async createBanner(dto: CreateBannerDto, actorId?: string) {
    const startsAt = dto.startsAt ? new Date(dto.startsAt) : null;
    const endsAt = dto.endsAt ? new Date(dto.endsAt) : null;
    this.assertBannerWindow(startsAt, endsAt);
    const title = trimmedRequired(dto.title, 'title');
    const imageUrl = trimmedRequired(dto.imageUrl, 'imageUrl');
    return this.prisma.$transaction(async (tx) => {
      const banner = await tx.banner.create({
        data: {
          title,
          subtitle: dto.subtitle?.trim() || null,
          imageUrl,
          linkUrl: dto.linkUrl?.trim() || null,
          placement: dto.placement ?? 'HOME_HERO',
          priority: dto.priority ?? 0,
          startsAt,
          endsAt,
        },
      });
      await this.audit.record(tx, {
        actorId: actorId ?? null,
        action: 'BANNER_CREATED',
        resource: 'Banner',
        resourceId: banner.id,
        meta: {
          title: banner.title,
          placement: banner.placement,
          priority: banner.priority,
          startsAt: banner.startsAt?.toISOString() ?? null,
          endsAt: banner.endsAt?.toISOString() ?? null,
        },
      });
      return banner;
    });
  }

  async updateBanner(id: string, dto: UpdateBannerDto, actorId?: string) {
    return this.prisma.$transaction(async (tx) => {
      const banner = await tx.banner.findUnique({ where: { id } });
      if (!banner) throw new NotFoundException('Banner not found');
      const startsAt = dto.startsAt === undefined ? banner.startsAt : dto.startsAt ? new Date(dto.startsAt) : null;
      const endsAt = dto.endsAt === undefined ? banner.endsAt : dto.endsAt ? new Date(dto.endsAt) : null;
      this.assertBannerWindow(startsAt, endsAt);
      const data: Prisma.BannerUpdateInput = { startsAt, endsAt };
      if (dto.title !== undefined) data.title = trimmedRequired(dto.title, 'title');
      if (dto.subtitle !== undefined) data.subtitle = dto.subtitle?.trim() || null;
      if (dto.imageUrl !== undefined) data.imageUrl = trimmedRequired(dto.imageUrl, 'imageUrl');
      if (dto.linkUrl !== undefined) data.linkUrl = dto.linkUrl?.trim() || null;
      if (dto.placement !== undefined) data.placement = dto.placement;
      if (dto.priority !== undefined) data.priority = dto.priority;
      const updated = await tx.banner.update({ where: { id }, data });
      await this.audit.record(tx, {
        actorId: actorId ?? null,
        action: 'BANNER_UPDATED',
        resource: 'Banner',
        resourceId: updated.id,
        meta: {
          title: updated.title,
          placement: updated.placement,
          priority: updated.priority,
          startsAt: updated.startsAt?.toISOString() ?? null,
          endsAt: updated.endsAt?.toISOString() ?? null,
        },
      });
      return updated;
    });
  }

  async setBannerStatus(id: string, status: 'ACTIVE' | 'HIDDEN', actorId?: string) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.banner.findUnique({ where: { id } });
      if (!existing) throw new NotFoundException('Banner not found');
      const banner = await tx.banner.update({ where: { id }, data: { status } });
      await this.audit.record(tx, {
        actorId: actorId ?? null,
        action: 'BANNER_STATUS',
        resource: 'Banner',
        resourceId: banner.id,
        meta: { title: banner.title, status },
      });
      return banner;
    });
  }

  private assertBannerWindow(startsAt: Date | null, endsAt: Date | null) {
    if (startsAt && endsAt && endsAt <= startsAt) throw new BadRequestException('endsAt must be after startsAt');
  }

  /**
   * Cross-channel snapshot: coupon economics, campaign spend vs attributed
   * value, newsletter size, and the five most relevant campaigns (running
   * first, then most recent) with their full funnel stats.
   */
  async overview() {
    const now = new Date();
    const [activeCoupons, totalRedemptions, redemptionTotals, runningCampaigns, spendTotals, convertedTotals, subscribers, campaigns] =
      await Promise.all([
        this.prisma.coupon.count({ where: { status: 'ACTIVE', startsAt: { lte: now }, endsAt: { gte: now }, assignedUserId: null } }),
        this.prisma.couponRedemption.count({ where: { coupon: { assignedUserId: null } } }),
        this.prisma.couponRedemption.aggregate({ where: { coupon: { assignedUserId: null } }, _sum: { discountVnd: true } }),
        this.prisma.marketingCampaign.count({
          where: { status: 'RUNNING', startsAt: { lte: now }, endsAt: { gte: now } },
        }),
        this.prisma.marketingEvent.aggregate({ where: { type: 'SPEND' }, _sum: { valueVnd: true } }),
        this.prisma.marketingEvent.aggregate({ where: { type: 'CONVERTED' }, _sum: { valueVnd: true } }),
        this.prisma.newsletterSubscriber.count({ where: { status: 'SUBSCRIBED' } }),
        this.prisma.marketingCampaign.findMany({ orderBy: { createdAt: 'desc' }, take: 200 }),
      ]);

    const withStats = await this.attachCampaignStats(campaigns);
    // "Đang chạy" theo cùng định nghĩa với bộ điều phối nhịp: trạng thái RUNNING
    // chỉ có nghĩa khi cửa sổ startsAt..endsAt còn bao quanh thời điểm hiện tại.
    const runningNow = (row: { status: string; startsAt: Date; endsAt: Date }) =>
      row.status === 'RUNNING' && row.startsAt.getTime() <= now.getTime() && row.endsAt.getTime() >= now.getTime();
    const topCampaigns = withStats
      .sort((a, b) => (runningNow(a) ? 0 : 1) - (runningNow(b) ? 0 : 1) || b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, 5);

    return {
      coupons: {
        active: activeCoupons,
        totalRedemptions,
        totalDiscountVnd: (redemptionTotals._sum.discountVnd ?? 0n).toString(),
      },
      campaigns: {
        running: runningCampaigns,
        totalSpendVnd: (spendTotals._sum.valueVnd ?? 0n).toString(),
        attributedValueVnd: (convertedTotals._sum.valueVnd ?? 0n).toString(),
      },
      newsletter: { subscribers },
      topCampaigns,
    };
  }
}
