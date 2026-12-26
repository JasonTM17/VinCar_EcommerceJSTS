"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { campaignCodeFromUrl, storeCampaignCode } from "@/lib/campaign-attribution";

type Banner = {
  id: string;
  title: string;
  subtitle?: string | null;
  imageUrl?: string | null;
  linkUrl?: string | null;
};

export type MarketingBannerStripProps = {
  placement?: "HOME_HERO" | "HOME_STRIP" | "VEHICLE_DETAIL" | "CHECKOUT";
  heading?: string;
  /** "inline" drops the full-width outer chrome for embedding inside an existing page section. */
  variant?: "section" | "inline";
  /** False keeps inline placements invisible until banners actually exist (no skeleton flash). */
  showSkeleton?: boolean;
};

/** Fire-and-forget CLICKED funnel event; a 400 for a non-running campaign is ignored. */
function trackBannerClick(campaignCode: string) {
  storeCampaignCode(campaignCode);
  apiFetch<unknown>("/marketing/track", {
    method: "POST",
    body: JSON.stringify({ campaignCode, type: "CLICKED" }),
    // keepalive lets the request finish while the browser navigates away.
    keepalive: true,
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

function isExternalUrl(linkUrl: string): boolean {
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
        <h2 className="font-display text-xl font-medium text-slate-950">{banner.title}</h2>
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

export function MarketingBannerStrip({
  placement = "HOME_STRIP",
  heading = "Ưu đãi & Chiến dịch nổi bật",
  variant = "section",
  showSkeleton = true,
}: MarketingBannerStripProps) {
  const [banners, setBanners] = useState<Banner[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    apiFetch<Banner[]>(`/marketing/banners?placement=${encodeURIComponent(placement)}`)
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
  }, [placement]);

  if (loading && !showSkeleton) return null;
  if (!loading && banners.length === 0) return null;

  const wrapperClass =
    variant === "inline"
      ? "mb-8"
      : "max-w-[1440px] mx-auto px-6 lg:px-16 py-10 lg:py-12 border-b border-slate-100 bg-white";

  return (
    <section className={wrapperClass}>
      <div className="flex items-center gap-2 mb-6">
        <span className="w-2 h-2 rounded-full bg-[#0066CC]" />
        <span className="text-xs font-semibold uppercase tracking-[0.2em] text-[#0066CC]">
          {heading}
        </span>
      </div>
      {loading ? (
        <BannerStripSkeleton />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {banners.map((banner) => {
            const linkUrl = banner.linkUrl && isSafeLinkUrl(banner.linkUrl) ? banner.linkUrl : null;
            const campaignCode = linkUrl ? campaignCodeFromUrl(linkUrl) : null;
            const handleClick = campaignCode ? () => trackBannerClick(campaignCode) : undefined;
            if (!linkUrl) return <BannerCard key={banner.id} banner={banner} linkUrl={null} />;
            return isExternalUrl(linkUrl) ? (
              <a key={banner.id} href={linkUrl} rel="noopener noreferrer" className="block h-full" onClick={handleClick}>
                <BannerCard banner={banner} linkUrl={linkUrl} />
              </a>
            ) : (
              <Link key={banner.id} href={linkUrl} className="block h-full" onClick={handleClick}>
                <BannerCard banner={banner} linkUrl={linkUrl} />
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
}
