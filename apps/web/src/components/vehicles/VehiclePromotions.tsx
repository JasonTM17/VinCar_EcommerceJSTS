import { Tag } from "lucide-react";

export type VehiclePromotion = {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  discountType: string; // PERCENTAGE | FIXED
  discountValue: string; // basis points when PERCENTAGE, VND when FIXED
  maxDiscountVnd?: string | null;
  minVehiclePriceVnd: string;
  endsAt: string;
};

function discountLabel(promo: VehiclePromotion): string {
  if (promo.discountType === "PERCENTAGE") {
    const pct = Number(BigInt(promo.discountValue) / 100n);
    const cap = promo.maxDiscountVnd ? ` (tối đa ${new Intl.NumberFormat("vi-VN").format(BigInt(promo.maxDiscountVnd))} ₫)` : "";
    return `Giảm ${pct}%${cap}`;
  }
  return `Giảm ${new Intl.NumberFormat("vi-VN").format(BigInt(promo.discountValue))} ₫`;
}

/**
 * Server-rendered strip of ACTIVE promotions attached to this model, from the
 * public GET /promotions?modelId= endpoint. A failed fetch renders nothing —
 * promotions are marketing, never a hard dependency of the detail page.
 */
export function VehiclePromotions({ promotions }: { promotions: VehiclePromotion[] }) {
  if (promotions.length === 0) return null;
  return (
    <section aria-label="Khuyến mãi đang áp dụng" className="max-w-[1440px] mx-auto px-6 lg:px-16 pt-6">
      <div className="space-y-3">
        {promotions.map((promo) => (
          <div
            key={promo.id}
            className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-3"
          >
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-700 uppercase tracking-wide">
              <Tag className="w-3.5 h-3.5" />
              {discountLabel(promo)}
            </span>
            <span className="text-sm font-semibold text-slate-950">{promo.name}</span>
            {promo.description ? <span className="text-xs text-slate-600">{promo.description}</span> : null}
            <span className="ml-auto text-[11px] text-slate-500">
              Đến {new Date(promo.endsAt).toLocaleDateString("vi-VN")}
              {BigInt(promo.minVehiclePriceVnd) > 0n
                ? ` · áp dụng từ ${new Intl.NumberFormat("vi-VN").format(BigInt(promo.minVehiclePriceVnd))} ₫`
                : ""}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}
