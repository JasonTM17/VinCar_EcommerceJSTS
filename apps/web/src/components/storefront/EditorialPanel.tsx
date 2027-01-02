"use client";

import { useState } from "react";
import Link from "next/link";
import { formatVND } from "@/lib/formatters";
import { getDisplayColorName, getResponsiveImageSrcSet } from "@/lib/car-assets";
import { detailTurntableImage, type CatalogVehicle } from "@/lib/storefront-ui";
import { ColorStage } from "@/components/vehicles/ColorStage";

export function EditorialPanel({ vehicle }: { vehicle: CatalogVehicle }) {
  const [trimIndex, setTrimIndex] = useState(0);
  const [colorIndex, setColorIndex] = useState(0);
  const trim = vehicle.trims[trimIndex] ?? vehicle.trims[0];
  const color = trim?.colors[colorIndex] ?? trim?.colors[0];
  const price = trim ? BigInt(trim.basePriceVnd) + BigInt(color?.surchargeVnd && /^\d+$/.test(color.surchargeVnd) ? color.surchargeVnd : "0") : 0n;
  const gallery = vehicle.gallery ?? [];
  const activeImage = color
    ? detailTurntableImage(vehicle, color)
    : gallery[0]?.src || vehicle.cardImage || vehicle.heroImage || "";

  return (
    <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
      <div className="min-w-0">
        <div className="overflow-hidden rounded-2xl bg-[#F4F1EA]">
          {activeImage ? (
            <ColorStage
              src={activeImage}
              alt={color ? `${vehicle.name} — ${getDisplayColorName(color.name)}` : vehicle.name}
              hex={color?.hex ?? null}
              sizes="(max-width: 1024px) 100vw, 55vw"
              className="aspect-[16/10] w-full"
              imageClassName="h-full w-full object-contain"
            />
          ) : (
            <div className="aspect-[16/10] w-full" />
          )}
        </div>
        {gallery.length > 0 && (
          <div className="custom-scrollbar mt-3 flex min-w-0 max-w-full gap-2 overflow-x-auto overscroll-x-contain pb-1">
            {gallery.map((image) => (
              <img
                key={image.src}
                src={image.src}
                srcSet={getResponsiveImageSrcSet(image.src)}
                sizes="96px"
                alt={image.label}
                width={96}
                height={64}
                loading="lazy"
                decoding="async"
                className="h-16 w-24 shrink-0 rounded-lg object-cover"
              />
            ))}
          </div>
        )}
      </div>
      <div className="min-w-0 space-y-4 text-slate-900">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#0066CC]">{vehicle.bodyStyle}</p>
          <h3 className="font-display text-2xl text-slate-950">{vehicle.name}</h3>
          <p className="mt-1 text-lg font-semibold">{formatVND(price.toString())}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {vehicle.trims.map((item, index) => (
            <button
              key={item.name}
              type="button"
              onClick={() => {
                setTrimIndex(index);
                setColorIndex(0);
              }}
              className={`rounded-full border px-3 py-1.5 text-xs ${index === trimIndex ? "border-[#0066CC] bg-[#0066CC] text-white" : "border-slate-200"}`}
            >
              {item.name}
            </button>
          ))}
        </div>
        {trim && trim.colors.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {trim.colors.map((item, index) => (
              <button
                key={item.name}
                type="button"
                onClick={() => setColorIndex(index)}
                className={`inline-flex max-w-full items-center gap-2 rounded-full border px-3 py-1.5 text-xs ${index === colorIndex ? "border-slate-950" : "border-slate-200"}`}
              >
                <span className="h-3 w-3 shrink-0 rounded-full border border-black/10" style={{ backgroundColor: item.hex }} />
                <span className="min-w-0 break-words">{getDisplayColorName(item.name)}</span>
              </button>
            ))}
          </div>
        )}
        <div className="min-w-0 space-y-3">
          {(vehicle.specGroups ?? []).map((group) => (
            <div key={group.title} className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{group.title}</p>
              <dl className="mt-1 divide-y divide-slate-100 text-sm">
                {group.rows.map((row) => (
                  <div
                    key={`${group.title}-${row.label}`}
                    className="flex min-w-0 flex-col gap-1 py-2 min-[420px]:flex-row min-[420px]:items-start min-[420px]:justify-between min-[420px]:gap-4 min-[420px]:py-1.5"
                  >
                    <dt className="min-w-0 break-words text-slate-500">{row.label}</dt>
                    <dd className="min-w-0 break-words text-left text-slate-900 [overflow-wrap:anywhere] min-[420px]:text-right">{row.value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>
        <Link href={`/vehicles/${vehicle.slug}`} className="inline-flex text-sm font-semibold text-[#0066CC]">
          Mở trang xe
        </Link>
      </div>
    </div>
  );
}
