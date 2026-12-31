import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { enqueueCartDealsForCartItem, enqueueCartDealsForOwner } from '@autonova/outbox';
import { PrismaService } from '../prisma/prisma.service';
import { CART_ERRORS, CART_ID_PATTERN, CART_MAX_ITEMS } from './cart.dto';
import { resolveCartItemDiscounts, type CartPromotionRow } from './cart-pricing';
import { recommendFromCart, type CartSeed, type RecommendationCandidate } from './cart-recommendations';

export const MAX_CART_ITEMS = CART_MAX_ITEMS;
const MAX_RECOMMENDATION_CANDIDATES = 200;
const RECOMMENDATION_LIMIT = 4;

function parseTrimId(value: unknown): string {
  if (typeof value !== 'string' || !CART_ID_PATTERN.test(value)) {
    throw new BadRequestException(CART_ERRORS.trimInvalid);
  }
  return value;
}

function hasOnlyKey(input: object, key: string): boolean {
  const keys = Object.keys(input);
  return keys.length === 1 && keys[0] === key;
}

function parseCartDealEmail(input: unknown): boolean {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new BadRequestException(CART_ERRORS.preferenceInvalid);
  }
  const body = input as Record<string, unknown>;
  if (!hasOnlyKey(body, 'cartDealEmail') || typeof body.cartDealEmail !== 'boolean') {
    throw new BadRequestException(CART_ERRORS.preferenceInvalid);
  }
  return body.cartDealEmail;
}

export function parseCartItemInput(input: unknown): { trimId: string } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new BadRequestException(CART_ERRORS.trimInvalid);
  }
  const body = input as Record<string, unknown>;
  if (!hasOnlyKey(body, 'trimId')) {
    throw new BadRequestException(CART_ERRORS.trimInvalid);
  }
  return { trimId: parseTrimId(body.trimId) };
}

export { parseCartDealEmail };

function parsePreviewTrimIds(input: unknown): string[] {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new BadRequestException(CART_ERRORS.previewInvalid);
  }
  const body = input as Record<string, unknown>;
  if (!hasOnlyKey(body, 'trimIds')) {
    throw new BadRequestException(CART_ERRORS.previewInvalid);
  }
  const trimIds = body.trimIds;
  if (
    !Array.isArray(trimIds) ||
    trimIds.length > MAX_CART_ITEMS ||
    !trimIds.every((value) => typeof value === 'string' && CART_ID_PATTERN.test(value))
  ) {
    throw new BadRequestException(CART_ERRORS.previewInvalid);
  }
  return [...new Set(trimIds)];
}

export { parsePreviewTrimIds };

type CartRow = {
  id: string;
  modelId: string;
  trimId: string;
  createdAt: Date;
  model: {
    id: string;
    slug: string;
    name: string;
    status: string;
    category: string;
    segment: string | null;
    bodyStyle: string | null;
    powertrain: string;
    seats: number;
    cardImage: string | null;
    heroImage: string | null;
    brand: { name: string };
  };
  trim: { id: string; name: string; basePriceVnd: bigint; rangeKm: number; modelId: string };
};

type ItemView = {
  id: string;
  modelId: string;
  trimId: string;
  slug: string;
  modelName: string;
  trimName: string;
  brandName: string;
  image: string | null;
  category: string;
  powertrain: string;
  seats: number;
  rangeKm: number;
  basePriceVnd: string;
  discountVnd: string;
  finalPriceVnd: string;
  promotions: Array<{ id: string; code: string; name: string; discountType: string; stacking: string; discountVnd: string }>;
  available: boolean;
  reason: string | null;
  createdAt: Date;
};

function cartTotals(items: readonly ItemView[]) {
  // Unavailable lines stay in `items` so the UI can explain them, but they
  // must never inflate the payable cart totals.
  const totals = items
    .filter((item) => item.available)
    .reduce(
      (acc, item) => ({
        baseTotalVnd: acc.baseTotalVnd + BigInt(item.basePriceVnd),
        discountTotalVnd: acc.discountTotalVnd + BigInt(item.discountVnd),
        finalTotalVnd: acc.finalTotalVnd + BigInt(item.finalPriceVnd),
      }),
      { baseTotalVnd: 0n, discountTotalVnd: 0n, finalTotalVnd: 0n },
    );
  return {
    baseTotalVnd: totals.baseTotalVnd.toString(),
    discountTotalVnd: totals.discountTotalVnd.toString(),
    finalTotalVnd: totals.finalTotalVnd.toString(),
  };
}

