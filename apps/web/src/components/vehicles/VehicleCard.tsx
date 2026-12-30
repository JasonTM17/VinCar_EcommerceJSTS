import Link from "next/link";
import { ArrowUpRight, Star } from "lucide-react";
import { type Vehicle } from "@/types";
import { getDisplayVehicleName, getEditorialVehicle, getResponsiveImageSrcSet, getVehicleCardImage } from "@/lib/car-assets";
import { formatVND } from "@/lib/formatters";
import { normalizeReviewAggregate, type VehicleReviewAggregate } from "@/lib/seo";
import { formatRatingVi } from "@/components/reviews/review-utils";
import { VehicleSpecsStrip } from "./VehicleSpecsStrip";

interface VehicleCardProps {
  vehicle: Vehicle;
  /** Real published-review aggregate; omitted badge unless count > 0 and 1..5 average. */
  reviewAggregate?: VehicleReviewAggregate | null;
}

export function VehicleCard({ vehicle, reviewAggregate = null }: VehicleCardProps) {
  const editorial = getEditorialVehicle(vehicle.slug);
  const displayName = getDisplayVehicleName(vehicle.slug, vehicle.name);
  const minTrim = vehicle.trims[0];
  const minPrice = minTrim?.basePriceVnd ? formatVND(minTrim.basePriceVnd) : "0 ₫";
  const maxRange = Math.max(editorial?.rangeKm ?? 0, ...vehicle.trims.map((t) => t.rangeKm), 0);
  const cardImage = getVehicleCardImage(vehicle);
  const cardSrcSet = getResponsiveImageSrcSet(cardImage);
  const rating = normalizeReviewAggregate(reviewAggregate);
  const ratingText = rating ? formatRatingVi(rating.averageRating) : "";
  const reviewCountText = rating ? rating.count.toLocaleString("vi-VN") : "";

  return (
    <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-sm hover:border-[#0066CC] hover:shadow-xl transition-all duration-300 flex flex-col group">
      <Link
        href={`/vehicles/${vehicle.slug}`}
        className="relative bg-white p-6 overflow-hidden h-52 flex items-center justify-center border-b border-slate-100"
      >
        <span className="absolute top-4 left-4 bg-slate-100 text-slate-700 text-[10px] font-semibold px-2.5 py-1 rounded-full tracking-wide">
          {editorial?.posterCategoryLabel ?? vehicle.category}
        </span>
        <span className="absolute top-4 right-4 bg-blue-50 text-[#0066CC] text-[10px] font-semibold px-2.5 py-1 rounded-full border border-blue-100">
          {vehicle.seats} chỗ{editorial ? ` • ${editorial.payloadKg} kg` : ""}
        </span>
        <img
          src={cardImage}
          srcSet={cardSrcSet}
          sizes="(max-width: 640px) 90vw, (max-width: 1024px) 45vw, 30vw"
          alt={displayName}
          width={960}
          height={535}
          loading="lazy"
          decoding="async"
          className="h-40 w-auto object-contain group-hover:scale-105 transition-transform duration-300"
        />
      </Link>

      <div className="p-6 flex-1 flex flex-col justify-between">
        <div>
          <div className="flex items-center justify-between mb-1">
            <h2 className="font-display text-2xl font-medium text-slate-950 group-hover:text-[#0066CC] transition">
              {displayName}
            </h2>
          </div>

          {rating && (
            <div
              role="img"
              aria-label={`Đánh giá ${ratingText} trên 5 từ ${reviewCountText} nhận xét`}
              className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-900"
            >
              <Star aria-hidden="true" className="h-3.5 w-3.5 fill-amber-500 text-amber-500" />
              <span aria-hidden="true">{ratingText}</span>
              <span aria-hidden="true" className="font-normal text-amber-800">
                ({reviewCountText} đánh giá)
              </span>
            </div>
          )}

          <p className="text-xs text-slate-500 mb-4 leading-relaxed">
            {editorial?.posterSummary ?? `${vehicle.brand.name} • Động cơ điện thông minh • Bảo hành 10 năm`}
          </p>

          <VehicleSpecsStrip
            rangeKm={maxRange}
            seats={vehicle.seats}
            powerHp={editorial?.powerHp}
          />

          <div className="py-3 flex items-baseline justify-between mb-4">
            <span className="text-slate-500 text-[11px] uppercase tracking-wider font-medium">
              Giá khởi điểm từ
            </span>
            <span className="text-xl font-bold text-[#0066CC]">{minPrice}</span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 text-xs">
          <Link
            href={`/vehicles/${vehicle.slug}`}
            className="border border-slate-300 hover:border-slate-950 text-slate-800 font-semibold py-2.5 rounded-full text-center transition-colors"
          >
            Chi tiết xe
          </Link>
          <Link
            href={`/configurator?model=${vehicle.slug}`}
            className="bg-slate-950 hover:bg-[#0066CC] text-white font-semibold py-2.5 rounded-full text-center transition-colors shadow-sm inline-flex items-center justify-center gap-1"
          >
            <span>Cấu hình</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        </div>
        <Link
          href={`/compare?models=${vehicle.slug}`}
          className="mt-1 block py-2 text-center text-[11px] font-semibold text-slate-500 transition-colors hover:text-[#0066CC]"
        >
          So sánh xe
        </Link>
      </div>
    </div>
  );
}
