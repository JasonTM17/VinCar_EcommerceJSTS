"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/api";
import { isShowroomVehicle } from "@/lib/car-assets";
import { formatWholeVnd } from "@/lib/commerce";

type RelatedItem = { slug: string; name: string; priceVnd: string };

export function RelatedVehicles({ slug }: { slug: string }) {
  const [items, setItems] = useState<RelatedItem[]>([]);

  useEffect(() => {
    let cancelled = false;
    apiFetch<{ data: RelatedItem[] }>(`/vehicles/${slug}/related`)
      .then((response) => {
        if (!cancelled) setItems((response.data ?? []).filter((item) => isShowroomVehicle(item.slug)));
      })
      .catch(() => {
        if (!cancelled) setItems([]);
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  if (items.length === 0) return null;

  return (
    <section className="border-t border-black/[0.06] bg-white px-4 py-14 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-[1280px]">
        <h2 className="text-2xl font-extrabold uppercase tracking-[-0.02em] text-[#111111]">Xe tương tự</h2>
        <ul className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {items.map((item) => (
            <li key={item.slug} className="rounded-2xl border border-black/10 p-4">
              <p className="font-semibold text-[#111111]">{item.name}</p>
              <p className="mt-1 text-sm tabular-nums text-[#666666]">{formatWholeVnd(item.priceVnd)}</p>
              <Link href={`/vehicles/${item.slug}`} className="mt-1 inline-flex min-h-9 items-center py-1 text-xs font-bold uppercase tracking-[0.12em] text-[#D01828]">
                Xem xe
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