const CART_ITEM_SELECT = {
  id: true,
  modelId: true,
  trimId: true,
  createdAt: true,
  model: {
    select: {
      id: true,
      slug: true,
      name: true,
      status: true,
      category: true,
      segment: true,
      bodyStyle: true,
      powertrain: true,
      seats: true,
      cardImage: true,
      heroImage: true,
      brand: { select: { name: true } },
    },
  },
  trim: {
    select: {
      id: true,
      name: true,
      basePriceVnd: true,
      rangeKm: true,
      modelId: true,
    },
  },
} as const;

@Injectable()
export class CartService {
  constructor(private readonly prisma: PrismaService) {}

  private seedForRow(row: CartRow): CartSeed {
    return {
      modelId: row.model.id,
      category: row.model.category,
      segment: row.model.segment,
      bodyStyle: row.model.bodyStyle,
      powertrain: row.model.powertrain,
      seats: row.model.seats,
      priceVnd: row.trim.basePriceVnd > 0n ? row.trim.basePriceVnd : null,
    };
  }

  private async loadActivePromotions(now = new Date()): Promise<CartPromotionRow[]> {
    return this.prisma.promotion.findMany({
      where: { status: 'ACTIVE', startsAt: { lte: now }, endsAt: { gte: now } },
      include: { excludedTrims: true, models: true },
    });
  }

  private itemViewFor(row: CartRow, activePromotions: readonly CartPromotionRow[]): ItemView {
    const available = row.model.status === 'PUBLISHED' && row.trim.basePriceVnd > 0n;
    const resolved = available
      ? resolveCartItemDiscounts({
          modelId: row.modelId,
          trimId: row.trimId,
          vehiclePriceVnd: row.trim.basePriceVnd,
          promotions: activePromotions,
        })
      : { promotions: [], discountVnd: 0n };
    const discountVnd = available && resolved.discountVnd <= row.trim.basePriceVnd ? resolved.discountVnd : 0n;
    const basePriceVnd = row.trim.basePriceVnd;
    return {
      id: row.id,
      modelId: row.modelId,
      trimId: row.trimId,
      slug: row.model.slug,
      modelName: row.model.name,
      trimName: row.trim.name,
      brandName: row.model.brand.name,
      image: row.model.cardImage ?? row.model.heroImage ?? null,
      category: row.model.category,
      powertrain: row.model.powertrain,
      seats: row.model.seats,
      rangeKm: row.trim.rangeKm,
      basePriceVnd: basePriceVnd.toString(),
      discountVnd: discountVnd.toString(),
      finalPriceVnd: (basePriceVnd > discountVnd ? basePriceVnd - discountVnd : 0n).toString(),
      promotions: resolved.promotions,
      available,
      reason: available ? null : row.model.status !== 'PUBLISHED' ? 'MODEL_UNAVAILABLE' : 'PRICE_UNAVAILABLE',
      createdAt: row.createdAt,
    };
  }

