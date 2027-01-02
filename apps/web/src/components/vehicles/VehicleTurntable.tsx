"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import {
  Armchair,
  Box,
  Camera,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Disc3,
  Image as ImageIcon,
  Info,
  Lightbulb,
  Maximize2,
  Minimize2,
  Moon,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Sun,
  Sunset,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  getCarImage,
  getDisplayVehicleName,
  getRealGalleryViews,
  getSpinViews,
} from "@/lib/car-assets";
import { ColorStage } from "@/components/vehicles/ColorStage";
import { detailTurntableMode } from "@/lib/storefront-ui";
import { hasLocal3DModel, preferredCameraPreset, supportsInteriorPeek } from "@/lib/vehicle-3d";
import { getSketchfabEmbed } from "@/lib/vehicle-embeds";
import { CAMERA_PRESETS, type CameraPresetId } from "./camera-presets";
import { SketchfabEmbed } from "./SketchfabEmbed";
import type { RimStyle, StudioTheme } from "./Vehicle3DCanvas";

const Vehicle3DCanvas = dynamic(
  () => import("./Vehicle3DCanvas").then((mod) => mod.Vehicle3DCanvas),
  { ssr: false },
);

type NavigatorWithMemory = Navigator & {
  deviceMemory?: number;
  connection?: { saveData?: boolean };
};

function detectCoarsePointer(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(pointer: coarse)").matches;
}

function detectCanvasQuality(): "high" | "low" {
  if (typeof window === "undefined" || typeof navigator === "undefined") return "high";
  const nav = navigator as NavigatorWithMemory;
  const lowMemory = typeof nav.deviceMemory === "number" && nav.deviceMemory <= 4;
  const saveData = Boolean(nav.connection?.saveData);
  return lowMemory || saveData || detectCoarsePointer() ? "low" : "high";
}

