"use client";

import { useEffect, useState } from "react";

export function ColorStage({
  src,
  alt,
  hex,
  className = "",
  imageClassName = "",
}: {
  src: string;
  alt: string;
  hex?: string | null;
  className?: string;
  imageClassName?: string;
}) {
  const [shown, setShown] = useState(src);
  const [cover, setCover] = useState<string | null>(null);
  const [coverOn, setCoverOn] = useState(false);

  useEffect(() => {
    if (!src || src === shown) return;
    setCover(src);
    setCoverOn(false);
    const image = new Image();
    let cancelled = false;
    const reveal = () => {
      if (!cancelled) setCoverOn(true);
    };
    image.onload = reveal;
    image.onerror = reveal;
    image.src = src;
    return () => {
      cancelled = true;
    };
  }, [src, shown]);

  return (
    <div className={`relative ${className}`}>
      <img src={shown} alt={alt} className={`relative z-10 ${imageClassName}`} />
      {cover ? (
        <img
          src={cover}
          alt=""
          aria-hidden
          onTransitionEnd={() => {
            if (coverOn) {
              setShown(cover);
              setCover(null);
              setCoverOn(false);
            }
          }}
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
    </div>
  );
}