  async list(userId: string) {
    const [owner, rows] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: userId }, select: { cartDealEmail: true } }),
      this.prisma.cartItem.findMany({
        where: { ownerId: userId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: MAX_CART_ITEMS,
        select: CART_ITEM_SELECT,
      }),
    ]);

    const [activePromotions, recommendations] = await Promise.all([
      rows.length > 0 ? this.loadActivePromotions() : Promise.resolve([]),
      this.recommendationsFromItems(rows.map((row) => this.seedForRow(row))),
    ]);
    const items = rows.map((row) => this.itemViewFor(row, activePromotions));

    return {
      items,
      recommendations,
      emailOptIn: owner?.cartDealEmail === true,
      count: items.length,
      totals: cartTotals(items),
    };
  }

  /**
   * Public guest preview: resolves an allowlisted localStorage cart without
   * persisting anything, so logged-out visitors get the same live pricing,
   * promotions and cart-seeded recommendations as signed-in customers.
   */
  async preview(rawInput: unknown) {
    const trimIds = parsePreviewTrimIds(rawInput);
    if (trimIds.length === 0) {
      return {
        items: [] as ItemView[],
        recommendations: [],
        emailOptIn: false,
        count: 0,
        totals: cartTotals([]),
        unavailableIds: [] as string[],
      };
    }
    const rows = await this.prisma.vehicleTrim.findMany({
      // Public preview must never expose unpublished or unpriced catalog rows;
      // those ids are returned in unavailableIds so the guest cart can prune them.
      where: { id: { in: trimIds }, basePriceVnd: { gt: 0n }, model: { status: 'PUBLISHED' } },
      select: {
        id: true,
        name: true,
        basePriceVnd: true,
        rangeKm: true,
        modelId: true,
        model: {
          select: {
            id: true,
            slug: true,
            name: true,
            status: true,
            category: true,
            segment: true,
            bodyStyle: true,
            powertrain: true,
            seats: true,
            cardImage: true,
            heroImage: true,
            brand: { select: { name: true } },
          },
        },
      },
    });
    const byId = new Map(rows.map((row) => [row.id, row]));
    const unavailableIds = trimIds.filter((id) => !byId.has(id));
    const ordered = trimIds.flatMap((id, index) => {
      const row = byId.get(id);
      if (!row) return [];
      const cartRow: CartRow = {
        id: `guest:${row.id}:${index}`,
        modelId: row.modelId,
        trimId: row.id,
        createdAt: new Date(0),
        model: row.model,
        trim: {
          id: row.id,
          name: row.name,
          basePriceVnd: row.basePriceVnd,
          rangeKm: row.rangeKm,
          modelId: row.modelId,
        },
      };
      return [cartRow];
    });
    const [activePromotions, recommendations] = await Promise.all([
      ordered.length > 0 ? this.loadActivePromotions() : Promise.resolve([]),
      this.recommendationsFromItems(ordered.map((row) => this.seedForRow(row))),
    ]);
    const items = ordered.map((row) => this.itemViewFor(row, activePromotions));
    return {
      items,
      recommendations,
      emailOptIn: false,
      count: items.length,
      totals: cartTotals(items),
      unavailableIds,
    };
  }

  async add(userId: string, rawInput: unknown) {
    const { trimId } = parseCartItemInput(rawInput);
    const trim = await this.prisma.vehicleTrim.findFirst({
      where: { id: trimId, model: { status: 'PUBLISHED' }, basePriceVnd: { gt: 0n } },
      select: { id: true, modelId: true, basePriceVnd: true },
    });
    if (!trim) throw new NotFoundException(CART_ERRORS.trimUnavailable);

    try {
      return await this.prisma.$transaction(async (tx) => {
        const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
        if (!Array.isArray(locked) || locked.length === 0) throw new NotFoundException(CART_ERRORS.userNotFound);
        const existing = await tx.cartItem.findUnique({
          where: { ownerId_trimId: { ownerId: userId, trimId: trim.id } },
          select: { id: true, modelId: true },
        });
        if (existing) {
          const updated = await tx.cartItem.update({
            where: { id: existing.id },
            data: { modelId: trim.modelId },
            select: { id: true },
          });
          await enqueueCartDealsForCartItem(tx, updated.id);
          return { id: updated.id, trimId: trim.id, already: true, priceVnd: trim.basePriceVnd.toString() };
        }
        const count = await tx.cartItem.count({ where: { ownerId: userId } });
        if (count >= MAX_CART_ITEMS) throw new ConflictException(CART_ERRORS.limit);
        const created = await tx.cartItem.create({
          data: { ownerId: userId, modelId: trim.modelId, trimId: trim.id },
          select: { id: true },
        });
        await enqueueCartDealsForCartItem(tx, created.id);
        return { id: created.id, trimId: trim.id, already: false, priceVnd: trim.basePriceVnd.toString() };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2002') {
          const existing = await this.prisma.cartItem.findUnique({
            where: { ownerId_trimId: { ownerId: userId, trimId: trim.id } },
            select: { id: true },
          });
          if (existing) {
            return { id: existing.id, trimId: trim.id, already: true, priceVnd: trim.basePriceVnd.toString() };
          }
          throw new ConflictException(CART_ERRORS.limit);
        }
        if (error.code === 'P2025') throw new NotFoundException(CART_ERRORS.itemNotFound);
      }
      throw error;
    }
  }

  async remove(userId: string, rawTrimId: string) {
    const trimId = parseTrimId(rawTrimId);
    const result = await this.prisma.cartItem.deleteMany({ where: { ownerId: userId, trimId } });
    if (result.count === 0) throw new NotFoundException(CART_ERRORS.itemNotFound);
    return { removed: true, trimId };
  }

  async updatePreferences(userId: string, rawInput: unknown) {
    const cartDealEmail = parseCartDealEmail(rawInput);
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: { id: userId },
        data: { cartDealEmail },
        select: { cartDealEmail: true },
      });
      if (updated.cartDealEmail) {
        await enqueueCartDealsForOwner(tx, userId);
      }
      return { cartDealEmail: updated.cartDealEmail };
    });
  }

  /** Cart-seeded next-vehicle suggestions without returning the cart payload. */
  async recommendations(userId: string) {
    const rows = await this.prisma.cartItem.findMany({
      where: { ownerId: userId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: MAX_CART_ITEMS,
      select: {
        model: {
          select: { id: true, category: true, segment: true, bodyStyle: true, powertrain: true, seats: true },
        },
        trim: { select: { basePriceVnd: true } },
      },
    });
    const recommendations = await this.recommendationsFromItems(
      rows.map((row) => ({
        modelId: row.model.id,
        category: row.model.category,
        segment: row.model.segment,
        bodyStyle: row.model.bodyStyle,
        powertrain: row.model.powertrain,
        seats: row.model.seats,
        priceVnd: row.trim.basePriceVnd > 0n ? row.trim.basePriceVnd : null,
      })),
    );
    return { recommendations, basedOnItems: rows.length };
  }

  private async recommendationsFromItems(cart: CartSeed[]) {
    if (cart.length === 0) return [];
    const cartModelIds = [...new Set(cart.map((seed) => seed.modelId))];
    const rows = await this.prisma.vehicleModel.findMany({
      where: { status: 'PUBLISHED', ...(cartModelIds.length > 0 ? { id: { notIn: cartModelIds } } : {}) },
      select: {
        id: true,
        slug: true,
        name: true,
        category: true,
        segment: true,
        bodyStyle: true,
        powertrain: true,
        seats: true,
        cardImage: true,
        heroImage: true,
        brand: { select: { name: true } },
        // Pick the cheapest *priced* trim; a zero-priced placeholder trim must
        // never hide a real purchasable trim from recommendations.
        trims: {
          where: { basePriceVnd: { gt: 0n } },
          orderBy: [{ basePriceVnd: 'asc' }, { name: 'asc' }],
          take: 1,
          select: { id: true, name: true, basePriceVnd: true, rangeKm: true },
        },
      },
      orderBy: [{ createdAt: 'desc' }, { slug: 'asc' }],
      take: MAX_RECOMMENDATION_CANDIDATES,
    });

    const candidates: RecommendationCandidate[] = rows.map((row) => {
      const trim = row.trims[0] ?? null;
      return {
        id: row.id,
        slug: row.slug,
        name: row.name,
        brandName: row.brand.name,
        category: row.category,
        segment: row.segment,
        bodyStyle: row.bodyStyle,
        powertrain: row.powertrain,
        seats: row.seats,
        cardImage: row.cardImage,
        heroImage: row.heroImage,
        lowestPriceVnd: trim && trim.basePriceVnd > 0n ? trim.basePriceVnd : null,
        trim: trim && trim.basePriceVnd > 0n ? trim : null,
      };
    });

    return recommendFromCart(cart, candidates, RECOMMENDATION_LIMIT).map(({ candidate, reasonCodes, score }) => ({
      modelId: candidate.id,
      slug: candidate.slug,
      name: candidate.name,
      brandName: candidate.brandName,
      category: candidate.category,
      powertrain: candidate.powertrain,
      seats: candidate.seats,
      image: candidate.cardImage ?? candidate.heroImage ?? null,
      trimId: candidate.trim!.id,
      trim: {
        id: candidate.trim!.id,
        name: candidate.trim!.name,
        basePriceVnd: candidate.trim!.basePriceVnd.toString(),
        rangeKm: candidate.trim!.rangeKm,
      },
      reasonCodes,
      score,
    }));
  }
}
