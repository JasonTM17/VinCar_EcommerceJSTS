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
    <article className="group h-full rounded-3xl border border-slate-200 bg-white shadow-sm overflow-hidden transition-shadow hover:shadow-lg">
      {banner.imageUrl && (
        <div className="overflow-hidden">
          <img
            src={banner.imageUrl}
            alt={banner.title}
            className="w-full h-40 object-cover transition-transform duration-300 group-hover:scale-105"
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

export function MarketingBannerStrip() {
  const [banners, setBanners] = useState<Banner[]>([]);

  useEffect(() => {
    let cancelled = false;
    apiFetch<Banner[]>("/marketing/banners?placement=HOME_STRIP")
      .then((list) => {
        if (!cancelled && Array.isArray(list)) setBanners(list);
      })
      .catch(() => {
        /* marketing banners are non-critical: render nothing on failure */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (banners.length === 0) return null;

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-12">
      <div className="flex items-center gap-2 mb-6">
        <span className="w-2 h-2 rounded-full bg-[#00B4D8]" />
        <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
          Ưu đãi nổi bật
        </span>
      </div>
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
    </section>
  );
}
