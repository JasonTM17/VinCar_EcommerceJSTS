import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { maskEmail } from '../customer-insights/customer-insights.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  computeLoyaltyScore,
  findLoyaltyReward,
  LOYALTY_CUSTOMER_UNIVERSE_LIMIT,
  LOYALTY_DEFAULT_LIMIT,
  LOYALTY_DEFAULT_PAGE,
  LOYALTY_ERRORS,
  LOYALTY_MAX_LIMIT,
  LOYALTY_MAX_PAGE,
  LOYALTY_MIN_LIMIT,
  LOYALTY_PAID_ORDER_STATUSES,
  LOYALTY_QUERY_MAX_LENGTH,
  LOYALTY_REDEMPTIONS_LIMIT,
  LOYALTY_REFERRAL_STATUSES,
  LOYALTY_REWARDS,
  LOYALTY_TIER_LABELS,
  LOYALTY_TIERS,
  LOYALTY_TOP_REFERRERS_LIMIT,
  loyaltyAvailablePoints,
  netSpendVnd,
  type LoyaltyReward,
  type LoyaltyTier,
  type LoyaltyTierProgress,
} from './loyalty.constants';

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const LOYALTY_CODE_MAX_ATTEMPTS = 3;
const LOYALTY_REDEEM_HREF = '/me?tab=club';

export interface LoyaltyAdminQueryInput {
  tier?: unknown;
  q?: unknown;
  page?: unknown;
  limit?: unknown;
}

export interface LoyaltyAdminQuery {
  tier?: LoyaltyTier;
  q?: string;
  page: number;
  limit: number;
}

function parseStringParam(value: unknown, message: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw new BadRequestException(message);
  const trimmed = value.trim();
  return trimmed || undefined;
}

function parseBoundedInt(value: unknown, fallback: number, min: number, max: number, message: string): number {
  if (value === undefined) return fallback;
  if (typeof value !== 'string') throw new BadRequestException(message);
  const trimmed = value.trim();
  if (trimmed === '') return fallback;
  if (!/^\d+$/.test(trimmed)) throw new BadRequestException(message);
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) throw new BadRequestException(message);
  return parsed;
}

export function parseLoyaltyAdminQuery(input: LoyaltyAdminQueryInput = {}): LoyaltyAdminQuery {
  const tierRaw = parseStringParam(input.tier, LOYALTY_ERRORS.tierInvalid);
  if (tierRaw && !(LOYALTY_TIERS as readonly string[]).includes(tierRaw)) {
    throw new BadRequestException(LOYALTY_ERRORS.tierInvalid);
  }
  if (input.q !== undefined && typeof input.q !== 'string') throw new BadRequestException(LOYALTY_ERRORS.queryInvalid);
  const q = input.q === undefined ? undefined : input.q.trim();
  if (q !== undefined && q.length > LOYALTY_QUERY_MAX_LENGTH) throw new BadRequestException(LOYALTY_ERRORS.queryInvalid);
  const page = parseBoundedInt(input.page, LOYALTY_DEFAULT_PAGE, 1, LOYALTY_MAX_PAGE, LOYALTY_ERRORS.paginationInvalid);
  const limit = parseBoundedInt(input.limit, LOYALTY_DEFAULT_LIMIT, LOYALTY_MIN_LIMIT, LOYALTY_MAX_LIMIT, LOYALTY_ERRORS.paginationInvalid);
  return {
    tier: tierRaw as LoyaltyTier | undefined,
    q: q || undefined,
    page,
    limit,
  };
}

interface OrderGroupRow {
  userId: string;
  _sum: { amountVnd: bigint | null; discountVnd: bigint | null };
  _count: { _all: number };
}

interface ReviewGroupRow {
  userId: string;
  _count: { _all: number };
}

interface ReferralGroupRow {
  referrerUserId: string;
  status: string;
  _sum: { rewardVnd: bigint | null };
  _count: { _all: number };
}

interface ReferralStat {
  qualified: number;
  rewarded: number;
  rewardVnd: bigint;
}

const EMPTY_REFERRAL: ReferralStat = { qualified: 0, rewarded: 0, rewardVnd: 0n };

type LoyaltyReadClient = Pick<Prisma.TransactionClient, 'user' | 'order' | 'vehicleReview' | 'referral' | 'loyaltyRedemption'>;

