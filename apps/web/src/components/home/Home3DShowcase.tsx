"use client";

import {track} from "@/lib/growth-events";
import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Box, Calendar, Palette } from "lucide-react";
import { PaintStage3D } from "@/components/vehicles/PaintStage3D";
import { FLAGSHIP_SLUGS, getEditorialVehicle } from "@/lib/car-assets";
import { DEFAULT_PAINT, hasGlbModel } from "@/lib/vehicle-3d";
import { getSketchfabEmbed, hasSketchfabEmbed } from "@/lib/vehicle-embeds";

type ShowcaseColor = { name: string; hex: string };

// Curated launch palette per model — mirrors the seeded exterior colors so the
// homepage preview matches what the full configurator offers.
const SHOWCASE_COLORS: Record<string, ShowcaseColor[]> = {
  "lv-sport-gt": [
    { name: "Đỏ Crimson", hex: "#B91C1C" },
    { name: "Vàng Solar", hex: "#FACC15" },
    { name: "Trắng Brahminy", hex: "#F8FAFC" },
    { name: "Đen Jet Black", hex: "#0F172A" },
  ],
  "lv-urban-c5": [
    { name: "Xanh Lạc Việt", hex: "#0284C7" },
    { name: "Trắng Brahminy", hex: "#F8FAFC" },
    { name: "Bạc Desat Silver", hex: "#94A3B8" },
    { name: "Đỏ Crimson", hex: "#DC2626" },
  ],
  "lv-mini-m4": [
    { name: "Be Sandy", hex: "#D4C5A9" },
    { name: "Vàng Solar", hex: "#FACC15" },
    { name: "Hồng Iris", hex: "#F472B6" },
    { name: "Xanh Zen", hex: "#4ADE80" },
  ],
  "lv-5-suv": [
    { name: "Xanh Deep Ocean", hex: "#1E3A5F" },
    { name: "Trắng Brahminy", hex: "#F8FAFC" },
    { name: "Đen Jet Black", hex: "#0F172A" },
    { name: "Xám Neptune", hex: "#475569" },
  ],
  "lv-7-mpv": [
    { name: "Xám Stealth", hex: "#3E5560" },
    { name: "Xanh Deep Ocean", hex: "#14532D" },
    { name: "Đỏ Crimson", hex: "#DC2626" },
    { name: "Xám Neptune", hex: "#475569" },
  ],
  "lv-cargo-v9": [
    { name: "Xám Cargo", hex: "#64686B" },
    { name: "Trắng Brahminy", hex: "#F8FAFC" },
    { name: "Xanh Lạc Việt", hex: "#003F87" },
  ],
};

export function Home3DShowcase() {
  const capableSlugs = useMemo(
    () => FLAGSHIP_SLUGS.filter((slug) => hasGlbModel(slug) || hasSketchfabEmbed(slug)),
    [],
  );
  const [activeSlug, setActiveSlug] = useState<string>(capableSlugs[0] ?? "lv-sport-gt");
  const colors = SHOWCASE_COLORS[activeSlug] ?? [{ name: "Mặc định", hex: DEFAULT_PAINT[activeSlug] ?? "#B91C1C" }];
  const [colorIndex, setColorIndex] = useState(0);

  const activeColor = colors[Math.min(colorIndex, colors.length - 1)];
  const editorial = getEditorialVehicle(activeSlug);
  const displayName = editorial?.displayName ?? activeSlug;
  const categoryLabel = editorial?.posterCategoryLabel ?? "";
  const posterImage = editorial?.heroTransparent ?? `/assets/cars/hero-transparent/${activeSlug}.webp`;
  const activeEmbed = getSketchfabEmbed(activeSlug);

  const selectSlug = (slug: string) => {
    setActiveSlug(slug);
    setColorIndex(0);
  };

  if (capableSlugs.length === 0) return null;

  return (
    <section
      id="showroom-3d"
      className="relative overflow-hidden bg-[#09090B] px-4 py-20 text-white sm:px-6 lg:px-8 lg:py-28 scroll-mt-16"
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
          <div className="lg:col-span-7">
            <PaintStage3D
              key={activeSlug}
              slug={activeSlug}
              accentHex={activeColor.hex}
              colorName={activeColor.name}
              posterImage={posterImage}
              className="min-h-[380px] w-full sm:min-h-[480px]"
              imageClassName="h-auto w-full object-contain drop-shadow-[0_20px_40px_rgba(0,0,0,0.5)]"
            />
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
                    onClick={() => setColorIndex(index)}
                    aria-label={`Màu ${color.name}`}
                    aria-pressed={index === colorIndex}
                    title={color.name}
                    className={`h-10 w-10 rounded-full border-2 transition-all ${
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
                  Viewer không đổi màu theo lựa chọn. Ảnh catalog chỉ khớp màu khi có file riêng cho màu đó.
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
