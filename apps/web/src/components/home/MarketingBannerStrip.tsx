"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { apiFetch } from "@/lib/api";

type Banner = {
  id: string;
  title: string;
  subtitle?: string | null;
  imageUrl?: string | null;
  linkUrl?: string | null;
};

/** Extracts the campaign code a banner link carries (utm_campaign/campaign). */
function campaignCodeFromUrl(linkUrl: string): string | null {
  try {
    const params = new URL(linkUrl, window.location.origin).searchParams;
    return params.get("utm_campaign") || params.get("campaign");
  } catch {
    return null;
  }
}

/** Fire-and-forget CLICKED funnel event; a 400 for a non-running campaign is ignored. */
function trackBannerClick(linkUrl: string) {
  const campaignCode = campaignCodeFromUrl(linkUrl)?.trim();
  if (!campaignCode) return;
  apiFetch<unknown>("/marketing/track", {
    method: "POST",
    body: JSON.stringify({ campaignCode, type: "CLICKED" }),
  }).catch(() => {});
}

/**
 * Defense-in-depth mirror of the API-side scheme allowlist: only a relative path
 * ("/..." but never "//...") or an absolute http(s):// URL may become a link;
 * anything else (javascript:, data:, protocol-relative, …) renders as plain content.
 */
function isSafeLinkUrl(linkUrl: string): boolean {
  if (linkUrl.startsWith("//")) return false;
  if (linkUrl.startsWith("/")) return true;
  const lower = linkUrl.toLowerCase();
  return lower.startsWith("http://") || lower.startsWith("https://");
}

function BannerCard({ banner, linkUrl }: { banner: Banner; linkUrl: string | null }) {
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
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-t from-slate-950/40 via-slate-950/10 to-transparent"
          />
        </div>
      )}
      <div className="p-5 sm:p-6">
        <h3 className="font-display text-xl font-medium text-slate-950">{banner.title}</h3>
        {banner.subtitle && (
          <p className="mt-1.5 text-xs sm:text-sm leading-relaxed text-slate-600">{banner.subtitle}</p>
        )}
        {linkUrl && (
          <span className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-[#0066CC] group-hover:underline">
            <span>Xem chi tiết</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </span>
        )}
      </div>
    </article>
  );
}

function BannerStripSkeleton() {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5" aria-hidden="true">
      {Array.from({ length: 3 }, (_, index) => (
        <div key={index} className="rounded-3xl border border-slate-200 bg-white shadow-sm overflow-hidden">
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
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!loading && banners.length === 0) return null;

  return (
    <section className="max-w-[1440px] mx-auto px-6 lg:px-16 py-10 lg:py-12 border-b border-slate-100 bg-white">
      <div className="flex items-center gap-2 mb-6">
        <span className="w-2 h-2 rounded-full bg-[#0066CC]" />
        <span className="text-xs font-semibold uppercase tracking-[0.2em] text-[#0066CC]">
          Ưu đãi &amp; Chiến dịch nổi bật
        </span>
      </div>
      {loading ? (
        <BannerStripSkeleton />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {banners.map((banner) => {
            const linkUrl = banner.linkUrl && isSafeLinkUrl(banner.linkUrl) ? banner.linkUrl : null;
            return linkUrl ? (
              <Link
                key={banner.id}
                href={linkUrl}
                className="block h-full"
                onClick={() => trackBannerClick(linkUrl)}
              >
                <BannerCard banner={banner} linkUrl={linkUrl} />
              </Link>
            ) : (
              <BannerCard key={banner.id} banner={banner} linkUrl={null} />
            );
          })}
        </div>
      )}
    </section>
  );
}
