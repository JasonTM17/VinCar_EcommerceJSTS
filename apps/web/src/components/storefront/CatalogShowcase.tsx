"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { getDisplayColorName, getResponsiveImageSrcSet } from "@/lib/car-assets";
import { useStorefront } from "@/components/storefront/storefront-context";
import {
  COMPARE_LIMIT,
  SHOWCASE_SEGMENTS,
  countUpValue,
  filterShowcase,
  showcaseCards,
  sortShowcase,
  toggleComparePick,
  type ShowcaseSort,
  type ShowcaseTab,
} from "@/lib/storefront-ui";

const TABS: Array<{ id: ShowcaseTab; label: string }> = [
  { id: "all", label: "Tất cả" },
  { id: "popular", label: "Phổ biến" },
  { id: "fresh", label: "Xe mới" },
  { id: "offer", label: "Ưu đãi" },
];

export function CatalogShowcase() {
  const { vehicles, vehiclesStatus, openTool } = useStorefront();
  const [segment, setSegment] = useState<string | null>(null);
  const [tab, setTab] = useState<ShowcaseTab>("all");
  const [sort, setSort] = useState<ShowcaseSort>("featured");
  const [query, setQuery] = useState("");
  const [bodyStyle, setBodyStyle] = useState("");
  const [seats, setSeats] = useState<number | null>(null);
  const [priceCap, setPriceCap] = useState<number | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [selectedColors, setSelectedColors] = useState<Record<string, string>>({});
  const [reduced, setReduced] = useState(false);
  const [counted, setCounted] = useState(0);

  const catalog = useMemo(() => showcaseCards(vehicles), [vehicles]);
  const bodyOptions = useMemo(
    () => [...new Set(catalog.map((card) => card.bodyStyle).filter(Boolean))].sort((a, b) => a.localeCompare(b, "vi")),
    [catalog],
  );
  const seatOptions = useMemo(
    () => [...new Set(catalog.map((card) => card.seats).filter((value) => value > 0))].sort((a, b) => a - b),
    [catalog],
  );
  const priceMax = catalog.reduce((max, card) => Math.max(max, priceMillions(card.priceVnd)), 0);
  const priceMin = catalog.reduce((min, card) => Math.min(min, priceMillions(card.priceVnd)), priceMax);
  const cap = priceCap == null ? priceMax : Math.min(priceMax, Math.max(priceMin, priceCap));
  const maxPriceVnd = priceMax > 0 && cap < priceMax ? String(cap * 1_000_000) : null;

  const cards = useMemo(
    () => sortShowcase(filterShowcase(catalog, { segment, tab, query, bodyStyle, seats, maxPriceVnd }), sort),
    [catalog, segment, tab, sort, query, bodyStyle, seats, maxPriceVnd],
  );

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => setReduced(media.matches);
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, []);

  useEffect(() => {
    if (reduced) {
      setCounted(countUpValue(0, cards.length, true));
      return;
    }
    let current = 0;
    setCounted(0);
    const timer = window.setInterval(() => {
      current = countUpValue(current, cards.length, false);
      setCounted(current);
      if (current >= cards.length) window.clearInterval(timer);
    }, 40);
    return () => window.clearInterval(timer);
  }, [cards.length, reduced]);

  function togglePick(slug: string) {
    setPicked((current) => toggleComparePick(current, slug));
  }

  const pickedCards = picked
    .map((slug) => catalog.find((card) => card.slug === slug))
    .filter((card): card is NonNullable<typeof card> => Boolean(card));

  return (
    <section id="showcase" className="bg-[#F6F4EF] px-6 py-16 text-slate-900 lg:px-16">
      <div className="mx-auto max-w-[1440px]">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#0066CC]">Dòng xe</p>
            <h2 className="font-display mt-2 text-4xl text-slate-950">Chọn xe đang mở bán</h2>
          </div>
          <p className="font-display text-4xl text-slate-950" data-count={counted}>
            {counted}
          </p>
        </div>

        <div className="mt-8 flex flex-wrap gap-2">
          <button type="button" aria-pressed={segment === null} onClick={() => setSegment(null)} className={chip(segment === null)}>
            Mọi phân khúc
          </button>
          {SHOWCASE_SEGMENTS.map((item) => (
            <button key={item.id} type="button" aria-pressed={segment === item.id} onClick={() => setSegment(item.id)} className={chip(segment === item.id)}>
              {item.label}
            </button>
          ))}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {TABS.map((item) => (
              <button key={item.id} type="button" aria-pressed={tab === item.id} onClick={() => setTab(item.id)} className={chip(tab === item.id)}>
                {item.label}
              </button>
            ))}
          </div>
          <label className="text-xs text-slate-600">
            Sắp xếp
            <select
              value={sort}
              onChange={(event) => setSort(event.target.value as ShowcaseSort)}
              className="ml-2 rounded-full border border-slate-200 bg-white px-3 py-1.5"
            >
              <option value="featured">Nổi bật</option>
              <option value="price-asc">Giá tăng</option>
              <option value="price-desc">Giá giảm</option>
              <option value="range">Tầm hoạt động</option>
            </select>
          </label>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label="Tìm mẫu xe"
            placeholder="Tìm mẫu xe"
            className="rounded-full border border-slate-300 bg-white px-4 py-2 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1 focus:border-[#0066CC]"
          />
          {bodyOptions.length > 1 && (
            <select
              aria-label="Kiểu dáng"
              value={bodyStyle}
              onChange={(event) => setBodyStyle(event.target.value)}
              className="rounded-full border border-slate-300 bg-white px-4 py-2 text-sm"
            >
              <option value="">Mọi kiểu dáng</option>
              {bodyOptions.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          )}
          {seatOptions.length > 1 && (
            <select
              aria-label="Số chỗ"
              value={seats ?? ""}
              onChange={(event) => setSeats(event.target.value ? Number(event.target.value) : null)}
              className="rounded-full border border-slate-300 bg-white px-4 py-2 text-sm"
            >
              <option value="">Mọi số chỗ</option>
              {seatOptions.map((item) => (
                <option key={item} value={item}>
                  {item} chỗ
                </option>
              ))}
            </select>
          )}
          {priceMax > priceMin && (
            <label className="flex items-center gap-3 rounded-full border border-slate-300 bg-white px-4 py-2 text-xs text-slate-600">
              <span className="shrink-0">Giá tối đa</span>
              <input
                type="range"
                min={priceMin}
                max={priceMax}
                step={1}
                value={cap}
                aria-label="Giá tối đa"
                onChange={(event) => setPriceCap(Number(event.target.value))}
                className="min-w-0 flex-1"
              />
              <span className="shrink-0 tabular-nums">{cap.toLocaleString("vi-VN")} triệu</span>
            </label>
          )}
        </div>

        {vehiclesStatus === "loading" ? (
          <div className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-label="Đang tải danh sách xe">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="rounded-3xl border border-slate-200 bg-white p-4">
                <div className="aspect-[16/9] w-full animate-pulse rounded-2xl bg-slate-100" />
                <div className="mt-3 h-3 w-20 animate-pulse rounded bg-slate-100" />
                <div className="mt-2 h-7 w-40 animate-pulse rounded bg-slate-100" />
                <div className="mt-2 h-4 w-28 animate-pulse rounded bg-slate-100" />
              </div>
            ))}
          </div>
        ) : vehiclesStatus === "error" ? (
          <div role="alert" className="mt-8 rounded-3xl border border-red-200 bg-white px-6 py-10 text-center">
            <p className="font-semibold text-slate-950">Không tải được danh sách xe, vui lòng thử lại.</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 inline-flex min-h-11 items-center rounded-full bg-slate-950 px-5 text-xs font-semibold text-white hover:bg-[#0066CC]"
            >
              Tải lại
            </button>
          </div>
        ) : catalog.length > 0 && cards.length === 0 ? (
          <div className="mt-8 rounded-3xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
            <p className="font-semibold text-slate-950">Không có xe khớp</p>
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setBodyStyle("");
                setSeats(null);
                setPriceCap(null);
                setSegment(null);
                setTab("all");
              }}
              className="mt-4 rounded-full bg-slate-950 px-4 py-2 text-xs font-semibold text-white"
            >
              Xóa bộ lọc
            </button>
          </div>
        ) : null}

        <div className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {cards.map((card) => {
            const defaultColorName =
              card.colors.find((color) => color.imageUrl && color.imageUrl === card.image)?.name ?? null;
            const selectedColorName = selectedColors[card.slug] ?? defaultColorName;
            const selectedColor = selectedColorName
              ? card.colors.find((color) => color.name === selectedColorName && color.imageUrl)
              : undefined;
            const displayImage = selectedColor?.imageUrl || card.image;
            const displayColorName = selectedColor?.name ?? null;
            return (
              <article key={card.slug} className="flex flex-col rounded-3xl border border-slate-200 bg-white p-4">
                <Link href={`/vehicles/${card.slug}`} className="block">
                  {displayImage ? (
                    <img
                      src={displayImage}
                      srcSet={getResponsiveImageSrcSet(displayImage)}
                      sizes="(max-width: 640px) 90vw, (max-width: 1280px) 45vw, 30vw"
                      alt={displayColorName ? `${card.name} - ${getDisplayColorName(displayColorName)}` : card.name}
                      width={960}
                      height={535}
                      loading="lazy"
                      decoding="async"
                      className="aspect-[16/9] w-full object-contain transition-opacity duration-200"
                    />
                  ) : (
                    <div className="aspect-[16/9] w-full rounded-2xl bg-slate-100" />
                  )}
                  <p className="mt-3 text-[11px] font-semibold uppercase tracking-wide text-[#0066CC]">{card.bodyStyle}</p>
                  <h3 className="font-display text-2xl text-slate-950">{card.name}</h3>
                  <p className="mt-1 text-sm font-semibold">{card.priceLabel}</p>
                </Link>
                {card.colors.length > 0 && (
                  <div className="-ml-1 mt-2 flex flex-wrap items-center gap-0.5" aria-label={`Màu ${card.name}`}>
                    {card.colors.map((color) => {
                      const colorName = getDisplayColorName(color.name);
                      const isActive = displayColorName === color.name;
                      if (color.imageUrl) {
                        return (
                          <button
                            key={color.hex}
                            type="button"
                            aria-label={`Chọn màu ${colorName}`}
                            aria-pressed={isActive}
                            title={colorName}
                            onClick={() =>
                              setSelectedColors((current) => ({ ...current, [card.slug]: color.name }))
                            }
                            className={`flex min-h-11 min-w-11 cursor-pointer items-center justify-center p-3 rounded-full transition-transform hover:scale-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1 ${
                              isActive ? "ring-2 ring-[#0066CC] ring-offset-2 ring-offset-white" : ""
                            }`}
                          >
                            <span
                              aria-hidden="true"
                              className="h-5 w-5 rounded-full ring-1 ring-black/15"
                              style={{ backgroundColor: color.hex }}
                            />
                          </button>
                        );
                      }
                      return (
                        <span
                          key={color.hex}
                          title={colorName}
                          aria-label={colorName}
                          role="img"
                          className="h-5 w-5 rounded-full ring-1 ring-black/15"
                          style={{ backgroundColor: color.hex }}
                        />
                      );
                    })}
                  </div>
                )}
                <p className="mt-1 text-xs text-slate-500">
                  {card.rangeKm} km · {card.seats} chỗ
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <button type="button" onClick={() => openTool("product-detail", { modelSlug: card.slug })} className="rounded-full bg-slate-950 px-3 py-1.5 text-xs font-semibold text-white">
                    Chi tiết
                  </button>
                  <button
                    type="button"
                    aria-pressed={picked.includes(card.slug)}
                    onClick={() => togglePick(card.slug)}
                    className={picked.includes(card.slug) ? "rounded-full bg-[#0066CC] px-3 py-1.5 text-xs font-semibold text-white" : "rounded-full border border-slate-200 px-3 py-1.5 text-xs"}
                  >
                    {picked.includes(card.slug) ? "Đang so sánh" : "So sánh"}
                  </button>
                  <button type="button" onClick={() => openTool("test-drive", { modelSlug: card.slug })} className="rounded-full border border-slate-200 px-3 py-1.5 text-xs">
                    Lái thử
                  </button>
                  <button type="button" onClick={() => openTool("cost-estimator", { modelSlug: card.slug, costTab: "finance" })} className="rounded-full border border-slate-200 px-3 py-1.5 text-xs">
                    Trả góp
                  </button>
                </div>
              </article>
            );
          })}
        </div>

        {pickedCards.length > 0 && (
          <div className="sticky bottom-4 z-20 mt-6 flex flex-wrap items-center gap-2 rounded-3xl border border-slate-200 bg-white p-3 shadow-xl">
            <p className="px-1 text-xs font-semibold text-slate-500">
              {pickedCards.length}/{COMPARE_LIMIT}
            </p>
            {pickedCards.map((card) => (
              <span key={card.slug} className="inline-flex items-center gap-2 rounded-full border border-slate-200 px-3 py-1 text-xs">
                <span className="font-semibold">{card.name}</span>
                <span className="text-slate-500">{card.priceLabel}</span>
                <button
                  type="button"
                  aria-label={`Bỏ ${card.name} khỏi so sánh`}
                  onClick={() => togglePick(card.slug)}
                  className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full font-bold text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                >
                  ×
                </button>
              </span>
            ))}
            <button
              type="button"
              disabled={pickedCards.length < 2}
              onClick={() => openTool("compare", { compareSlugs: pickedCards.map((card) => card.slug) })}
              className="rounded-full bg-[#0066CC] px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              {pickedCards.length < 2 ? "Chọn thêm một xe" : "Xem bảng so sánh"}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

function priceMillions(priceVnd: string): number {
  if (!/^\d+$/.test(priceVnd)) return 0;
  return Number((BigInt(priceVnd) + 999_999n) / 1_000_000n);
}

function chip(active: boolean) {
  return active
    ? "rounded-full bg-slate-950 px-3 py-1.5 text-xs font-semibold text-white"
    : "rounded-full border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-700";
}
