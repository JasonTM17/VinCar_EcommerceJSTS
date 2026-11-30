import Image from "next/image";
import Link from "next/link";
import type { CmsBlock, CmsCtaLink } from "@/lib/cms";
import type { Vehicle } from "@/lib/api";
import { getCarImage } from "@/lib/car-assets";

function CmsLink({ cta, primary = false }: { cta: CmsCtaLink; primary?: boolean }) {
  const className = primary
    ? "inline-flex min-h-11 items-center rounded-lg bg-[#003F87] px-6 text-sm font-bold text-white hover:bg-[#002D62]"
    : "inline-flex min-h-11 items-center rounded-lg border border-slate-300 px-6 text-sm font-bold text-[#003F87] hover:border-[#003F87]";
  if (cta.href.startsWith("/")) return <Link href={cta.href} className={className}>{cta.label}</Link>;
  return <a href={cta.href} className={className} rel="noopener noreferrer">{cta.label}</a>;
}

function CmsImage({ src, alt, className }: { src: string; alt: string; className: string }) {
  if (src.startsWith("/")) {
    return <Image src={src} alt={alt} width={1280} height={720} className={className} />;
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt} className={className} loading="lazy" />;
}

function HeroBlock({ block }: { block: Extract<CmsBlock, { type: "hero" }> }) {
  return (
    <section className="overflow-hidden bg-[#071326] text-white">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-16 sm:px-6 lg:grid-cols-2 lg:items-center lg:px-8">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-[#00B4D8]">{block.eyebrow}</p>
          <h1 className="mt-3 text-4xl font-extrabold tracking-tight sm:text-5xl">{block.title}</h1>
          <p className="mt-3 text-xl font-semibold text-[#00B4D8]">{block.subtitle}</p>
          <p className="mt-4 max-w-xl text-sm leading-relaxed text-slate-300 sm:text-base">{block.description}</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <CmsLink cta={block.primaryCta} primary />
            {block.secondaryCta && <CmsLink cta={block.secondaryCta} />}
          </div>
        </div>
        <CmsImage src={block.image} alt={block.title} className="w-full rounded-2xl object-contain shadow-2xl" />
      </div>
    </section>
  );
}

function VehicleGridBlock({ block, vehiclesBySlug }: { block: Extract<CmsBlock, { type: "vehicle-grid" }>; vehiclesBySlug: Map<string, Vehicle> }) {
  return (
    <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
      {block.heading && <h2 className="text-3xl font-extrabold text-slate-900">{block.heading}</h2>}
      {block.subheading && <p className="mt-2 max-w-2xl text-sm text-slate-500">{block.subheading}</p>}
      <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {block.vehicles.map((item) => {
          const vehicle = vehiclesBySlug.get(item.slug);
          const title = item.label || vehicle?.name || item.slug;
          const price = vehicle?.trims[0]?.basePriceVnd;
          return (
            <Link key={`${item.slug}-${title}`} href={`/vehicles/${item.slug}`} className="group overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition hover:border-[#003F87] hover:shadow-lg">
              <div className="flex h-44 items-center justify-center bg-slate-100 p-6">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={getCarImage(item.slug)} alt={title} className="max-h-full object-contain transition-transform group-hover:scale-105" />
              </div>
              <div className="p-5">
                <h3 className="text-lg font-extrabold text-slate-900">{title}</h3>
                {vehicle && <p className="mt-1 text-xs font-semibold text-slate-500">{vehicle.category} • {vehicle.seats} chỗ</p>}
                {price && <p className="mt-3 text-sm font-extrabold text-[#003F87]">Từ {Number(price).toLocaleString("vi-VN")} ₫</p>}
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
  return (
    <>
      {blocks.map((block, index) => {
        switch (block.type) {
          case "hero":
            return <HeroBlock key={index} block={block} />;
          case "rich-text":
            return (
              <section key={index} className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8">
                {block.heading && <h2 className="text-3xl font-extrabold text-slate-900">{block.heading}</h2>}
                <p className="mt-4 whitespace-pre-line text-base leading-8 text-slate-600">{block.text}</p>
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
                <div className="rounded-3xl bg-[#003F87] px-6 py-12 text-center text-white sm:px-10">
                  <h2 className="text-3xl font-extrabold">{block.title}</h2>
                  <p className="mx-auto mt-3 max-w-2xl text-sm leading-relaxed text-blue-100">{block.text}</p>
                  <div className="mt-7 flex justify-center"><CmsLink cta={block.cta} /></div>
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
