"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { ColorStage } from "@/components/vehicles/ColorStage";
import { hasGlbModel, resolvePaintHex } from "@/lib/vehicle-3d";

const Vehicle3DCanvas = dynamic(
  () => import("./Vehicle3DCanvas").then((mod) => mod.Vehicle3DCanvas),
  { ssr: false },
);

const ZERO_ZOOM_TRIGGER = { delta: 0, seq: 0 };

type NavigatorWithMemory = Navigator & {
  deviceMemory?: number;
  connection?: { saveData?: boolean };
};

function detectCanvasQuality(): "high" | "low" {
  if (typeof window === "undefined" || typeof navigator === "undefined") return "high";
  const nav = navigator as NavigatorWithMemory;
  const lowMemory = typeof nav.deviceMemory === "number" && nav.deviceMemory <= 4;
  const saveData = Boolean(nav.connection?.saveData);
  const coarsePointer = typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
  return lowMemory || saveData || coarsePointer ? "low" : "high";
}

export type PaintStage3DProps = {
  slug: string;
  accentHex?: string | null;
  colorName?: string | null;
  posterImage: string;
  className?: string;
  imageClassName?: string;
};

export function PaintStage3D({
  slug,
  accentHex,
  colorName,
  posterImage,
  className = "",
  imageClassName = "",
}: PaintStage3DProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [shouldMountCanvas, setShouldMountCanvas] = useState(false);
  const [webglFallback, setWebglFallback] = useState(false);
  const [quality, setQuality] = useState<"high" | "low" | null>(null);

  const modelAvailable = hasGlbModel(slug);
  const paintHex = resolvePaintHex(accentHex?.trim() || null, slug);
  const displayColorName = colorName?.trim() || null;
  const posterAlt = displayColorName ? `Mẫu xe điện màu ${displayColorName}` : "Mẫu xe điện AutoNova";
  const showCanvas = shouldMountCanvas && modelAvailable && !webglFallback && quality !== null;

  useEffect(() => {
    setQuality(detectCanvasQuality());
  }, []);

  useEffect(() => {
    if (!modelAvailable || webglFallback || quality === null) return;
    const host = hostRef.current;
    if (!host) return;

    if (!("IntersectionObserver" in window)) {
      setShouldMountCanvas(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        setShouldMountCanvas(true);
      },
      { rootMargin: "240px" },
    );

    observer.observe(host);
    return () => observer.disconnect();
  }, [modelAvailable, quality, webglFallback]);

  const handleWebglFallback = useCallback(() => {
    setWebglFallback(true);
  }, []);

  return (
    <div
      ref={hostRef}
      className={`relative min-h-[320px] w-full overflow-hidden rounded-[20px] bg-gradient-to-b from-[#171920] via-[#111216] to-[#09090B] sm:min-h-[420px] ${className}`}
    >
      {showCanvas ? (
        <div className="absolute inset-0">
          <Vehicle3DCanvas
            slug={slug}
            accentHex={paintHex}
            lightsOn={true}
            xrayMode={false}
            autoSpin={true}
            studioTheme="dark"
            preset="hero34"
            zoomTrigger={ZERO_ZOOM_TRIGGER}
            resetSeq={0}
            quality={quality ?? "high"}
            onWebglFallback={handleWebglFallback}
          />
        </div>
      ) : (
        <div className="absolute inset-0 flex items-center justify-center p-4 sm:p-6">
          <ColorStage
            src={posterImage}
            alt={posterAlt}
            hex={paintHex}
            className="w-full"
            imageClassName={imageClassName || "h-auto max-h-full w-full object-contain"}
          />
        </div>
      )}
      {displayColorName ? (
        <div
          aria-live="polite"
          className="pointer-events-none absolute right-3 top-3 z-20 inline-flex items-center gap-2 rounded-full border border-white/15 bg-[#0B0B0C]/80 px-3 py-1 text-[11px] font-medium text-[#F5F3EE] shadow-sm backdrop-blur-md"
        >
          <span
            aria-hidden="true"
            className="h-3 w-3 shrink-0 rounded-full border border-white/50 shadow-inner"
            style={{ backgroundColor: paintHex }}
          />
          <span>{displayColorName}</span>
        </div>
      ) : null}
    </div>
  );
}
