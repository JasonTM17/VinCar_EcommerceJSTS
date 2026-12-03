"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useStorefront } from "@/components/storefront/storefront-context";
import {
  SHOWCASE_SEGMENTS,
  countUpValue,
  filterShowcase,
  showcaseCards,
  sortShowcase,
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
  const { vehicles, openTool } = useStorefront();
  const [segment, setSegment] = useState<string | null>(null);
  const [tab, setTab] = useState<ShowcaseTab>("all");
  const [sort, setSort] = useState<ShowcaseSort>("featured");
  const [picked, setPicked] = useState<string[]>([]);
  const [reduced, setReduced] = useState(false);
  const [counted, setCounted] = useState(0);

  const cards = useMemo(
    () => sortShowcase(filterShowcase(showcaseCards(vehicles), { segment, tab }), sort),
    [vehicles, segment, tab, sort],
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
    setPicked((current) => {
      if (current.includes(slug)) return current.filter((item) => item !== slug);
      if (current.length >= 3) return current;
      return [...current, slug];
    });
  }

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
          <button type="button" onClick={() => setSegment(null)} className={chip(segment === null)}>
            Mọi phân khúc
          </button>
          {SHOWCASE_SEGMENTS.map((item) => (
            <button key={item.id} type="button" onClick={() => setSegment(item.id)} className={chip(segment === item.id)}>
              {item.label}
            </button>
          ))}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {TABS.map((item) => (
              <button key={item.id} type="button" onClick={() => setTab(item.id)} className={chip(tab === item.id)}>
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

        <div className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {cards.map((card) => (
            <article key={card.slug} className="flex flex-col rounded-3xl border border-slate-200 bg-white p-4">
              <Link href={`/vehicles/${card.slug}`} className="block">
                {card.image ? (
                  <img src={card.image} alt={card.name} className="aspect-[16/9] w-full object-contain" />
                ) : (
                  <div className="aspect-[16/9] w-full rounded-2xl bg-slate-100" />
                )}
                <p className="mt-3 text-[11px] font-semibold uppercase tracking-wide text-[#0066CC]">{card.bodyStyle}</p>
                <h3 className="font-display text-2xl text-slate-950">{card.name}</h3>
                <p className="mt-1 text-sm font-semibold">{card.priceLabel}</p>
              </Link>
              <p className="mt-1 text-xs text-slate-500">
                {card.rangeKm} km · {card.seats} chỗ
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <button type="button" onClick={() => openTool("product-detail", { modelSlug: card.slug })} className="rounded-full bg-slate-950 px-3 py-1.5 text-xs font-semibold text-white">
                  Chi tiết
                </button>
                <button type="button" onClick={() => togglePick(card.slug)} className="rounded-full border border-slate-200 px-3 py-1.5 text-xs">
                  {picked.includes(card.slug) ? "Bỏ so sánh" : "So sánh"}
                </button>
                <button type="button" onClick={() => openTool("test-drive", { modelSlug: card.slug })} className="rounded-full border border-slate-200 px-3 py-1.5 text-xs">
                  Lái thử
                </button>
                <button type="button" onClick={() => openTool("cost-estimator", { modelSlug: card.slug, costTab: "finance" })} className="rounded-full border border-slate-200 px-3 py-1.5 text-xs">
                  Trả góp
                </button>
              </div>
            </article>
          ))}
        </div>

        {picked.length > 0 && (
          <div className="mt-6">
            <button
              type="button"
              onClick={() => openTool("compare", { compareSlugs: picked })}
              className="rounded-full bg-[#0066CC] px-5 py-2.5 text-sm font-semibold text-white"
            >
              So sánh {picked.length} xe
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

function chip(active: boolean) {
  return active
    ? "rounded-full bg-slate-950 px-3 py-1.5 text-xs font-semibold text-white"
    : "rounded-full border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-700";
}
