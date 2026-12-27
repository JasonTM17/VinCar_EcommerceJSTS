import { Tag } from "lucide-react";
import { formatVND } from "@/lib/formatters";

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

/** Marketing payloads are untrusted: a malformed money string must never throw. */
function toBigInt(value: string | null | undefined): bigint | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const parsed = BigInt(trimmed);
    return parsed >= 0n ? parsed : null;
  } catch {
    return null;
  }
}

/** Basis points → "5" or "5,5" (vi-VN decimal comma), without float rounding. */
function percentText(basisPoints: bigint): string {
  const whole = basisPoints / 100n;
  const fraction = basisPoints % 100n;
  if (fraction === 0n) return whole.toString();
  return `${whole},${fraction.toString().padStart(2, "0").replace(/0+$/, "")}`;
}

/** "Giảm 5% · tối đa 120.000.000 ₫" for percentages, "Giảm 15.000.000 ₫" for fixed amounts. */
function discountValue(promo: VehiclePromotion): { headline: string; cap: string | null } | null {
  const amount = toBigInt(promo.discountValue);
  if (amount === null) return null;
  if (promo.discountType === "PERCENTAGE") {
    const cap = toBigInt(promo.maxDiscountVnd);
    return {
      headline: `Giảm ${percentText(amount)}%`,
      cap: cap !== null && cap > 0n ? `tối đa ${formatVND(cap)}` : null,
    };
  }
  if (promo.discountType === "FIXED") return { headline: `Giảm ${formatVND(amount)}`, cap: null };
  return null;
}

/**
 * Server-rendered strip of ACTIVE promotions attached to this model, from the
 * public GET /promotions?modelId= endpoint. A failed fetch renders nothing —
 * promotions are marketing, never a hard dependency of the detail page.
 *
 * The offer (value, name, then the description) owns the flexible first column
 * and the conditions (expiry, minimum order) get their own right-aligned column
 * from md upwards. The flexible column can shrink and break long words, so no
 * row — however long the copy — can spill past the card or collide with the
 * conditions; below md the conditions simply stack under the offer.
 */
export function VehiclePromotions({ promotions }: { promotions: VehiclePromotion[] }) {
  if (promotions.length === 0) return null;
  return (
    <section aria-label="Khuyến mãi đang áp dụng" className="max-w-[1440px] mx-auto px-6 lg:px-16 pt-6">
      <ul className="list-none space-y-3">
        {promotions.map((promo) => {
          const offer = discountValue(promo);
          const minOrder = toBigInt(promo.minVehiclePriceVnd);
          const endsAt = new Date(promo.endsAt);
          const endsAtText = Number.isNaN(endsAt.getTime()) ? "—" : endsAt.toLocaleDateString("vi-VN");
          return (
            <li
              key={promo.id}
              className="grid gap-y-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3.5 sm:px-5 md:grid-cols-[minmax(0,1fr)_auto] md:items-start md:gap-x-6"
            >
              <div className="min-w-0 break-words">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  {offer ? (
                    <span className="inline-flex flex-wrap items-baseline gap-x-2 text-xs font-bold uppercase tracking-wide text-amber-700">
                      <Tag aria-hidden="true" className="h-3.5 w-3.5 shrink-0 self-center" />
                      <span>{offer.headline}</span>
                      {offer.cap ? (
                        <span className="font-semibold normal-case tracking-normal text-amber-600">{offer.cap}</span>
                      ) : null}
                    </span>
                  ) : null}
                  <span className="text-sm font-semibold text-slate-950">{promo.name}</span>
                </div>
                {promo.description ? <p className="mt-1 text-xs leading-5 text-slate-600">{promo.description}</p> : null}
              </div>
              <div className="space-y-0.5 text-[11px] leading-5 text-slate-500 md:whitespace-nowrap md:text-right">
                <span className="block">Đến {endsAtText}</span>
                {minOrder !== null && minOrder > 0n ? <span className="block">Đơn từ {formatVND(minOrder)}</span> : null}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
