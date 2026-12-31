import type { Prisma, PrismaClient } from '@prisma/client';

/**
 * Occasion-based promotional email sweep.
 *
 * Runs from the shared growth tick (API embedded maintenance loop and the
 * standalone worker) at most once per opted-in customer per Vietnam calendar
 * day/occasion. Delivery is queued through the transactional outbox with a
 * deterministic event id, so concurrent sweeps and retries are idempotent.
 *
 * Consent is explicit: only CUSTOMER accounts with `marketingEmail = true` are
 * eligible, and the outbox dispatcher re-checks the flag at send time. Every
 * promotional template includes an unsubscribe link that clears the flag.
 */

export const PROMOTION_OCCASION_TYPE = 'PROMOTION_OCCASION';

const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000;
const BATCH_SIZE = 200;
const MAX_USERS_PER_RUN = 5000;
const OCCASION_LOOKBACK_DAYS = 365;

export type OccasionTheme =
  | 'newyear'
  | 'tet'
  | 'valentine'
  | 'women'
  | 'national'
  | 'family'
  | 'blackfriday'
  | 'christmas'
  | 'birthday';

export interface OccasionDefinition {
  code: string;
  name: string;
  theme: OccasionTheme;
  eyebrow: string;
  headline: string;
  message: string;
}

export interface CouponOffer {
  couponCode: string;
  couponName: string;
  description: string | null;
  discountType: string;
  discountValue: string;
  maxDiscountVnd: string | null;
  minOrderVnd: string;
  endsAt: string;
}

type CouponSnapshotSource = {
  code: string;
  name: string;
  description: string | null;
  discountType: string;
  discountValue: bigint;
  maxDiscountVnd: bigint | null;
  minOrderVnd: bigint;
  endsAt: Date;
};

/**
 * Lunar New Year (Tết Nguyên Đán) falls on a different solar date each year.
 * Tabulated for the years the storefront is planned to run; outside this table
 * the Tết occasion is skipped rather than risking a wrong date.
 */
const TET_DATES: Record<number, string> = {
  2026: '02-17',
  2027: '02-06',
  2028: '01-26',
  2029: '02-13',
  2030: '02-03',
};