interface LoyaltyRedemptionCouponRow {
  status: string;
  endsAt: Date;
  redemptions: Array<{ id: string }>;
}

interface LoyaltyRedemptionRow {
  id: string;
  rewardKey: string;
  rewardLabel: string;
  pointsCost: number;
  couponCode: string | null;
  discountVnd: bigint;
  expiresAt: Date | null;
  createdAt: Date;
  coupon: LoyaltyRedemptionCouponRow | null;
}

type LoyaltyRedemptionStatus = 'AVAILABLE' | 'USED' | 'EXPIRED';

function redemptionStatus(row: LoyaltyRedemptionRow, now: Date): LoyaltyRedemptionStatus {
  if (row.coupon && row.coupon.redemptions.length > 0) return 'USED';
  if (!row.coupon || row.coupon.status !== 'ACTIVE') return 'EXPIRED';
  const couponExpired = row.coupon.endsAt ? row.coupon.endsAt.getTime() < now.getTime() : false;
  const redemptionExpired = row.expiresAt ? row.expiresAt.getTime() < now.getTime() : false;
  if (couponExpired || redemptionExpired) return 'EXPIRED';
  return 'AVAILABLE';
}

function serializeRedemption(row: LoyaltyRedemptionRow, now: Date) {
  return {
    id: row.id,
    rewardKey: row.rewardKey,
    rewardLabel: row.rewardLabel,
    pointsCost: row.pointsCost,
    discountVnd: row.discountVnd.toString(),
    couponCode: row.couponCode ?? null,
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    status: redemptionStatus(row, now),
    createdAt: row.createdAt.toISOString(),
  };
}

function serializeReward(reward: LoyaltyReward, availablePoints: number) {
  return {
    key: reward.key,
    label: reward.label,
    description: reward.description,
    pointsCost: reward.pointsCost,
    discountVnd: reward.discountVnd.toString(),
    expiresInDays: reward.expiresInDays,
    canRedeem: availablePoints >= reward.pointsCost,
  };
}

function generateVoucherCode(): string {
  return `LOYAL-${randomBytes(4).toString('hex').toUpperCase()}`;
}

