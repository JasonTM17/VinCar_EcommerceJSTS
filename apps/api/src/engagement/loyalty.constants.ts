/** Only deposited/allocated/delivered orders count toward loyalty spend. */
export const LOYALTY_PAID_ORDER_STATUSES = ['DEPOSIT_PAID', 'ALLOCATED', 'DELIVERED'] as const;
/** Only qualified/rewarded referrals count toward the referrer's loyalty points. */
export const LOYALTY_REFERRAL_STATUSES = ['QUALIFIED', 'REWARDED'] as const;

export const POINTS_PER_100K_VND = 1;
export const REVIEW_POINTS = 50;
export const REFERRAL_QUALIFIED_POINTS = 100;

export const LOYALTY_TIERS = ['BRONZE', 'SILVER', 'GOLD', 'PLATINUM'] as const;
export type LoyaltyTier = (typeof LOYALTY_TIERS)[number];

export const LOYALTY_TIER_THRESHOLDS: Record<LoyaltyTier, number> = {
  BRONZE: 0,
  SILVER: 300,
  GOLD: 1000,
  PLATINUM: 3000,
};

export const LOYALTY_TIER_LABELS: Record<LoyaltyTier, string> = {
  BRONZE: 'Đồng',
  SILVER: 'Bạc',
  GOLD: 'Vàng',
  PLATINUM: 'Bạch kim',
};

/**
 * Non-monetary recognition only. No tier promises a discount or cash value;
 * each benefit is an operational priority the dealer can actually honour.
 */
export const LOYALTY_BENEFITS: Record<LoyaltyTier, readonly string[]> = {
  BRONZE: [
    'Tư vấn mua xe qua hotline trong giờ làm việc',
    'Đặt lịch lái thử trực tuyến',
    'Nhận thông tin sự kiện trải nghiệm xe',
  ],
  SILVER: [
    'Ưu tiên khung giờ lái thử cuối tuần',
    'Tư vấn viên theo dõi yêu cầu của bạn',
    'Mời tham dự sự kiện trải nghiệm xe',
  ],
  GOLD: [
    'Ưu tiên lịch bảo dưỡng và hỗ trợ cứu hộ',
    'Chăm sóc 1-1 qua kênh liên hệ riêng',
    'Ưu tiên lái thử mẫu xe mới',
  ],
  PLATINUM: [
    'Chăm sóc 1-1 dành riêng',
    'Ưu tiên cao nhất lịch bảo dưỡng và cứu hộ',
    'Lời mời sự kiện và trải nghiệm mẫu xe mới',
    'Hỗ trợ tiếp nhận yêu cầu đặc biệt',
  ],
};

export type LoyaltyRewardKey = 'VOUCHER_1M' | 'VOUCHER_3M' | 'VOUCHER_6M';

export interface LoyaltyReward {
  readonly key: LoyaltyRewardKey;
  readonly label: string;
  readonly description: string;
  readonly pointsCost: number;
  readonly discountVnd: bigint;
  readonly expiresInDays: number;
}

/** Personal, one-time voucher rewards; points are deducted from available balance. */
export const LOYALTY_REWARDS = [
  {
    key: 'VOUCHER_1M',
    label: 'Voucher 1 triệu',
    description: 'Giảm trực tiếp 1.000.000đ cho đơn hàng tiếp theo; dùng một lần, không quy đổi tiền mặt.',
    pointsCost: 300,
    discountVnd: 1_000_000n,
    expiresInDays: 30,
  },
  {
    key: 'VOUCHER_3M',
    label: 'Voucher 3 triệu',
    description: 'Giảm trực tiếp 3.000.000đ cho đơn hàng tiếp theo; dùng một lần, không quy đổi tiền mặt.',
    pointsCost: 800,
    discountVnd: 3_000_000n,
    expiresInDays: 45,
  },
  {
    key: 'VOUCHER_6M',
    label: 'Voucher 6 triệu',
    description: 'Giảm trực tiếp 6.000.000đ cho đơn hàng tiếp theo; dùng một lần, không quy đổi tiền mặt.',
    pointsCost: 1500,
    discountVnd: 6_000_000n,
    expiresInDays: 60,
  },
] as const satisfies readonly LoyaltyReward[];

export const LOYALTY_REWARD_KEYS: readonly LoyaltyRewardKey[] = LOYALTY_REWARDS.map((reward) => reward.key);

export function findLoyaltyReward(key: string | null | undefined): LoyaltyReward | undefined {
  if (typeof key !== 'string') return undefined;
  return LOYALTY_REWARDS.find((reward) => reward.key === key);
}

/** Spendable points: lifetime points minus points already redeemed, never negative. */
export function loyaltyAvailablePoints(lifetimePoints: number, redeemedPoints: number): number {
  const lifetime = Number.isFinite(lifetimePoints) ? Math.max(0, Math.trunc(lifetimePoints)) : 0;
  const redeemed = Number.isFinite(redeemedPoints) ? Math.max(0, Math.trunc(redeemedPoints)) : 0;
  return Math.max(0, lifetime - redeemed);
}