const OCCASIONS: Record<string, OccasionDefinition> = {
  NEW_YEAR: {
    code: 'NEW_YEAR',
    name: 'Tết Dương lịch',
    theme: 'newyear',
    eyebrow: 'Ưu đãi đầu năm',
    headline: 'Chào năm mới, sẵn sàng hành trình mới',
    message:
      'Một năm mới đang đến gần. Lạc Việt EV gửi bạn ưu đãi đặc biệt để bắt đầu hành trình xe điện thật trọn vẹn.',
  },
  TET: {
    code: 'TET',
    name: 'Tết Nguyên Đán',
    theme: 'tet',
    eyebrow: 'Ưu đãi đầu xuân',
    headline: 'Xuân an khang, vạn dặm bình an',
    message:
      'Chúc bạn và gia đình một mùa Tết ấm áp, an khang. Lạc Việt EV gửi bạn ưu đãi đặc biệt để khởi đầu năm mới thật trọn vẹn.',
  },
  VALENTINE: {
    code: 'VALENTINE',
    name: 'Valentine',
    theme: 'valentine',
    eyebrow: 'Ưu đãi tháng yêu thương',
    headline: 'Thêm một lý do để bên nhau trên mọi hành trình',
    message:
      'Lạc Việt EV gửi bạn ưu đãi đặc biệt dịp Valentine để những chuyến đi cùng người thương thêm trọn vẹn.',
  },
  WOMEN_DAY: {
    code: 'WOMEN_DAY',
    name: 'Quốc tế Phụ nữ 8/3',
    theme: 'women',
    eyebrow: 'Tôn vinh phái đẹp',
    headline: 'Món quà xứng tầm cho người phụ nữ bạn yêu thương',
    message:
      'Nhân ngày Quốc tế Phụ nữ, Lạc Việt EV gửi bạn ưu đãi đặc biệt để lựa chọn chiếc xe điện đồng hành cùng những người phụ nữ tuyệt vời.',
  },
  REUNIFICATION: {
    code: 'REUNIFICATION',
    name: 'Ngày 30/4',
    theme: 'national',
    eyebrow: 'Ưu đãi kỳ nghỉ lễ',
    headline: 'Kỳ nghỉ trọn vẹn, hành trình thong dong',
    message:
      'Nhân dịp kỷ niệm Ngày Giải phóng miền Nam 30/4, Lạc Việt EV gửi bạn ưu đãi đặc biệt cho những chuyến đi nghỉ lễ.',
  },
  LABOR_DAY: {
    code: 'LABOR_DAY',
    name: 'Ngày Quốc tế Lao động 1/5',
    theme: 'national',
    eyebrow: 'Ưu đãi kỳ nghỉ lễ',
    headline: 'Xứng đáng tận hưởng sau những ngày làm việc chăm chỉ',
    message:
      'Nhân ngày Quốc tế Lao động, Lạc Việt EV gửi bạn ưu đãi đặc biệt để kỳ nghỉ của bạn thêm trọn vẹn.',
  },
  FAMILY_DAY: {
    code: 'FAMILY_DAY',
    name: 'Ngày Gia đình Việt Nam 28/6',
    theme: 'family',
    eyebrow: 'Ấm áp bên gia đình',
    headline: 'Cùng cả nhà trên mọi hành trình',
    message:
      'Nhân Ngày Gia đình Việt Nam, Lạc Việt EV gửi bạn ưu đãi đặc biệt để những chuyến đi cùng gia đình thêm gần gũi.',
  },
  NATIONAL_DAY: {
    code: 'NATIONAL_DAY',
    name: 'Quốc khánh 2/9',
    theme: 'national',
    eyebrow: 'Ưu đãi ngày Quốc khánh',
    headline: 'Mừng ngày Quốc khánh, rộn ràng hành trình mới',
    message: 'Nhân dịp Quốc khánh 2/9, Lạc Việt EV gửi bạn ưu đãi đặc biệt cho kỳ nghỉ lễ.',
  },
  VIETNAMESE_WOMEN_DAY: {
    code: 'VIETNAMESE_WOMEN_DAY',
    name: 'Ngày Phụ nữ Việt Nam 20/10',
    theme: 'women',
    eyebrow: 'Tôn vinh phái đẹp',
    headline: 'Gửi trọn yêu thương đến những người phụ nữ Việt',
    message:
      'Nhân Ngày Phụ nữ Việt Nam 20/10, Lạc Việt EV gửi bạn ưu đãi đặc biệt dành tặng những người phụ nữ bạn trân quý.',
  },
  BLACK_FRIDAY: {
    code: 'BLACK_FRIDAY',
    name: 'Black Friday',
    theme: 'blackfriday',
    eyebrow: 'Ưu đãi cuối năm',
    headline: 'Black Friday — bứt phá giới hạn, chạm tay ưu đãi',
    message: 'Lạc Việt EV gửi bạn ưu đãi đặc biệt dịp Black Friday. Số lượng có hạn, đừng bỏ lỡ.',
  },
  CHRISTMAS: {
    code: 'CHRISTMAS',
    name: 'Giáng sinh',
    theme: 'christmas',
    eyebrow: 'Ưu đãi mùa lễ hội',
    headline: 'Giáng sinh rộn ràng, hành trình lung linh',
    message:
      'Lạc Việt EV gửi bạn ưu đãi đặc biệt mùa Giáng sinh để hành trình cuối năm thêm rực rỡ.',
  },
};

