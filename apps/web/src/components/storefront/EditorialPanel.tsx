"use client";

import { useState } from "react";
import Link from "next/link";
import { formatVND } from "@/lib/formatters";
import type { CatalogVehicle } from "@/lib/storefront-ui";

export function EditorialPanel({ vehicle }: { vehicle: CatalogVehicle }) {
  const [trimIndex, setTrimIndex] = useState(0);
  const [colorIndex, setColorIndex] = useState(0);
  const trim = vehicle.trims[trimIndex] ?? vehicle.trims[0];
  const color = trim?.colors[colorIndex] ?? trim?.colors[0];
  const price = trim ? BigInt(trim.basePriceVnd) + BigInt(color?.surchargeVnd && /^\d+$/.test(color.surchargeVnd) ? color.surchargeVnd : "0") : 0n;
  const gallery = vehicle.gallery ?? [];
  const activeImage = color?.imageUrl || gallery[0]?.src || vehicle.cardImage || vehicle.heroImage || "";

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
      <div>
        <div className="overflow-hidden rounded-2xl bg-[#F4F1EA]">
          {activeImage ? (
            <img src={activeImage} alt={vehicle.name} className="aspect-[16/10] w-full object-contain" />
          ) : (
            <div className="aspect-[16/10] w-full" />
          )}
        </div>
        {gallery.length > 0 && (
          <div className="mt-3 flex gap-2 overflow-x-auto">
            {gallery.map((image) => (
              <img key={image.src} src={image.src} alt={image.label} className="h-16 w-24 shrink-0 rounded-lg object-cover" />
            ))}
          </div>
        )}
      </div>
      <div className="space-y-4 text-slate-900">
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
                className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs ${index === colorIndex ? "border-slate-950" : "border-slate-200"}`}
              >
                <span className="h-3 w-3 rounded-full border border-black/10" style={{ backgroundColor: item.hex }} />
                {item.name}
              </button>
            ))}
          </div>
        )}
        <div className="space-y-3">
          {(vehicle.specGroups ?? []).map((group) => (
            <div key={group.title}>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{group.title}</p>
              <dl className="mt-1 divide-y divide-slate-100 text-sm">
                {group.rows.map((row) => (
                  <div key={`${group.title}-${row.label}`} className="flex justify-between gap-4 py-1.5">
                    <dt className="text-slate-500">{row.label}</dt>
                    <dd className="text-right text-slate-900">{row.value}</dd>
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