function detectMotionOK(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return true;
  return !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

const AMBIENCE_ORDER: StudioTheme[] = ["dark", "light", "sunset"];
const AMBIENCE_LABEL: Record<StudioTheme, string> = {
  dark: "Đêm",
  light: "Sáng",
  sunset: "Hoàng hôn",
};

function nextAmbience(theme: StudioTheme): StudioTheme {
  const index = AMBIENCE_ORDER.indexOf(theme);
  return AMBIENCE_ORDER[(index + 1) % AMBIENCE_ORDER.length] ?? "dark";
}

export type VehicleTurntableProps = {
  slug: string;
  vehicleName?: string;
  posterImage?: string | null;
  accentHex?: string;
  colorName?: string;
  colorChangeSeq?: number;
  autoSpinDefault?: boolean;
  specs?: {
    rangeKm?: number;
    powerHp?: number;
    batteryKwh?: string;
  };
  className?: string;
};

type ViewMode = "color" | "real" | "studio" | "3d";

export function VehicleTurntable({
  slug,
  vehicleName,
  posterImage,
  accentHex,
  colorName,
  colorChangeSeq = 0,
  autoSpinDefault = false,
  specs,
  className = "",
}: VehicleTurntableProps) {
  const realViews = getRealGalleryViews(slug);
  const spinViews = getSpinViews(slug);
  const name = getDisplayVehicleName(slug, vehicleName ?? "Lạc Việt EV");
  const photoSrc = posterImage?.trim() || getCarImage(slug);
  const sketchfabEmbed = getSketchfabEmbed(slug);
  const usesSketchfab = sketchfabEmbed !== null;
  const modelAvailable = hasLocal3DModel(slug) || usesSketchfab;

  const [viewMode, setViewMode] = useState<ViewMode>(
    usesSketchfab
      ? "3d"
      : detailTurntableMode({
          posterImage: photoSrc,
          hasSpin: Boolean(spinViews?.length),
          hasReal: Boolean(realViews?.length),
        }),
  );
  // Opening preset is per-slug (P-10, see lib/vehicle-3d.ts): lv-7-mpv opens on
  // its side profile, every other slug on the hero34 showcase angle.
  const [preset, setPreset] = useState<CameraPresetId>(preferredCameraPreset(slug));
  const [resetSeq, setResetSeq] = useState(0);
  const [zoomTrigger, setZoomTrigger] = useState({ delta: 0, seq: 0 });
  const [rotateTrigger, setRotateTrigger] = useState({ deltaRad: 0, seq: 0 });
  const [xrayMode, setXrayMode] = useState(false);
  const [studioTheme, setStudioTheme] = useState<StudioTheme>("dark");
  const [rimStyle, setRimStyle] = useState<RimStyle>("silver");
  const [interiorPeek, setInteriorPeek] = useState(false);
  const [shellFallback, setShellFallback] = useState(false);
  const [showHotspots, setShowHotspots] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [engine, setEngine] = useState<"sketchfab" | "local">("sketchfab");

  const [realIdx, setRealIdx] = useState(0);
  const [angleIdx, setAngleIdx] = useState(2);
  const [autoSpin, setAutoSpin] = useState(false);
  const [coarsePointer, setCoarsePointer] = useState(false);
  const [lightsOn, setLightsOn] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [tiltDeg, setTiltDeg] = useState(0);

  const figureRef = useRef<HTMLElement>(null);
  const isDraggingRef = useRef(false);
  const dragStartRef = useRef({ x: 0, y: 0, ox: 0, oy: 0 });
  const startAngleRef = useRef(2);
  const lastSeqRef = useRef(0);
  const swipeDoneRef = useRef(false);
  const autoSpinDefaultAppliedRef = useRef(false);
  const interiorReturnPresetRef = useRef<CameraPresetId | null>(null);

  const showSketchfab = viewMode === "3d" && usesSketchfab && engine === "sketchfab";
  const showLocal3D = viewMode === "3d" && hasLocal3DModel(slug) && (!usesSketchfab || engine === "local");
  const showLocal3DRef = useRef(showLocal3D);
  showLocal3DRef.current = showLocal3D;
  const interiorAvailable = supportsInteriorPeek(slug) && !shellFallback && !showSketchfab;
  const effectiveInteriorPeek = interiorPeek && interiorAvailable;
  const visibleCameraPresets = CAMERA_PRESETS.filter((item) => item.id !== "cabin" || interiorAvailable);

  useEffect(() => {
    if (colorChangeSeq > 0 && colorChangeSeq !== lastSeqRef.current) {
      // Keep the live repaintable 3D stage open when active; otherwise switch
      // to the color-matched studio photo so every swatch click visibly updates.
      if (!showLocal3DRef.current) {
        setViewMode("color");
        setZoom(1);
        setPan({ x: 0, y: 0 });
      }
    }
    lastSeqRef.current = colorChangeSeq;
  }, [colorChangeSeq, slug]);

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const pointerQuery = window.matchMedia("(pointer: coarse)");
    const applyPointer = () => setCoarsePointer(pointerQuery.matches);
    applyPointer();
    pointerQuery.addEventListener("change", applyPointer);
    return () => pointerQuery.removeEventListener("change", applyPointer);
  }, []);

  useEffect(() => {
    if (!autoSpinDefault || autoSpinDefaultAppliedRef.current) return;
    autoSpinDefaultAppliedRef.current = true;
    // Detection is browser-only, so the deterministic `false` initial state
    // above keeps SSR and hydration identical before this first-client effect.
    const qualityIsHigh = detectCanvasQuality() === "high";
    setAutoSpin(qualityIsHigh && detectMotionOK());
  }, [autoSpinDefault]);

  useEffect(() => {
    setRealIdx(0);
    setAngleIdx(2);
    setTiltDeg(0);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setRimStyle("silver");
    setInteriorPeek(false);
    setShellFallback(false);
    setEngine("sketchfab");
    interiorReturnPresetRef.current = null;
    setPreset(preferredCameraPreset(slug));
    if (usesSketchfab) setViewMode("3d");
    setResetSeq((s) => s + 1);
  }, [slug, usesSketchfab]);

  useEffect(() => {
    if (zoom <= 1) setPan({ x: 0, y: 0 });
  }, [zoom]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  useEffect(() => {
    if (!autoSpin) return;
    if (viewMode === "studio" && spinViews) {
      const timer = setInterval(() => {
        setAngleIdx((prev) => (prev + 1) % spinViews.length);
      }, 1500);
      return () => clearInterval(timer);
    }
    if (viewMode === "real" && realViews) {
      const timer = setInterval(() => {
        setRealIdx((prev) => (prev + 1) % realViews.length);
      }, 3400);
      return () => clearInterval(timer);
    }
  }, [viewMode, autoSpin, spinViews, realViews]);

  const activeReal = realViews?.[realIdx] ?? realViews?.[0] ?? null;
  const activeSpin = spinViews?.[angleIdx] ?? spinViews?.[0] ?? null;
  const activePhoto = viewMode === "real" ? activeReal : activeSpin;

  const stepReal = (delta: number) => {
    if (!realViews?.length) return;
    setAutoSpin(false);
    setRealIdx((prev) => (prev + delta + realViews.length) % realViews.length);
  };

  const toggleFullscreen = async () => {
    const el = figureRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await el.requestFullscreen();
      }
    } catch {
      // Ignore fullscreen denial on restricted embeds
    }
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    setAutoSpin(false);
    isDraggingRef.current = true;
    swipeDoneRef.current = false;
    dragStartRef.current = { x: e.clientX, y: e.clientY, ox: pan.x, oy: pan.y };
    startAngleRef.current = angleIdx;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDraggingRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;

    if (zoom > 1.05) {
      const limit = Math.round((zoom - 1) * 180);
      setPan({
        x: Math.max(-limit, Math.min(limit, dragStartRef.current.ox + dx)),
        y: Math.max(-limit, Math.min(limit, dragStartRef.current.oy + dy)),
      });
      return;
    }

    if (viewMode === "studio" && spinViews?.length) {
      const count = spinViews.length;
      const steps = Math.round(dx / 42);
      const nextIdx = (((startAngleRef.current + steps) % count) + count) % count;
      if (nextIdx !== angleIdx) setAngleIdx(nextIdx);
      setTiltDeg(Math.max(-6, Math.min(6, (dx % 42) * 0.14)));
    } else if (viewMode === "real" && !swipeDoneRef.current && Math.abs(dx) > 56) {
      swipeDoneRef.current = true;
      stepReal(dx < 0 ? 1 : -1);
    }
  };

  const handlePointerUp = () => {
    isDraggingRef.current = false;
    setTiltDeg(0);
  };

  const handleDoubleClick = () => {
    setAutoSpin(false);
    setZoom((z) => (z > 1.05 ? 1 : 1.65));
  };

  const rotate3d = (deltaRad: number) => {
    setAutoSpin(false);
    setRotateTrigger((prev) => ({ deltaRad, seq: prev.seq + 1 }));
  };

  const toggleInteriorPeek = () => {
    if (!interiorAvailable) return;
    const next = !effectiveInteriorPeek;
    setInteriorPeek(next);
    if (next) {
      interiorReturnPresetRef.current = preset === "cabin" ? preferredCameraPreset(slug) : preset;
      setPreset("cabin");
    } else if (preset === "cabin") {
      setPreset(interiorReturnPresetRef.current ?? preferredCameraPreset(slug));
      interiorReturnPresetRef.current = null;
    }
    setResetSeq((s) => s + 1);
  };

  const stepStudio = (delta: number) => {
    if (!spinViews?.length) return;
    setAutoSpin(false);
    setAngleIdx((p) => (p + delta + spinViews.length) % spinViews.length);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (showLocal3D) {
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        rotate3d(-Math.PI / 5);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        rotate3d(Math.PI / 5);
      }
    } else if (viewMode === "real" && realViews?.length) {
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        stepReal(-1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        stepReal(1);
      }
    } else if (viewMode === "studio" && spinViews?.length) {
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        stepStudio(-1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        stepStudio(1);
      }
    }
  };

  const upcomingAmbience = nextAmbience(studioTheme);

  return (
    <figure
      ref={figureRef}
      onKeyDown={handleKeyDown}
      tabIndex={0}
      className={`overflow-hidden rounded-2xl border border-[#C9C5BD]/20 bg-[#111113] text-[#F5F3EE] shadow-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C9C5BD] focus-visible:ring-inset ${className}`}
    >
      {/* Top Mode Selector Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#C9C5BD]/15 bg-[#0E0E10] px-3 py-2.5 sm:px-4">
        <div
          className="inline-flex max-w-full flex-nowrap items-center gap-0.5 overflow-x-auto whitespace-nowrap rounded-full border border-[#C9C5BD]/15 bg-white/5 p-0.5 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
          role="group"
          aria-label="Chế độ xem xe"
        >
          {modelAvailable ? (
          <button
            type="button"
            aria-pressed={viewMode === "3d" && (!usesSketchfab || engine === "sketchfab")}
            onClick={() => {
              if (usesSketchfab) setEngine("sketchfab");
              setViewMode("3d");
            }}
            className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer sm:min-h-8 sm:px-3 ${
              viewMode === "3d" && (!usesSketchfab || engine === "sketchfab")
                ? "bg-[#C9C5BD] text-[#0B0B0C]"
                : "text-[#C9C5BD] hover:text-white"
            }`}
          >
            <Box className="w-3.5 h-3.5" />
            <span>Mô hình 3D</span>
          </button>
          ) : null}
          {usesSketchfab && hasLocal3DModel(slug) ? (
            <button
              type="button"
              aria-pressed={showLocal3D}
              onClick={() => {
                setEngine("local");
                setViewMode("3d");
              }}
              className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer sm:min-h-8 sm:px-3 ${
                showLocal3D
                  ? "bg-[#C9C5BD] text-[#0B0B0C]"
                  : "text-[#C9C5BD] hover:text-white"
              }`}
              title="Mô hình 3D đổi màu sơn, mâm xe và ánh sáng trực tiếp"
            >
              <span>3D đổi màu</span>
            </button>
          ) : null}
          <button
            type="button"
            aria-pressed={viewMode === "color"}
            onClick={() => {
              setViewMode("color");
              setZoom(1);
              setPan({ x: 0, y: 0 });
            }}
            className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer sm:min-h-8 sm:px-3 ${
              viewMode === "color"
                ? "bg-[#C9C5BD] text-[#0B0B0C]"
                : "text-[#C9C5BD] hover:text-white"
            }`}
          >
            <span>Ảnh theo màu</span>
          </button>
          {realViews && (
            <button
              type="button"
              aria-pressed={viewMode === "real"}
              onClick={() => {
                setViewMode("real");
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
              className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer sm:min-h-8 sm:px-3 ${
                viewMode === "real"
                  ? "bg-[#C9C5BD] text-[#0B0B0C]"
                  : "text-[#C9C5BD] hover:text-white"
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5" />
              <span>Ảnh thực tế</span>
            </button>
          )}
          <button
            type="button"
            aria-pressed={viewMode === "studio"}
            onClick={() => {
              setViewMode("studio");
              setZoom(1);
              setPan({ x: 0, y: 0 });
            }}
            className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer sm:min-h-8 sm:px-3 ${
              viewMode === "studio"
                ? "bg-[#C9C5BD] text-[#0B0B0C]"
                : "text-[#C9C5BD] hover:text-white"
            }`}
          >
            <Camera className="w-3.5 h-3.5" />
            <span>Studio 360°</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#C9C5BD]/85">
          {showLocal3D ? (
            <>
              <button
                type="button"
                aria-pressed={studioTheme === "sunset" ? "mixed" : studioTheme === "light"}
                aria-label={`Ánh sáng ${AMBIENCE_LABEL[studioTheme]}. Chuyển sang ${AMBIENCE_LABEL[upcomingAmbience]}`}
                onClick={() => setStudioTheme((prev) => nextAmbience(prev))}
                className="inline-flex items-center gap-1 rounded-full border border-[#C9C5BD]/20 px-2.5 py-1 text-[11px] font-semibold text-[#C9C5BD] hover:border-[#C9C5BD]/50 transition cursor-pointer"
                title={`Ánh sáng: ${AMBIENCE_LABEL[studioTheme]}`}
              >
                {studioTheme === "light" ? (
                  <Sun className="w-3.5 h-3.5" />
                ) : studioTheme === "sunset" ? (
                  <Sunset className="w-3.5 h-3.5" />
                ) : (
                  <Moon className="w-3.5 h-3.5" />
                )}
                <span>{AMBIENCE_LABEL[studioTheme]}</span>
              </button>
              <button
                type="button"
                aria-pressed={rimStyle === "black"}
                onClick={() => setRimStyle((prev) => (prev === "silver" ? "black" : "silver"))}
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                  rimStyle === "black"
                    ? "border-slate-300/80 bg-slate-500/20 text-slate-100"
                    : "border-[#C9C5BD]/20 text-[#C9C5BD] hover:border-[#C9C5BD]/50"
                }`}
                title="Đổi màu mâm xe Bạc / Đen"
              >
                <Disc3 className="w-3.5 h-3.5" />
                <span>Mâm xe: {rimStyle === "silver" ? "Bạc" : "Đen"}</span>
              </button>
              {interiorAvailable ? (
                <button
                  type="button"
                  aria-pressed={effectiveInteriorPeek}
                  onClick={toggleInteriorPeek}
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                    effectiveInteriorPeek
                      ? "border-emerald-400/70 bg-emerald-500/15 text-emerald-200"
                      : "border-[#C9C5BD]/20 text-[#C9C5BD] hover:border-[#C9C5BD]/50"
                  }`}
                  title="Xem nội thất qua kính và góc khoang lái"
                >
                  <Armchair className="w-3.5 h-3.5" />
                  <span>Nội thất</span>
                </button>
              ) : null}
              <button
                type="button"
                aria-pressed={showHotspots}
                onClick={() => setShowHotspots((prev) => !prev)}
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                  showHotspots
                    ? "border-amber-400/70 bg-amber-500/15 text-amber-200"
                    : "border-[#C9C5BD]/20 text-[#C9C5BD] hover:border-[#C9C5BD]/50"
                }`}
                title="Hiển thị chú thích kỹ thuật 3D"
              >
                <Info className="w-3.5 h-3.5" />
                <span>Chú thích 3D</span>
              </button>
              <button
                type="button"
                aria-pressed={xrayMode}
                onClick={() => setXrayMode((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold transition cursor-pointer ${
                  xrayMode
                    ? "border-sky-400 bg-sky-500/20 text-sky-300"
                    : "border-[#C9C5BD]/20 text-[#C9C5BD] hover:border-[#C9C5BD]/50"
                }`}
                title="Soi kết cấu Khung gầm & Pin LFP"
              >
                <Cpu className="w-3.5 h-3.5" />
                <span>{xrayMode ? "Đang soi Pin LFP" : "Soi Khung & Pin"}</span>
              </button>
            </>
          ) : showSketchfab && sketchfabEmbed ? (
            <span className="text-[11px] tracking-[0.06em] text-[#C9C5BD]/80">
              Viewer Sketchfab • {sketchfabEmbed.modelName}
            </span>
          ) : viewMode === "color" ? (
            <span className="text-[11px] tracking-[0.06em] text-[#C9C5BD]/80">
              {colorName ? `Màu ${colorName}` : "Ảnh theo màu"}
            </span>
          ) : viewMode === "real" && realViews ? (
            <span className="text-[11px] tracking-[0.06em] text-[#C9C5BD]/80">
              {realIdx + 1} / {realViews.length} • {activeReal?.category ?? "Ảnh thực tế"}
            </span>
          ) : (
            <span className="text-[11px] tracking-[0.06em] text-[#C9C5BD]/80">Studio Ánh sáng tối</span>
          )}
        </div>
      </div>

      {/* Main Viewport + Vertical Control Rail */}
      <div className="relative flex items-stretch overflow-hidden">
        {viewMode === "3d" ? (
          <div
            className={`relative flex-1 ${
              isFullscreen ? "h-[calc(100vh-110px)]" : "h-[clamp(300px,48dvh,480px)]"
            } overflow-hidden transition-colors duration-300 ${
              studioTheme === "light"
                ? "bg-gradient-to-b from-[#F1F5F9] via-[#E2E8F0] to-[#CBD5E1]"
                : studioTheme === "sunset"
                  ? "bg-gradient-to-b from-[#352033] via-[#231820] to-[#120B0E]"
                  : "bg-gradient-to-b from-[#171920] via-[#111216] to-[#09090B]"
            }`}
          >
            {showSketchfab && sketchfabEmbed ? (
              <SketchfabEmbed config={sketchfabEmbed} className="absolute inset-0" />
            ) : (
              <>
            {accentHex && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 bottom-0 h-28 opacity-20"
                style={{ background: `radial-gradient(ellipse at 50% 100%, ${accentHex}, transparent 70%)` }}
              />
            )}
            <Vehicle3DCanvas
              slug={slug}
              accentHex={accentHex}
              lightsOn={lightsOn}
              xrayMode={xrayMode}
              autoSpin={autoSpin}
              studioTheme={studioTheme}
              rimStyle={rimStyle}
              interiorPeek={effectiveInteriorPeek}
              preset={preset}
              zoomTrigger={zoomTrigger}
              rotateTrigger={rotateTrigger}
              resetSeq={resetSeq}
              onWebglFallback={() => setViewMode(realViews ? "real" : "studio")}
              onModelError={() => {
                setShellFallback(true);
                setInteriorPeek(false);
              }}
            />
            {colorName && accentHex && (
              <div
                aria-live="polite"
                className={`pointer-events-none absolute top-3 right-3 inline-flex items-center gap-2 rounded-full border px-3 py-1 text-[11px] font-medium backdrop-blur-md shadow-sm transition-all ${
                  studioTheme === "light"
                    ? "border-slate-300/80 bg-white/85 text-slate-800"
                    : "border-white/15 bg-[#0B0B0C]/80 text-[#F5F3EE]"
                }`}
              >
                <span
                  className="h-3 w-3 rounded-full border border-white/50 shadow-inner shrink-0"
                  style={{ backgroundColor: accentHex }}
                />
                <span>{colorName}</span>
              </div>
            )}
            <button
              type="button"
              onClick={() => rotate3d(-Math.PI / 5)}
              aria-label="Xoay trái"
              title="Xoay xe sang trái"
              className="absolute left-3 top-1/2 -translate-y-1/2 min-h-11 min-w-11 rounded-full bg-black/55 hover:bg-black/80 text-white border border-white/15 backdrop-blur-sm flex items-center justify-center transition cursor-pointer focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => rotate3d(Math.PI / 5)}
              aria-label="Xoay phải"
              title="Xoay xe sang phải"
              className="absolute right-3 top-1/2 -translate-y-1/2 min-h-11 min-w-11 rounded-full bg-black/55 hover:bg-black/80 text-white border border-white/15 backdrop-blur-sm flex items-center justify-center transition cursor-pointer focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            {showHotspots && (
              <div className="pointer-events-none absolute inset-0 p-4 flex flex-col justify-between">
                <div className="flex justify-between gap-2">
                  <div className="rounded-xl border border-white/15 bg-[#0B0B0C]/80 px-3 py-2 text-[11px] text-[#F5F3EE] backdrop-blur-md shadow-lg">
                    <p className="font-semibold text-sky-300">Khoang lái &amp; ADAS Lv.2</p>
                    <p className="text-[#C9C5BD]">Cảnh báo làn, giữ khoảng cách &amp; HUD</p>
                  </div>
                  <div className="rounded-xl border border-white/15 bg-[#0B0B0C]/80 px-3 py-2 text-[11px] text-[#F5F3EE] backdrop-blur-md shadow-lg text-right">
                    <p className="font-semibold text-amber-300">Đèn LED Matrix Signature</p>
                    <p className="text-[#C9C5BD]">Dải định vị LED đồng bộ toàn thân</p>
                  </div>
                </div>
                <div className="flex justify-between gap-2 pb-5">
                  <div className="rounded-xl border border-white/15 bg-[#0B0B0C]/80 px-3 py-2 text-[11px] text-[#F5F3EE] backdrop-blur-md shadow-lg">
                    <p className="font-semibold text-emerald-300">Khối Pin LFP Sàn Phẳng</p>
                    <p className="text-[#C9C5BD]">
                      {specs?.batteryKwh ? `${specs.batteryKwh} kWh • ` : ""}
                      {specs?.rangeKm ? `${specs.rangeKm} km/lần sạc` : "Sạc nhanh 10–80% trong 22 phút"}
                    </p>
                  </div>
                  <div className="rounded-xl border border-white/15 bg-[#0B0B0C]/80 px-3 py-2 text-[11px] text-[#F5F3EE] backdrop-blur-md shadow-lg text-right">
                    <p className="font-semibold text-rose-300">Truyền động điện thông minh</p>
                    <p className="text-[#C9C5BD]">
                      {specs?.powerHp ? `${specs.powerHp} HP • Phanh đĩa tái sinh` : "Mô-men xoắn tức thì • Chống trượt ECS"}
                    </p>
                  </div>
                </div>
              </div>
            )}
            <span
              className={`absolute bottom-3 left-4 text-[10px] uppercase tracking-[0.16em] pointer-events-none ${
                studioTheme === "light" ? "text-slate-700" : "text-[#C9C5BD]/80"
              }`}
            >
              {coarsePointer
                ? "Kéo một ngón để xoay 360° • Chụm hai ngón để thu phóng"
                : "Kéo chuột xoay 360° • Cuộn để thu phóng"}
            </span>
              </>
            )}
          </div>
        ) : (
          <div
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onDoubleClick={handleDoubleClick}
            className={`relative flex-1 ${
              isFullscreen ? "h-[calc(100vh-110px)]" : "h-[clamp(300px,48dvh,480px)]"
            } bg-[#111113] overflow-hidden flex items-center justify-center cursor-grab active:cursor-grabbing select-none touch-none`}
            style={{ perspective: "1200px" }}
          >
            {viewMode === "studio" && lightsOn && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{
                  background: "radial-gradient(circle at 50% 60%, rgba(201, 197, 189, 0.16), transparent 65%)",
                }}
              />
            )}
            {viewMode === "studio" && accentHex && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 bottom-0 h-28 opacity-20"
                style={{ background: `radial-gradient(ellipse at 50% 100%, ${accentHex}, transparent 70%)` }}
              />
            )}

            <div
              className="relative w-full h-full flex items-center justify-center transition-transform duration-300 ease-out"
              style={{
                transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom}) rotateY(${viewMode === "studio" ? tiltDeg : 0}deg)`,
              }}
            >
              {viewMode === "color" ? (
                <ColorStage
                  src={photoSrc}
                  alt={colorName ? `${name} — ${colorName}` : name}
                  hex={accentHex}
                  className="h-full w-full flex items-center justify-center p-4"
                  imageClassName="max-h-full max-w-full object-contain"
                  sizes="(max-width: 768px) 90vw, (max-width: 1280px) 55vw, 700px"
                />
              ) : viewMode === "real" && realViews ? (
                realViews.map((photo, idx) => (
                  <img
                    key={photo.id}
                    src={photo.src}
                    alt={`${name} — ${photo.label}`}
                    decoding="async"
                    className={`absolute inset-0 w-full h-full object-cover pointer-events-none transition-opacity duration-300 ${
                      idx === realIdx ? "opacity-100" : "opacity-0"
                    }`}
                    draggable={false}
                  />
                ))
              ) : spinViews ? (
                spinViews.map((view, idx) => (
                  <img
                    key={view.id}
                    src={view.src}
                    alt={`${name} — ${view.label}`}
                    decoding="async"
                    className={`absolute inset-0 w-full h-full object-contain p-4 pointer-events-none transition-opacity duration-300 ${
                      idx === angleIdx ? "opacity-100" : "opacity-0"
                    }`}
                    draggable={false}
                  />
                ))
              ) : (
                <ColorStage
                  src={photoSrc}
                  alt={colorName ? `${name} — ${colorName}` : name}
                  hex={accentHex}
                  className="h-full w-full"
                  imageClassName="max-h-full max-w-full object-contain p-4"
                  sizes="(max-width: 768px) 90vw, (max-width: 1280px) 55vw, 700px"
                />
              )}
            </div>

            {viewMode !== "color" && (viewMode === "real" ? (realViews?.length ?? 0) > 1 : (spinViews?.length ?? 0) > 1) && (
              <>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (viewMode === "real") stepReal(-1);
                    else stepStudio(-1);
                  }}
                  aria-label={viewMode === "real" ? "Ảnh trước" : "Xoay trái"}
                  title={viewMode === "real" ? "Ảnh trước" : "Xoay góc trước"}
                  className="absolute left-3 top-1/2 -translate-y-1/2 min-h-11 min-w-11 rounded-full bg-black/55 hover:bg-black/80 text-white border border-white/15 backdrop-blur-sm flex items-center justify-center transition cursor-pointer focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (viewMode === "real") stepReal(1);
                    else stepStudio(1);
                  }}
                  aria-label={viewMode === "real" ? "Ảnh sau" : "Xoay phải"}
                  title={viewMode === "real" ? "Ảnh sau" : "Xoay góc tiếp theo"}
                  className="absolute right-3 top-1/2 -translate-y-1/2 min-h-11 min-w-11 rounded-full bg-black/55 hover:bg-black/80 text-white border border-white/15 backdrop-blur-sm flex items-center justify-center transition cursor-pointer focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </>
            )}

            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/75 via-black/30 to-transparent"
            />
            <span className="absolute bottom-3 left-4 text-[10px] uppercase tracking-[0.18em] text-[#F5F3EE]/90 pointer-events-none drop-shadow">
              {viewMode === "color"
                ? `${colorName ? `Màu ${colorName}` : name} • Nhấp đúp để phóng to`
                : viewMode === "real"
                  ? `${activePhoto?.label ?? name} • Nhấp đúp để phóng to`
                  : "Kéo ngang để xoay ảnh studio • Nhấp đúp để phóng to"}
            </span>
          </div>
        )}

        {/* Right Vertical Control Rail — local WebGL/photo only; Sketchfab has its own controls. */}
        {!showSketchfab ? (
        <div className="w-11 shrink-0 border-l border-[#C9C5BD]/15 bg-[#0E0E10] flex flex-col items-center justify-center gap-2 py-3">
          {viewMode === "studio" && spinViews && spinViews.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setAutoSpin(false);
                setAngleIdx((prev) => (prev + 1) % spinViews.length);
              }}
              className="min-h-11 min-w-11 rounded-[2px] flex items-center justify-center text-[#F5F3EE] hover:bg-white/10 transition cursor-pointer focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
              title="Đổi góc xoay tiếp theo"
              aria-label="Đổi góc xoay"
            >
              <RotateCw className="w-3.5 h-3.5" />
            </button>
          )}

          <button
            type="button"
            aria-pressed={autoSpin}
            onClick={() => setAutoSpin((p) => !p)}
            className={`min-h-11 min-w-11 rounded-[2px] flex items-center justify-center transition cursor-pointer focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2 ${
              autoSpin ? "bg-[#C9C5BD] text-[#0B0B0C]" : "text-[#F5F3EE] hover:bg-white/10"
            }`}
            title={autoSpin ? "Dừng trình chiếu" : "Tự động trình chiếu / xoay"}
            aria-label="Tự động xoay"
          >
            {autoSpin ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          </button>

          <div className="w-5 h-px bg-[#C9C5BD]/20 my-0.5" />

          <button
            type="button"
            onClick={() => {
              if (viewMode === "3d") {
                setZoomTrigger((prev) => ({ delta: -0.9, seq: prev.seq + 1 }));
              } else {
                setZoom((z) => Math.min(2.2, Number((z + 0.25).toFixed(2))));
              }
            }}
            className="min-h-11 min-w-11 rounded-[2px] flex items-center justify-center text-[#F5F3EE] hover:bg-white/10 transition cursor-pointer focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
            title="Phóng to"
            aria-label="Phóng to"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => {
              if (viewMode === "3d") {
                setZoomTrigger((prev) => ({ delta: 0.9, seq: prev.seq + 1 }));
              } else {
                setZoom((z) => Math.max(1, Number((z - 0.25).toFixed(2))));
              }
            }}
            className="min-h-11 min-w-11 rounded-[2px] flex items-center justify-center text-[#F5F3EE] hover:bg-white/10 transition cursor-pointer focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
            title="Thu nhỏ"
            aria-label="Thu nhỏ"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => {
              setAutoSpin(false);
              if (viewMode === "3d") {
                // Reset returns to the slug's opening preset (hero34 for
                // every slug except lv-7-mpv, per the P-10 mitigation).
                setPreset(preferredCameraPreset(slug));
                setResetSeq((s) => s + 1);
              } else {
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }
            }}
            className="min-h-11 min-w-11 rounded-[2px] flex items-center justify-center text-[#C9C5BD] hover:bg-white/10 transition cursor-pointer focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
            title="Đặt lại góc nhìn"
            aria-label="Đặt lại góc nhìn"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          {(viewMode === "3d" || viewMode === "studio") && (
            <>
              <div className="w-5 h-px bg-[#C9C5BD]/20 my-0.5" />
              <button
                type="button"
                aria-pressed={lightsOn}
                onClick={() => setLightsOn((prev) => !prev)}
                className={`min-h-11 min-w-11 rounded-[2px] flex items-center justify-center transition cursor-pointer focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2 ${
                  lightsOn ? "bg-[#C9C5BD] text-[#0B0B0C]" : "text-[#F5F3EE] hover:bg-white/10"
                }`}
                title={lightsOn ? "Tắt đèn xe" : "Bật đèn xe"}
                aria-label="Bật tắt đèn xe"
              >
                <Lightbulb className="w-3.5 h-3.5" />
              </button>
            </>
          )}

          <div className="w-5 h-px bg-[#C9C5BD]/20 my-0.5" />
          <button
            type="button"
            onClick={toggleFullscreen}
            className="min-h-11 min-w-11 rounded-[2px] flex items-center justify-center text-[#C9C5BD] hover:bg-white/10 transition cursor-pointer focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
            title={isFullscreen ? "Thu gọn toàn màn hình" : "Xem toàn màn hình"}
            aria-label="Toàn màn hình"
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
        ) : null}
      </div>

      {/* Bottom Photo Thumbnails / Camera / Angle Selector Strip */}
      <figcaption className="flex flex-nowrap items-center gap-2 overflow-x-auto whitespace-nowrap [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden border-t border-[#C9C5BD]/15 bg-[#0E0E10] p-3">
        {viewMode === "real" && realViews
          ? realViews.map((photo, idx) => (
              <button
                key={photo.id}
                type="button"
                onClick={() => {
                  setAutoSpin(false);
                  setRealIdx(idx);
                }}
                aria-current={idx === realIdx ? "true" : undefined}
                className={`inline-flex shrink-0 items-center gap-2 pr-3 pl-1 py-1 rounded-full text-[11px] font-medium transition cursor-pointer ${
                  idx === realIdx
                    ? "bg-[#C9C5BD] text-[#0B0B0C]"
                    : "border border-[#C9C5BD]/20 text-[#C9C5BD] hover:bg-white/5"
                }`}
              >
                <img
                  src={photo.src}
                  alt=""
                  className="w-8 h-5 rounded-full object-cover shrink-0 border border-black/20"
                />
                <span>{photo.label}</span>
              </button>
            ))
          : showSketchfab
            ? (
                <span className="shrink-0 px-3 py-1.5 text-[11px] text-[#C9C5BD]/80">
                  Dùng điều khiển xoay/thu phóng trong khung Sketchfab
                </span>
              )
            : viewMode === "color"
              ? (
                  <span className="shrink-0 px-3 py-1.5 text-[11px] text-[#C9C5BD]/80">
                    {colorName ? `Đang xem màu ${colorName}` : "Ảnh xem trước theo màu"}
                  </span>
                )
            : viewMode === "3d"
            ? visibleCameraPresets.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.id === "cabin") setInteriorPeek(true);
                    setPreset(item.id);
                    setResetSeq((s) => s + 1);
                  }}
                  aria-current={preset === item.id ? "true" : undefined}
                  aria-label={item.label}
                  className={`shrink-0 px-3 py-1.5 rounded-full text-[11px] font-medium transition cursor-pointer ${
                    preset === item.id
                      ? "bg-[#C9C5BD] text-[#0B0B0C]"
                      : "border border-[#C9C5BD]/20 text-[#C9C5BD] hover:bg-white/5"
                  }`}
                >
                  {item.label}
                </button>
              ))
            : spinViews?.map((view, idx) => (
                <button
                  key={view.id}
                  type="button"
                  onClick={() => {
                    setAutoSpin(false);
                    setAngleIdx(idx);
                  }}
                  aria-current={idx === angleIdx ? "true" : undefined}
                  className={`shrink-0 px-3 py-1.5 rounded-full text-[11px] font-medium transition cursor-pointer ${
                    idx === angleIdx
                      ? "bg-[#C9C5BD] text-[#0B0B0C]"
                      : "border border-[#C9C5BD]/20 text-[#C9C5BD] hover:bg-white/5"
                  }`}
                >
                  {view.label}
                </button>
              ))}

        <span className="ml-auto shrink-0 text-[11px] uppercase tracking-[0.14em] text-[#C9C5BD]/80" aria-live="polite">
          {viewMode === "3d"
            ? (showSketchfab ? "Sketchfab" : (CAMERA_PRESETS.find((c) => c.id === preset)?.label ?? "3D"))
            : viewMode === "color"
              ? (colorName ?? "Theo màu")
              : (activePhoto?.label ?? "Studio")}
        </span>
      </figcaption>
    </figure>
  );
}
