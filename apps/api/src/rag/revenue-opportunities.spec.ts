import { buildRevenueOpportunities, REVENUE_ASSUMPTIONS, type RevenueOpportunityInput } from './revenue-opportunities';

function base(overrides: Partial<RevenueOpportunityInput> = {}): RevenueOpportunityInput {
  return {
    windowDays: 30,
    grossValueVnd: 0n,
    previousGrossValueVnd: null,
    openQuotes: { count: 0, valueVnd: 0n },
    discountVnd: 0n,
    marketing: { spendVnd: 0n, attributedVnd: 0n },
    models: [],
    demandKnown: true,
    ...overrides,
  };
}

describe('buildRevenueOpportunities', () => {
  it('returns nothing when every signal is empty instead of inventing advice', () => {
    expect(buildRevenueOpportunities(base())).toEqual([]);
  });

  it('quantifies lost demand on a sold-out model from real orders × its price', () => {
    const list = buildRevenueOpportunities(
      base({
        grossValueVnd: 10_000_000_000n,
        models: [{ name: 'LV 5 SUV', slug: 'lv-5-suv', inStock: 0, orders: 3, unitPriceVnd: 500_000_000n }],
      }),
    );

    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      code: 'STOCK_OUT_DEMAND',
      severity: 'HIGH',
      impactVnd: '1500000000',
      href: '/admin/inventory',
    });
    expect(list[0].detail).toContain('3 đơn');
    expect(list[0].detail).toContain('1.500.000.000 ₫');
    expect(list[0].action).toContain('LV 5 SUV');
  });

  it('flags stock cover below the target days and sizes the missing units', () => {
    // 2 units, 6 sold in 30 days → cover 10 days; target 21 days → need 5, missing 3.
    const list = buildRevenueOpportunities(
      base({
        grossValueVnd: 100_000_000n,
        models: [{ name: 'LV Mini', slug: 'lv-mini', inStock: 2, orders: 6, unitPriceVnd: 1_000_000n }],
      }),
    );

    expect(list[0]).toMatchObject({ code: 'LOW_STOCK_COVER', impactVnd: '3000000' });
    expect(list[0].detail).toContain('cần thêm 3 xe');
    expect(list[0].action).toContain('Điều chuyển 3 xe');
  });

  it('keeps a model whose stock covers the target days out of the alert', () => {
    // 10 units, 6 sold in 30 days → cover 50 days, above the 21-day target.
    const list = buildRevenueOpportunities(
      base({ models: [{ name: 'LV 7', slug: 'lv-7', inStock: 10, orders: 6, unitPriceVnd: 1_000_000n }] }),
    );
    expect(list).toEqual([]);
  });

  it('prices the capital parked in models that sold nothing', () => {
    const list = buildRevenueOpportunities(
      base({
        grossValueVnd: 1_000_000_000n,
        models: [
          { name: 'LV 5', slug: 'lv-5', inStock: 4, orders: 0, unitPriceVnd: 400_000_000n },
          { name: 'LV 7', slug: 'lv-7', inStock: 2, orders: 0, unitPriceVnd: 200_000_000n },
        ],
      }),
    );

    // 4×400M + 2×200M = 2.0bn tied; the 7% liquidation estimate is 140M.
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ code: 'DEAD_STOCK', impactVnd: '2000000000' });
    expect(list[0].detail).toContain('2.000.000.000 ₫');
    expect(list[0].action).toContain('LV 5, LV 7');
  });

  it('skips every stock rule when the demand read failed, so zero demand is never invented', () => {
    const list = buildRevenueOpportunities(
      base({
        demandKnown: false,
        models: [
          { name: 'LV 5', slug: 'lv-5', inStock: 0, orders: 3, unitPriceVnd: 500_000_000n },
          { name: 'LV 7', slug: 'lv-7', inStock: 4, orders: 0, unitPriceVnd: 400_000_000n },
        ],
      }),
    );
    expect(list).toEqual([]);
  });

  it('sizes open quotes at the documented recovery rate', () => {
    const list = buildRevenueOpportunities(
      base({ grossValueVnd: 100_000_000n, openQuotes: { count: 4, valueVnd: 800_000_000n } }),
    );

    expect(list[0]).toMatchObject({ code: 'ABANDONED_QUOTES', impactVnd: '200000000' });
    expect(list[0].detail).toContain('4 báo giá');
    expect(REVENUE_ASSUMPTIONS.quoteRecoveryRateBps).toBe(2_500);
  });

  it('fires the discount alert exactly at the 10% burden threshold and not below it', () => {
    const atThreshold = buildRevenueOpportunities(
      base({ grossValueVnd: 100_000_000n, discountVnd: 10_000_000n }),
    );
    expect(atThreshold).toHaveLength(1);
    expect(atThreshold[0]).toMatchObject({ code: 'DISCOUNT_BURDEN', severity: 'MEDIUM', impactVnd: '2000000' });

    const below = buildRevenueOpportunities(base({ grossValueVnd: 100_000_000n, discountVnd: 9_000_000n }));
    expect(below).toEqual([]);
  });

  it('escalates an excessive discount burden to HIGH above 20%', () => {
    const list = buildRevenueOpportunities(base({ grossValueVnd: 100_000_000n, discountVnd: 25_000_000n }));
    expect(list[0].severity).toBe('HIGH');
    expect(list[0].impactVnd).toBe('5000000');
  });

  it('reports the decline gap only when revenue drops past the 10% floor', () => {
    const exactlyAtFloor = buildRevenueOpportunities(
      base({ grossValueVnd: 90_000_000n, previousGrossValueVnd: 100_000_000n }),
    );
    expect(exactlyAtFloor).toEqual([]);

    const declining = buildRevenueOpportunities(
      base({ grossValueVnd: 89_000_000n, previousGrossValueVnd: 100_000_000n }),
    );
    expect(declining[0]).toMatchObject({ code: 'REVENUE_DECLINE', impactVnd: '11000000' });
    expect(declining[0].severity).toBe('MEDIUM');
  });

  it('escalates a decline of 30% or more to HIGH', () => {
    const list = buildRevenueOpportunities(base({ grossValueVnd: 70_000_000n, previousGrossValueVnd: 100_000_000n }));
    expect(list[0].severity).toBe('HIGH');
    expect(list[0].detail).toContain('30%');
  });

  it('reports a complete collapse to zero revenue, but skips it when the current aggregate failed', () => {
    const collapsed = buildRevenueOpportunities(
      base({ grossValueVnd: 0n, previousGrossValueVnd: 100_000_000n }),
    );
    expect(collapsed[0]).toMatchObject({ code: 'REVENUE_DECLINE', severity: 'HIGH', impactVnd: '100000000' });

    const failedRead = buildRevenueOpportunities(
      base({ grossValueVnd: 0n, grossKnown: false, previousGrossValueVnd: 100_000_000n }),
    );
    expect(failedRead).toEqual([]);
  });

  it('names the unrecovered marketing spend and its severity by attributed value', () => {
    const list = buildRevenueOpportunities(base({ marketing: { spendVnd: 100_000_000n, attributedVnd: 40_000_000n } }));
    expect(list[0]).toMatchObject({ code: 'MARKETING_WASTE', severity: 'HIGH', impactVnd: '60000000' });

    // Attributed ≥ half the spend is still a loss, but only MEDIUM.
    const milder = buildRevenueOpportunities(base({ marketing: { spendVnd: 100_000_000n, attributedVnd: 60_000_000n } }));
    expect(milder[0].severity).toBe('MEDIUM');
  });

  it('never reports marketing waste when the spend paid for itself', () => {
    const list = buildRevenueOpportunities(base({ marketing: { spendVnd: 100_000_000n, attributedVnd: 250_000_000n } }));
    expect(list).toEqual([]);
  });

  it('ranks by money at stake and caps the list so the screen stays scannable', () => {
    const models = Array.from({ length: 10 }, (_, index) => ({
      name: `Model ${index}`,
      slug: `model-${index}`,
      inStock: 0,
      orders: index + 1,
      unitPriceVnd: 100_000_000n,
    }));
    const list = buildRevenueOpportunities(base({ grossValueVnd: 100_000_000_000n, models }));

    expect(list).toHaveLength(REVENUE_ASSUMPTIONS.maxOpportunities);
    const impacts = list.map((entry) => BigInt(entry.impactVnd));
    expect(impacts).toEqual([...impacts].sort((a, b) => (a > b ? -1 : a < b ? 1 : 0)));
    // The 10-order model (1.0bn) outranks the 9-order one; the two smallest drop.
    expect(list[0].impactVnd).toBe('1000000000');
    expect(list.some((entry) => entry.impactVnd === '100000000')).toBe(false);
  });

  it('keeps BigInt money exact above 2^53', () => {
    const huge = 9_007_199_254_740_999n; // above Number.MAX_SAFE_INTEGER
    const list = buildRevenueOpportunities(
      base({
        grossValueVnd: huge,
        openQuotes: { count: 1, valueVnd: huge },
      }),
    );
    expect(list[0].impactVnd).toBe(((huge * 2_500n) / 10_000n).toString());
  });
});
