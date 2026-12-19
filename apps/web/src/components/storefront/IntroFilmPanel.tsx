"use client";

import { useEffect, useState } from "react";
import { CAMPAIGN_ASSETS } from "@/lib/car-assets";

/**
 * Full intro-film experience inside the header tool dialog. Starts muted
 * (browsers may still block unmuted autoplay) — the native controls let the
 * user unmute with one tap. Reduced motion and Save-Data disable automatic
 * playback/download; native controls still allow an explicit play choice.
 */
export function IntroFilmPanel({ onClose }: { onClose: () => void }) {
  // null = not resolved yet: neither autoplay nor metadata download starts
  // before motion and Save-Data preferences are known.
  const [reducedMotion, setReducedMotion] = useState<boolean | null>(null);
  const [saveData, setSaveData] = useState<boolean | null>(null);

  useEffect(() => {
    setReducedMotion(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    setSaveData(Boolean((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData));
  }, []);

  return (
    <div className="space-y-3">
      <video
        src={CAMPAIGN_ASSETS.video.src}
        poster={CAMPAIGN_ASSETS.video.poster}
        controls
        autoPlay={reducedMotion === false && saveData === false}
        muted
        loop
        playsInline
        preload={saveData === false ? "metadata" : "none"}
        aria-label="Phim giới thiệu Lạc Việt EV"
        className="max-h-[65vh] w-full rounded-2xl bg-black object-contain"
      />
      <div className="flex flex-wrap items-center gap-2">
        <a
          href="/vehicles"
          onClick={onClose}
          className="rounded-full bg-slate-950 px-4 py-2 text-xs font-semibold text-white hover:bg-[#0066CC] transition-colors"
        >
          Khám phá bộ sưu tập xe
        </a>
        {/* Hard navigation on purpose: /recommend's microphone=(self) policy only
            applies when the document is created, not on client-side transitions. */}
        <a
          href="/recommend"
          onClick={onClose}
          className="rounded-full border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:border-slate-950 transition-colors"
        >
          Để AI gợi ý xe phù hợp
        </a>
      </div>
    </div>
  );
}