export const BIRTHDAY_OCCASION: OccasionDefinition = {
  code: 'BIRTHDAY',
  name: 'Sinh nhật',
  theme: 'birthday',
  eyebrow: 'Chúc mừng sinh nhật',
  headline: 'Chúc bạn một ngày sinh nhật thật đặc biệt',
  message:
    'Lạc Việt EV chúc bạn tuổi mới nhiều niềm vui và những hành trình đáng nhớ. Gửi bạn ưu đãi đặc biệt nhân dịp sinh nhật.',
};

const FIXED_OCCASIONS: Record<string, OccasionDefinition> = {
  '01-01': OCCASIONS.NEW_YEAR,
  '02-14': OCCASIONS.VALENTINE,
  '03-08': OCCASIONS.WOMEN_DAY,
  '04-30': OCCASIONS.REUNIFICATION,
  '05-01': OCCASIONS.LABOR_DAY,
  '06-28': OCCASIONS.FAMILY_DAY,
  '09-02': OCCASIONS.NATIONAL_DAY,
  '10-20': OCCASIONS.VIETNAMESE_WOMEN_DAY,
  '12-25': OCCASIONS.CHRISTMAS,
};

export function vietnamDateParts(now: Date): { year: number; month: number; day: number } {
  // Vietnam has a fixed UTC+7 offset with no daylight saving time.
  const local = new Date(now.getTime() + VIETNAM_OFFSET_MS);
  return { year: local.getUTCFullYear(), month: local.getUTCMonth() + 1, day: local.getUTCDate() };
}

