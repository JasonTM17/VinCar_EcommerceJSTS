export type CartSeed = {
  modelId: string;
  category: string;
  segment: string | null;
  bodyStyle: string | null;
  powertrain: string;
  seats: number;
  priceVnd: bigint | null;
};

export type RecommendationCandidate = {
  id: string;
  slug: string;
  name: string;
  brandName: string;
  category: string;
  segment: string | null;
  bodyStyle: string | null;
  powertrain: string;
  seats: number;
  cardImage: string | null;
  heroImage: string | null;
  lowestPriceVnd: bigint | null;
  trim: { id: string; name: string; basePriceVnd: bigint; rangeKm: number } | null;
};

export type CartRecommendationReason =
  | 'SAME_SEGMENT'
  | 'SAME_CATEGORY'
  | 'SAME_BODY_STYLE'
  | 'SAME_POWERTRAIN'
  | 'SIMILAR_SEATS'
  | 'SIMILAR_PRICE';

export type RankedCartRecommendation = {
  candidate: RecommendationCandidate;
  score: number;
  reasonCodes: CartRecommendationReason[];
};

function absBigInt(value: bigint): bigint {
  return value < 0n ? -value : value;
}

function scoreAgainstSeed(seed: CartSeed, candidate: RecommendationCandidate): { score: number; reasons: Set<CartRecommendationReason> } {
  const reasons = new Set<CartRecommendationReason>();
  let score = 0;

  if (seed.segment && candidate.segment && seed.segment === candidate.segment) {
    score += 5;
    reasons.add('SAME_SEGMENT');
  }
  if (seed.category === candidate.category) {
    score += 3;
    reasons.add('SAME_CATEGORY');
  }
  if (seed.bodyStyle && candidate.bodyStyle && seed.bodyStyle === candidate.bodyStyle) {
    score += 3;
    reasons.add('SAME_BODY_STYLE');
  }
  if (seed.powertrain === candidate.powertrain) {
    score += 2;
    reasons.add('SAME_POWERTRAIN');
  }
  const seatDelta = Math.abs(seed.seats - candidate.seats);
  if (seatDelta <= 1) {
    score += seatDelta === 0 ? 2 : 1;
    reasons.add('SIMILAR_SEATS');
  }
  if (seed.priceVnd && seed.priceVnd > 0n && candidate.lowestPriceVnd !== null && candidate.lowestPriceVnd > 0n) {
    const maxPrice = seed.priceVnd > candidate.lowestPriceVnd ? seed.priceVnd : candidate.lowestPriceVnd;
    const delta = absBigInt(seed.priceVnd - candidate.lowestPriceVnd);
    // Exact integer ratio comparison without truncation: delta/max <= 15% / 30%.
    if (delta * 100n <= maxPrice * 15n) {
      score += 3;
      reasons.add('SIMILAR_PRICE');
    } else if (delta * 100n <= maxPrice * 30n) {
      score += 1;
      reasons.add('SIMILAR_PRICE');
    }
  }
  return { score, reasons };
}

/**
 * Content-based recommender seeded by cart contents. Only PUBLISHED candidate
 * vehicles that are not already in the cart can appear. The result is fully
 * deterministic: score desc, then closest price to the cart average, then slug.
 */
export function recommendFromCart(
  cart: readonly CartSeed[],
  candidates: readonly RecommendationCandidate[],
  limit = 4,
): RankedCartRecommendation[] {
  if (cart.length === 0) return [];
  const excluded = new Set(cart.map((seed) => seed.modelId));
  const pricedCart = cart.filter((seed) => seed.priceVnd !== null && seed.priceVnd > 0n).map((seed) => seed.priceVnd as bigint);
  const averagePrice =
    pricedCart.length > 0 ? pricedCart.reduce((sum, value) => sum + value, 0n) / BigInt(pricedCart.length) : null;

  const ranked = candidates.flatMap((candidate) => {
    if (excluded.has(candidate.id) || !candidate.trim) return [];
    let score = 0;
    const reasons = new Set<CartRecommendationReason>();
    for (const seed of cart) {
      const match = scoreAgainstSeed(seed, candidate);
      if (match.score === 0) continue;
      score += match.score;
      for (const reason of match.reasons) reasons.add(reason);
    }
    if (score === 0) return [];
    return [{ candidate, score, reasonCodes: [...reasons] }];
  });

  ranked.sort((a, b) => {
    if (a.score !== b.score) return b.score - a.score;
    if (averagePrice !== null && a.candidate.lowestPriceVnd !== null && b.candidate.lowestPriceVnd !== null) {
      const distanceA = absBigInt(a.candidate.lowestPriceVnd - averagePrice);
      const distanceB = absBigInt(b.candidate.lowestPriceVnd - averagePrice);
      if (distanceA !== distanceB) return distanceA < distanceB ? -1 : 1;
    }
    return a.candidate.slug < b.candidate.slug ? -1 : a.candidate.slug > b.candidate.slug ? 1 : 0;
  });

  return ranked.slice(0, limit);
}
