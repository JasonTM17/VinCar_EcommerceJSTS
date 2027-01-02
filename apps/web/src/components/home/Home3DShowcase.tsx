"use client";

import {track} from "@/lib/growth-events";
import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { ArrowUpRight, Box, Calendar, Palette } from "lucide-react";
import { LazyModuleBoundary } from "@/components/common/LazyModuleBoundary";
import { FLAGSHIP_SLUGS, getEditorialVehicle } from "@/lib/car-assets";
import { getShowcaseColorImage } from "@/lib/showcase-images";
import { DEFAULT_PAINT, hasGlbModel } from "@/lib/vehicle-3d";
import { getSketchfabEmbed } from "@/lib/vehicle-embeds";

type ShowcaseColor = { name: string; hex: string };

// Launch palette per model aligned with the seeded catalog colors so every
// swatch resolves to its own matching same-model studio image.
const SHOWCASE_COLORS: Record<string, ShowcaseColor[]> = {
  "lv-sport-gt": [
    { name: "Xanh Lạc Việt Blue", hex: "#003F87" },
    { name: "Đỏ Crimson Red", hex: "#DC2626" },
    { name: "Trắng Brahminy", hex: "#F8FAFC" },
    { name: "Đen Jet Black", hex: "#0F172A" },
    { name: "Xám Titan", hex: "#334155" },
  ],
  "lv-urban-c5": [
    { name: "Xanh Lạc Việt Blue", hex: "#0284C7" },
    { name: "Trắng Brahminy", hex: "#F8FAFC" },
    { name: "Bạc Desat Silver", hex: "#94A3B8" },
    { name: "Đỏ Crimson Red", hex: "#DC2626" },
  ],
  "lv-mini-m4": [
    { name: "Vàng Solar", hex: "#FACC15" },
    { name: "Trắng Brahminy", hex: "#F8FAFC" },
    { name: "Hồng Iris", hex: "#F472B6" },
    { name: "Xanh Lá Zen", hex: "#4ADE80" },
  ],
  "lv-5-suv": [
    { name: "Xanh Rêu (Deep Ocean)", hex: "#14532D" },
    { name: "Trắng Brahminy", hex: "#F8FAFC" },
    { name: "Đen Jet Black", hex: "#0F172A" },
    { name: "Xám Neptune Grey", hex: "#475569" },
    { name: "Đỏ Crimson Red", hex: "#DC2626" },
  ],
  "lv-7-mpv": [
    { name: "Xanh Lạc Việt Blue", hex: "#003F87" },
    { name: "Đen Jet Black", hex: "#0F172A" },
    { name: "Trắng Brahminy", hex: "#F8FAFC" },
    { name: "Xám Neptune Grey", hex: "#475569" },
    { name: "Đỏ Crimson Red", hex: "#DC2626" },
  ],
  "lv-cargo-v9": [
    { name: "Xám Công nghiệp", hex: "#5A5D5E" },
    { name: "Trắng Tiêu chuẩn", hex: "#F8FAFC" },
  ],
};

