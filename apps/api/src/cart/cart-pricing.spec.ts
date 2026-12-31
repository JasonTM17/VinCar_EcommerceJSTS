import {
  computeCartDiscount,
  resolveCartItemDiscounts,
  type CartPromotionRow,
} from './cart-pricing';

function promotion(overrides: Partial<CartPromotionRow> & { id: string }): CartPromotionRow {
  return {
    code: overrides.id.toUpperCase(),
    name: `Promotion ${overrides.id}`,
    discountType: 'FIXED',
    discountValue: 0n,
    maxDiscountVnd: null,
    minVehiclePriceVnd: 0n,
    stacking: 'EXCLUSIVE',
    models: [],
    excludedTrims: [],
    ...overrides,
  };
}

describe('cart promotion resolution', () => {
  it('applies global and model-specific promotions, honoring exclusions and minimum price', () => {
    const promotions = [
      promotion({
        id: 'p-global',
        discountType: 'PERCENTAGE',
        discountValue: 1000n,
        maxDiscountVnd: 50_000_000n,
        stacking: 'STACKABLE',
      }),
      promotion({
        id: 'p-model-m1',
        discountValue: 20_000_000n,
        stacking: 'EXCLUSIVE',
        models: [{ modelId: 'm1' }],
      }),
      promotion({
        id: 'p-model-m2',
        discountValue: 30_000_000n,
        stacking: 'EXCLUSIVE',
        models: [{ modelId: 'm2' }],
      }),
      promotion({
        id: 'p-excluded',
        discountValue: 5_000_000n,
        stacking: 'STACKABLE',
        excludedTrims: [{ trimId: 't1' }, { trimId: 't2' }],
      }),
      promotion({
        id: 'p-min-price',
        discountValue: 5_000_000n,
        stacking: 'STACKABLE',
        minVehiclePriceVnd: 1_000_000_000n,
      }),
    ];

    const forM1 = resolveCartItemDiscounts({
      modelId: 'm1',
      trimId: 't1',
      vehiclePriceVnd: 900_000_000n,
      promotions,
    });
    // 10% of 900m = 90m, capped at 50m; exclusive m1 20m; other-model, excluded and min-price promos drop.
    expect(forM1.discountVnd).toBe(70_000_000n);
    expect(forM1.promotions).toEqual([
      {
        id: 'p-model-m1',
        code: 'P-MODEL-M1',
        name: 'Promotion p-model-m1',
        discountType: 'FIXED',
        stacking: 'EXCLUSIVE',
        discountVnd: '20000000',
      },
      {
        id: 'p-global',
        code: 'P-GLOBAL',
        name: 'Promotion p-global',
        discountType: 'PERCENTAGE',
        stacking: 'STACKABLE',
        discountVnd: '50000000',
      },
    ]);

    const forM2 = resolveCartItemDiscounts({
      modelId: 'm2',
      trimId: 't2',
      vehiclePriceVnd: 900_000_000n,
      promotions,
    });
    expect(forM2.discountVnd).toBe(80_000_000n);
    expect(forM2.promotions.map((entry) => entry.id)).toEqual(['p-model-m2', 'p-global']);
  });

  it('picks only the best EXCLUSIVE and stacks all STACKABLE, or uses STACKABLE alone without an EXCLUSIVE', () => {
    const promotions = [
      promotion({ id: 'ex-small', discountValue: 5_000_000n, stacking: 'EXCLUSIVE' }),
      promotion({ id: 'ex-big', discountValue: 15_000_000n, stacking: 'EXCLUSIVE' }),
      promotion({ id: 'stack-a', discountValue: 7_000_000n, stacking: 'STACKABLE' }),
      promotion({ id: 'stack-b', discountValue: 3_000_000n, stacking: 'STACKABLE' }),
    ];
    const withExclusive = resolveCartItemDiscounts({
      modelId: 'm1',
      trimId: 't1',
      vehiclePriceVnd: 100_000_000n,
      promotions,
    });
    expect(withExclusive.discountVnd).toBe(25_000_000n);
    expect(withExclusive.promotions.map((entry) => entry.id)).toEqual(['ex-big', 'stack-a', 'stack-b']);

    const stackableOnly = resolveCartItemDiscounts({
      modelId: 'm1',
      trimId: 't1',
      vehiclePriceVnd: 100_000_000n,
      promotions: promotions.filter((entry) => entry.stacking === 'STACKABLE'),
    });
    expect(stackableOnly.discountVnd).toBe(10_000_000n);
    expect(stackableOnly.promotions.map((entry) => entry.id)).toEqual(['stack-a', 'stack-b']);
  });

  it('computes PERCENTAGE/FIXED discounts with max caps and caps the combined total at the vehicle price', () => {
    // PERCENTAGE uses basis points with integer division.
    expect(
      computeCartDiscount({ discountType: 'PERCENTAGE', discountValue: 3333n, maxDiscountVnd: null }, 100_000_000n),
    ).toBe(33_330_000n);
    // maxDiscountVnd caps the individual discount.
    expect(
      computeCartDiscount({ discountType: 'PERCENTAGE', discountValue: 5000n, maxDiscountVnd: 20_000_000n }, 100_000_000n),
    ).toBe(20_000_000n);
    // FIXED cannot exceed the vehicle price; zero/negative values drop.
    expect(
      computeCartDiscount({ discountType: 'FIXED', discountValue: 150_000_000n, maxDiscountVnd: null }, 100_000_000n),
    ).toBe(100_000_000n);
    expect(
      computeCartDiscount({ discountType: 'FIXED', discountValue: 0n, maxDiscountVnd: null }, 100_000_000n),
    ).toBe(0n);

    const combined = resolveCartItemDiscounts({
      modelId: 'm1',
      trimId: 't1',
      vehiclePriceVnd: 100_000_000n,
      promotions: [
        promotion({ id: 'ex', discountValue: 80_000_000n, stacking: 'EXCLUSIVE' }),
        promotion({ id: 'stack', discountValue: 50_000_000n, stacking: 'STACKABLE' }),
      ],
    });
    expect(combined.discountVnd).toBe(100_000_000n);
    expect(combined.promotions.map((entry) => entry.discountVnd)).toEqual(['80000000', '50000000']);
  });

  it('drops promotions whose computed discount is zero', () => {
    const resolved = resolveCartItemDiscounts({
      modelId: 'm1',
      trimId: 't1',
      vehiclePriceVnd: 100_000_000n,
      promotions: [
        promotion({ id: 'zero', discountValue: 0n, stacking: 'EXCLUSIVE' }),
        promotion({ id: 'positive', discountValue: 1_000n, stacking: 'STACKABLE' }),
      ],
    });
    expect(resolved.promotions.map((entry) => entry.id)).toEqual(['positive']);
    expect(resolved.discountVnd).toBe(1_000n);
  });
});
