"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Box, Image as ImageIcon } from "lucide-react";
import { ColorStage } from "@/components/vehicles/ColorStage";
import { resolvePaintHex } from "@/lib/vehicle-3d";
import type { SketchfabEmbedConfig } from "@/lib/vehicle-embeds";
import { SketchfabEmbed } from "./SketchfabEmbed";
import type { PaintStage3DProps } from "./PaintStage3D";

type NavigatorWithMemory = Navigator & {
  connection?: { saveData?: boolean };
};

function detectSaveData(): boolean {
  return typeof navigator !== "undefined" && Boolean((navigator as NavigatorWithMemory).connection?.saveData);
}

export type SketchfabPaintStageProps = PaintStage3DProps & {
  embed: SketchfabEmbedConfig;
};

/** Embed-backed counterpart of PaintStage3D, including photo and Save-Data fallbacks. */
export function SketchfabPaintStage({
  slug,
  accentHex,
  posterImage,
  className = "",
  imageClassName = "",
  embed,
}: SketchfabPaintStageProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [viewMode, setViewMode] = useState<"3d" | "photo">("3d");
  const [shouldMount, setShouldMount] = useState(false);
  const [loadedUid, setLoadedUid] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saveData, setSaveData] = useState(false);
  const [detected, setDetected] = useState(false);

  const modelUid = embed.modelUid;
  const paintHex = resolvePaintHex(accentHex?.trim() || null, slug);
  const loaded = loadedUid === modelUid;
  const viewerAvailable = detected && !saveData && !loadFailed;
  const showViewer = viewerAvailable && viewMode === "3d";
  const showPoster = !showViewer || !shouldMount;
  const isLoading = showViewer && shouldMount && !loaded;
  const stageLabel = `Mô hình 3D Sketchfab: ${embed.modelName}`;
  const posterAlt = "Ảnh catalog của mẫu xe điện Lạc Việt EV";

  useEffect(() => {
    setSaveData(detectSaveData());
    setDetected(true);
  }, []);

  useEffect(() => {
    setLoadedUid(null);
    setLoadFailed(false);
    setShouldMount(false);
    setViewMode("3d");
  }, [modelUid]);

  useEffect(() => {
    if (!detected || saveData || shouldMount) return;
    const host = hostRef.current;
    if (!host) return;
    if (!("IntersectionObserver" in window)) {
      setShouldMount(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        setShouldMount(true);
      },
      { rootMargin: "240px" },
    );
    observer.observe(host);
    return () => observer.disconnect();
  }, [detected, saveData, shouldMount, modelUid]);

  useEffect(() => {
    if (!isLoading) return;
    const timeout = window.setTimeout(() => setLoadFailed(true), 20000);
    return () => window.clearTimeout(timeout);
  }, [isLoading, modelUid]);

  const handleViewModeChange = useCallback((mode: "3d" | "photo") => {
    setViewMode((current) => {
      if (current === mode) return current;
      if (mode === "3d") {
        setLoadedUid(null);
        setLoadFailed(false);
      }
      return mode;
    });
  }, []);

  const handleLoad = useCallback(() => {
    setLoadedUid(modelUid);
    setLoadFailed(false);
  }, [modelUid]);

  const handleError = useCallback(() => setLoadFailed(true), []);

  return (
    <div
      ref={hostRef}
      role="group"
      aria-label={stageLabel}
      data-view-mode={saveData ? "photo" : viewMode}
      data-save-data={saveData ? "true" : "false"}
      className={`relative min-h-[clamp(320px,48dvh,480px)] w-full overflow-hidden rounded-[20px] bg-gradient-to-b from-[#171920] via-[#111216] to-[#09090B] ${className}`}
    >
      {detected && !saveData ? (
        <div className="absolute bottom-24 left-1/2 z-30 inline-flex -translate-x-1/2 rounded-full border border-white/15 bg-[#0B0B0C]/80 p-0.5 backdrop-blur-md">
          <button
            type="button"
            aria-pressed={viewMode === "3d"}
            onClick={() => handleViewModeChange("3d")}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold transition ${
              viewMode === "3d" ? "bg-[#F5F3EE] text-[#0B0B0C]" : "text-[#C9C5BD] hover:text-white"
            }`}
          >
            <Box className="h-3.5 w-3.5" />
            <span>3D</span>
          </button>
          <button
            type="button"
            aria-pressed={viewMode === "photo"}
            onClick={() => handleViewModeChange("photo")}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold transition ${
              viewMode === "photo" ? "bg-[#F5F3EE] text-[#0B0B0C]" : "text-[#C9C5BD] hover:text-white"
            }`}
          >
            <ImageIcon className="h-3.5 w-3.5" />
            <span>Ảnh</span>
          </button>
        </div>
      ) : null}

      {showViewer && shouldMount ? (
        <div className="absolute inset-0">
          <SketchfabEmbed config={embed} onLoad={handleLoad} onError={handleError} />
        </div>
      ) : null}

      {showPoster ? (
        <div
          role="img"
          aria-label={posterAlt}
          className="pointer-events-none absolute inset-0 flex items-center justify-center p-4 pt-14 sm:p-6 sm:pt-14"
        >
          <ColorStage
            src={posterImage}
            alt=""
            hex={paintHex}
            className="w-full"
            imageClassName={imageClassName || "h-auto max-h-full w-full object-contain"}
          />
        </div>
      ) : null}

      {isLoading ? (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-[#111216]/95 px-6 text-center"
        >
          <span aria-hidden="true" className="h-7 w-7 animate-spin rounded-full border-2 border-white/15 border-t-sky-300 motion-reduce:animate-none" />
          <span className="text-sm font-medium text-[#F5F3EE]">Đang tải viewer Sketchfab…</span>
          <span className="max-w-[320px] text-[11px] leading-relaxed text-[#C9C5BD]">{embed.modelName}</span>
        </div>
      ) : null}

      {saveData ? (
        <p className="pointer-events-none absolute inset-x-4 bottom-3 z-20 text-center text-[11px] leading-relaxed text-[#C9C5BD]">
          Viewer 3D tạm tắt để tiết kiệm dữ liệu — bạn đang xem ảnh tĩnh.
        </p>
      ) : null}

      {loadFailed && !saveData ? (
        <p className="absolute inset-x-4 bottom-3 z-20 rounded-lg border border-white/15 bg-[#0B0B0C]/90 px-3 py-2 text-center text-[11px] leading-relaxed text-[#F5F3EE]">
          Không tải được viewer.{" "}
          <a href={embed.modelUrl} target="_blank" rel="nofollow noopener noreferrer" className="text-sky-300 underline-offset-2 hover:underline">
            Mở model trực tiếp trên Sketchfab
          </a>
          .
        </p>
      ) : null}

      {showPoster ? (
        <div className="pointer-events-none absolute right-3 top-3 z-20 rounded-full border border-white/15 bg-[#0B0B0C]/80 px-3 py-1 text-[11px] font-medium text-[#F5F3EE] shadow-sm backdrop-blur-md">
          Ảnh catalog
        </div>
      ) : null}
    </div>
  );
}
