"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import {
  FLAGSHIP_SLUGS,
  getDisplayColorName,
  getDisplayVehicleName,
  getEditorialVehicle,
  isShowroomVehicle,
} from "@/lib/car-assets";
import { apiFetch, type ExteriorColor, type Vehicle, type VehicleTrim } from "@/lib/api";
import { formatVND } from "@/lib/formatters";
import { alignSpecGroups, colorAwareCarImage, vehicleSpecGroups, type SpecGroup } from "@/lib/storefront-ui";
import { ColorStage } from "@/components/vehicles/ColorStage";
import { ColorSwatch } from "@/components/vehicles/ColorSwatch";

/** Lowest trim base price as bigint, or null when the model has no usable trim price. */
function lowestTrimPriceVnd(trims: VehicleTrim[]): bigint | null {
  let lowest: bigint | null = null;
  for (const trim of trims) {
    try {
      const price = BigInt(trim.basePriceVnd);
      if (lowest === null || price < lowest) lowest = price;
    } catch {
      // skip trims with a non-integer price payload
    }
  }
  return lowest;
}

/** Highest trim base price as bigint, or null when the model has no usable trim price. */
function highestTrimPriceVnd(trims: VehicleTrim[]): bigint | null {
  let highest: bigint | null = null;
  for (const trim of trims) {
    try {
      const price = BigInt(trim.basePriceVnd);
      if (highest === null || price > highest) highest = price;
    } catch {
      // skip trims with a non-integer price payload
    }
  }
  return highest;
}

/**
 * Editorial fallback rows used only when the catalog cannot be reached at
 * all, so the comparison table still renders reference numbers instead of a
 * blank page. Whenever live data exists, spec rows come from the API.
 */
function editorialFallbackSpecGroups(slug: string): SpecGroup[] {
  const editorial = getEditorialVehicle(slug);
  if (!editorial) return [];
  return [
    {
      title: "Thông số tham khảo",
      rows: [
        { label: "Công suất tối đa", value: `${editorial.powerHp} HP` },
        { label: "Tầm hoạt động", value: `${editorial.rangeKm} km` },
        { label: "Tăng tốc 0–100 km/h", value: editorial.accelerationSec },
        { label: "Số chỗ", value: `${editorial.passengerCapacity} chỗ` },
      ],
    },
  ];
}