/** UTC instant of 00:00 on the current Vietnam calendar day. */
export function startOfVietnamDayUtc(now: Date): Date {
  const { year, month, day } = vietnamDateParts(now);
  return new Date(Date.UTC(year, month - 1, day) - VIETNAM_OFFSET_MS);
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** Last Friday of November for the given year (Black Friday). */
function blackFridayDate(year: number): string {
  for (let day = 30; day >= 24; day -= 1) {
    if (new Date(Date.UTC(year, 10, day)).getUTCDay() === 5) return `11-${pad2(day)}`;
  }
  return '11-27';
}

/** Returns the occasion active on the Vietnam calendar date, or null. */
export function occasionForVietnamDate(now: Date): OccasionDefinition | null {
  const { year, month, day } = vietnamDateParts(now);
  const monthDay = `${pad2(month)}-${pad2(day)}`;
  const tetDate = TET_DATES[year];
  if (tetDate && tetDate === monthDay) return OCCASIONS.TET;
  if (monthDay === blackFridayDate(year)) return OCCASIONS.BLACK_FRIDAY;
  return FIXED_OCCASIONS[monthDay] ?? null;
}

export function promotionOccasionEventId(userId: string, occasionCode: string, year: number): string {
  return `promo_occasion:${occasionCode}:${year}:${userId}`;
}

/** Deterministic id prefix for all events of one occasion day. */
export function promotionOccasionEventPrefix(occasionCode: string, year: number): string {
  return `promo_occasion:${occasionCode}:${year}:`;
}

export function promotionBirthdayEventId(userId: string, year: number): string {
  return `promo_birthday:${year}:${userId}`;
}

export function couponOfferSnapshot(coupon: CouponSnapshotSource): CouponOffer {
  return {
    couponCode: coupon.code,
    couponName: coupon.name,
    description: coupon.description,
    discountType: coupon.discountType,
    discountValue: coupon.discountValue.toString(),
    maxDiscountVnd: coupon.maxDiscountVnd === null ? null : coupon.maxDiscountVnd.toString(),
    minOrderVnd: coupon.minOrderVnd.toString(),
    endsAt: coupon.endsAt.toISOString(),
  };
}

/**
 * Picks one active public (non-personal) coupon that is valid at `now` and has
 * not exhausted its global usage limit. Deterministic: soonest-expiring first,
 * then code ascending. Returns the JSON-safe offer snapshot used by the
 * welcome and occasion templates.
 */
export async function findActivePublicCoupon(
  db: Pick<PrismaClient, 'coupon' | 'couponRedemption'>,
  now: Date = new Date(),
): Promise<CouponOffer | null> {
  const candidates = await db.coupon.findMany({
    where: {
      status: 'ACTIVE',
      assignedUserId: null,
      startsAt: { lte: now },
      endsAt: { gte: now },
    },
    orderBy: [{ endsAt: 'asc' }, { code: 'asc' }],
    take: 20,
    select: {
      id: true,
      code: true,
      name: true,
      description: true,
      discountType: true,
      discountValue: true,
      maxDiscountVnd: true,
      minOrderVnd: true,
      endsAt: true,
      usageLimit: true,
    },
  });

  for (const coupon of candidates) {
    if (coupon.usageLimit !== null) {
      const used = await db.couponRedemption.count({ where: { couponId: coupon.id } });
      if (used >= coupon.usageLimit) continue;
    }
    return couponOfferSnapshot(coupon);
  }
  return null;
}

/**
 * Queues one promotional email per opted-in customer for today's Vietnam
 * occasion, provided an active public coupon exists to advertise. Idempotent
 * through deterministic outbox ids + skipDuplicates, so it is safe to invoke
 * from every maintenance tick and from both API and worker processes.
 */
export async function sendOccasionPromotions(
  db: PrismaClient,
  now: Date = new Date(),
): Promise<{ occasionCode: string | null; queued: number }> {
  const occasion = occasionForVietnamDate(now);
  if (!occasion) return { occasionCode: null, queued: 0 };

  const offer = await findActivePublicCoupon(db, now);
  if (!offer) return { occasionCode: occasion.code, queued: 0 };

  const { year } = vietnamDateParts(now);
  const dayStart = startOfVietnamDayUtc(now);
  const lookbackStart = new Date(now.getTime() - OCCASION_LOOKBACK_DAYS * 86400000);

  // Avoid rescanning customers already queued for today's occasion.
  const alreadyQueued = await db.outboxEvent.findMany({
    where: {
      type: PROMOTION_OCCASION_TYPE,
      createdAt: { gte: lookbackStart },
    },
    select: { id: true },
    take: 100000,
  });
  const prefix = promotionOccasionEventPrefix(occasion.code, year);
  const queuedUserIds = new Set(
    alreadyQueued
      .filter((row) => row.id.startsWith(prefix))
      .map((row) => row.id.slice(prefix.length)),
  );

  let cursor: string | undefined;
  let scanned = 0;
  let queued = 0;

  while (scanned < MAX_USERS_PER_RUN) {
    const users = await db.user.findMany({
      where: {
        role: 'CUSTOMER',
        marketingEmail: true,
        // Customers who registered today already receive the welcome offer.
        createdAt: { lt: dayStart },
        ...(cursor ? { id: { gt: cursor } } : {}),
      },
      select: { id: true, name: true },
      orderBy: { id: 'asc' },
      take: BATCH_SIZE,
    });
    if (users.length === 0) break;
    cursor = users[users.length - 1]!.id;
    scanned += users.length;

    const targets = users.filter((user) => !queuedUserIds.has(user.id));
    if (targets.length > 0) {
      const result = await db.outboxEvent.createMany({
        data: targets.map((user) => {
          const payload: Prisma.InputJsonObject = {
            userId: user.id,
            displayName: user.name,
            occasionCode: occasion.code,
            occasionName: occasion.name,
            occasionTheme: occasion.theme,
            occasionEyebrow: occasion.eyebrow,
            occasionHeadline: occasion.headline,
            occasionMessage: occasion.message,
            offer: {
              couponCode: offer.couponCode,
              couponName: offer.couponName,
              description: offer.description,
              discountType: offer.discountType,
              discountValue: offer.discountValue,
              maxDiscountVnd: offer.maxDiscountVnd,
              minOrderVnd: offer.minOrderVnd,
              endsAt: offer.endsAt,
            },
            href: `/vehicles?utm_source=email&utm_medium=occasion&utm_campaign=${occasion.code.toLowerCase()}`,
            channels: ['email'],
          };
          return {
            id: promotionOccasionEventId(user.id, occasion.code, year),
            type: PROMOTION_OCCASION_TYPE,
            status: 'PENDING',
            payload,
          };
        }),
        skipDuplicates: true,
      });
      queued += result.count;
    }

    if (users.length < BATCH_SIZE) break;
  }

  return { occasionCode: occasion.code, queued };
}

/**
 * Queues one birthday promotion per opted-in customer whose saved date of
 * birth (stored as UTC midnight for a YYYY-MM-DD date) falls on today's
 * Vietnam calendar date. Idempotent per user + year via deterministic ids.
 */
export async function sendBirthdayPromotions(
  db: PrismaClient,
  now: Date = new Date(),
): Promise<{ occasionCode: string | null; queued: number }> {
  const { year, month, day } = vietnamDateParts(now);
  const offer = await findActivePublicCoupon(db, now);
  if (!offer) return { occasionCode: 'BIRTHDAY', queued: 0 };

  const prefix = `promo_birthday:${year}:`;
  const alreadyQueued = await db.outboxEvent.findMany({
    where: {
      type: PROMOTION_OCCASION_TYPE,
      createdAt: { gte: new Date(now.getTime() - OCCASION_LOOKBACK_DAYS * 86400000) },
    },
    select: { id: true },
    take: 100000,
  });
  const queuedUserIds = new Set(
    alreadyQueued.filter((row) => row.id.startsWith(prefix)).map((row) => row.id.slice(prefix.length)),
  );

  let cursor: string | undefined;
  let scanned = 0;
  let queued = 0;

  while (scanned < MAX_USERS_PER_RUN) {
    const users = await db.user.findMany({
      where: {
        role: 'CUSTOMER',
        marketingEmail: true,
        dateOfBirth: { not: null },
        ...(cursor ? { id: { gt: cursor } } : {}),
      },
      select: { id: true, name: true, dateOfBirth: true },
      orderBy: { id: 'asc' },
      take: BATCH_SIZE,
    });
    if (users.length === 0) break;
    cursor = users[users.length - 1]!.id;
    scanned += users.length;

    const targets = users.filter((user) => {
      if (!user.dateOfBirth || queuedUserIds.has(user.id)) return false;
      return user.dateOfBirth.getUTCMonth() + 1 === month && user.dateOfBirth.getUTCDate() === day;
    });
    if (targets.length > 0) {
      const result = await db.outboxEvent.createMany({
        data: targets.map((user) => {
          const payload: Prisma.InputJsonObject = {
            userId: user.id,
            displayName: user.name,
            occasionCode: BIRTHDAY_OCCASION.code,
            occasionName: BIRTHDAY_OCCASION.name,
            occasionTheme: BIRTHDAY_OCCASION.theme,
            occasionEyebrow: BIRTHDAY_OCCASION.eyebrow,
            occasionHeadline: BIRTHDAY_OCCASION.headline,
            occasionMessage: BIRTHDAY_OCCASION.message,
            offer: {
              couponCode: offer.couponCode,
              couponName: offer.couponName,
              description: offer.description,
              discountType: offer.discountType,
              discountValue: offer.discountValue,
              maxDiscountVnd: offer.maxDiscountVnd,
              minOrderVnd: offer.minOrderVnd,
              endsAt: offer.endsAt,
            },
            href: `/vehicles?utm_source=email&utm_medium=birthday&utm_campaign=birthday`,
            channels: ['email'],
          };
          return {
            id: promotionBirthdayEventId(user.id, year),
            type: PROMOTION_OCCASION_TYPE,
            status: 'PENDING',
            payload,
          };
        }),
        skipDuplicates: true,
      });
      queued += result.count;
    }

    if (users.length < BATCH_SIZE) break;
  }

  return { occasionCode: 'BIRTHDAY', queued };
}
