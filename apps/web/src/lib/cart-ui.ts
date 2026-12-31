export type CartPromotion = {
  id: string;
  code: string;
  name: string;
  discountVnd: string;
};

export type CartItemView = {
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
  promotions: CartPromotion[];
  available: boolean;
  reason: string | null;
};

export type CartRecommendationView = {
  modelId: string;
  slug: string;
  name: string;
  brandName: string;
  category: string;
  powertrain: string;
  seats: number;
  image: string | null;
  trimId: string;
  trim: { id: string; name: string; basePriceVnd: string; rangeKm: number };
  reasonCodes: string[];
};

export type CartResponse = {
  items: CartItemView[];
  recommendations: CartRecommendationView[];
  emailOptIn: boolean;
  count: number;
  totals: { baseTotalVnd: string; discountTotalVnd: string; finalTotalVnd: string };
  unavailableIds: string[];
};

const EMPTY_CART: CartResponse = {
  items: [],
  recommendations: [],
  emailOptIn: false,
  count: 0,
  totals: { baseTotalVnd: "0", discountTotalVnd: "0", finalTotalVnd: "0" },
  unavailableIds: [],
};

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function text(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

export function cartDealEmailEnabled(raw: unknown): boolean {
  return record(raw)?.cartDealEmail === true;
}

export function normalizeCartResponse(raw: unknown): CartResponse {
  const body = record(raw);
  if (!body) return EMPTY_CART;
  const items = Array.isArray(body.items)
    ? body.items.flatMap((entry) => {
        const row = record(entry);
        if (!row || typeof row.trimId !== "string" || typeof row.slug !== "string") return [];
        const promotions = Array.isArray(row.promotions)
          ? row.promotions.flatMap((promo) => {
              const p = record(promo);
              if (!p || typeof p.id !== "string") return [];
              return [
                {
                  id: p.id,
                  code: text(p.code),
                  name: text(p.name),
                  discountVnd: text(p.discountVnd, "0"),
                },
              ];
            })
          : [];
        return [
          {
            id: text(row.id, row.trimId),
            modelId: text(row.modelId),
            trimId: row.trimId,
            slug: row.slug,
            modelName: text(row.modelName),
            trimName: text(row.trimName),
            brandName: text(row.brandName),
            image: typeof row.image === "string" && row.image ? row.image : null,
            category: text(row.category),
            powertrain: text(row.powertrain),
            seats: typeof row.seats === "number" ? row.seats : 0,
            rangeKm: typeof row.rangeKm === "number" ? row.rangeKm : 0,
            basePriceVnd: text(row.basePriceVnd, "0"),
            discountVnd: text(row.discountVnd, "0"),
            finalPriceVnd: text(row.finalPriceVnd, "0"),
            promotions,
            available: row.available === true,
            reason: typeof row.reason === "string" ? row.reason : null,
          },
        ];
      })
    : [];
  const recommendations = Array.isArray(body.recommendations)
    ? body.recommendations.flatMap((entry) => {
        const row = record(entry);
        const trim = record(row?.trim);
        if (!row || typeof row.slug !== "string" || typeof row.trimId !== "string" || !trim) return [];
        return [
          {
            modelId: text(row.modelId),
            slug: row.slug,
            name: text(row.name),
            brandName: text(row.brandName),
            category: text(row.category),
            powertrain: text(row.powertrain),
            seats: typeof row.seats === "number" ? row.seats : 0,
            image: typeof row.image === "string" && row.image ? row.image : null,
            trimId: row.trimId,
            trim: {
              id: text(trim.id, row.trimId),
              name: text(trim.name),
              basePriceVnd: text(trim.basePriceVnd, "0"),
              rangeKm: typeof trim.rangeKm === "number" ? trim.rangeKm : 0,
            },
            reasonCodes: Array.isArray(row.reasonCodes)
              ? row.reasonCodes.filter((code): code is string => typeof code === "string")
              : [],
          },
        ];
      })
    : [];
  const totals = record(body.totals);
  return {
    items,
    recommendations,
    emailOptIn: body.emailOptIn === true,
    count: items.length,
    totals: {
      baseTotalVnd: text(totals?.baseTotalVnd, "0"),
      discountTotalVnd: text(totals?.discountTotalVnd, "0"),
      finalTotalVnd: text(totals?.finalTotalVnd, "0"),
    },
    unavailableIds: Array.isArray(body.unavailableIds)
      ? body.unavailableIds.filter((id): id is string => typeof id === "string")
      : [],
  };
}

const REASON_LABELS: Record<string, string> = {
  SAME_SEGMENT: "Cùng phân khúc",
  SAME_CATEGORY: "Cùng dòng xe",
  SAME_BODY_STYLE: "Cùng kiểu dáng",
  SAME_POWERTRAIN: "Cùng hệ truyền động",
  SIMILAR_SEATS: "Số chỗ phù hợp",
  SIMILAR_PRICE: "Giá tương đương",
};

export function cartReasonLabels(codes: readonly string[]): string[] {
  return codes.map((code) => REASON_LABELS[code] ?? code).filter((value, index, list) => list.indexOf(value) === index);
}

const CART_REASON_TEXT: Record<string, string> = {
  MODEL_UNAVAILABLE: "Mẫu xe đã ngừng bán",
  PRICE_UNAVAILABLE: "Chưa có giá niêm yết",
};

export function cartUnavailableReasonVi(reason: string | null | undefined): string {
  return CART_REASON_TEXT[reason ?? ""] ?? "Xe tạm thời không khả dụng";
}

export const CART_REFERENCE_PRICE_LABEL = "Giá tham khảo";
export const CART_UNAVAILABLE_TOTALS_NOTE = "Xe tạm ngưng bán không được tính vào tổng tạm tính.";

export function cartUnavailableCount(items: readonly Pick<CartItemView, "available">[]): number {
  return items.reduce((count, item) => count + (item.available ? 0 : 1), 0);
}

export function cartUnavailableTotalsNote(
  items: readonly Pick<CartItemView, "available">[],
): string | null {
  return cartUnavailableCount(items) > 0 ? CART_UNAVAILABLE_TOTALS_NOTE : null;
}

/** Unavailable items keep their catalog price only as reference, never as a payable price. */
export function cartItemPriceLabel(item: Pick<CartItemView, "available">): string | null {
  return item.available ? null : CART_REFERENCE_PRICE_LABEL;
}
