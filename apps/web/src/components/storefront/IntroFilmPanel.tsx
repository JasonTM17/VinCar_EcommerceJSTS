"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CAMPAIGN_ASSETS } from "@/lib/car-assets";

/**
 * Full intro-film experience inside the header tool dialog. Starts muted
 * (browsers may still block unmuted autoplay) — the native controls let the
 * user unmute with one tap. prefers-reduced-motion disables autoplay.
 */
export function IntroFilmPanel({ onClose }: { onClose: () => void }) {
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    setReducedMotion(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }, []);

  return (
    <div className="space-y-3">
      <video
        src={CAMPAIGN_ASSETS.video.src}
        poster={CAMPAIGN_ASSETS.video.poster}
        controls
        autoPlay={!reducedMotion}
        muted
        loop
        playsInline
        preload="auto"
        aria-label="Phim giới thiệu Lạc Việt EV"
        className="max-h-[65vh] w-full rounded-2xl bg-black object-contain"
      />
      <div className="flex flex-wrap items-center gap-2">
        <Link
          href="/vehicles"
          onClick={onClose}
          className="rounded-full bg-slate-950 px-4 py-2 text-xs font-semibold text-white hover:bg-[#0066CC] transition-colors"
        >
          Khám phá bộ sưu tập xe
        </Link>
        <Link
          href="/recommend"
          onClick={onClose}
          className="rounded-full border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:border-slate-950 transition-colors"
        >
          Để AI gợi ý xe phù hợp
        </Link>
      </div>
    </div>
  );
}
