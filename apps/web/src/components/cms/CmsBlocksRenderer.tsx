import Link from "next/link";
import type { CmsBlock, CmsCtaLink } from "@/lib/cms";
import type { Vehicle, VehicleTrim } from "@/lib/api";
import { getCarImage, getDisplayVehicleName } from "@/lib/car-assets";
import { formatVND, isSafeInternalPath } from "@/lib/formatters";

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

function CmsLink({ cta, primary = false }: { cta: CmsCtaLink; primary?: boolean }) {
  const className = primary
    ? "inline-flex min-h-11 items-center rounded-full bg-[#0066CC] px-6 text-xs font-semibold uppercase tracking-[0.14em] text-white hover:bg-[#0052A3] transition-colors"
    : "inline-flex min-h-11 items-center rounded-full border border-slate-300 bg-white px-6 text-xs font-semibold uppercase tracking-[0.14em] text-[#0B0B0C] hover:border-[#0066CC] hover:text-[#0066CC] transition-colors";
  // /recommend requires a document load so Permissions-Policy: microphone=(self) applies.
  const needsHardNav = cta.href === "/recommend" || cta.href.startsWith("/recommend?");
  if (isSafeInternalPath(cta.href) && !needsHardNav) {
    return <Link href={cta.href} className={className}>{cta.label}</Link>;
  }
  return <a href={cta.href} className={className} rel={isSafeInternalPath(cta.href) ? undefined : "noopener noreferrer"}>{cta.label}</a>;
}

function CmsImage({ src, alt, className, eager = false }: { src: string; alt: string; className: string; eager?: boolean }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt} className={className} loading={eager ? "eager" : "lazy"} decoding={eager ? "sync" : "async"} />;
}

function HeroBlock({ block, isPrimary = true }: { block: Extract<CmsBlock, { type: "hero" }>; isPrimary?: boolean }) {
  const Heading = isPrimary ? "h1" : "h2";
  return (
    <section className="overflow-hidden bg-gradient-to-br from-[#0B0B0C] via-[#111927] to-[#0B2A4A] text-[#F5F3EE]">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-16 sm:px-6 lg:grid-cols-2 lg:items-center lg:px-8">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-sky-300">{block.eyebrow}</p>
          <Heading className="font-display mt-3 text-4xl font-bold tracking-tight sm:text-5xl">{block.title}</Heading>
          <p className="mt-3 text-xl font-medium text-sky-300">{block.subtitle}</p>
          <p className="mt-4 max-w-xl text-sm leading-relaxed text-slate-300 sm:text-base">{block.description}</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <CmsLink cta={block.primaryCta} primary />
            {block.secondaryCta && <CmsLink cta={block.secondaryCta} />}
          </div>
        </div>
        <CmsImage src={block.image} alt={block.title} eager className="w-full max-h-[380px] rounded-2xl object-contain" />
      </div>
    </section>
  );
}

function VehicleGridBlock({ block, vehiclesBySlug }: { block: Extract<CmsBlock, { type: "vehicle-grid" }>; vehiclesBySlug: Map<string, Vehicle> }) {
  return (
    <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
      {block.heading && <h2 className="font-display text-3xl font-bold text-[#0B0B0C]">{block.heading}</h2>}
      {block.subheading && <p className="mt-2 max-w-2xl text-sm text-slate-500">{block.subheading}</p>}
      <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {block.vehicles.map((item) => {
          const vehicle = vehiclesBySlug.get(item.slug);
          const title = item.label || getDisplayVehicleName(item.slug, vehicle?.name ?? item.slug);
          const price = vehicle ? lowestTrimPriceVnd(vehicle.trims) : null;
          return (
            <Link key={`${item.slug}-${title}`} href={`/vehicles/${item.slug}`} className="group overflow-hidden rounded-3xl border border-black/10 bg-white shadow-sm transition hover:border-[#0066CC] hover:shadow-lg">
              <div className="flex h-44 items-center justify-center bg-white border-b border-black/5 p-6">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={getCarImage(item.slug)} alt={title} loading="lazy" decoding="async" className="max-h-full object-contain transition-transform group-hover:scale-105" />
              </div>
              <div className="p-5">
                <h3 className="font-display text-xl font-bold text-[#0B0B0C]">{title}</h3>
                {vehicle && <p className="mt-1 text-xs font-semibold text-slate-500">{vehicle.category} • {vehicle.seats} chỗ</p>}
                {vehicle && (
                  <p className="mt-3 text-sm font-extrabold text-[#0066CC] tabular-nums">
                    {price !== null ? `Từ ${formatVND(price)}` : "Liên hệ"}
                  </p>
                )}
              </div>
            </Link>
          );
        })}
      </div>
    </section>
  );
}

export function CmsBlocksRenderer({ blocks, vehicles = [] }: { blocks: CmsBlock[]; vehicles?: Vehicle[] }) {
  const vehiclesBySlug = new Map(vehicles.map((vehicle) => [vehicle.slug, vehicle]));
  const firstHeroIndex = blocks.findIndex((block) => block.type === "hero");
  return (
    <>
      {blocks.map((block, index) => {
        switch (block.type) {
          case "hero":
            return <HeroBlock key={index} block={block} isPrimary={index === firstHeroIndex} />;
          case "rich-text":
            return (
              <section key={index} className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8">
                {block.heading && <h2 className="font-display text-3xl font-bold text-[#0B0B0C]">{block.heading}</h2>}
                <p className="mt-4 whitespace-pre-line text-base leading-8 text-slate-600">{block.text}</p>
              </section>
            );
          case "faq":
            return (
              <section key={index} className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8">
                {block.heading && (
                  <h2 className="font-display text-3xl font-bold text-[#0B0B0C] mb-8">{block.heading}</h2>
                )}
                <div className="space-y-3">
                  {block.items.map((item, i) => (
                    <details
                      key={i}
                      className="group rounded-xl border border-slate-200 bg-white open:shadow-sm transition-shadow"
                    >
                      <summary className="flex cursor-pointer items-center justify-between gap-4 px-5 py-4 text-left text-sm font-semibold text-[#0B0B0C] list-none [&::-webkit-details-marker]:hidden">
                        <span>{item.question}</span>
                        <svg
                          className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-open:rotate-180"
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                          strokeWidth={2}
                        >
                          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                        </svg>
                      </summary>
                      <div className="border-t border-slate-100 px-5 py-4 text-sm leading-7 text-slate-600">
                        {item.answer}
                      </div>
                    </details>
                  ))}
                </div>
              </section>
            );
          case "image":
            return (
              <figure key={index} className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
                <CmsImage src={block.url} alt={block.alt} className="w-full rounded-2xl object-cover shadow-sm" />
                {block.caption && <figcaption className="mt-3 text-center text-sm text-slate-500">{block.caption}</figcaption>}
              </figure>
            );
          case "cta":
            return (
              <section key={index} className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
                <div className="rounded-3xl bg-[#0B0B0C] px-6 py-12 text-center text-[#F5F3EE] sm:px-10">
                  <h2 className="font-display text-3xl font-bold">{block.title}</h2>
                  <p className="mx-auto mt-3 max-w-2xl text-sm leading-relaxed text-slate-300">{block.text}</p>
                  <div className="mt-7 flex justify-center"><CmsLink cta={block.cta} primary /></div>
                </div>
              </section>
            );
          case "vehicle-grid":
            return <VehicleGridBlock key={index} block={block} vehiclesBySlug={vehiclesBySlug} />;
          default:
            return null;
        }
      })}
    </>
  );
}
