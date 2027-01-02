"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Box, Image as ImageIcon, Pause, Play } from "lucide-react";
import { ColorStage } from "@/components/vehicles/ColorStage";
import { isDerivedColorImage } from "@/lib/color-images";
import { getSketchfabEmbed } from "@/lib/vehicle-embeds";
import { SketchfabPaintStage } from "./SketchfabPaintStage";
import {
  GLB_MODEL_CONFIG,
  formatVehicleModelProgress,
  getPaintStageVisibility,
  getVehicleModelProgressPercent,
  hasLocal3DModel,
  preferredCameraPreset,
  resolvePaintHex,
  type VehicleModelProgress,
} from "@/lib/vehicle-3d";

const Vehicle3DCanvas = dynamic(
  () => import("./Vehicle3DCanvas").then((mod) => mod.Vehicle3DCanvas),
  { ssr: false },
);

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

function detectMotionOK(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return true;
  return !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function detectSaveData(): boolean {
  return Boolean((navigator as NavigatorWithMemory).connection?.saveData);
}

function detectCoarsePointer(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(pointer: coarse)").matches;
}

export type PaintStage3DProps = {
  slug: string;
  accentHex?: string | null;
  colorName?: string | null;
  colorChangeSeq?: number;
  posterImage: string;
  className?: string;
  imageClassName?: string;
};

function LocalPaintStage3D({
  slug,
  accentHex,
  colorName,
  posterImage,
  className = "",
  imageClassName = "",
  onSwitchToSketchfab,
}: PaintStage3DProps & { onSwitchToSketchfab?: () => void }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [shouldMountCanvas, setShouldMountCanvas] = useState(false);
  const [webglFallback, setWebglFallback] = useState(false);
  // Readiness belongs to the loaded slug, not to whichever canvas happened
  // to mount previously. This prevents a slug change reusing stale readiness.
  const [readySlug, setReadySlug] = useState<string | null>(null);
  const [progressState, setProgressState] = useState<{ slug: string; value: VehicleModelProgress | null } | null>(null);
  const [saveData, setSaveData] = useState(false);
  const [quality, setQuality] = useState<"high" | "low" | null>(null);
  const [motionOK, setMotionOK] = useState(true);
  const [userPaused, setUserPaused] = useState(false);
  const [posterMounted, setPosterMounted] = useState(true);
  const [hintDismissed, setHintDismissed] = useState(false);
  const [coarsePointer, setCoarsePointer] = useState(false);
  const [zoomTrigger, setZoomTrigger] = useState({ delta: 0, seq: 0 });
  const [rotateTrigger, setRotateTrigger] = useState({ deltaRad: 0, seq: 0 });
  // View mode toggle: "3d" shows the interactive WebGL model, "photo" shows
  // the static poster image. Mirrors the VehicleTurntable mode selector so
  // visitors on the detail page can choose their preferred view.
  const [viewMode, setViewMode] = useState<"3d" | "photo">("3d");

  const modelAvailable = hasLocal3DModel(slug);
  const paintHex = resolvePaintHex(accentHex?.trim() || null, slug);
  const displayColorName = colorName?.trim() || null;
  const derivedPoster = isDerivedColorImage(posterImage);
  const posterAlt = derivedPoster
    ? displayColorName
      ? `Mẫu xe điện màu ${displayColorName} — ảnh catalog minh họa màu, không phải ảnh chụp chính hãng`
      : "Mẫu xe điện Lạc Việt EV — ảnh catalog minh họa màu"
    : displayColorName
      ? `Mẫu xe điện màu ${displayColorName}`
      : "Mẫu xe điện Lạc Việt EV";
  const stageLabel = displayColorName ? `Mô hình 3D xe, màu ${displayColorName}` : "Mô hình 3D xe";
  const interactiveAvailable = modelAvailable && !webglFallback && !saveData;
  const showCanvas = shouldMountCanvas && interactiveAvailable && quality !== null && viewMode === "3d";
  const modelReady = readySlug === slug;
  const modelProgress = progressState && progressState.slug === slug ? progressState.value : null;
  const modelProgressPercent = getVehicleModelProgressPercent(modelProgress);
  const modelProgressLabel = formatVehicleModelProgress(modelProgress);
  const { isModelLoading, showPoster, showModelControls } = getPaintStageVisibility({
    showCanvas,
    modelReady,
    posterMounted,
  });
  // Preload starts only after client-side detection so saveData visitors on
  // metered connections never pull the multi-MB GLB (same gate as the idle warm).
  const glbPreloadUrl =
    interactiveAvailable && quality !== null && viewMode === "3d" && !GLB_MODEL_CONFIG[slug]?.useParametric
      ? (GLB_MODEL_CONFIG[slug]?.url ?? null)
      : null;
  let fallbackCaption: string | null = null;
  if (saveData) {
    fallbackCaption = "Mô hình 3D tạm tắt để tiết kiệm dữ liệu — bạn đang xem ảnh tĩnh.";
  } else if (webglFallback) {
    fallbackCaption = "Mô hình 3D không khả dụng trên trình duyệt này — bạn đang xem ảnh tĩnh.";
  }

  useEffect(() => {
    setQuality(detectCanvasQuality());
    setSaveData(detectSaveData());
    setCoarsePointer(detectCoarsePointer());
    if (typeof window.matchMedia !== "function") {
      setMotionOK(true);
      setUserPaused(false);
      return;
    }
    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const applyMotionPreference = () => {
      const motionAllowed = detectMotionOK();
      setMotionOK(motionAllowed);
      setUserPaused(!motionAllowed);
    };
    applyMotionPreference();
    motionQuery.addEventListener("change", applyMotionPreference);
    return () => motionQuery.removeEventListener("change", applyMotionPreference);
  }, []);

  // Idle-time preload: the GLB bytes land in the HTTP cache before the stage
  // scrolls into view, so the multi-MB download rarely starts cold. Photo mode
  // opts out completely instead of warming a model the visitor is not viewing.
  useEffect(() => {
    if (!interactiveAvailable || viewMode !== "3d") return;
    if (GLB_MODEL_CONFIG[slug]?.useParametric) return;
    const url = GLB_MODEL_CONFIG[slug]?.url;
    if (!url) return;
    const warm = () => {
      fetch(url, { priority: "low" } as RequestInit).catch(() => {});
    };
    const idleWindow = window as Window & {
      requestIdleCallback?: (cb: () => void) => number;
      cancelIdleCallback?: (handle: number) => void;
    };
    if (typeof idleWindow.requestIdleCallback === "function") {
      const handle = idleWindow.requestIdleCallback(warm);
      return () => idleWindow.cancelIdleCallback?.(handle);
    }
    const timeout = setTimeout(warm, 2000);
    return () => clearTimeout(timeout);
  }, [interactiveAvailable, slug, viewMode]);

  // Warm the three.js canvas chunk while the page is idle so the first
  // intersection/click does not pay both the chunk download and GLB decode.
  // Photo mode and Save-Data skip it; the import is cached by the browser.
  useEffect(() => {
    if (!interactiveAvailable || viewMode !== "3d") return;
    const warmCanvas = () => {
      void import("./Vehicle3DCanvas").catch(() => {});
    };
    const idleWindow = window as Window & {
      requestIdleCallback?: (cb: () => void, options?: { timeout: number }) => number;
      cancelIdleCallback?: (handle: number) => void;
    };
    if (typeof idleWindow.requestIdleCallback === "function") {
      const handle = idleWindow.requestIdleCallback(warmCanvas, { timeout: 2500 });
      return () => idleWindow.cancelIdleCallback?.(handle);
    }
    const timeout = setTimeout(warmCanvas, 2000);
    return () => clearTimeout(timeout);
  }, [interactiveAvailable, slug, viewMode]);

  useEffect(() => {
    if (!modelAvailable || webglFallback || quality === null || saveData) return;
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
  }, [modelAvailable, quality, webglFallback, saveData]);

  useEffect(() => {
    if (!showCanvas || !modelReady) {
      setPosterMounted(true);
      return;
    }
    const timeout = window.setTimeout(() => setPosterMounted(false), 520);
    return () => window.clearTimeout(timeout);
  }, [modelReady, showCanvas]);

  useEffect(() => {
    if (!showCanvas || hintDismissed) return;
    const timeout = window.setTimeout(() => setHintDismissed(true), 6000);
    return () => window.clearTimeout(timeout);
  }, [hintDismissed, showCanvas]);

  const handleWebglFallback = useCallback(() => {
    setWebglFallback(true);
  }, []);

  const handleModelReady = useCallback(() => {
    setReadySlug(slug);
  }, [slug]);

  const handleModelProgress = useCallback((value: VehicleModelProgress | null) => {
    setProgressState({ slug, value });
  }, [slug]);

  const handleViewModeChange = useCallback((mode: "3d" | "photo") => {
    if (mode === viewMode) return;
    // A photo -> 3D transition creates a fresh canvas. Never reuse the
    // previous canvas's ready flag while that new model is still loading.
    setReadySlug(null);
    setProgressState(null);
    setPosterMounted(true);
    setViewMode(mode);
  }, [viewMode]);

  const handleStagePointerDown = useCallback(() => {
    setHintDismissed(true);
  }, []);

  const handleTogglePause = useCallback(() => {
    if (userPaused) setMotionOK(true);
    setUserPaused((paused) => !paused);
  }, [userPaused]);

  // Keyboard operation mirrors the turntable: arrows orbit the camera by
  // ±π/5, +/- zoom in/out. Manual orbiting means the visitor took over the
  // stage, so the idle spin pauses until they resume it. Modifier chords
  // (Ctrl+'+' browser zoom, Alt+Arrow history nav) stay untouched.
  const handleStageKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (!showCanvas) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        setUserPaused(true);
        const deltaRad = event.key === "ArrowLeft" ? -Math.PI / 5 : Math.PI / 5;
        setRotateTrigger((prev) => ({ deltaRad, seq: prev.seq + 1 }));
      } else if (event.key === "+") {
        event.preventDefault();
        setZoomTrigger((prev) => ({ delta: -0.9, seq: prev.seq + 1 }));
      } else if (event.key === "-") {
        event.preventDefault();
        setZoomTrigger((prev) => ({ delta: 0.9, seq: prev.seq + 1 }));
      }
    },
    [showCanvas],
  );

  return (
    <div
      ref={hostRef}
      role="group"
      aria-label={stageLabel}
      tabIndex={0}
      onKeyDown={handleStageKeyDown}
      onPointerDown={handleStagePointerDown}
      className={`relative min-h-[clamp(300px,48dvh,480px)] w-full overflow-hidden rounded-[20px] bg-gradient-to-b from-[#171920] via-[#111216] to-[#09090B] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D01828] ${className}`}
    >
      {/* View mode toggle — switch between interactive 3D and static photo */}
      {interactiveAvailable ? (
        <div className="absolute left-3 top-3 z-30 inline-flex rounded-full border border-white/15 bg-[#0B0B0C]/80 p-0.5 backdrop-blur-md">
          <button
            type="button"
            aria-pressed={viewMode === "3d"}
            onClick={() => handleViewModeChange("3d")}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold transition ${
              viewMode === "3d"
                ? "bg-[#F5F3EE] text-[#0B0B0C]"
                : "text-[#C9C5BD] hover:text-white"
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
              viewMode === "photo"
                ? "bg-[#F5F3EE] text-[#0B0B0C]"
                : "text-[#C9C5BD] hover:text-white"
            }`}
          >
            <ImageIcon className="h-3.5 w-3.5" />
            <span>Ảnh</span>
          </button>
          {onSwitchToSketchfab ? (
            <button
              type="button"
              onClick={onSwitchToSketchfab}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold text-[#C9C5BD] transition hover:text-white"
            >
              <span>Sketchfab</span>
            </button>
          ) : null}
        </div>
      ) : null}
      {glbPreloadUrl ? <link rel="preload" as="fetch" href={glbPreloadUrl} crossOrigin="anonymous" /> : null}
      {showCanvas ? (
        <div
          aria-hidden={!modelReady}
          className={`absolute inset-0 transition-opacity duration-500 motion-reduce:transition-none ${modelReady ? "opacity-100" : "opacity-0"}`}
        >
          <Vehicle3DCanvas
            slug={slug}
            accentHex={paintHex}
            lightsOn={true}
            xrayMode={false}
            autoSpin={quality === "high" && motionOK && !userPaused}
            studioTheme="dark"
            preset={preferredCameraPreset(slug)}
            zoomTrigger={zoomTrigger}
            rotateTrigger={rotateTrigger}
            resetSeq={0}
            quality={quality ?? "high"}
            onWebglFallback={handleWebglFallback}
            onModelError={handleWebglFallback}
            onModelReady={handleModelReady}
            onModelProgress={handleModelProgress}
          />
        </div>
      ) : null}
      {isModelLoading ? (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-[#111216] px-6 text-center"
        >
          <span aria-hidden="true" className="h-7 w-7 animate-spin rounded-full border-2 border-white/15 border-t-sky-300 motion-reduce:animate-none" />
          <span className="text-sm font-medium text-[#F5F3EE]">
            {modelProgress === null ? "Đang tải mô hình 3D…" : `Đang tải mô hình 3D… ${modelProgressLabel}`}
          </span>
          <span className="max-w-[280px] text-[11px] leading-relaxed text-[#C9C5BD]">
            Màu {displayColorName ?? "đang chọn"} sẽ hiển thị trên mô hình khi tải xong.
          </span>
        </div>
      ) : null}
      {showPoster ? (
        <div
          role="img"
          aria-label={posterAlt}
          className={`pointer-events-none absolute inset-0 flex items-center justify-center p-4 transition-opacity duration-500 motion-reduce:transition-none sm:p-6 ${showCanvas && modelReady ? "opacity-0" : "opacity-100"}`}
        >
          <ColorStage
            src={posterImage}
            alt=""
            hex={paintHex}
            className="w-full"
            imageClassName={imageClassName || "h-auto max-h-full w-full object-contain"}
            sizes="(max-width: 640px) 90vw, (max-width: 1024px) 60vw, 560px"
          />
        </div>
      ) : null}
      {showCanvas && !modelReady ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-[3px] overflow-hidden bg-white/10"
        >
          <div
            className={modelProgressPercent === null
              ? "h-full w-full animate-pulse bg-gradient-to-r from-transparent via-sky-300/80 to-transparent motion-reduce:animate-none"
              : "h-full bg-sky-300/80 transition-[width] duration-200 motion-reduce:transition-none"}
            style={modelProgressPercent === null ? undefined : { width: `${modelProgressPercent}%` }}
          />
        </div>
      ) : null}
      {showModelControls ? (
        <span
          aria-hidden={hintDismissed}
          className={`pointer-events-none absolute bottom-12 left-3 z-20 text-[10px] tracking-[0.04em] text-[#C9C5BD]/80 transition-opacity duration-500 motion-reduce:transition-none sm:bottom-3 sm:left-4 ${hintDismissed ? "opacity-0" : "opacity-100"}`}
        >
          {coarsePointer
            ? "Kéo một ngón để xoay 360° • Chụm hai ngón để thu phóng"
            : "Kéo chuột xoay 360° • Cuộn để thu phóng"}
        </span>
      ) : null}
      {showModelControls && quality === "high" ? (
        <button
          type="button"
          aria-label={userPaused ? "Tiếp tục xoay" : "Tạm dừng xoay"}
          onClick={handleTogglePause}
          className="absolute bottom-3 right-3 z-20 inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/15 bg-[#0B0B0C]/80 px-3 py-1 text-[11px] font-medium text-[#F5F3EE] shadow-sm backdrop-blur-md transition-colors hover:bg-white/10"
        >
          {userPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
          <span>{userPaused ? "Tiếp tục xoay" : "Tạm dừng xoay"}</span>
        </button>
      ) : null}
      {fallbackCaption ? (
        <p className="pointer-events-none absolute inset-x-4 bottom-3 z-20 text-center text-[11px] leading-relaxed text-[#C9C5BD]">
          {fallbackCaption}
        </p>
      ) : null}
      {displayColorName ? (
        <div
          aria-live="polite"
          aria-atomic="true"
          className="pointer-events-none absolute right-3 top-3 z-20 inline-flex items-center gap-2 rounded-full border border-white/15 bg-[#0B0B0C]/80 px-3 py-1 text-[11px] font-medium text-[#F5F3EE] shadow-sm backdrop-blur-md"
        >
          <span
            aria-hidden="true"
            className="h-3 w-3 shrink-0 rounded-full border border-white/50 shadow-inner"
            style={{ backgroundColor: paintHex }}
          />
          <span className="sr-only">{`Màu ${displayColorName}`}</span>
          <span aria-hidden="true">{displayColorName}</span>
        </div>
      ) : null}
    </div>
  );
}

export function PaintStage3D(props: PaintStage3DProps) {
  const embed = getSketchfabEmbed(props.slug);
  const canUseLocal3D = hasLocal3DModel(props.slug);
  const [engine, setEngine] = useState<"sketchfab" | "local">("sketchfab");

  useEffect(() => {
    setEngine("sketchfab");
  }, [props.slug]);

  if (!embed) return <LocalPaintStage3D {...props} />;
  if (canUseLocal3D && engine === "local") {
    return (
      <LocalPaintStage3D
        {...props}
        onSwitchToSketchfab={() => setEngine("sketchfab")}
      />
    );
  }
  return (
    <SketchfabPaintStage
      {...props}
      embed={embed}
      onSwitchToLocal3D={canUseLocal3D ? () => setEngine("local") : undefined}
    />
  );
}
