/**
 * Pure promotion resolution for cart lines. Mirrors the no-code branch of
 * PromotionsService.resolveDiscounts so cart list/preview can load the active
 * promotion set once and evaluate every item without per-item queries.
 *
 * Semantics (kept identical to PromotionsService):
 * - only ACTIVE promotions within their validity window are loaded (by caller);
 * - a promotion applies when it targets no models (global) or the item's model,
 *   excludes no matching trim, and the vehicle price meets minVehiclePriceVnd;
 * - PERCENTAGE uses basis points, FIXED uses VND; each discount is capped by
 *   maxDiscountVnd (when set) and by the vehicle price, and zero discounts drop;
 * - EXCLUSIVE campaigns never combine: only the best one wins;
 * - STACKABLE campaigns combine on top of the best EXCLUSIVE campaign;
 * - the combined discount is capped at the vehicle price.
 */

export type CartPromotionRow = {
  id: string;
  code: string;
  name: string;
  discountType: string;
  discountValue: bigint;
  maxDiscountVnd: bigint | null;
  minVehiclePriceVnd: bigint;
  stacking: string;
  models: ReadonlyArray<{ modelId: string }>;
  excludedTrims: ReadonlyArray<{ trimId: string }>;
};

export type CartResolvedPromotion = {
  id: string;
  code: string;
  name: string;
  discountType: string;
  stacking: string;
  discountVnd: string;
};

export type CartResolvedDiscounts = {
  promotions: CartResolvedPromotion[];
  discountVnd: bigint;
};

export function computeCartDiscount(
  promotion: { discountType: string; discountValue: bigint; maxDiscountVnd: bigint | null },
  vehiclePriceVnd: bigint,
): bigint {
  const raw =
    promotion.discountType === 'PERCENTAGE'
      ? (vehiclePriceVnd * promotion.discountValue) / 10_000n
      : promotion.discountValue;
  if (raw <= 0n) return 0n;
  const capped = promotion.maxDiscountVnd !== null && raw > promotion.maxDiscountVnd ? promotion.maxDiscountVnd : raw;
  return capped > vehiclePriceVnd ? vehiclePriceVnd : capped;
}

export function resolveCartItemDiscounts(input: {
  modelId: string;
  trimId: string;
  vehiclePriceVnd: bigint;
  promotions: readonly CartPromotionRow[];
}): CartResolvedDiscounts {
  type Candidate = {
    promotion: CartResolvedPromotion;
    discountVnd: bigint;
  };

  const eligible: Candidate[] = input.promotions
    .filter(
      (promotion) =>
        promotion.models.length === 0 || promotion.models.some((link) => link.modelId === input.modelId),
    )
    .filter((promotion) => !promotion.excludedTrims.some((excluded) => excluded.trimId === input.trimId))
    .filter((promotion) => input.vehiclePriceVnd >= promotion.minVehiclePriceVnd)
    .map((promotion) => ({
      promotion: {
        id: promotion.id,
        code: promotion.code,
        name: promotion.name,
        discountType: promotion.discountType,
        stacking: promotion.stacking,
        discountVnd: '',
      },
      discountVnd: computeCartDiscount(promotion, input.vehiclePriceVnd),
    }))
    .filter((entry) => entry.discountVnd > 0n)
    .sort((a, b) => (b.discountVnd > a.discountVnd ? 1 : b.discountVnd < a.discountVnd ? -1 : 0));

  const bestExclusive = eligible.find((entry) => entry.promotion.stacking === 'EXCLUSIVE') ?? null;
  const stackable = eligible.filter((entry) => entry.promotion.stacking === 'STACKABLE');
  const selected = bestExclusive ? [bestExclusive, ...stackable] : stackable;

  const raw = selected.reduce((sum, entry) => sum + entry.discountVnd, 0n);
  const discountVnd = raw > input.vehiclePriceVnd ? input.vehiclePriceVnd : raw;

  return {
    discountVnd,
    promotions: selected.map((entry) => ({
      ...entry.promotion,
      discountVnd: entry.discountVnd.toString(),
    })),
  };
}