function ShowcaseStageFallback({ posterImage, alt = "" }: { posterImage?: string; alt?: string }) {
  return (
    <div className="relative min-h-[clamp(300px,48dvh,480px)] w-full overflow-hidden rounded-[20px] bg-gradient-to-b from-[#171920] via-[#111216] to-[#09090B] sm:min-h-[480px]">
      <div aria-busy="true" className="absolute inset-0 flex items-center justify-center p-4 sm:p-6">
        {posterImage ? (
          <img
            src={posterImage}
            alt={alt}
            loading="lazy"
            decoding="async"
            className="h-auto max-h-full w-full object-contain opacity-85"
          />
        ) : (
          <div
            aria-hidden="true"
            className="h-32 w-3/4 max-w-[420px] animate-pulse rounded-2xl bg-white/[0.06] motion-reduce:animate-none"
          />
        )}
      </div>
      <div role="status" className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center px-4">
        <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-[#0B0B0C]/80 px-3 py-1.5 text-[11px] font-medium text-[#F5F3EE] shadow-sm backdrop-blur-md">
          <span
            aria-hidden="true"
            className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/20 border-t-sky-300 motion-reduce:animate-none"
          />
          Đang tải mô hình 3D…
        </span>
      </div>
    </div>
  );
}

function ShowcaseStageError({
  posterImage,
  alt,
  onRetry,
}: {
  posterImage: string;
  alt: string;
  onRetry: () => void;
}) {
  return (
    <div className="relative min-h-[clamp(300px,48dvh,480px)] w-full overflow-hidden rounded-[20px] bg-gradient-to-b from-[#171920] via-[#111216] to-[#09090B] sm:min-h-[480px]">
      <img
        src={posterImage}
        alt={alt}
        loading="lazy"
        decoding="async"
        className="absolute inset-0 h-full w-full object-contain p-4 opacity-60 sm:p-6"
      />
      <div className="absolute inset-0 z-10 flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-sm rounded-2xl border border-white/15 bg-[#0B0B0C]/90 p-4 text-center shadow-lg backdrop-blur-md">
          <p role="alert" className="text-sm font-medium text-[#F5F3EE]">
            Không tải được trình xem 3D.
          </p>
          <p className="mt-1 text-xs leading-relaxed text-[#C9C5BD]">
            Ảnh xem trước vẫn hiển thị. Thử lại để mở mô hình tương tác.
          </p>
          <button
            type="button"
            aria-label="Thử lại tải trình xem 3D"
            onClick={onRetry}
            className="mt-3 inline-flex min-h-11 items-center justify-center rounded-full border border-white/25 px-5 text-xs font-semibold text-[#F5F3EE] transition hover:border-white/50 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B0B0C]"
          >
            Thử lại
          </button>
        </div>
      </div>
    </div>
  );
}

const PaintStage3D = dynamic(
  () => import("@/components/vehicles/PaintStage3D").then((mod) => mod.PaintStage3D),
  { ssr: false, loading: () => <ShowcaseStageFallback /> },
);

export function Home3DShowcase() {
  const stageRef = useRef<HTMLDivElement>(null);
  const [stageRequested, setStageRequested] = useState(false);
  const capableSlugs = useMemo(
    () => FLAGSHIP_SLUGS.filter((slug) => hasGlbModel(slug) || getSketchfabEmbed(slug) !== null),
    [],
  );
  const [activeSlug, setActiveSlug] = useState<string>(capableSlugs[0] ?? "lv-sport-gt");
  const colors = SHOWCASE_COLORS[activeSlug] ?? [{ name: "Mặc định", hex: DEFAULT_PAINT[activeSlug] ?? "#B91C1C" }];
  const [colorIndex, setColorIndex] = useState(0);
  const [colorChangeSeq, setColorChangeSeq] = useState(0);

  const activeColor = colors[Math.min(colorIndex, colors.length - 1)];
  const editorial = getEditorialVehicle(activeSlug);
  const displayName = editorial?.displayName ?? activeSlug;
  const categoryLabel = editorial?.posterCategoryLabel ?? "";
  const posterImage =
    getShowcaseColorImage(activeSlug, activeColor) ??
    editorial?.heroTransparent ??
    `/assets/cars/hero-transparent/${activeSlug}.webp`;
  const posterAlt = `${displayName} — ảnh xem trước mô hình 3D`;
  const activeEmbed = getSketchfabEmbed(activeSlug);

  useEffect(() => {
    if (!stageRequested) return;
    for (const color of SHOWCASE_COLORS[activeSlug] ?? []) {
      const url = getShowcaseColorImage(activeSlug, color);
      if (!url) continue;
      const image = new Image();
      image.src = url;
    }
  }, [activeSlug, stageRequested]);

  useEffect(() => {
    const host = stageRef.current;
    if (!host) return;
    if (!("IntersectionObserver" in window)) {
      setStageRequested(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        setStageRequested(true);
      },
      { rootMargin: "320px 0px" },
    );
    observer.observe(host);
    return () => observer.disconnect();
  }, []);

  const selectSlug = (slug: string) => {
    setActiveSlug(slug);
    setColorIndex(0);
    setColorChangeSeq(0);
  };

  if (capableSlugs.length === 0) return null;

  return (
    <section
      id="showroom-3d"
      className="relative overflow-hidden bg-[#09090B] px-4 py-20 text-white sm:px-6 lg:px-8 lg:py-28 scroll-mt-16 lg:scroll-mt-[7rem]"
    >
      {/* Ambient glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-40"
        style={{
          background: `radial-gradient(ellipse 80% 60% at 50% 40%, ${activeColor.hex}14 0%, transparent 70%)`,
        }}
      />

      <div className="relative mx-auto max-w-[1280px]">
        {/* Section header */}
        <div className="mb-10 flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <span className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.25em] text-[#FF8A8A]">
              <Box className="h-3.5 w-3.5" />
              Showroom 3D tương tác
            </span>
            <h2 className="mt-3 font-display text-3xl font-medium leading-tight sm:text-4xl lg:text-5xl">
              {activeEmbed ? "Xoay 360° · Viewer Sketchfab" : "Xoay 360° · Đổi màu trực tiếp"}
              <span className="mt-1 block font-light text-white/60">Trải nghiệm xe trước khi đến showroom</span>
            </h2>
            <p className="mt-3 max-w-2xl text-sm leading-relaxed text-white/70">
              {activeEmbed
                ? "Mở viewer để xoay và thu phóng model của tác giả. Màu chọn cập nhật cấu hình và ảnh catalog khi có file riêng; viewer Sketchfab luôn giữ màu gốc."
                : "Kéo chuột để xoay mô hình 3D, cuộn để thu phóng. Chọn màu sơn và cảm nhận diện mạo chiếc xe điện của bạn ngay trên trình duyệt — không cần cài đặt."}
            </p>
          </div>

          <Link
            href="/vehicles"
            className="inline-flex shrink-0 items-center gap-2 rounded-full border border-white/20 px-5 py-2.5 text-xs font-semibold text-white/80 transition hover:border-white/40 hover:bg-white/5 hover:text-white"
          >
            Xem tất cả dòng xe
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {/* Vehicle selector tabs */}
        <div className="mb-8 flex flex-wrap gap-2">
          {capableSlugs.map((slug) => {
            const ed = getEditorialVehicle(slug);
            const active = slug === activeSlug;
            return (
              <button
                key={slug}
                type="button"
                onClick={() => {selectSlug(slug);track("showroom_3d_open",{model:slug})}}
                aria-pressed={active}
                className={
                  active
                    ? "rounded-full bg-white px-4 py-2 text-xs font-semibold text-slate-950 transition"
                    : "rounded-full border border-white/20 px-4 py-2 text-xs font-medium text-white/70 transition hover:border-white/40 hover:bg-white/5 hover:text-white"
                }
              >
                {ed?.posterTitle ?? slug}
              </button>
            );
          })}
        </div>

        {/* 3D stage + info panel */}
        <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-12">
          {/* 3D stage */}
          <div ref={stageRef} className="lg:col-span-7">
            {stageRequested ? (
              <LazyModuleBoundary
                key={activeSlug}
                fallback={(retry) => (
                  <ShowcaseStageError posterImage={posterImage} alt={posterAlt} onRetry={retry} />
                )}
              >
                <PaintStage3D
                  key={activeSlug}
                  slug={activeSlug}
                  accentHex={activeColor.hex}
                  colorName={activeColor.name}
                  colorChangeSeq={colorChangeSeq}
                  posterImage={posterImage}
                  className="min-h-[380px] w-full sm:min-h-[480px]"
                  imageClassName="h-auto w-full object-contain drop-shadow-[0_20px_40px_rgba(0,0,0,0.5)]"
                />
              </LazyModuleBoundary>
            ) : (
              <ShowcaseStageFallback posterImage={posterImage} alt={posterAlt} />
            )}
          </div>

          {/* Info + color picker + CTAs */}
          <div className="flex flex-col gap-6 lg:col-span-5">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-white/65">{categoryLabel}</p>
              <h3 className="mt-2 font-display text-2xl font-medium sm:text-3xl">{displayName}</h3>
              {editorial && (
                <p className="mt-2 text-sm leading-relaxed text-white/70">{editorial.posterSummary}</p>
              )}
            </div>

            {/* Quick specs */}
            {editorial && (
              <div className="grid grid-cols-3 gap-3 border-y border-white/10 py-4">
                <div>
                  <p className="text-xl font-bold tabular-nums">{editorial.rangeKm}</p>
                  <p className="mt-0.5 text-[10px] uppercase tracking-wider text-white/65">km cự ly</p>
                </div>
                <div>
                  <p className="text-xl font-bold tabular-nums">{editorial.powerHp}</p>
                  <p className="mt-0.5 text-[10px] uppercase tracking-wider text-white/65">HP công suất</p>
                </div>
                <div>
                  <p className="text-xl font-bold tabular-nums">{editorial.passengerCapacity}</p>
                  <p className="mt-0.5 text-[10px] uppercase tracking-wider text-white/65">chỗ ngồi</p>
                </div>
              </div>
            )}

            {/* Color swatches */}
            <div>
              <p className="mb-3 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-white/70">
                <Palette className="h-3.5 w-3.5" />
                {activeEmbed ? "Màu cấu hình" : "Màu ngoại thất"} — {activeColor.name}
              </p>
              <div className="flex flex-wrap gap-3">
                {colors.map((color, index) => (
                  <button
                    key={color.hex}
                    type="button"
                    onClick={() => {
                      setColorIndex(index);
                      setColorChangeSeq((seq) => seq + 1);
                    }}
                    aria-label={`Màu ${color.name}`}
                    aria-pressed={index === colorIndex}
                    title={color.name}
                    className={`h-11 w-11 rounded-full border-2 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2 focus-visible:ring-offset-[#09090B] ${
                      index === colorIndex
                        ? "scale-110 border-white shadow-[0_0_16px_rgba(255,255,255,0.3)]"
                        : "border-white/20 hover:scale-105 hover:border-white/50"
                    }`}
                    style={{ backgroundColor: color.hex }}
                  />
                ))}
              </div>
              {activeEmbed ? (
                <p className="mt-3 text-[11px] leading-relaxed text-white/65">
                  Chọn màu để xem ngay ảnh theo đúng màu sơn hoặc bấm “3D màu” trên khung xem để xoay mô hình 3D đổi màu trực tiếp. Viewer Sketchfab giữ màu gốc của tác giả.
                </p>
              ) : null}
            </div>

            {/* CTAs */}
            <div className="flex flex-wrap gap-3">
              <Link
                href={`/vehicles/${activeSlug}`}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-full bg-white px-6 py-3 text-xs font-bold text-slate-950 transition hover:bg-white/90"
              >
                Cấu hình chi tiết
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
              <Link
                href={`/test-drive?model=${activeSlug}`}
                className="inline-flex items-center justify-center gap-2 rounded-full border border-white/25 px-6 py-3 text-xs font-semibold text-white/80 transition hover:border-white/50 hover:bg-white/5 hover:text-white"
              >
                <Calendar className="h-3.5 w-3.5" />
                Đăng ký lái thử
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
