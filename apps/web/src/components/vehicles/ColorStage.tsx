"use client";

import { useEffect, useState } from "react";
import {
  DERIVED_COLOR_IMAGE_DESCRIPTION,
  DERIVED_COLOR_IMAGE_LABEL,
  isDerivedColorImage,
} from "@/lib/color-images";
import { getResponsiveImageSrcSet } from "@/lib/car-assets";

export function ColorStage({
  src,
  alt,
  hex,
  className = "",
  imageClassName = "",
  sizes,
  loading = "lazy",
  decoding = "async",
}: {
  src: string;
  alt: string;
  hex?: string | null;
  className?: string;
  imageClassName?: string;
  /** Enables same-model responsive candidates when the layout size is known. */
  sizes?: string;
  loading?: "eager" | "lazy";
  decoding?: "async" | "sync" | "auto";
}) {
  const [shown, setShown] = useState(src);
  const [cover, setCover] = useState<string | null>(null);
  const [coverOn, setCoverOn] = useState(false);
  // Keep the disclosure on screen throughout the crossfade, including when
  // the outgoing frame is the derived illustration.
  const derivedIllustration = isDerivedColorImage(shown) || isDerivedColorImage(cover);

  useEffect(() => {
    if (!src) return;
    if (src === shown) {
      // Returning to the underlying frame cancels any older cover. Without
      // this cleanup a rapid A → B → A selection can leave B mounted forever.
      setCover(null);
      setCoverOn(false);
      return;
    }
    setCover(src);
    setCoverOn(false);
    const image = new Image();
    let cancelled = false;
    let commitTimer: number | undefined;
    const commit = () => {
      if (cancelled) return;
      setShown(src);
      setCover(null);
      setCoverOn(false);
    };
    const reveal = () => {
      if (cancelled) return;
      setCoverOn(true);
      // Use one timer-driven commit path after the 200ms crossfade. It also
      // covers reduced-motion runs, and cleanup cancels it when a newer color
      // is picked so an older frame can never win the race.
      commitTimer = window.setTimeout(commit, 260);
    };
    image.onload = reveal;
    image.onerror = reveal;
    image.src = src;
    return () => {
      cancelled = true;
      if (commitTimer !== undefined) window.clearTimeout(commitTimer);
    };
  }, [src, shown]);

  return (
    <div className={`relative ${className}`}>
      <img
        src={shown}
        srcSet={sizes ? getResponsiveImageSrcSet(shown) : undefined}
        sizes={sizes}
        alt={alt}
        loading={loading}
        decoding={decoding}
        className={`relative z-10 ${imageClassName}`}
      />
      {cover ? (
        <img
          src={cover}
          srcSet={sizes ? getResponsiveImageSrcSet(cover) : undefined}
          sizes={sizes}
          alt=""
          loading={loading}
          decoding={decoding}
          aria-hidden
          className={`absolute inset-0 z-20 ${imageClassName} transition-opacity duration-200 motion-reduce:transition-none ${coverOn ? "opacity-100" : "opacity-0"}`}
        />
      ) : null}
      {hex ? (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-[12%] bottom-0 h-8 rounded-full blur-xl transition-colors duration-200 motion-reduce:transition-none"
          style={{ backgroundColor: hex, opacity: 0.5 }}
        />
      ) : null}
      {derivedIllustration ? (
        <span
          role="note"
          aria-label={DERIVED_COLOR_IMAGE_DESCRIPTION}
          title={DERIVED_COLOR_IMAGE_DESCRIPTION}
          data-image-kind="derived-illustration"
          className="pointer-events-none absolute bottom-2 left-2 z-30 rounded-full border border-white/15 bg-[#0B0B0C]/80 px-2.5 py-1 text-[10px] font-medium text-[#F5F3EE] shadow-sm backdrop-blur-md"
        >
          {DERIVED_COLOR_IMAGE_LABEL}
        </span>
      ) : null}
    </div>
  );
}
