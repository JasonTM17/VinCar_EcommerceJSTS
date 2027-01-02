"use client";

import { notFound } from "next/navigation";
import { use, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { PaintStage3D } from "@/components/vehicles/PaintStage3D";
import { getCarImage, getDisplayVehicleName, getHeroImage } from "@/lib/car-assets";
import { hasGlbModel } from "@/lib/vehicle-3d";
import { hasSketchfabEmbed } from "@/lib/vehicle-embeds";

type DealerRow = { id: string; name: string; city: string; address: string };
type VehicleRow = { slug: string; name: string };

const LINEUP_ORDER = ["lv-sport-gt", "lv-urban-c5", "lv-5-suv", "lv-mini-m4", "lv-7-mpv", "lv-cargo-v9"];

type LoadState = "loading" | "ready" | "missing" | "error";

export default function VrShowroomPage({ params }: { params: Promise<{ dealerId: string }> }) {
  const { dealerId } = use(params);
  const [dealer, setDealer] = useState<DealerRow | null>(null);
  const [lineup, setLineup] = useState<VehicleRow[]>([]);
  const [slug, setSlug] = useState(LINEUP_ORDER[0]);
  const [state, setState] = useState<LoadState>("loading");

  useEffect(() => {
    let cancelled = false;
    apiFetch<DealerRow[]>("/dealers")
      .then((rows) => {
        if (cancelled) return;
        const found = rows.find((row) => row.id === dealerId) ?? null;
        setDealer(found);
        setState(found ? "ready" : "missing");
      })
      .catch(() => {
        if (!cancelled) setState("error");
      });
    apiFetch<{ data: VehicleRow[] }>("/vehicles?limit=50")
      .then((res) => {
        if (cancelled) return;
        const rows = Array.isArray(res?.data) ? res.data : [];
        const capable = rows.filter((row) => hasGlbModel(row.slug) || hasSketchfabEmbed(row.slug));
        // Unknown-but-capable slugs sort AFTER the curated lineup (indexOf
        // returns -1, so map it to +Infinity instead of leaving it at -1).
        const rank = (slug: string) => {
          const index = LINEUP_ORDER.indexOf(slug);
          return index === -1 ? Number.MAX_SAFE_INTEGER : index;
        };
        const ordered = [...capable].sort((a, b) => rank(a.slug) - rank(b.slug));
        setLineup(ordered);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [dealerId]);

  // An unknown (or suspended) dealer id is a real 404, not a soft-200 shell.
  if (state === "missing") notFound();

  const vehicles =
    lineup.length > 0
      ? lineup
      : LINEUP_ORDER.map((fallback) => ({ slug: fallback, name: getDisplayVehicleName(fallback, fallback) }));
  const active = vehicles.find((vehicle) => vehicle.slug === slug) ?? vehicles[0];

  return (
    <main className="flex min-h-screen flex-col bg-[#09090B] text-white">
      <header className="flex flex-wrap items-center gap-3 px-5 py-4">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-white/60">Showroom ảo</p>
          <h1 className="truncate font-display text-lg font-medium sm:text-xl">
            {dealer ? dealer.name : "Lạc Việt EV"}
          </h1>
          {dealer && <p className="truncate text-xs text-white/55">{dealer.address}</p>}
        </div>
        <div className="ml-auto flex items-center gap-2">
          <a
            href="/"
            target="_top"
            className="inline-flex min-h-11 items-center rounded-full border border-white/25 px-4 py-2 text-xs font-semibold text-white/90 transition hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2 focus-visible:ring-offset-[#09090B]"
          >
            Về trang chủ
          </a>
          <a
            href="/dealers"
            target="_top"
            className="inline-flex min-h-11 items-center rounded-full border border-white/25 px-4 py-2 text-xs font-semibold text-white/90 transition hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2 focus-visible:ring-offset-[#09090B]"
          >
            Xem trang showroom
          </a>
        </div>
      </header>

      {state === "error" ? (
        <div className="flex flex-1 items-center justify-center px-4 pb-4">
          <div className="rounded-2xl border border-white/15 bg-white/5 px-6 py-8 text-center">
            <p className="text-sm font-semibold">Không tải được showroom.</p>
            <a href={`/vr/${dealerId}`} className="mt-3 inline-block rounded-full bg-white px-4 py-2 text-xs font-semibold text-slate-950">
              Thử lại
            </a>
          </div>
        </div>
      ) : (
        <>
          <div className="relative flex flex-1 items-center justify-center px-4 pb-4">
            <PaintStage3D
              key={active.slug}
              slug={active.slug}
              posterImage={getHeroImage(active.slug)?.src ?? getCarImage(active.slug)}
              className="h-full min-h-[52vh] w-full max-w-5xl"
              imageClassName="h-auto w-full object-contain"
            />
          </div>

          <footer className="flex flex-wrap items-center justify-center gap-2 px-4 pb-6">
            {vehicles.map((vehicle) => (
              <button
                key={vehicle.slug}
                type="button"
                onClick={() => setSlug(vehicle.slug)}
                aria-pressed={vehicle.slug === active.slug}
                className={
                  vehicle.slug === active.slug
                    ? "rounded-full bg-white px-4 py-2 text-xs font-semibold text-slate-950"
                    : "rounded-full border border-white/25 px-4 py-2 text-xs font-medium text-white/80 transition hover:bg-white/10"
                }
              >
                {vehicle.name}
              </button>
            ))}
          </footer>
        </>
      )}
    </main>
  );
}