export default function ComparePage({
  searchParams,
}: {
  searchParams?: Promise<{ color1?: string; color2?: string }>;
}) {
  // ?color1=<colorId>&color2=<colorId> preselect the exterior color of each column.
  const sp = searchParams ? use(searchParams) : {};
  const [slug1, setSlug1] = useState("lv-5-suv");
  const [slug2, setSlug2] = useState("lv-sport-gt");
  const [colorPick1, setColorPick1] = useState("");
  const [colorPick2, setColorPick2] = useState("");
  const [liveBySlug, setLiveBySlug] = useState<Map<string, Vehicle>>(new Map());
  const [catalogError, setCatalogError] = useState(false);
  const [catalogLoading, setCatalogLoading] = useState(true);

  useEffect(() => {
    apiFetch<{ data: Vehicle[] }>("/vehicles?limit=50")
      .then((res) => {
        if (!Array.isArray(res?.data)) {
          setCatalogError(true);
          return;
        }
        setLiveBySlug(new Map(res.data.filter((v) => isShowroomVehicle(v.slug)).map((v) => [v.slug, v])));
      })
      .catch(() => setCatalogError(true))
      .finally(() => setCatalogLoading(false));
  }, []);

  /** Live price bound for one slug; null when the trim prices are unusable. */
  const trimPriceVnd = (slug: string, direction: "low" | "high"): bigint | null => {
    const trims = liveBySlug.get(slug)?.trims ?? [];
    return direction === "low" ? lowestTrimPriceVnd(trims) : highestTrimPriceVnd(trims);
  };

  /** Live price label from the server; never a hardcoded number. */
  const livePriceLabel = (slug: string, direction: "low" | "high"): string => {
    if (catalogError) return "Đang cập nhật giá";
    const price = trimPriceVnd(slug, direction);
    return price !== null ? formatVND(price) : "Liên hệ";
  };

  const modelKeys = FLAGSHIP_SLUGS as readonly string[];

  const vehicleName = (slug: string): string =>
    getDisplayVehicleName(slug, liveBySlug.get(slug)?.name ?? "Lạc Việt EV");
  const vehicleSegment = (slug: string): string => {
    const live = liveBySlug.get(slug);
    return (
      live?.segment?.trim() ||
      live?.bodyStyle?.trim() ||
      getEditorialVehicle(slug)?.posterCategoryLabel ||
      ""
    );
  };

  // Exterior colors come from live server data — each vehicle's first trim.
  const firstTrimColors = (slug: string): ExteriorColor[] => liveBySlug.get(slug)?.trims[0]?.colors ?? [];
  const colors1 = firstTrimColors(slug1);
  const colors2 = firstTrimColors(slug2);
  const activeColor1 = colors1.find((c) => c.id === colorPick1) ?? colors1.find((c) => c.id === sp.color1) ?? colors1[0] ?? null;
  const activeColor2 = colors2.find((c) => c.id === colorPick2) ?? colors2.find((c) => c.id === sp.color2) ?? colors2[0] ?? null;
  const vehicleImage1 = colorAwareCarImage(liveBySlug.get(slug1) ?? { slug: slug1 }, activeColor1);
  const vehicleImage2 = colorAwareCarImage(liveBySlug.get(slug2) ?? { slug: slug2 }, activeColor2);

  // Spec rows always come from the API (specGroups, with a vehicle-field
  // fallback inside vehicleSpecGroups). Only when the catalog is unreachable
  // do we degrade to editorial reference numbers so the table is never blank.
  const specGroupsFor = (slug: string): SpecGroup[] => {
    const live = liveBySlug.get(slug);
    if (live) return vehicleSpecGroups(live);
    if (catalogError) return editorialFallbackSpecGroups(slug);
    return [];
  };
  const specSections = alignSpecGroups(specGroupsFor(slug1), specGroupsFor(slug2));
  const specsLoading = catalogLoading && !catalogError && specSections.length === 0;

  useEffect(() => {
    // Warm the swatch images so a color pick can crossfade immediately.
    const imageUrls = new Set<string>();
    for (const slug of [slug1, slug2]) {
      for (const color of liveBySlug.get(slug)?.trims[0]?.colors ?? []) {
        const imageUrl = color.imageUrl?.trim();
        if (imageUrl) imageUrls.add(imageUrl);
      }
    }
    for (const imageUrl of imageUrls) {
      const image = new Image();
      image.src = imageUrl;
    }
  }, [slug1, slug2, liveBySlug]);

  function renderColorCell(colors: ExteriorColor[], activeColor: ExteriorColor | null, onPick: (id: string) => void) {
    if (colors.length === 0) {
      return <span className="text-slate-400">—</span>;
    }
    return (
      <div className="flex flex-col items-center md:items-start gap-2">
        <div className="flex flex-wrap items-center justify-center md:justify-start gap-3 py-1">
          {colors.map((color) => (
            <span key={color.id} title={getDisplayColorName(color.name)} className="inline-flex">
              <ColorSwatch
                variant="dot"
                hex={color.hex}
                name={color.name}
                surchargeVnd={color.surchargeVnd}
                selected={activeColor?.id === color.id}
                onSelect={() => onPick(color.id)}
              />
            </span>
          ))}
        </div>
        {activeColor && (
          <p className="text-xs font-semibold text-[#0B0B0C]">
            {getDisplayColorName(activeColor.name)}
            {activeColor.surchargeVnd !== "0" && (
              <span className="text-slate-400 font-normal"> (+{formatVND(activeColor.surchargeVnd)})</span>
            )}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="bg-[#FAF9F6] min-h-screen text-[#0B0B0C] pb-24 pt-20">
      {/* Header */}
      <section className="bg-gradient-to-b from-white to-[#FAF9F6] py-12 px-4 sm:px-6 lg:px-8 border-b border-black/5">
        <div className="max-w-7xl mx-auto text-center">
          <span className="text-[11px] font-semibold text-[#0066CC] uppercase tracking-[0.2em]">
            Công cụ hỗ trợ mua xe
          </span>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#0B0B0C] mt-2">
            So sánh chi tiết các mẫu ô tô điện Lạc Việt EV
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-2 max-w-xl mx-auto">
            Chọn 2 mẫu xe bạn đang phân vân để so sánh trực quan về kích thước, động cơ, pin, trang bị an toàn và chi phí.
          </p>

          {/* Quick Presets */}
          <div className="flex flex-wrap items-center justify-center gap-2 mt-6 text-xs">
            <span className="text-slate-400 font-medium">Gợi ý so sánh nhanh:</span>
            <button
              type="button"
              onClick={() => { setSlug1("lv-mini-m4"); setSlug2("lv-urban-c5"); }}
              className="bg-white hover:bg-slate-100 text-[#0B0B0C] font-semibold px-3.5 py-1.5 rounded-full border border-black/10 shadow-sm transition-colors"
            >
              LV-Mini M4 vs LV-Urban C5
            </button>
            <button
              type="button"
              onClick={() => { setSlug1("lv-5-suv"); setSlug2("lv-sport-gt"); }}
              className="bg-white hover:bg-slate-100 text-[#0B0B0C] font-semibold px-3.5 py-1.5 rounded-full border border-black/10 shadow-sm transition-colors"
            >
              LV-5 SUV vs LV-Sport GT
            </button>
            <button
              type="button"
              onClick={() => { setSlug1("lv-sport-gt"); setSlug2("lv-7-mpv"); }}
              className="bg-white hover:bg-slate-100 text-[#0B0B0C] font-semibold px-3.5 py-1.5 rounded-full border border-black/10 shadow-sm transition-colors"
            >
              LV-Sport GT vs LV-7 MPV
            </button>
            <button
              type="button"
              onClick={() => { setSlug1("lv-mini-m4"); setSlug2("lv-cargo-v9"); }}
              className="bg-white hover:bg-slate-100 text-[#0B0B0C] font-semibold px-3.5 py-1.5 rounded-full border border-black/10 shadow-sm transition-colors"
            >
              LV-Mini M4 vs LV-Cargo V9
            </button>
          </div>
        </div>
      </section>

      {/* Comparison Grid */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mt-10">
        <div className="bg-white rounded-3xl shadow-xl border border-black/5 overflow-hidden">
          {/* Header Row: Vehicle Pickers */}
          <div className="grid grid-cols-1 md:grid-cols-12 border-b border-black/5">
            <div className="md:col-span-4 p-6 flex flex-col justify-end bg-[#FAF9F6] border-b md:border-b-0 md:border-r border-black/5">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Tiêu chí so sánh</span>
              <p className="text-base font-extrabold text-[#0B0B0C] mt-1">Thông số kỹ thuật &amp; Giá</p>
            </div>

            {/* Vehicle 1 Selector */}
            <div className="md:col-span-4 p-6 border-b md:border-b-0 md:border-r border-black/5 text-center">
              <label htmlFor="compare-vehicle-1" className="block text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-2">
                Xe thứ nhất
              </label>
              <select
                id="compare-vehicle-1"
                value={slug1}
                onChange={(e) => setSlug1(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-2.5 text-xs font-bold text-[#0066CC] focus:border-[#0066CC] outline-none mb-4 text-center"
              >
                {modelKeys.map((k) => (
                  <option key={k} value={k}>
                    {vehicleName(k)}{vehicleSegment(k) ? ` (${vehicleSegment(k)})` : ""}
                  </option>
                ))}
              </select>

              <div className="aspect-[16/9] w-full max-w-[260px] mx-auto relative mb-1">
                <ColorStage
                  src={vehicleImage1}
                  alt={vehicleName(slug1)}
                  hex={activeColor1?.hex}
                  className="h-full w-full"
                  imageClassName="h-full w-full object-contain"
                />
              </div>
              <Link
                href={`/configurator?model=${slug1}`}
                aria-label={`Xem mô hình 3D của ${vehicleName(slug1)}`}
                className="mb-3 inline-flex min-h-11 items-center justify-center rounded-full px-3 text-xs font-bold text-[#0066CC] underline decoration-[#0066CC]/40 underline-offset-4 transition hover:text-[#0052A3] hover:decoration-[#0052A3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
              >
                Xem mô hình 3D
              </Link>
              <h3 className="text-base font-black text-[#0B0B0C]">{vehicleName(slug1)}</h3>
              <p className="text-xs text-slate-500">{vehicleSegment(slug1)}</p>
            </div>

            {/* Vehicle 2 Selector */}
            <div className="md:col-span-4 p-6 text-center">
              <label htmlFor="compare-vehicle-2" className="block text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-2">
                Xe thứ hai
              </label>
              <select
                id="compare-vehicle-2"
                value={slug2}
                onChange={(e) => setSlug2(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-2.5 text-xs font-bold text-[#0066CC] focus:border-[#0066CC] outline-none mb-4 text-center"
              >
                {modelKeys.map((k) => (
                  <option key={k} value={k}>
                    {vehicleName(k)}{vehicleSegment(k) ? ` (${vehicleSegment(k)})` : ""}
                  </option>
                ))}
              </select>

              <div className="aspect-[16/9] w-full max-w-[260px] mx-auto relative mb-1">
                <ColorStage
                  src={vehicleImage2}
                  alt={vehicleName(slug2)}
                  hex={activeColor2?.hex}
                  className="h-full w-full"
                  imageClassName="h-full w-full object-contain"
                />
              </div>
              <Link
                href={`/configurator?model=${slug2}`}
                aria-label={`Xem mô hình 3D của ${vehicleName(slug2)}`}
                className="mb-3 inline-flex min-h-11 items-center justify-center rounded-full px-3 text-xs font-bold text-[#0066CC] underline decoration-[#0066CC]/40 underline-offset-4 transition hover:text-[#0052A3] hover:decoration-[#0052A3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
              >
                Xem mô hình 3D
              </Link>
              <h3 className="text-base font-black text-[#0B0B0C]">{vehicleName(slug2)}</h3>
              <p className="text-xs text-slate-500">{vehicleSegment(slug2)}</p>
            </div>
          </div>

          {/* Section: Pricing & Incentive */}
          <div className="bg-slate-50 px-6 py-3 border-b border-black/5">
            <span className="text-xs font-extrabold text-[#0066CC] uppercase tracking-wider">
              1. Giá niêm yết &amp; Chính sách pin
            </span>
          </div>

          <div className="divide-y divide-slate-100 text-xs">
            <div className="grid grid-cols-2 md:grid-cols-12 py-3 px-6 hover:bg-slate-50">
              <div className="col-span-2 md:col-span-4 font-semibold text-slate-600">Giá niêm yết từ hệ thống (phiên bản thấp nhất)</div>
              <div className="md:col-span-4 font-extrabold text-[#0066CC] text-center md:text-left tabular-nums">{livePriceLabel(slug1, "low")}</div>
              <div className="md:col-span-4 font-extrabold text-[#0066CC] text-center md:text-left tabular-nums">{livePriceLabel(slug2, "low")}</div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-12 py-3 px-6 hover:bg-slate-50">
              <div className="col-span-2 md:col-span-4 font-semibold text-slate-600">Giá phiên bản cao nhất</div>
              <div className="md:col-span-4 font-extrabold text-[#0B0B0C] text-center md:text-left tabular-nums">{livePriceLabel(slug1, "high")}</div>
              <div className="md:col-span-4 font-extrabold text-[#0B0B0C] text-center md:text-left tabular-nums">{livePriceLabel(slug2, "high")}</div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-12 py-3 px-6 hover:bg-slate-50 bg-emerald-50/30">
              <div className="col-span-2 md:col-span-4 font-bold text-emerald-800">Lệ phí trước bạ (Nghị định 10)</div>
              <div className="md:col-span-4 font-extrabold text-emerald-700 text-center md:text-left">0 VNĐ (Miễn 100%)</div>
              <div className="md:col-span-4 font-extrabold text-emerald-700 text-center md:text-left">0 VNĐ (Miễn 100%)</div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-12 py-3 px-6 hover:bg-slate-50">
              <div className="col-span-2 md:col-span-4 font-semibold text-slate-600 flex items-center">Màu ngoại thất</div>
              <div className="md:col-span-4 text-center md:text-left">{renderColorCell(colors1, activeColor1, setColorPick1)}</div>
              <div className="md:col-span-4 text-center md:text-left">{renderColorCell(colors2, activeColor2, setColorPick2)}</div>
            </div>
          </div>

          {/* Dynamic spec sections from the live catalog (specGroups). */}
          {specsLoading ? (
            <div className="py-12 px-6 text-center">
              <div className="mx-auto h-5 w-5 animate-spin rounded-full border-2 border-[#0066CC] border-t-transparent" />
              <p className="mt-3 text-xs text-slate-500">Đang tải thông số kỹ thuật từ hệ thống...</p>
            </div>
          ) : specSections.length === 0 ? (
            <div className="py-12 px-6 text-center">
              <p className="text-xs text-slate-500">Chưa có thông số kỹ thuật để so sánh. Vui lòng thử lại sau.</p>
            </div>
          ) : (
            specSections.map((section, sectionIndex) => (
              <div key={section.title}>
                <div className="bg-slate-50 px-6 py-3 border-y border-black/5">
                  <span className="text-xs font-extrabold text-[#0066CC] uppercase tracking-wider">
                    {sectionIndex + 2}. {section.title}
                  </span>
                </div>
                <div className="divide-y divide-slate-100 text-xs">
                  {section.rows.map((row) => (
                    <div key={row.label} className="grid grid-cols-2 md:grid-cols-12 py-3 px-6 hover:bg-slate-50">
                      <div className="col-span-2 md:col-span-4 font-semibold text-slate-600">{row.label}</div>
                      <div className="md:col-span-4 text-[#0B0B0C] text-center md:text-left">{row.values[0]}</div>
                      <div className="md:col-span-4 text-[#0B0B0C] text-center md:text-left">{row.values[1]}</div>
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}

          {/* Footer CTA Row */}
          <div className="grid grid-cols-1 md:grid-cols-12 p-6 bg-[#FAF9F6] border-t border-black/5">
            <div className="md:col-span-4 mb-4 md:mb-0 flex items-center">
              <span className="text-xs text-slate-500">Sẵn sàng trải nghiệm thực tế?</span>
            </div>

            <div className="md:col-span-4 px-2 space-y-2">
              <Link
                href={`/configurator?model=${slug1}`}
                className="w-full inline-flex items-center justify-center bg-[#0066CC] hover:bg-[#0052A3] text-white text-xs font-semibold py-3 rounded-full shadow transition-all"
              >
                Đặt cọc {vehicleName(slug1)}
              </Link>
              <Link
                href={`/test-drive?model=${slug1}`}
                className="w-full inline-flex items-center justify-center bg-white hover:bg-slate-100 text-[#0B0B0C] border border-black/15 text-xs font-semibold py-2.5 rounded-full transition-all"
              >
                Đăng ký lái thử
              </Link>
            </div>

            <div className="md:col-span-4 px-2 space-y-2 mt-4 md:mt-0">
              <Link
                href={`/configurator?model=${slug2}`}
                className="w-full inline-flex items-center justify-center bg-[#0066CC] hover:bg-[#0052A3] text-white text-xs font-semibold py-3 rounded-full shadow transition-all"
              >
                Đặt cọc {vehicleName(slug2)}
              </Link>
              <Link
                href={`/test-drive?model=${slug2}`}
                className="w-full inline-flex items-center justify-center bg-white hover:bg-slate-100 text-[#0B0B0C] border border-black/15 text-xs font-semibold py-2.5 rounded-full transition-all"
              >
                Đăng ký lái thử
              </Link>
            </div>
          </div>
        </div>

        <p className="mt-4 text-center text-[11px] text-slate-400 max-w-3xl mx-auto">
          {catalogError
            ? "Giá niêm yết và thông số đang được cập nhật từ hệ thống — số liệu hiển thị chỉ mang tính tham khảo, vui lòng thử lại sau."
            : "Giá niêm yết và thông số kỹ thuật được đồng bộ trực tiếp từ hệ thống. Giá từ phiên bản thấp nhất, chưa bao gồm ưu đãi theo thời điểm."}
        </p>
      </section>
    </div>
  );
}
