"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { getCarImage, getSpinViews } from "@/lib/car-assets";

export type VehicleTurntableProps = {
  slug: string;
  vehicleName?: string;
  className?: string;
};

const TURN_BUTTON =
  "absolute top-1/2 z-10 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/40 text-white backdrop-blur-sm transition-colors hover:bg-black/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00B4D8] focus-visible:ring-offset-2 focus-visible:ring-offset-[#071326]";

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return reduced;
}

export function VehicleTurntable({ slug, vehicleName, className = "" }: VehicleTurntableProps) {
  const views = getSpinViews(slug);
  const name = vehicleName ?? "Xe VinFast";
  const [angle, setAngle] = useState(0);
  const [loaded, setLoaded] = useState<Record<number, boolean>>({});
  const reducedMotion = usePrefersReducedMotion();

  useEffect(() => {
    setAngle(0);
    setLoaded({});
  }, [slug]);

  if (!views) {
    return (
      <figure className={`overflow-hidden rounded-2xl border border-white/10 bg-[#071326] ${className}`}>
        <div className="relative flex h-56 items-center justify-center bg-gradient-to-b from-[#0B2545] to-[#071326] sm:h-72">
          <Image
            src={getCarImage(slug)}
            alt={name}
            fill
            sizes="(min-width: 1024px) 60vw, 100vw"
            className="object-contain p-6"
          />
        </div>
        <figcaption className="border-t border-white/10 px-4 py-3 text-sm text-slate-300">
          Bộ ảnh bốn góc nhìn cho mẫu xe này đang được cập nhật.
        </figcaption>
      </figure>
    );
  }

  const count = views.length;
  const current = views[angle];

  const turn = (delta: number) => setAngle((value) => (value + delta + count) % count);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      turn(-1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      turn(1);
    }
  };

  return (
    <figure className={`overflow-hidden rounded-2xl bg-[#071326] text-white ${className}`}>
      <div
        onKeyDown={handleKeyDown}
        className="relative aspect-[1100/613] w-full bg-[radial-gradient(ellipse_at_50%_85%,rgba(0,180,216,0.15),transparent_60%)]"
      >
        {views.map((view, viewIndex) => (
          <Image
            key={view.src}
            src={view.src}
            alt={`${name} — ${view.label}`}
            width={view.width}
            height={view.height}
            priority={viewIndex === 0}
            onLoad={() => setLoaded((prev) => ({ ...prev, [viewIndex]: true }))}
            sizes="(min-width: 1024px) 800px, 100vw"
            className={`absolute inset-0 h-full w-full object-contain ${
              viewIndex === angle ? (loaded[viewIndex] ? "opacity-100" : "opacity-50") : "opacity-0"
            } ${reducedMotion ? "" : "transition-opacity duration-300"}`}
          />
        ))}

        <button type="button" onClick={() => turn(-1)} aria-label="Xoay xe sang góc nhìn trước" className={`left-3 ${TURN_BUTTON}`}>
          <span aria-hidden="true" className="material-symbols-outlined">
            chevron_left
          </span>
        </button>
        <button type="button" onClick={() => turn(1)} aria-label="Xoay xe sang góc nhìn sau" className={`right-3 ${TURN_BUTTON}`}>
          <span aria-hidden="true" className="material-symbols-outlined">
            chevron_right
          </span>
        </button>
      </div>

      <figcaption className="flex items-center gap-2 border-t border-white/10 p-3">
        {views.map((view, viewIndex) => (
          <button
            key={view.src}
            type="button"
            onClick={() => setAngle(viewIndex)}
            aria-label={view.label}
            aria-current={viewIndex === angle ? "true" : undefined}
            className={`h-11 w-11 overflow-hidden rounded-lg border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00B4D8] focus-visible:ring-offset-2 focus-visible:ring-offset-[#071326] ${
              viewIndex === angle ? "border-[#00B4D8]" : "border-white/15 hover:border-white/50"
            }`}
          >
            <Image
              src={view.src}
              alt=""
              width={44}
              height={44}
              className="h-11 w-11 object-cover"
            />
          </button>
        ))}
        <span className="ml-auto text-xs font-semibold uppercase tracking-wider text-slate-300" aria-live="polite">
          {current.label}
        </span>
      </figcaption>
    </figure>
  );
}