export const LOYALTY_REDEMPTIONS_LIMIT = 20;
export const LOYALTY_CUSTOMER_UNIVERSE_LIMIT = 5000;
export const LOYALTY_DEFAULT_PAGE = 1;
export const LOYALTY_MAX_PAGE = 1_000_000;
export const LOYALTY_DEFAULT_LIMIT = 25;
export const LOYALTY_MIN_LIMIT = 1;
export const LOYALTY_MAX_LIMIT = 100;
export const LOYALTY_TOP_REFERRERS_LIMIT = 10;
export const LOYALTY_QUERY_MAX_LENGTH = 80;

export const LOYALTY_ERRORS = {
  tierInvalid: 'LOYALTY_TIER_INVALID: Hạng thành viên chỉ chấp nhận BRONZE, SILVER, GOLD hoặc PLATINUM.',
  queryInvalid: `LOYALTY_QUERY_INVALID: Từ khóa tìm kiếm không hợp lệ (tối đa ${LOYALTY_QUERY_MAX_LENGTH} ký tự).`,
  paginationInvalid: `LOYALTY_PAGINATION_INVALID: Tham số phân trang không hợp lệ (trang tối thiểu 1, tối đa ${LOYALTY_MAX_LIMIT} mục mỗi trang).`,
  userNotFound: 'LOYALTY_USER_NOT_FOUND: Không tìm thấy tài khoản.',
  rewardInvalid: 'LOYALTY_REWARD_INVALID: Mã quà tặng không hợp lệ.',
  insufficientPoints: 'LOYALTY_INSUFFICIENT_POINTS: Bạn không đủ điểm để đổi quà này.',
  voucherCodeConflict: 'LOYALTY_CODE_CONFLICT: Không thể tạo mã voucher hợp lệ, vui lòng thử lại.',
} as const;

export interface LoyaltyTierProgress {
  tier: LoyaltyTier;
  tierLabel: string;
  requiredPoints: number;
  remainingPoints: number;
}

export interface LoyaltyScore {
  tier: LoyaltyTier;
  tierLabel: string;
  points: number;
  nextTier: LoyaltyTierProgress | null;
  benefits: string[];
}

export interface LoyaltyScoreInput {
  spendVnd: bigint;
  orders: number;
  reviews: number;
  referrals: number;
}

/** Clamp a single net order amount (amount - discount) to a non-negative BigInt. */
export function netSpendVnd(amountVnd: bigint | number | null | undefined, discountVnd: bigint | number | null | undefined): bigint {
  const amount = typeof amountVnd === 'bigint' ? amountVnd : 0n;
  const discount = typeof discountVnd === 'bigint' ? discountVnd : 0n;
  const net = amount - discount;
  return net > 0n ? net : 0n;
}

/** Floor spend/100k plus fixed review/referral bonuses; negative inputs are treated as zero. */
export function loyaltyPoints(input: Pick<LoyaltyScoreInput, 'spendVnd' | 'reviews' | 'referrals'>): number {
  const spend = typeof input.spendVnd === 'bigint' && input.spendVnd > 0n ? input.spendVnd : 0n;
  const reviews = Math.max(0, Math.trunc(Number.isFinite(input.reviews) ? input.reviews : 0));
  const referrals = Math.max(0, Math.trunc(Number.isFinite(input.referrals) ? input.referrals : 0));
  const total =
    (spend / 100_000n) * BigInt(POINTS_PER_100K_VND) + BigInt(reviews) * BigInt(REVIEW_POINTS) + BigInt(referrals) * BigInt(REFERRAL_QUALIFIED_POINTS);
  const max = BigInt(Number.MAX_SAFE_INTEGER);
  return Number(total > max ? max : total);
}

export function loyaltyTierForPoints(points: number): LoyaltyTier {
  const safe = Number.isFinite(points) ? points : 0;
  let current: LoyaltyTier = 'BRONZE';
  for (const tier of LOYALTY_TIERS) {
    if (safe >= LOYALTY_TIER_THRESHOLDS[tier]) current = tier;
  }
  return current;
}

export function nextLoyaltyTier(points: number): LoyaltyTierProgress | null {
  const safe = Number.isFinite(points) ? Math.max(0, points) : 0;
  for (const tier of LOYALTY_TIERS) {
    const requiredPoints = LOYALTY_TIER_THRESHOLDS[tier];
    if (requiredPoints > safe) {
      return {
        tier,
        tierLabel: LOYALTY_TIER_LABELS[tier],
        requiredPoints,
        remainingPoints: requiredPoints - safe,
      };
    }
  }
  return null;
}

export function computeLoyaltyScore(input: LoyaltyScoreInput): LoyaltyScore {
  const points = loyaltyPoints(input);
  const tier = loyaltyTierForPoints(points);
  return {
    tier,
    tierLabel: LOYALTY_TIER_LABELS[tier],
    points,
    nextTier: nextLoyaltyTier(points),
    benefits: [...LOYALTY_BENEFITS[tier]],
  };
}
