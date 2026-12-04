"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { ColorStage } from "@/components/vehicles/ColorStage";
import { GLB_MODEL_CONFIG, hasGlbModel, preferredCameraPreset, resolvePaintHex } from "@/lib/vehicle-3d";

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

function detectMotionOK(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return true;
  return !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function detectSaveData(): boolean {
  return Boolean((navigator as NavigatorWithMemory).connection?.saveData);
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
  const [modelReady, setModelReady] = useState(false);
  const [saveData, setSaveData] = useState(false);
  const [quality, setQuality] = useState<"high" | "low" | null>(null);
  const [motionOK, setMotionOK] = useState(true);
  const [userPaused, setUserPaused] = useState(false);
  const [posterMounted, setPosterMounted] = useState(true);
  const [hintDismissed, setHintDismissed] = useState(false);

  const modelAvailable = hasGlbModel(slug);
  const paintHex = resolvePaintHex(accentHex?.trim() || null, slug);
  const displayColorName = colorName?.trim() || null;
  const posterAlt = displayColorName ? `Mẫu xe điện màu ${displayColorName}` : "Mẫu xe điện AutoNova";
  const stageLabel = displayColorName ? `Mô hình 3D xe, màu ${displayColorName}` : "Mô hình 3D xe";
  const showCanvas = shouldMountCanvas && modelAvailable && !webglFallback && quality !== null;
  let fallbackCaption: string | null = null;
  if (saveData) {
    fallbackCaption = "Mô hình 3D tạm tắt để tiết kiệm dữ liệu — bạn đang xem ảnh tĩnh.";
  } else if (webglFallback) {
    fallbackCaption = "Mô hình 3D không khả dụng trên trình duyệt này — bạn đang xem ảnh tĩnh.";
  }

  useEffect(() => {
    setQuality(detectCanvasQuality());
    setSaveData(detectSaveData());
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
  // scrolls into view, so the multi-MB download rarely starts cold.
  useEffect(() => {
    if (!modelAvailable || saveData) return;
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
  }, [modelAvailable, saveData, slug]);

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
    setModelReady(true);
  }, []);

  const handleStagePointerDown = useCallback(() => {
    setHintDismissed(true);
  }, []);

  const handleTogglePause = useCallback(() => {
    if (userPaused) setMotionOK(true);
    setUserPaused((paused) => !paused);
  }, [userPaused]);

  return (
    <div
      ref={hostRef}
      role="group"
      aria-label={stageLabel}
      onPointerDown={handleStagePointerDown}
      className={`relative min-h-[320px] w-full overflow-hidden rounded-[20px] bg-gradient-to-b from-[#171920] via-[#111216] to-[#09090B] sm:min-h-[420px] ${className}`}
    >
      {showCanvas ? (
        <div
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
            zoomTrigger={ZERO_ZOOM_TRIGGER}
            resetSeq={0}
            quality={quality ?? "high"}
            onWebglFallback={handleWebglFallback}
            onModelError={handleWebglFallback}
            onModelReady={handleModelReady}
          />
        </div>
      ) : null}
      {!showCanvas || !modelReady || posterMounted ? (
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
          />
        </div>
      ) : null}
      {showCanvas && !modelReady ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-[3px] overflow-hidden bg-white/10"
        >
          <div className="h-full w-full animate-pulse bg-gradient-to-r from-transparent via-sky-300/80 to-transparent motion-reduce:animate-none" />
        </div>
      ) : null}
      {showCanvas ? (
        <span
          aria-hidden={hintDismissed}
          className={`pointer-events-none absolute bottom-12 left-3 z-20 text-[10px] tracking-[0.04em] text-[#C9C5BD]/80 transition-opacity duration-500 motion-reduce:transition-none sm:bottom-3 sm:left-4 ${hintDismissed ? "opacity-0" : "opacity-100"}`}
        >
          Kéo chuột xoay 360° • Cuộn để thu phóng
        </span>
      ) : null}
      {showCanvas && quality === "high" ? (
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
