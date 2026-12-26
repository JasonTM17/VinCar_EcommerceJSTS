"use client";

import { useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import Link from "next/link";
import { HERO_CAMPAIGNS, heroPriceLabel } from "@/lib/storefront-ui";
import { useStorefront } from "@/components/storefront/storefront-context";

export function CampaignHero() {
  const { vehicles, openTool } = useStorefront();
  const [active, setActive] = useState(0);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const current = HERO_CAMPAIGNS[active] ?? HERO_CAMPAIGNS[0];

  function onTabKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>, index: number) {
    const total = HERO_CAMPAIGNS.length;
    let next = index;
    if (event.key === "ArrowRight") next = (index + 1) % total;
    else if (event.key === "ArrowLeft") next = (index - 1 + total) % total;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = total - 1;
    else return;
    event.preventDefault();
    setActive(next);
    tabRefs.current[next]?.focus();
  }

  return (
    <section className="relative min-h-[72vh] w-full overflow-hidden bg-[#0B0B0C]" data-hero="campaigns">
      {HERO_CAMPAIGNS.map((campaign, index) => {
        const visible = index === active;
        const price = heroPriceLabel(vehicles, campaign.vehicleSlug);
        return (
          <article
            key={campaign.id}
            id={`hero-${campaign.id}`}
            data-campaign={campaign.id}
            role="tabpanel"
            aria-hidden={!visible}
            hidden={!visible}
            className={visible ? "absolute inset-0 min-h-[72vh]" : "absolute inset-0 hidden"}
          >
            <img
              src={campaign.image}
              srcSet={campaign.srcSet}
              sizes="100vw"
              alt={campaign.alt}
              width={1920}
              height={1072}
              loading={visible ? "eager" : "lazy"}
              fetchPriority={visible ? "high" : "auto"}
              decoding="async"
              className="absolute inset-0 h-full w-full object-cover"
            />
            <div className={campaign.tone === "light" ? "absolute inset-0 bg-gradient-to-r from-white/80 via-white/35 to-transparent" : "absolute inset-0 bg-gradient-to-r from-black/70 via-black/25 to-transparent"} />
            <div className={`relative z-10 flex min-h-[72vh] max-w-3xl flex-col justify-end px-6 pb-28 pt-16 lg:px-16 ${campaign.tone === "light" ? "text-slate-950" : "text-white"}`}>
              <p className="text-[11px] font-semibold uppercase tracking-[0.22em]">{campaign.eyebrow}</p>
              {visible ? (
                <h1 className="font-display mt-3 text-4xl font-medium leading-tight sm:text-6xl">{campaign.headline}</h1>
              ) : (
                <h2 className="font-display mt-3 text-4xl font-medium leading-tight sm:text-6xl">{campaign.headline}</h2>
              )}
              <p className="mt-4 max-w-xl text-sm leading-7 sm:text-base">{campaign.subtitle}</p>
              {price && <p className="mt-4 text-lg font-semibold">{price}</p>}
              <div className="mt-6 flex flex-wrap gap-3">
                {"primaryHref" in campaign && typeof campaign.primaryHref === "string" ? (
                  <Link
                    href={campaign.primaryHref}
                    className="rounded-full bg-[#0066CC] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#3385D6] transition-colors"
                  >
                    {campaign.primaryLabel}
                  </Link>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      if ("primaryTool" in campaign) openTool(campaign.primaryTool, { modelSlug: campaign.vehicleSlug });
                    }}
                    className="rounded-full bg-[#0066CC] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#3385D6] transition-colors cursor-pointer"
                  >
                    {campaign.primaryLabel}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => openTool("test-drive", { modelSlug: campaign.vehicleSlug })}
                  className="rounded-full border border-current px-5 py-2.5 text-sm font-semibold"
                >
                  Đăng ký lái thử
                </button>
              </div>
            </div>
          </article>
        );
      })}
      <div role="tablist" aria-label="Chiến dịch nổi bật" className="absolute inset-x-0 bottom-0 z-20 flex gap-2 overflow-x-auto px-6 py-4 lg:px-16">
        {HERO_CAMPAIGNS.map((campaign, index) => (
          <button
            key={campaign.id}
            ref={(node) => {
              tabRefs.current[index] = node;
            }}
            type="button"
            role="tab"
            aria-selected={index === active}
            aria-controls={`hero-${campaign.id}`}
            tabIndex={index === active ? 0 : -1}
            onClick={() => setActive(index)}
            onKeyDown={(event) => onTabKeyDown(event, index)}
            aria-current={index === active ? "true" : undefined}
            className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold ${index === active ? "bg-white text-slate-950" : "bg-black/40 text-white"}`}
          >
            {campaign.tabLabel}
          </button>
        ))}
      </div>
      <p className="sr-only">{current.headline}</p>
    </section>
  );
}
