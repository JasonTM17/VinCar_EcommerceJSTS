import {
  computeLoyaltyScore,
  LOYALTY_BENEFITS,
  LOYALTY_TIER_LABELS,
  loyaltyPoints,
  loyaltyTierForPoints,
  netSpendVnd,
  nextLoyaltyTier,
  POINTS_PER_100K_VND,
  REFERRAL_QUALIFIED_POINTS,
  REVIEW_POINTS,
} from './loyalty.constants';

describe('loyalty scoring helpers', () => {
  it('exposes the fixed point constants', () => {
    expect(POINTS_PER_100K_VND).toBe(1);
    expect(REVIEW_POINTS).toBe(50);
    expect(REFERRAL_QUALIFIED_POINTS).toBe(100);
  });

  it('floors spend / 100k and adds review + referral bonuses', () => {
    expect(loyaltyPoints({ spendVnd: 0n, reviews: 0, referrals: 0 })).toBe(0);
    expect(loyaltyPoints({ spendVnd: 99_999n, reviews: 0, referrals: 0 })).toBe(0);
    expect(loyaltyPoints({ spendVnd: 100_000n, reviews: 0, referrals: 0 })).toBe(1);
    expect(loyaltyPoints({ spendVnd: 250_000_000n, reviews: 2, referrals: 3 })).toBe(2500 + 100 + 300);
    expect(loyaltyPoints({ spendVnd: -50_000n, reviews: -1, referrals: NaN })).toBe(0);
  });

  it('maps tier thresholds at exact boundaries', () => {
    expect(loyaltyTierForPoints(0)).toBe('BRONZE');
    expect(loyaltyTierForPoints(299)).toBe('BRONZE');
    expect(loyaltyTierForPoints(300)).toBe('SILVER');
    expect(loyaltyTierForPoints(999)).toBe('SILVER');
    expect(loyaltyTierForPoints(1000)).toBe('GOLD');
    expect(loyaltyTierForPoints(2999)).toBe('GOLD');
    expect(loyaltyTierForPoints(3000)).toBe('PLATINUM');
    expect(loyaltyTierForPoints(999999)).toBe('PLATINUM');
  });

  it('computes next tier progress or null at PLATINUM', () => {
    expect(nextLoyaltyTier(0)).toEqual({ tier: 'SILVER', tierLabel: 'Bạc', requiredPoints: 300, remainingPoints: 300 });
    expect(nextLoyaltyTier(299)).toEqual({ tier: 'SILVER', tierLabel: 'Bạc', requiredPoints: 300, remainingPoints: 1 });
    expect(nextLoyaltyTier(300)).toEqual({ tier: 'GOLD', tierLabel: 'Vàng', requiredPoints: 1000, remainingPoints: 700 });
    expect(nextLoyaltyTier(1000)).toEqual({ tier: 'PLATINUM', tierLabel: 'Bạch kim', requiredPoints: 3000, remainingPoints: 2000 });
    expect(nextLoyaltyTier(3000)).toBeNull();
  });

  it('returns vi-VN labels, non-monetary benefits and score object', () => {
    const score = computeLoyaltyScore({ spendVnd: 30_000_000n, orders: 2, reviews: 1, referrals: 1 });
    expect(score.points).toBe(300 + 50 + 100);
    expect(score.tier).toBe('SILVER');
    expect(score.tierLabel).toBe(LOYALTY_TIER_LABELS.SILVER);
    expect(score.benefits).toEqual([...LOYALTY_BENEFITS.SILVER]);
    expect(score.nextTier).toEqual({ tier: 'GOLD', tierLabel: 'Vàng', requiredPoints: 1000, remainingPoints: 550 });
    expect(score.benefits.join(' ')).not.toMatch(/giảm giá|%|VND/i);
  });

  it('clamps net spend to non-negative BigInt', () => {
    expect(netSpendVnd(500n, 200n)).toBe(300n);
    expect(netSpendVnd(100n, 500n)).toBe(0n);
    expect(netSpendVnd(null, null)).toBe(0n);
    expect(netSpendVnd(undefined, undefined)).toBe(0n);
  });
});
