import { recommendFromCart, type CartSeed, type RecommendationCandidate } from './cart-recommendations';

const seed: CartSeed = {
  modelId: 'm1',
  category: 'SUV',
  segment: 'gia-dinh',
  bodyStyle: 'suv',
  powertrain: 'BEV',
  seats: 5,
  priceVnd: 900_000_000n,
};

function candidate(overrides: Partial<RecommendationCandidate> & { id: string; slug: string }): RecommendationCandidate {
  return {
    name: overrides.id,
    brandName: 'Lạc Việt',
    category: 'SUV',
    segment: 'gia-dinh',
    bodyStyle: 'suv',
    powertrain: 'BEV',
    seats: 5,
    cardImage: null,
    heroImage: null,
    lowestPriceVnd: 950_000_000n,
    trim: { id: `trim-${overrides.id}`, name: 'Plus', basePriceVnd: 950_000_000n, rangeKm: 450 },
    ...overrides,
  };
}

describe('recommendFromCart', () => {
  it('returns no recommendations for an empty cart', () => {
    expect(recommendFromCart([], [candidate({ id: 'm2', slug: 'm2' })])).toEqual([]);
  });

  it('excludes models already in the cart and ranks closest matches first', () => {
    const rows = [
      candidate({ id: 'm1', slug: 'm1' }),
      candidate({ id: 'suv-close', slug: 'suv-close' }),
      candidate({ id: 'suv-cheap', slug: 'suv-cheap', lowestPriceVnd: 400_000_000n, trim: { id: 't3', name: 'Base', basePriceVnd: 400_000_000n, rangeKm: 300 } }),
      candidate({ id: 'sedan', slug: 'sedan', category: 'SEDAN', segment: 'do-thi', bodyStyle: 'sedan', seats: 5 }),
    ];
    const result = recommendFromCart([seed], rows, 2);
    expect(result.map((entry) => entry.candidate.id)).toEqual(['suv-close', 'suv-cheap']);
    expect(result[0].reasonCodes).toEqual(
      expect.arrayContaining(['SAME_SEGMENT', 'SAME_CATEGORY', 'SAME_BODY_STYLE', 'SAME_POWERTRAIN', 'SIMILAR_SEATS', 'SIMILAR_PRICE']),
    );
  });

  it('weights a vehicle matching multiple cart models above a single match', () => {
    const cart: CartSeed[] = [
      seed,
      { ...seed, modelId: 'm2', category: 'MPV', segment: 'gia-dinh', bodyStyle: 'mpv', seats: 7, priceVnd: 1_100_000_000n },
    ];
    const rows = [
      candidate({ id: 'double', slug: 'double', category: 'SUV', segment: 'gia-dinh', bodyStyle: 'suv', powertrain: 'BEV', seats: 5 }),
      candidate({ id: 'single', slug: 'single', category: 'SUV', segment: 'do-thi', bodyStyle: 'suv', powertrain: 'PHEV', seats: 5 }),
    ];
    const result = recommendFromCart(cart, rows);
    expect(result[0].candidate.id).toBe('double');
    expect(result[0].score).toBeGreaterThan(result[1].score);
  });

  it('is deterministic for ties (closer price, then slug)', () => {
    const rows = [
      candidate({ id: 'z', slug: 'z-car', lowestPriceVnd: 910_000_000n, trim: { id: 'tz', name: 'Plus', basePriceVnd: 910_000_000n, rangeKm: 450 } }),
      candidate({ id: 'a', slug: 'a-car', lowestPriceVnd: 910_000_000n, trim: { id: 'ta', name: 'Plus', basePriceVnd: 910_000_000n, rangeKm: 450 } }),
    ];
    const result = recommendFromCart([seed], rows);
    expect(result.map((entry) => entry.candidate.slug)).toEqual(['a-car', 'z-car']);
  });
});