function formatDateVi(date: Date): string {
  return date.toLocaleDateString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

interface ComputedCustomer {
  userId: string;
  name: string;
  maskedEmail: string;
  tier: LoyaltyTier;
  tierLabel: string;
  points: number;
  spendVnd: bigint;
  orders: number;
  reviews: number;
  referrals: number;
  referralRewardsVnd: bigint;
  referral: ReferralStat;
}

function compareCustomerRows(a: ComputedCustomer, b: ComputedCustomer): number {
  if (a.points !== b.points) return b.points - a.points;
  if (a.spendVnd !== b.spendVnd) return a.spendVnd > b.spendVnd ? -1 : 1;
  if (a.name !== b.name) return a.name < b.name ? -1 : 1;
  if (a.userId !== b.userId) return a.userId < b.userId ? -1 : 1;
  return 0;
}

function serializeCustomerRow(row: ComputedCustomer) {
  return {
    userId: row.userId,
    name: row.name,
    maskedEmail: row.maskedEmail,
    tier: row.tier,
    tierLabel: row.tierLabel,
    points: row.points,
    spendVnd: row.spendVnd.toString(),
    orders: row.orders,
    reviews: row.reviews,
    referrals: row.referrals,
    referralRewardsVnd: row.referralRewardsVnd.toString(),
  };
}

@Injectable()
export class LoyaltyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  /** Customer loyalty snapshot computed on read; never writes or mints a referral code. */
  async mine(userId: string) {
    return this.loadSnapshot(this.prisma as unknown as LoyaltyReadClient, userId, new Date());
  }

  /** Bounded read-only aggregate snapshot shared by GET /me/loyalty and redeem. */
  private async loadSnapshot(client: LoyaltyReadClient, userId: string, now: Date) {
    const [user, orderAgg, reviews, referralAgg, redeemedAgg, redemptions] = await Promise.all([
      client.user.findUnique({
        where: { id: userId },
        select: { id: true, referralCode: true },
      }),
      client.order.aggregate({
        where: { userId, status: { in: [...LOYALTY_PAID_ORDER_STATUSES] } },
        _sum: { amountVnd: true, discountVnd: true },
        _count: { _all: true },
      }),
      client.vehicleReview.count({ where: { userId, status: 'PUBLISHED' } }),
      client.referral.aggregate({
        where: { referrerUserId: userId, status: { in: [...LOYALTY_REFERRAL_STATUSES] } },
        _sum: { rewardVnd: true },
        _count: { _all: true },
      }),
      client.loyaltyRedemption.aggregate({
        where: { userId },
        _sum: { pointsCost: true },
      }),
      client.loyaltyRedemption.findMany({
        where: { userId },
        select: {
          id: true,
          rewardKey: true,
          rewardLabel: true,
          pointsCost: true,
          couponCode: true,
          discountVnd: true,
          expiresAt: true,
          createdAt: true,
          coupon: {
            select: {
              status: true,
              endsAt: true,
              redemptions: { take: 1, select: { id: true } },
            },
          },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: LOYALTY_REDEMPTIONS_LIMIT,
      }),
    ]);
    if (!user) throw new NotFoundException(LOYALTY_ERRORS.userNotFound);

    const spendVnd = netSpendVnd(orderAgg._sum.amountVnd, orderAgg._sum.discountVnd);
    const orders = orderAgg._count._all;
    const referralCount = referralAgg._count._all;
    const referralRewardsVnd = referralAgg._sum.rewardVnd ?? 0n;
    const score = computeLoyaltyScore({ spendVnd, orders, reviews, referrals: referralCount });
    const lifetimePoints = score.points;
    const redeemedPoints = redeemedAgg._sum.pointsCost ?? 0;
    const points = loyaltyAvailablePoints(lifetimePoints, redeemedPoints);

    const nextTier: LoyaltyTierProgress | null = score.nextTier;
    return {
      tier: score.tier,
      tierLabel: score.tierLabel,
      points,
      lifetimePoints,
      redeemedPoints,
      nextTier,
      spendVnd: spendVnd.toString(),
      stats: {
        orders,
        reviews,
        referrals: referralCount,
        referralRewardsVnd: referralRewardsVnd.toString(),
      },
      benefits: score.benefits,
      referralCode: user.referralCode ?? null,
      rewards: LOYALTY_REWARDS.map((reward) => serializeReward(reward, points)),
      redemptions: (redemptions as LoyaltyRedemptionRow[]).map((row) => serializeRedemption(row, now)),
    };
  }

  /**
   * Exchanges available loyalty points for a personal, one-time voucher. The
   * user row is locked so concurrent redemptions serialize and cannot spend the
   * same points twice.
   */
  async redeem(userId: string, input: { rewardKey: string }) {
    const reward = findLoyaltyReward(input?.rewardKey);
    if (!reward) throw new BadRequestException(LOYALTY_ERRORS.rewardInvalid);

    for (let attempt = 1; attempt <= LOYALTY_CODE_MAX_ATTEMPTS; attempt += 1) {
      try {
        return await this.prisma.$transaction((tx) => this.redeemInTransaction(tx, userId, reward));
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        if (attempt >= LOYALTY_CODE_MAX_ATTEMPTS) throw new ConflictException(LOYALTY_ERRORS.voucherCodeConflict);
      }
    }
    throw new ConflictException(LOYALTY_ERRORS.voucherCodeConflict);
  }

  private async redeemInTransaction(
    tx: Prisma.TransactionClient,
    userId: string,
    reward: LoyaltyReward,
  ) {
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
    const user = await tx.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });
    if (!user) throw new NotFoundException(LOYALTY_ERRORS.userNotFound);

    const orderAgg = await tx.order.aggregate({
      where: { userId, status: { in: [...LOYALTY_PAID_ORDER_STATUSES] } },
      _sum: { amountVnd: true, discountVnd: true },
      _count: { _all: true },
    });
    const reviews = await tx.vehicleReview.count({ where: { userId, status: 'PUBLISHED' } });
    const referralAgg = await tx.referral.aggregate({
      where: { referrerUserId: userId, status: { in: [...LOYALTY_REFERRAL_STATUSES] } },
      _sum: { rewardVnd: true },
      _count: { _all: true },
    });
    const redeemedAgg = await tx.loyaltyRedemption.aggregate({
      where: { userId },
      _sum: { pointsCost: true },
    });

    const spendVnd = netSpendVnd(orderAgg._sum.amountVnd, orderAgg._sum.discountVnd);
    const lifetimePoints = computeLoyaltyScore({
      spendVnd,
      orders: orderAgg._count._all,
      reviews,
      referrals: referralAgg._count._all,
    }).points;
    const redeemedPoints = redeemedAgg._sum.pointsCost ?? 0;
    const availablePoints = loyaltyAvailablePoints(lifetimePoints, redeemedPoints);
    if (availablePoints < reward.pointsCost) {
      throw new BadRequestException(LOYALTY_ERRORS.insufficientPoints);
    }

    const now = new Date();
    const expiresAt = new Date(now.getTime() + reward.expiresInDays * MS_PER_DAY);
    const code = generateVoucherCode();
    const coupon = await tx.coupon.create({
      data: {
        code,
        name: reward.label,
        description: reward.description,
        discountType: 'FIXED',
        discountValue: reward.discountVnd,
        minOrderVnd: 0n,
        maxDiscountVnd: null,
        startsAt: now,
        endsAt: expiresAt,
        usageLimit: 1,
        perUserLimit: 1,
        status: 'ACTIVE',
        assignedUserId: userId,
        createdById: null,
      },
    });
    const redemption = await tx.loyaltyRedemption.create({
      data: {
        userId,
        rewardKey: reward.key,
        rewardLabel: reward.label,
        pointsCost: reward.pointsCost,
        couponId: coupon.id,
        couponCode: coupon.code,
        discountVnd: reward.discountVnd,
        expiresAt,
      },
    });

    const expiryLabel = formatDateVi(expiresAt);
    await this.notifications.notify(
      userId,
      'LOYALTY_VOUCHER_ISSUED',
      'Bạn đã đổi voucher thành công',
      `Bạn đã đổi ${reward.label} thành công. Mã voucher ${coupon.code} có hiệu lực đến hết ${expiryLabel}; dùng một lần cho đơn hàng tiếp theo trên tài khoản này, không quy đổi tiền mặt.`,
      LOYALTY_REDEEM_HREF,
      tx,
    );
    await this.audit.record(tx, {
      actorId: userId,
      action: 'LOYALTY_REDEEMED',
      resource: 'LoyaltyRedemption',
      resourceId: redemption.id,
      meta: {
        rewardKey: reward.key,
        pointsCost: reward.pointsCost,
        discountVnd: reward.discountVnd.toString(),
      },
    });

    const loyalty = await this.loadSnapshot(tx as unknown as LoyaltyReadClient, userId, now);
    const redemptionItem = serializeRedemption(
      {
        ...redemption,
        coupon: { status: coupon.status, endsAt: coupon.endsAt, redemptions: [] },
      },
      now,
    );
    return { redemption: redemptionItem, loyalty };
  }

  /**
   * Admin loyalty scoreboard over the bounded CUSTOMER universe, computed from
   * three grouped aggregate queries (never per-user N+1).
   */
  async adminList(input: LoyaltyAdminQueryInput = {}) {
    const { tier, q, page, limit } = parseLoyaltyAdminQuery(input);
    const where: Prisma.UserWhereInput = {
      role: 'CUSTOMER',
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: 'insensitive' } },
              { email: { contains: q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const loaded = await this.prisma.user.findMany({
      where,
      select: { id: true, name: true, email: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: LOYALTY_CUSTOMER_UNIVERSE_LIMIT + 1,
    });
    const truncated = loaded.length > LOYALTY_CUSTOMER_UNIVERSE_LIMIT;
    const customers = truncated ? loaded.slice(0, LOYALTY_CUSTOMER_UNIVERSE_LIMIT) : loaded;
    const ids = customers.map((customer) => customer.id);

    const orderMap = new Map<string, { amountVnd: bigint; discountVnd: bigint; count: number }>();
    const reviewMap = new Map<string, number>();
    const referralMap = new Map<string, ReferralStat>();

    if (ids.length > 0) {
      const [orderRows, reviewRows, referralRows] = await Promise.all([
        this.prisma.order.groupBy({
          by: ['userId'],
          where: { userId: { in: ids }, status: { in: [...LOYALTY_PAID_ORDER_STATUSES] } },
          _sum: { amountVnd: true, discountVnd: true },
          _count: { _all: true },
        }),
        this.prisma.vehicleReview.groupBy({
          by: ['userId'],
          where: { userId: { in: ids }, status: 'PUBLISHED' },
          _count: { _all: true },
        }),
        this.prisma.referral.groupBy({
          by: ['referrerUserId', 'status'],
          where: { referrerUserId: { in: ids }, status: { in: [...LOYALTY_REFERRAL_STATUSES] } },
          _sum: { rewardVnd: true },
          _count: { _all: true },
        }),
      ]);

      for (const row of orderRows as OrderGroupRow[]) {
        orderMap.set(row.userId, {
          amountVnd: row._sum.amountVnd ?? 0n,
          discountVnd: row._sum.discountVnd ?? 0n,
          count: row._count._all,
        });
      }
      for (const row of reviewRows as ReviewGroupRow[]) {
        reviewMap.set(row.userId, row._count._all);
      }
      for (const row of referralRows as ReferralGroupRow[]) {
        const current = referralMap.get(row.referrerUserId) ?? { ...EMPTY_REFERRAL };
        const count = row._count._all;
        if (row.status === 'QUALIFIED') current.qualified += count;
        else if (row.status === 'REWARDED') current.rewarded += count;
        current.rewardVnd += row._sum.rewardVnd ?? 0n;
        referralMap.set(row.referrerUserId, current);
      }
    }

    const needle = q?.toLowerCase();
    const eligible: ComputedCustomer[] = [];
    for (const customer of customers) {
      if (needle) {
        const haystackName = customer.name.toLowerCase();
        const haystackEmail = customer.email.toLowerCase();
        if (!haystackName.includes(needle) && !haystackEmail.includes(needle)) continue;
      }
      const orderStat = orderMap.get(customer.id);
      const spendVnd = netSpendVnd(orderStat?.amountVnd, orderStat?.discountVnd);
      const orders = orderStat?.count ?? 0;
      const reviews = reviewMap.get(customer.id) ?? 0;
      const referral = referralMap.get(customer.id) ?? EMPTY_REFERRAL;
      const referrals = referral.qualified + referral.rewarded;
      const score = computeLoyaltyScore({ spendVnd, orders, reviews, referrals });
      eligible.push({
        userId: customer.id,
        name: customer.name,
        maskedEmail: maskEmail(customer.email),
        tier: score.tier,
        tierLabel: score.tierLabel,
        points: score.points,
        spendVnd,
        orders,
        reviews,
        referrals,
        referralRewardsVnd: referral.rewardVnd,
        referral,
      });
    }

    const summary = {
      customers: eligible.length,
      totalPoints: eligible.reduce((sum, row) => sum + row.points, 0),
      tiers: LOYALTY_TIERS.map((tierKey) => ({
        tier: tierKey,
        label: LOYALTY_TIER_LABELS[tierKey],
        count: eligible.filter((row) => row.tier === tierKey).length,
      })),
      topReferrers: [...eligible]
        .filter((row) => row.referrals > 0)
        .sort((a, b) => {
          if (a.referrals !== b.referrals) return b.referrals - a.referrals;
          if (a.referralRewardsVnd !== b.referralRewardsVnd) return a.referralRewardsVnd > b.referralRewardsVnd ? -1 : 1;
          if (a.referral.qualified !== b.referral.qualified) return b.referral.qualified - a.referral.qualified;
          if (a.referral.rewarded !== b.referral.rewarded) return b.referral.rewarded - a.referral.rewarded;
          if (a.name !== b.name) return a.name < b.name ? -1 : 1;
          return a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0;
        })
        .slice(0, LOYALTY_TOP_REFERRERS_LIMIT)
        .map((row) => ({
          userId: row.userId,
          name: row.name,
          maskedEmail: row.maskedEmail,
          qualified: row.referral.qualified,
          rewarded: row.referral.rewarded,
          rewardVndTotal: row.referralRewardsVnd.toString(),
        })),
    };

    const filtered = (tier ? eligible.filter((row) => row.tier === tier) : eligible).sort(compareCustomerRows);
    const total = filtered.length;
    const start = (page - 1) * limit;
    const data = filtered.slice(start, start + limit).map(serializeCustomerRow);

    return {
      data,
      meta: { page, limit, total, pages: Math.ceil(total / limit) },
      summary,
      truncated,
    };
  }
}
