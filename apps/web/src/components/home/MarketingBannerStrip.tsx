"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/api";

type Banner = {
  id: string;
  title: string;
  subtitle?: string | null;
  imageUrl?: string | null;
  linkUrl?: string | null;
};

function BannerCard({ banner }: { banner: Banner }) {
  return (
    <article className="group h-full rounded-3xl border border-slate-200 bg-white shadow-sm overflow-hidden transition-shadow duration-300 hover:shadow-lg">
      {banner.imageUrl && (
        <div className="relative overflow-hidden">
          <img
            src={banner.imageUrl}
            alt={banner.title}
            loading="lazy"
            className="w-full h-40 object-cover transition-transform duration-300 group-hover:scale-105"
          />
          {/* Subtle gradient for readability over busy images */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-t from-slate-950/40 via-slate-950/10 to-transparent"
          />
        </div>
      )}
      <div className="p-5 sm:p-6">
        <h3 className="text-lg font-extrabold text-slate-900">{banner.title}</h3>
        {banner.subtitle && (
          <p className="mt-1.5 text-sm leading-relaxed text-slate-500">{banner.subtitle}</p>
        )}
        {banner.linkUrl && (
          <span className="mt-4 inline-flex items-center gap-1 text-xs font-bold text-[#003F87] group-hover:underline">
            <span>Xem chi tiết</span>
            <span className="material-symbols-outlined text-sm">arrow_forward</span>
          </span>
        )}
      </div>
    </article>
  );
}

/** Shimmer placeholder with the same card/grid shape as the loaded strip. */
function BannerStripSkeleton() {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5" aria-hidden="true">
      {Array.from({ length: 3 }, (_, index) => (
        <div
          key={index}
          className="rounded-3xl border border-slate-200 bg-white shadow-sm overflow-hidden"
        >
          <div className="h-40 w-full animate-pulse bg-slate-200" />
          <div className="space-y-2.5 p-5 sm:p-6">
            <div className="h-5 w-2/3 animate-pulse rounded bg-slate-200" />
            <div className="h-3 w-full animate-pulse rounded bg-slate-200" />
            <div className="h-3 w-1/2 animate-pulse rounded bg-slate-200" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function MarketingBannerStrip() {
  const [banners, setBanners] = useState<Banner[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    apiFetch<Banner[]>("/marketing/banners?placement=HOME_STRIP")
      .then((list) => {
        if (!cancelled && Array.isArray(list)) setBanners(list);
      })
      .catch(() => {
        /* marketing banners are non-critical: render nothing on failure */
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Empty or failed fetch: render nothing (same as before).
  if (!loading && banners.length === 0) return null;

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-12">
      <div className="flex items-center gap-2 mb-6">
        <span className="w-2 h-2 rounded-full bg-[#00B4D8]" />
        <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
          Ưu đãi nổi bật
        </span>
      </div>
      {loading ? (
        <BannerStripSkeleton />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {banners.map((banner) =>
            banner.linkUrl ? (
              <Link key={banner.id} href={banner.linkUrl} className="block h-full">
                <BannerCard banner={banner} />
              </Link>
            ) : (
              <BannerCard key={banner.id} banner={banner} />
            )
          )}
        </div>
      )}
    </section>
  );
}
