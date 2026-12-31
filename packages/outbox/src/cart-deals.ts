import type { Prisma, PrismaClient } from '@prisma/client';

/**
 * Cart discount sweep.
 *
 * Queues one email-only outbox event per cart item whenever the item's trim is
 * eligible for active promotions. Consent is explicit (`User.cartDealEmail`
 * defaults OFF) and re-checked by the dispatcher at send time. Event ids are
 * deterministic per owner + trim + promotion-id set, so concurrent sweeps,
 * retries and repeated add/remove cycles of the same car/promotion set cannot
 * mint duplicate emails while a later promotion set still can.
 */

export const CART_DISCOUNT_ALERT_TYPE = 'CART_DISCOUNT_ALERT';

export type CartPromotionRow = {
  id: string;
  code: string;
  name: string;
  discountType: string;
  discountValue: bigint;
  maxDiscountVnd: bigint | null;
  minVehiclePriceVnd: bigint;
  stacking: string;
  startsAt: Date;
  endsAt: Date;
  models: Array<{ modelId: string }>;
  excludedTrims: Array<{ trimId: string }>;
};

export type SelectedCartDeal = {
  promotion: CartPromotionRow;
  discountVnd: bigint;
};

export function computeCartDiscount(
  promotion: Pick<CartPromotionRow, 'discountType' | 'discountValue' | 'maxDiscountVnd'>,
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

/**
 * Mirrors PromotionsService.resolveDiscounts for the implicit "best offer"
 * path: best EXCLUSIVE plus every STACKABLE campaign, capped at vehicle price.
 */
export function selectCartDeals(
  priceVnd: bigint,
  modelId: string,
  trimId: string,
  promotions: readonly CartPromotionRow[],
  now: Date,
): { selected: SelectedCartDeal[]; discountVnd: bigint } {
  if (priceVnd <= 0n) return { selected: [], discountVnd: 0n };
  const eligible = promotions
    .filter((promotion) => promotion.startsAt <= now && promotion.endsAt >= now)
    .filter(
      (promotion) =>
        promotion.models.length === 0 || promotion.models.some((link) => link.modelId === modelId),
    )
    .filter((promotion) => !promotion.excludedTrims.some((link) => link.trimId === trimId))
    .filter((promotion) => priceVnd >= promotion.minVehiclePriceVnd)
    .map((promotion) => ({ promotion, discountVnd: computeCartDiscount(promotion, priceVnd) }))
    .filter((entry) => entry.discountVnd > 0n)
    .sort((a, b) => {
      if (a.discountVnd === b.discountVnd) return a.promotion.id < b.promotion.id ? -1 : 1;
      return b.discountVnd > a.discountVnd ? 1 : -1;
    });

  const bestExclusive = eligible.find((entry) => entry.promotion.stacking === 'EXCLUSIVE') ?? null;
  const stackable = eligible.filter((entry) => entry.promotion.stacking === 'STACKABLE');
  const selected = bestExclusive ? [bestExclusive, ...stackable] : stackable;
  const raw = selected.reduce((sum, entry) => sum + entry.discountVnd, 0n);
  const discountVnd = raw > priceVnd ? priceVnd : raw;
  return { selected, discountVnd };
}

type CartItemWithTrim = {
  id: string;
  ownerId: string;
  modelId: string;
  trimId: string;
  trim: {
    id: string;
    basePriceVnd: bigint;
    model: { slug: string; name: string; status: string };
  };
};

type CartDealEvent = {
  id: string;
  type: string;
  status: string;
  payload: Prisma.InputJsonValue;
};

function cartDealEvent(
  item: CartItemWithTrim,
  promotions: readonly CartPromotionRow[],
  now: Date,
  trimName?: string,
): CartDealEvent | null {
  if (item.trim.model.status !== 'PUBLISHED' || item.trim.basePriceVnd <= 0n) return null;
  const { selected, discountVnd } = selectCartDeals(
    item.trim.basePriceVnd,
    item.modelId,
    item.trimId,
    promotions,
    now,
  );
  if (selected.length === 0 || discountVnd <= 0n) return null;
  // Ids are sorted by immutable promotion id (never by mutable code) and the
  // event id is owner+trim+promotions so removing/re-adding the same car and
  // promotion set cannot mint a second email; a later promotion set still can.
  const sortedById = [...selected].sort((a, b) =>
    a.promotion.id < b.promotion.id ? -1 : a.promotion.id > b.promotion.id ? 1 : 0,
  );
  const sorted = [...selected].sort((a, b) =>
    a.promotion.code < b.promotion.code ? -1 : a.promotion.code > b.promotion.code ? 1 : 0,
  );
  const promotionIds = sortedById.map((entry) => entry.promotion.id);
  const codes = sorted.map((entry) => entry.promotion.code);
  const earliestEnd = sorted.reduce<Date | null>(
    (earliest, entry) =>
      earliest === null || entry.promotion.endsAt < earliest ? entry.promotion.endsAt : earliest,
    null,
  );
  return {
    id: `cart-deal:${item.ownerId}:${item.trimId}:${promotionIds.join('+')}`,
    type: CART_DISCOUNT_ALERT_TYPE,
    status: 'PENDING',
    payload: {
      userId: item.ownerId,
      cartItemId: item.id,
      model: item.trim.model.name,
      modelSlug: item.trim.model.slug,
      trim: trimName ?? '',
      trimId: item.trimId,
      promotionIds,
      promotionCode: codes.join(', '),
      promotionName: sorted.map((entry) => entry.promotion.name).join(' + '),
      discountVnd: discountVnd.toString(),
      price: item.trim.basePriceVnd.toString(),
      finalPrice: (item.trim.basePriceVnd - discountVnd).toString(),
      endsAt: (earliestEnd ?? now).toISOString(),
      href: '/cart',
      channels: ['email'],
    },
  };
}

async function activePromotions(db: PrismaClient | Prisma.TransactionClient, now: Date) {
  return db.promotion.findMany({
    where: { status: 'ACTIVE', startsAt: { lte: now }, endsAt: { gte: now } },
    select: {
      id: true,
      code: true,
      name: true,
      discountType: true,
      discountValue: true,
      maxDiscountVnd: true,
      minVehiclePriceVnd: true,
      stacking: true,
      startsAt: true,
      endsAt: true,
      models: { select: { modelId: true } },
      excludedTrims: { select: { trimId: true } },
    },
  });
}

/** Bounded keyset sweep over opted-in customers' cart items. Returns queued count. */
export async function enqueueCartDeals(db: PrismaClient, now = new Date()): Promise<number> {
  const promotions = await activePromotions(db, now);
  if (promotions.length === 0) return 0;
  let queued = 0;
  let cursor = '';
  for (;;) {
    const items = await db.cartItem.findMany({
      where: {
        id: { gt: cursor },
        owner: { cartDealEmail: true },
        trim: { basePriceVnd: { gt: 0n }, model: { status: 'PUBLISHED' } },
      },
      select: {
        id: true,
        ownerId: true,
        modelId: true,
        trimId: true,
        trim: {
          select: {
            id: true,
            name: true,
            basePriceVnd: true,
            model: { select: { slug: true, name: true, status: true } },
          },
        },
      },
      orderBy: { id: 'asc' },
      take: 100,
    });
    if (items.length === 0) break;
    const events = items.flatMap((item) => {
      const event = cartDealEvent(item, promotions, now, item.trim.name);
      return event ? [event] : [];
    });
    if (events.length > 0) {
      const result = await db.outboxEvent.createMany({ data: events, skipDuplicates: true });
      queued += result.count;
    }
    if (items.length < 100) break;
    cursor = items[items.length - 1].id;
  }
  return queued;
}

/** Immediate enqueue for one cart item (used right after add / opt-in). */
export async function enqueueCartDealsForCartItem(
  db: PrismaClient | Prisma.TransactionClient,
  cartItemId: string,
  now = new Date(),
): Promise<number> {
  const item = await db.cartItem.findFirst({
    where: { id: cartItemId, owner: { cartDealEmail: true } },
    select: {
      id: true,
      ownerId: true,
      modelId: true,
      trimId: true,
      trim: {
        select: {
          id: true,
          name: true,
          basePriceVnd: true,
          model: { select: { slug: true, name: true, status: true } },
        },
      },
    },
  });
  if (!item) return 0;
  const promotions = await activePromotions(db, now);
  if (promotions.length === 0) return 0;
  const event = cartDealEvent(item, promotions, now, item.trim.name);
  if (!event) return 0;
  const result = await db.outboxEvent.createMany({ data: [event], skipDuplicates: true });
  return result.count;
}

/** Immediate enqueue for every item in one owner's cart (used when opting in). */
export async function enqueueCartDealsForOwner(
  db: PrismaClient | Prisma.TransactionClient,
  ownerId: string,
  now = new Date(),
): Promise<number> {
  const owner = await db.user.findUnique({ where: { id: ownerId }, select: { cartDealEmail: true } });
  if (!owner?.cartDealEmail) return 0;
  const promotions = await activePromotions(db, now);
  if (promotions.length === 0) return 0;
  const items = await db.cartItem.findMany({
    where: { ownerId, trim: { basePriceVnd: { gt: 0n }, model: { status: 'PUBLISHED' } } },
    select: {
      id: true,
      ownerId: true,
      modelId: true,
      trimId: true,
      trim: {
        select: {
          id: true,
          name: true,
          basePriceVnd: true,
          model: { select: { slug: true, name: true, status: true } },
        },
      },
    },
    orderBy: { id: 'asc' },
    take: 100,
  });
  const events = items.flatMap((item) => {
    const event = cartDealEvent(item, promotions, now, item.trim.name);
    return event ? [event] : [];
  });
  if (events.length === 0) return 0;
  const result = await db.outboxEvent.createMany({ data: events, skipDuplicates: true });
  return result.count;
}
