"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { Car, X } from "lucide-react";
import {
  FLAGSHIP_SLUGS,
  getDisplayColorName,
  getDisplayVehicleName,
  getEditorialVehicle,
  isShowroomVehicle,
} from "@/lib/car-assets";
import { apiFetch, type ExteriorColor, type Vehicle, type VehicleTrim } from "@/lib/api";
import { formatVND } from "@/lib/formatters";
import {
  COMPARE_LIMIT,
  alignSpecGroupsMany,
  colorAwareCarImage,
  compareHighlightRows,
  parseCompareModelSlugs,
  vehicleSpecGroups,
  type CompareColumnStats,
  type SpecGroup,
} from "@/lib/storefront-ui";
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

const DEFAULT_SLUGS = ["lv-5-suv", "lv-sport-gt"];

const PRESETS: { label: string; slugs: string[] }[] = [
  { label: "LV-Mini M4 vs LV-Urban C5", slugs: ["lv-mini-m4", "lv-urban-c5"] },
  { label: "LV-5 SUV vs LV-Sport GT", slugs: ["lv-5-suv", "lv-sport-gt"] },
  { label: "LV-Sport GT vs LV-7 MPV", slugs: ["lv-sport-gt", "lv-7-mpv"] },
  { label: "LV-Mini M4 vs LV-Cargo V9", slugs: ["lv-mini-m4", "lv-cargo-v9"] },
  { label: "M4 vs C5 vs 5 SUV", slugs: ["lv-mini-m4", "lv-urban-c5", "lv-5-suv"] },
];

