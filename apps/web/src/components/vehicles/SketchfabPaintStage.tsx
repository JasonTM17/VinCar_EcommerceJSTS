"use client";

import { useCallback, useEffect, useRef, useState, type FocusEvent, type KeyboardEvent } from "react";
import { Box, Image as ImageIcon } from "lucide-react";
import { ColorStage } from "@/components/vehicles/ColorStage";
import { isDerivedColorImage } from "@/lib/color-images";
import { resolvePaintHex } from "@/lib/vehicle-3d";
import { SKETCHFAB_WARM_EVENT, type SketchfabEmbedConfig } from "@/lib/vehicle-embeds";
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

// Start the external document shortly before the stage reaches the viewport.
// The frame is still intersection-gated; this only removes avoidable wait while
// the visitor scrolls toward it.
const SKETCHFAB_MOUNT_ROOT_MARGIN = "600px 0px";
// After this long the poster/status pill gets actionable fallback links while
// the frame keeps loading; only a hard error or the longer timeout gives up.
const SKETCHFAB_SLOW_AFTER_MS = 6000;
const SKETCHFAB_FAIL_AFTER_MS = 30000;
const SKETCHFAB_IDLE_WARM_TIMEOUT_MS = 2000;

/** Embed-backed counterpart of PaintStage3D, including photo and Save-Data fallbacks. */
export function SketchfabPaintStage({
  slug,
  accentHex,
  colorName,
  colorChangeSeq = 0,
  posterImage,
  className = "",
  imageClassName = "",
  embed,
  onSwitchToLocal3D,
}: SketchfabPaintStageProps & { onSwitchToLocal3D?: () => void }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [viewMode, setViewMode] = useState<"3d" | "photo">("3d");
  const [shouldMount, setShouldMount] = useState(false);
  const [mountAttempt, setMountAttempt] = useState(0);
  const [loadedUid, setLoadedUid] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [slowLoad, setSlowLoad] = useState(false);
  const [saveData, setSaveData] = useState(false);
  const [detected, setDetected] = useState(false);
  const lastColorSeqRef = useRef(colorChangeSeq);
  const lastColorSigRef = useRef<string | null>(null);

  const modelUid = embed.modelUid;
  const paintHex = resolvePaintHex(accentHex?.trim() || null, slug);
  const loaded = loadedUid === modelUid;
  const viewerAvailable = detected && !saveData && !loadFailed;
  const showViewer = viewerAvailable && viewMode === "3d";
  // Keep the catalog image visible until the external document has loaded.
  // This avoids replacing a useful poster with a blank, opaque spinner.
  const showPoster = !showViewer || !loaded;
  const isLoading = showViewer && shouldMount && !loaded;
  const showSlowNotice = isLoading && slowLoad;
  const displayColorName = colorName?.trim() || null;
  const stageLabel = `Mô hình 3D xe — Sketchfab: ${embed.modelName}`;
  const stageState = loaded ? "loaded" : loadFailed ? "failed" : slowLoad ? "slow" : shouldMount ? "loading" : "idle";
  const derivedPoster = isDerivedColorImage(posterImage);
  const posterAlt = derivedPoster
    ? displayColorName
      ? `Mẫu xe điện màu ${displayColorName} — ảnh catalog minh họa màu, không phải ảnh chụp chính hãng`
      : "Mẫu xe điện Lạc Việt EV — ảnh catalog minh họa màu"
    : displayColorName
      ? `Mẫu xe điện màu ${displayColorName} — tên màu đang chọn trong cấu hình; ảnh catalog chỉ minh họa và có thể không khớp màu đã chọn hoặc viewer`
      : "Mẫu xe điện Lạc Việt EV — ảnh catalog minh họa";

  useEffect(() => {
    setSaveData(detectSaveData());
    setDetected(true);
  }, []);

  useEffect(() => {
    setLoadedUid(null);
    setLoadFailed(false);
    setSlowLoad(false);
    setShouldMount(false);
    setMountAttempt(0);
    setViewMode("3d");
    lastColorSigRef.current = `${modelUid}:${paintHex}:${displayColorName ?? ""}`;
    lastColorSeqRef.current = colorChangeSeq;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modelUid]);

  // Sketchfab keeps the author's original paint. When a visitor explicitly
  // picks a different exterior color on the same model, reveal the matching
  // catalog color photo immediately instead of leaving the viewer unchanged.
  useEffect(() => {
    const sig = `${modelUid}:${paintHex}:${displayColorName ?? ""}`;
    const seqChanged = colorChangeSeq > 0 && colorChangeSeq !== lastColorSeqRef.current;
    const prevSig = lastColorSigRef.current;
    lastColorSeqRef.current = colorChangeSeq;
    lastColorSigRef.current = sig;
    if (prevSig === null) return;
    if (!prevSig.startsWith(`${modelUid}:`)) return;
    if (seqChanged || prevSig !== sig) {
      setViewMode("photo");
    }
  }, [colorChangeSeq, displayColorName, modelUid, paintHex]);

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
      { rootMargin: SKETCHFAB_MOUNT_ROOT_MARGIN },
    );
    observer.observe(host);
    return () => observer.disconnect();
  }, [detected, saveData, shouldMount, modelUid]);

  // Intent warm-up from the hero "Xem mô hình 3D Sketchfab" link: start the
  // embed when the visitor hovers/focuses/clicks the anchor so the viewer is
  // already loading before smooth scrolling reaches #configurator.
  useEffect(() => {
    if (!detected || saveData || loadFailed) return;
    const handleIntent = (event: Event) => {
      const detail = (event as CustomEvent<{ modelUid?: string } | undefined>).detail;
      if (detail?.modelUid && detail.modelUid !== modelUid) return;
      setShouldMount(true);
    };
    window.addEventListener(SKETCHFAB_WARM_EVENT, handleIntent);
    return () => window.removeEventListener(SKETCHFAB_WARM_EVENT, handleIntent);
  }, [detected, loadFailed, modelUid, saveData]);

  // Idle warm-up: once the page is quiet, load the default 3D viewer in the
  // background so scrolling to or clicking 3D is near-instant. Photo mode,
  // Save-Data and failed attempts opt out; cleanup cancels pending timers.
  useEffect(() => {
    const canWarm = detected && !saveData && viewMode === "3d";
    if (!canWarm || shouldMount || loadFailed) return;
    const warm = () => {
      if (document.visibilityState === "visible" && !loadFailed) setShouldMount(true);
    };
    const idleWindow = window as Window & {
      requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
      cancelIdleCallback?: (handle: number) => void;
    };
    if (typeof idleWindow.requestIdleCallback === "function") {
      const handle = idleWindow.requestIdleCallback(warm, { timeout: SKETCHFAB_IDLE_WARM_TIMEOUT_MS });
      return () => idleWindow.cancelIdleCallback?.(handle);
    }
    const timeout = window.setTimeout(warm, SKETCHFAB_IDLE_WARM_TIMEOUT_MS);
    return () => window.clearTimeout(timeout);
  }, [detected, loadFailed, modelUid, saveData, shouldMount, viewMode]);

  useEffect(() => {
    if (!isLoading) return;
    const slowTimeout = window.setTimeout(() => setSlowLoad(true), SKETCHFAB_SLOW_AFTER_MS);
    const failTimeout = window.setTimeout(() => setLoadFailed(true), SKETCHFAB_FAIL_AFTER_MS);
    return () => {
      window.clearTimeout(slowTimeout);
      window.clearTimeout(failTimeout);
    };
  }, [isLoading, modelUid, mountAttempt]);

  const handleViewModeChange = useCallback((mode: "3d" | "photo") => {
    if (viewMode === mode) return;
    if (mode === "3d") {
      setLoadedUid(null);
      setLoadFailed(false);
      setSlowLoad(false);
      setShouldMount(true);
      setMountAttempt((attempt) => attempt + 1);
    }
    setViewMode(mode);
  }, [viewMode]);

  const handleLoad = useCallback(() => {
    setLoadedUid(modelUid);
    setLoadFailed(false);
    setSlowLoad(false);
  }, [modelUid]);

  const handleError = useCallback(() => {
    setLoadFailed(true);
    setSlowLoad(false);
  }, []);

  const handleRetry = useCallback(() => {
    setLoadedUid(null);
    setLoadFailed(false);
    setSlowLoad(false);
    setShouldMount(true);
    setMountAttempt((attempt) => attempt + 1);
  }, []);

  const handleWarmIntent = useCallback(() => {
    if (!detected || saveData || loadFailed) return;
    setShouldMount(true);
  }, [detected, loadFailed, saveData]);

  const handleStageFocus = useCallback((event: FocusEvent<HTMLDivElement>) => {
    // Only focusing the stage itself warms the viewer; focusing the "Ảnh"
    // toggle inside it must not start a third-party frame before the switch.
    if (event.target === event.currentTarget) handleWarmIntent();
  }, [handleWarmIntent]);

  const handleStageKeyDown = useCallback((event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || saveData) return;
    if (event.key === "Escape" && viewMode === "3d") {
      event.preventDefault();
      handleViewModeChange("photo");
      return;
    }
    if (event.key !== "Enter" && event.key !== " ") return;
    if (viewMode !== "3d") {
      event.preventDefault();
      handleViewModeChange("3d");
      return;
    }
    event.preventDefault();
    if (loadFailed) {
      handleRetry();
      return;
    }
    const iframe = loaded ? hostRef.current?.querySelector("iframe") : null;
    if (iframe) {
      iframe.focus();
    } else {
      setShouldMount(true);
    }
  }, [handleRetry, handleViewModeChange, loadFailed, loaded, saveData, viewMode]);

  return (
    <div
      ref={hostRef}
      role="group"
      aria-label={stageLabel}
      aria-keyshortcuts={saveData ? undefined : viewMode === "3d" ? "Enter Space Escape" : "Enter Space"}
      tabIndex={0}
      onKeyDown={handleStageKeyDown}
      onPointerEnter={handleWarmIntent}
      onFocus={handleStageFocus}
      data-view-mode={saveData ? "photo" : viewMode}
      data-save-data={saveData ? "true" : "false"}
      data-sketchfab-stage-state={stageState}
      className={`relative min-h-[clamp(300px,48dvh,480px)] w-full overflow-hidden rounded-[20px] bg-gradient-to-b from-[#171920] via-[#111216] to-[#09090B] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D01828] ${className}`}
    >
      {/* Rendered during SSR too so React hoists the connections into <head>
          before hydration starts downloading the third-party frame. */}
      <link rel="preconnect" href="https://sketchfab.com" />
      <link rel="preconnect" href="https://static.sketchfab.com" />
      <link rel="dns-prefetch" href="https://media.sketchfab.com" />

      {detected && !saveData ? (
        <div className="absolute left-1/2 top-3 z-30 inline-flex -translate-x-1/2 rounded-full border border-white/15 bg-[#0B0B0C]/80 p-0.5 backdrop-blur-md">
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
          {onSwitchToLocal3D ? (
            <button
              type="button"
              onClick={onSwitchToLocal3D}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold text-[#C9C5BD] transition hover:text-white"
              title="Mở mô hình 3D đổi màu trực tiếp"
            >
              <span>3D màu</span>
            </button>
          ) : null}
        </div>
      ) : null}

      {showViewer && shouldMount ? (
        <div
          className={`absolute inset-0 ${loaded ? "opacity-100" : "pointer-events-none opacity-0"}`}
          inert={!loaded}
        >
          <SketchfabEmbed
            key={`${modelUid}-${mountAttempt}`}
            config={embed}
            loading="eager"
            showResourceHints={false}
            onLoad={handleLoad}
            onError={handleError}
          />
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
            sizes="(max-width: 640px) 90vw, (max-width: 1024px) 60vw, 700px"
          />
        </div>
      ) : null}

      {isLoading && !slowLoad ? (
        <div className="pointer-events-none absolute inset-x-3 top-14 z-20 flex justify-center">
          <div
            role="status"
            aria-live="polite"
            className="flex max-w-full items-center gap-2 rounded-full border border-white/15 bg-[#0B0B0C]/85 px-3 py-2 text-center shadow-lg backdrop-blur-md"
          >
            <span aria-hidden="true" className="h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-white/15 border-t-sky-300 motion-reduce:animate-none" />
            <span className="truncate text-[11px] font-medium text-[#F5F3EE]">Đang kết nối Sketchfab…</span>
            <span className="hidden max-w-[160px] truncate text-[10px] text-[#C9C5BD] sm:inline">{embed.modelName}</span>
          </div>
        </div>
      ) : null}

      {showSlowNotice ? (
        <div className="absolute inset-x-3 bottom-3 z-20 flex justify-center">
          <div
            role="status"
            aria-live="polite"
            className="flex max-w-full flex-wrap items-center justify-center gap-2 rounded-2xl border border-white/15 bg-[#0B0B0C]/90 px-3 py-2 text-center shadow-lg backdrop-blur-md"
          >
            <span className="text-[11px] font-medium text-[#F5F3EE]">Sketchfab tải lâu hơn bình thường.</span>
            <button
              type="button"
              onClick={handleRetry}
              className="inline-flex min-h-11 items-center rounded-full border border-white/20 px-4 text-[11px] font-semibold text-[#F5F3EE] transition hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
            >
              Thử lại
            </button>
            <a
              href={embed.modelUrl}
              target="_blank"
              rel="nofollow noopener noreferrer"
              className="inline-flex min-h-11 items-center px-1 text-[11px] font-semibold text-sky-300 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
            >
              Mở trên Sketchfab
            </a>
          </div>
        </div>
      ) : null}

      {saveData ? (
        <p className="pointer-events-none absolute inset-x-4 bottom-3 z-20 text-center text-[11px] leading-relaxed text-[#C9C5BD]">
          Viewer 3D tạm tắt để tiết kiệm dữ liệu — bạn đang xem ảnh tĩnh.
        </p>
      ) : null}

      {loadFailed && !saveData ? (
        <div
          role="alert"
          className="absolute inset-x-4 bottom-3 z-20 flex flex-wrap items-center justify-center gap-2 rounded-lg border border-white/15 bg-[#0B0B0C]/90 px-3 py-2 text-center text-[11px] leading-relaxed text-[#F5F3EE]"
        >
          <span>
            Không tải được viewer.{" "}
            <a href={embed.modelUrl} target="_blank" rel="nofollow noopener noreferrer" className="text-sky-300 underline-offset-2 hover:underline">
              Mở model trực tiếp trên Sketchfab
            </a>
            .
          </span>
          <button
            type="button"
            onClick={handleRetry}
            className="inline-flex min-h-11 items-center rounded-full border border-white/20 px-4 text-[11px] font-semibold text-[#F5F3EE] transition hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
          >
            Thử lại
          </button>
        </div>
      ) : null}

      {showPoster && !derivedPoster ? (
        <div className="pointer-events-none absolute right-3 top-3 z-20 rounded-full border border-white/15 bg-[#0B0B0C]/80 px-3 py-1 text-[11px] font-medium text-[#F5F3EE] shadow-sm backdrop-blur-md">
          Ảnh catalog
        </div>
      ) : null}

      {displayColorName ? (
        <div aria-live="polite" aria-atomic="true" className="sr-only">
          <span className="sr-only">{`Màu ${displayColorName} — màu cấu hình; viewer Sketchfab giữ màu gốc của tác giả, không đổi theo bộ chọn màu.`}</span>
        </div>
      ) : null}
    </div>
  );
}