export default function ComparePage({
  searchParams,
}: {
  searchParams?: Promise<{ models?: string }>;
}) {
  // ?models=a,b,c deep-links a comparison (vehicle cards, detail pages, shared
  // links). Unknown or duplicate slugs are silently dropped; without the param
  // the page opens on the default pair.
  const sp = searchParams ? use(searchParams) : {};
  const [slugs, setSlugs] = useState<string[]>(
    () => parseCompareModelSlugs(sp.models, FLAGSHIP_SLUGS, COMPARE_LIMIT) ?? DEFAULT_SLUGS,
  );
  // Color picks are keyed by slug so removing or reordering columns never
  // shifts a pick onto the wrong vehicle.
  const [colorPicks, setColorPicks] = useState<Record<string, string>>({});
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
        const map = new Map(res.data.filter((v) => isShowroomVehicle(v.slug)).map((v) => [v.slug, v]));
        setLiveBySlug(map);
        if (sp.models) {
          const parsed = parseCompareModelSlugs(sp.models, Array.from(map.keys()), COMPARE_LIMIT);
          if (parsed && parsed.length > 0) setSlugs(parsed);
        }
      })
      .catch(() => setCatalogError(true))
      .finally(() => setCatalogLoading(false));
  }, []);

  // The selection is the shareable state of this page: keep the URL in sync
  // (shallowly — no navigation) so copying the address bar reproduces it.
  useEffect(() => {
    const query = slugs.length > 0 ? `?models=${slugs.join(",")}` : "";
    window.history.replaceState(null, "", `/compare${query}`);
  }, [slugs]);

  useEffect(() => {
    // Warm the swatch images (including local fallbacks) so a color pick can crossfade immediately.
    const imageUrls = new Set<string>();
    for (const slug of slugs) {
      const live = liveBySlug.get(slug);
      for (const color of live?.trims[0]?.colors ?? []) {
        const imageUrl = colorAwareCarImage(live ?? { slug }, color).trim();
        if (imageUrl) imageUrls.add(imageUrl);
      }
    }
    for (const imageUrl of imageUrls) {
      const image = new Image();
      image.src = imageUrl;
    }
  }, [slugs, liveBySlug]);

  function setSlot(index: number, slug: string) {
    setSlugs((current) => current.map((item, i) => (i === index ? slug : item)));
  }

  function removeSlot(index: number) {
    setSlugs((current) => current.filter((_, i) => i !== index));
  }

  function addSlug(slug: string) {
    setSlugs((current) => (current.length >= COMPARE_LIMIT || current.includes(slug) ? current : [...current, slug]));
  }

  const modelKeys = liveBySlug.size > 0 ? Array.from(liveBySlug.keys()) : (FLAGSHIP_SLUGS as readonly string[]);

  const vehicleName = (slug: string): string =>
    getDisplayVehicleName(slug, liveBySlug.get(slug)?.name ?? "Lạc Việt EV");
  const vehicleSegment = (slug: string): string => {
    const live = liveBySlug.get(slug);
    return (
      live?.bodyStyle?.trim() ||
      getEditorialVehicle(slug)?.posterCategoryLabel ||
      live?.category?.trim() ||
      ""
    );
  };

  // Exterior colors come from live server data — each vehicle's first trim.
  const firstTrimColors = (slug: string): ExteriorColor[] => liveBySlug.get(slug)?.trims[0]?.colors ?? [];
  const activeColorFor = (slug: string): ExteriorColor | null => {
    const colors = firstTrimColors(slug);
    return colors.find((c) => c.id === colorPicks[slug]) ?? colors[0] ?? null;
  };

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

  // Spec rows always come from the API (specGroups, with a vehicle-field
  // fallback inside vehicleSpecGroups). Only when the catalog is unreachable
  // do we degrade to editorial reference numbers so the table is never blank.
  const specGroupsFor = (slug: string): SpecGroup[] => {
    const live = liveBySlug.get(slug);
    if (live) return vehicleSpecGroups(live);
    if (catalogError) return editorialFallbackSpecGroups(slug);
    return [];
  };
  const specSections = alignSpecGroupsMany(slugs.map((slug) => specGroupsFor(slug)));
  const specsLoading = catalogLoading && !catalogError && specSections.length === 0;

  /** Numeric stats for the honest-highlight rows; null when the live catalog has no data for this column. */
  const columnStatsFor = (slug: string): CompareColumnStats | null => {
    const live = liveBySlug.get(slug);
    if (!live) return null;
    const price = lowestTrimPriceVnd(live.trims);
    const ranges = live.trims.map((trim) => trim.rangeKm).filter((value) => typeof value === "number" && value > 0);
    const powers = live.trims
      .map((trim) => trim.powerHp)
      .filter((value): value is number => typeof value === "number" && Number.isFinite(value) && value > 0);
    return {
      priceLowVnd: price !== null ? String(price) : null,
      maxRangeKm: ranges.length > 0 ? Math.max(...ranges) : null,
      seats: typeof live.seats === "number" && live.seats > 0 ? live.seats : null,
      maxPowerHp: powers.length > 0 ? Math.max(...powers) : null,
    };
  };
  const highlightRows = compareHighlightRows(slugs.map((slug) => columnStatsFor(slug)));

  // Every row of the comparison table is a grid with this exact template, so
  // columns align across sections. The fixed minimums add up to the scroll
  // width on narrow screens: the card scrolls horizontally (the repo's
  // dense-table mobile pattern) instead of overflowing the page.
  const columnCount = Math.max(slugs.length, 1);
  const gridTemplate = `minmax(130px, 0.85fr) repeat(${columnCount}, minmax(170px, 1fr))`;
  const innerMinWidth = 130 + columnCount * 170;
  const availableSlugs = modelKeys.filter((slug) => !slugs.includes(slug));

  function renderColorCell(slug: string) {
    const colors = firstTrimColors(slug);
    const activeColor = activeColorFor(slug);
    if (colors.length === 0) {
      return <span className="text-slate-500">—</span>;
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
                onSelect={() => setColorPicks((current) => ({ ...current, [slug]: color.id }))}
              />
            </span>
          ))}
        </div>
        {activeColor && (
          <p className="text-xs font-semibold text-[#0B0B0C]">
            {getDisplayColorName(activeColor.name)}
            {activeColor.surchargeVnd !== "0" && (
              <span className="text-slate-500 font-normal"> (+{formatVND(activeColor.surchargeVnd)})</span>
            )}
          </p>
        )}
      </div>
    );
  }

  /** One data row of the comparison grid: label cell plus one value cell per column. */
  function renderRow(
    key: string,
    label: string,
    values: string[],
    options?: { leadIndex?: number | null; strong?: boolean },
  ) {
    return (
      <div key={key} className="grid hover:bg-slate-50" style={{ gridTemplateColumns: gridTemplate }}>
        <div className="px-4 sm:px-6 py-3 pr-3 font-semibold text-slate-600">
          {label}
        </div>
        {slugs.map((slug, index) => {
          const lead = options?.leadIndex === index;
          return (
            <div
              key={slug}
              className={`px-3 py-3 text-center md:text-left tabular-nums ${
                lead ? "font-extrabold text-[#0066CC] bg-blue-50/50" : options?.strong ? "font-extrabold text-[#0B0B0C]" : "text-[#0B0B0C]"
              }`}
            >
              {values[index] ?? "—"}
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <main className="bg-[#FAF9F6] min-h-screen text-[#0B0B0C] pb-24 pt-20">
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
            Chọn tối đa 3 mẫu xe bạn đang phân vân để so sánh trực quan về kích thước, động cơ, pin, trang bị an toàn và chi phí.
          </p>

          {/* Quick Presets */}
          <div className="flex flex-wrap items-center justify-center gap-2 mt-6 text-xs">
            <span className="text-slate-500 font-medium">Gợi ý so sánh nhanh:</span>
            {PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => setSlugs([...preset.slugs])}
                className="bg-white hover:bg-slate-100 text-[#0B0B0C] font-semibold px-3.5 py-1.5 rounded-full border border-black/10 shadow-sm transition-colors"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Comparison Grid */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mt-10">
        {slugs.length === 0 ? (
          /* Empty state — the model picker is the CTA. */
          <div className="bg-white rounded-3xl border border-dashed border-slate-300 shadow-xl px-6 py-16 text-center">
            <Car className="w-10 h-10 text-slate-300 mx-auto" />
            <p className="mt-3 text-sm font-semibold text-slate-700">Chọn mẫu xe để bắt đầu so sánh</p>
            <select
              value=""
              onChange={(event) => {
                if (event.target.value) addSlug(event.target.value);
              }}
              aria-label="Chọn mẫu xe để so sánh"
              className="mt-5 w-full max-w-xs rounded-xl border border-slate-300 bg-slate-50 px-4 py-2.5 text-xs font-bold text-[#0066CC] focus:border-[#0066CC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1"
            >
              <option value="">Chọn mẫu xe</option>
              {availableSlugs.map((slug) => (
                <option key={slug} value={slug}>
                  {vehicleName(slug)}{vehicleSegment(slug) ? ` (${vehicleSegment(slug)})` : ""}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <>
            {slugs.length < COMPARE_LIMIT && availableSlugs.length > 0 && (
              <div className="mb-4 flex items-center justify-end gap-3">
                <span className="text-xs text-slate-500 tabular-nums">
                  {slugs.length}/{COMPARE_LIMIT} xe
                </span>
                <select
                  value=""
                  onChange={(event) => {
                    if (event.target.value) addSlug(event.target.value);
                  }}
                  aria-label="Thêm xe vào so sánh"
                  className="rounded-full border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-[#0066CC] focus:border-[#0066CC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1 cursor-pointer"
                >
                  <option value="">+ Thêm xe so sánh</option>
                  {availableSlugs.map((slug) => (
                    <option key={slug} value={slug}>
                      {vehicleName(slug)}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="bg-white rounded-3xl shadow-xl border border-black/5 overflow-hidden">
              {/* Horizontally scrollable on narrow screens — the card scrolls, never the page. */}
              <div className="overflow-x-auto">
                <div style={{ minWidth: `${innerMinWidth}px` }}>
                  {/* Header Row: Vehicle Pickers */}
                  <div className="grid border-b border-black/5" style={{ gridTemplateColumns: gridTemplate }}>
                    <div className="px-4 sm:px-6 py-6 flex flex-col justify-end bg-[#FAF9F6] border-r border-black/5">
                      <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Tiêu chí so sánh</span>
                      <p className="text-base font-extrabold text-[#0B0B0C] mt-1">Thông số kỹ thuật &amp; Giá</p>
                    </div>

                    {slugs.map((slug, index) => {
                      const activeColor = activeColorFor(slug);
                      const vehicleImage = colorAwareCarImage(liveBySlug.get(slug) ?? { slug }, activeColor);
                      return (
                        <div key={slug} className={`relative px-3 py-6 text-center ${index < slugs.length - 1 ? "border-r border-black/5" : ""}`}>
                          <button
                            type="button"
                            onClick={() => removeSlot(index)}
                            aria-label={`Bỏ ${vehicleName(slug)} khỏi so sánh`}
                            className="absolute top-2.5 right-2.5 inline-flex min-h-11 min-w-11 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                          <label htmlFor={`compare-vehicle-${index + 1}`} className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-2">
                            Xe {index + 1}
                          </label>
                          <select
                            id={`compare-vehicle-${index + 1}`}
                            value={slug}
                            onChange={(event) => setSlot(index, event.target.value)}
                            className="w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-2.5 text-xs font-bold text-[#0066CC] focus:border-[#0066CC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1 mb-4 text-center"
                          >
                            {modelKeys
                              .filter((key) => key === slug || !slugs.includes(key))
                              .map((key) => (
                                <option key={key} value={key}>
                                  {vehicleName(key)}{vehicleSegment(key) ? ` (${vehicleSegment(key)})` : ""}
                                </option>
                              ))}
                          </select>

                          <div className="aspect-[16/9] w-full max-w-[260px] mx-auto relative mb-1">
                            <ColorStage
                              src={vehicleImage}
                              alt={activeColor ? `${vehicleName(slug)} — ${getDisplayColorName(activeColor.name)}` : vehicleName(slug)}
                              hex={activeColor?.hex}
                              className="h-full w-full"
                              imageClassName="h-full w-full object-contain"
                              sizes="(max-width: 640px) 80vw, 260px"
                            />
                          </div>
                          <Link
                            href={`/configurator?model=${slug}`}
                            aria-label={`Xem mô hình 3D của ${vehicleName(slug)}`}
                            className="mb-3 inline-flex min-h-11 items-center justify-center rounded-full px-3 text-xs font-bold text-[#0066CC] underline decoration-[#0066CC]/40 underline-offset-4 transition hover:text-[#0052A3] hover:decoration-[#0052A3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
                          >
                            Xem mô hình 3D
                          </Link>
                          <h2 className="text-base font-black text-[#0B0B0C]">{vehicleName(slug)}</h2>
                          <p className="text-xs text-slate-500">{vehicleSegment(slug)}</p>
                        </div>
                      );
                    })}
                  </div>

                  {/* Section 1: highlight rows — only catalog numbers, never subjective winners. */}
                  <div className="bg-slate-50 px-4 sm:px-6 py-3 border-b border-black/5 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className="text-xs font-extrabold text-[#0066CC] uppercase tracking-wider">
                      1. Thông số nổi bật
                    </span>
                    <span className="text-[11px] text-slate-500">Ô xanh nhỉnh hơn theo đúng số liệu hệ thống</span>
                  </div>
                  <div className="divide-y divide-slate-100 text-xs">
                    {highlightRows.map((row) => renderRow(row.id, row.label, row.values, { leadIndex: row.leadIndex }))}
                  </div>

                  {/* Section 2: Pricing & exterior */}
                  <div className="bg-slate-50 px-4 sm:px-6 py-3 border-y border-black/5">
                    <span className="text-xs font-extrabold text-[#0066CC] uppercase tracking-wider">
                      2. Giá niêm yết &amp; Chính sách pin
                    </span>
                  </div>
                  <div className="divide-y divide-slate-100 text-xs">
                    {renderRow(
                      "price-high",
                      "Giá phiên bản cao nhất",
                      slugs.map((slug) => livePriceLabel(slug, "high")),
                      { strong: true },
                    )}
                    <div className="grid bg-emerald-50/30" style={{ gridTemplateColumns: gridTemplate }}>
                      <div className="px-4 sm:px-6 py-3 pr-3 font-bold text-emerald-800">Lệ phí trước bạ (Nghị định 10)</div>
                      {slugs.map((slug) => (
                        <div key={slug} className="px-3 py-3 font-extrabold text-emerald-700 text-center md:text-left">
                          0 VNĐ (Miễn 100%)
                        </div>
                      ))}
                    </div>
                    <div className="grid hover:bg-slate-50" style={{ gridTemplateColumns: gridTemplate }}>
                      <div className="px-4 sm:px-6 py-3 pr-3 font-semibold text-slate-600 flex items-center">Màu ngoại thất</div>
                      {slugs.map((slug) => (
                        <div key={slug} className="px-3 py-3 text-center md:text-left">
                          {renderColorCell(slug)}
                        </div>
                      ))}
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
                        <div className="bg-slate-50 px-4 sm:px-6 py-3 border-y border-black/5">
                          <span className="text-xs font-extrabold text-[#0066CC] uppercase tracking-wider">
                            {sectionIndex + 3}. {section.title}
                          </span>
                        </div>
                        <div className="divide-y divide-slate-100 text-xs">
                          {section.rows.map((row) => renderRow(`${section.title}-${row.label}`, row.label, row.values))}
                        </div>
                      </div>
                    ))
                  )}

                  {/* Footer CTA Row */}
                  <div className="grid bg-[#FAF9F6] border-t border-black/5" style={{ gridTemplateColumns: gridTemplate }}>
                    <div className="px-4 sm:px-6 py-6 flex items-center">
                      <span className="text-xs text-slate-500">Sẵn sàng trải nghiệm thực tế?</span>
                    </div>
                    {slugs.map((slug) => (
                      <div key={slug} className="px-3 py-6 space-y-2">
                        <Link
                          href={`/configurator?model=${slug}`}
                          className="w-full inline-flex items-center justify-center bg-[#0066CC] hover:bg-[#0052A3] text-white text-xs font-semibold py-3 rounded-full shadow transition-all"
                        >
                          Đặt cọc {vehicleName(slug)}
                        </Link>
                        <Link
                          href={`/test-drive?model=${slug}`}
                          className="w-full inline-flex items-center justify-center bg-white hover:bg-slate-100 text-[#0B0B0C] border border-black/15 text-xs font-semibold py-2.5 rounded-full transition-all"
                        >
                          Đăng ký lái thử
                        </Link>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </>
        )}

        <p className="mt-4 text-center text-[11px] text-slate-500 max-w-3xl mx-auto">
          {catalogError
            ? "Giá niêm yết và thông số đang được cập nhật từ hệ thống — số liệu hiển thị chỉ mang tính tham khảo, vui lòng thử lại sau."
            : "Giá niêm yết và thông số kỹ thuật được đồng bộ trực tiếp từ hệ thống. Giá từ phiên bản thấp nhất, chưa bao gồm ưu đãi theo thời điểm."}
        </p>
      </section>
    </main>
  );
}
