"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { HERO_IMAGES, type VehicleAssetSlug } from "@/lib/car-assets";

export type HeroSlideCta = { label: string; href: string };

export type HeroSlide = {
  eyebrow: string;
  title: string;
  subtitle: string;
  description: string;
  vehicleSlug: VehicleAssetSlug;
  image: string;
  primaryCta?: HeroSlideCta;
  secondaryCta?: HeroSlideCta;
};

export type HeroPosterSliderProps = {
  slides?: HeroSlide[];
  autoplay?: boolean;
  intervalMs?: number;
  ariaLabel?: string;
  className?: string;
};

export const DEFAULT_HERO_SLIDES: HeroSlide[] = [
  {
    eyebrow: "C-SUV • Thiết kế cùng Torino Design",
    title: "VINFAST VF 7",
    subtitle: "Bức phá đam mê",
    description: "Crossover điện 349 mã lực, dẫn động AWD, công nghệ an toàn ADAS cấp độ cao.",
    vehicleSlug: "vf-7",
    image: HERO_IMAGES["vf-7"].src,
    primaryCta: { label: "Đặt cọc VF 7", href: "/configurator?model=vf-7" },
    secondaryCta: { label: "Khám phá chi tiết", href: "/vehicles/vf-7" },
  },
  {
    eyebrow: "E-SUV • Đẳng cấp doanh nhân",
    title: "VINFAST VF 9",
    subtitle: "Rộng rỗi cho mọi hành trình",
    description: "Không gian 3 hàng ghế, tầm vận hành dài và trải nghiệm thư giọng trên xa lộ.",
    vehicleSlug: "vf-9",
    image: HERO_IMAGES["vf-9"].src,
    primaryCta: { label: "Đặt cọc VF 9", href: "/configurator?model=vf-9" },
    secondaryCta: { label: "Khám phá chi tiết", href: "/vehicles/vf-9" },
  },
  {
    eyebrow: "C-SUV • Ngôn ngữ thiết kế mới",
    title: "VINFAST VF 6",
    subtitle: "Tinh tế mỗi ngày",
    description: "Thiết kế đương đại, vận hành êm ái cho di chuyển trong đô thị.",
    vehicleSlug: "vf-6",
    image: HERO_IMAGES["vf-6"].src,
    primaryCta: { label: "Đặt cọc VF 6", href: "/configurator?model=vf-6" },
    secondaryCta: { label: "Khám phá chi tiết", href: "/vehicles/vf-6" },
  },
  {
    eyebrow: "A-SUV • Trẻ trung năng động",
    title: "VINFAST VF 5 PLUS",
    subtitle: "Cân bằng cho cuộc sống",
    description: "Nhỏ gọn, linh hoạt, đầy đủ công nghệ cho người dùng đô thị hiện đại.",
    vehicleSlug: "vf-5-plus",
    image: HERO_IMAGES["vf-5-plus"].src,
    primaryCta: { label: "Đặt cọc VF 5 Plus", href: "/configurator?model=vf-5-plus" },
    secondaryCta: { label: "Khám phá chi tiết", href: "/vehicles/vf-5-plus" },
  },
  {
    eyebrow: "MINI SUV • Cho phố thị",
    title: "VINFAST VF 3",
    subtitle: "Lái phố linh hoạt",
    description: "Cá tính, thực dụng, sạc nhanh tiện lợi cho mọi nhu cầu nội đô.",
    vehicleSlug: "vf-3",
    image: HERO_IMAGES["vf-3"].src,
    primaryCta: { label: "Đặt cọc VF 3", href: "/configurator?model=vf-3" },
    secondaryCta: { label: "Khám phá chi tiết", href: "/vehicles/vf-3" },
  },
  {
    eyebrow: "XE THƯƠNG MẠI ĐIỆN",
    title: "VINFAST VF CARGO",
    subtitle: "Vận tải điện cho doanh nghiệp",
    description: "Tải trọng linh hoạt, chi phí vận hành thấp, thân thiện môi trường.",
    vehicleSlug: "vf-cargo",
    image: HERO_IMAGES["vf-cargo"].src,
    primaryCta: { label: "Đặt cọc VF Cargo", href: "/configurator?model=vf-cargo" },
    secondaryCta: { label: "Khám phá chi tiết", href: "/vehicles/vf-cargo" },
  },
];

const NAV_BUTTON =
  "flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00B4D8] focus-visible:ring-offset-2 focus-visible:ring-offset-[#071326]";

const CTA_PRIMARY =
  "inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#003F87] px-7 text-sm font-bold text-white shadow-lg transition-colors hover:bg-[#002D62] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00B4D8] focus-visible:ring-offset-2 focus-visible:ring-offset-[#071326]";

const CTA_SECONDARY =
  "inline-flex min-h-11 items-center rounded-lg border-2 border-white/40 px-6 text-sm font-bold text-white transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00B4D8] focus-visible:ring-offset-2 focus-visible:ring-offset-[#071326]";

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return reduced;
}

export function HeroPosterSlider({
  slides = DEFAULT_HERO_SLIDES,
  autoplay = true,
  intervalMs = 6500,
  ariaLabel = "Dòng xe VinFast",
  className = "",
}: HeroPosterSliderProps) {
  const count = slides.length;
  const [index, setIndex] = useState(0);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [userPaused, setUserPaused] = useState(false);
  const reducedMotion = usePrefersReducedMotion();

  const goTo = useCallback(
    (target: number) => setIndex(((target % count) + count) % count),
    [count],
  );
  const goNext = useCallback(() => goTo(index + 1), [goTo, index]);
  const goPrev = useCallback(() => goTo(index - 1), [goTo, index]);

  const autoplayOn = autoplay && !userPaused && !reducedMotion && !hovered && !focused && count > 1;

  useEffect(() => {
    if (!autoplayOn) return;
    const timer = window.setTimeout(() => setIndex((i) => (i + 1) % count), intervalMs);
    return () => window.clearTimeout(timer);
  }, [autoplayOn, intervalMs, count, index]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (count < 2) return;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      goPrev();
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      goNext();
    } else if (event.key === "Home") {
      event.preventDefault();
      goTo(0);
    } else if (event.key === "End") {
      event.preventDefault();
      goTo(count - 1);
    }
  };

  if (count === 0) return null;
  const active = slides[index];

  return (
    <section
      aria-roledescription="carousel"
      aria-label={ariaLabel}
      onKeyDown={handleKeyDown}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}
      className={`relative isolate overflow-hidden bg-[#071326] text-white ${className}`}
    >
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(0,180,216,0.18),transparent_55%)]"
      />
      <div
        aria-hidden="true"
        className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-black/40 to-transparent"
      />

      <div className="relative mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="relative min-h-[660px] sm:min-h-[600px] lg:min-h-[640px]">
          {slides.map((slide, slideIndex) => {
            const isActive = slideIndex === index;
            return (
              <div
                key={`${slide.vehicleSlug}-${slideIndex}`}
                role="group"
                aria-roledescription="slide"
                aria-label={`Slide ${slideIndex + 1} / ${count}`}
                aria-hidden={!isActive}
                inert={!isActive}
                className={`absolute inset-0 flex flex-col justify-center gap-6 lg:grid lg:grid-cols-2 lg:items-center lg:gap-10 ${
                  isActive ? "z-10 opacity-100" : "pointer-events-none z-0 opacity-0"
                } ${reducedMotion ? "" : "transition-opacity duration-700"}`}
              >
                <div className="max-w-xl pt-10 lg:pt-0">
                  <p className="mb-4 inline-flex items-center gap-2 rounded border border-[#00B4D8]/30 bg-[#003F87]/40 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-[#00B4D8]">
                    <span aria-hidden="true" className="h-2 w-2 rounded-full bg-[#00B4D8]" />
                    {slide.eyebrow}
                  </p>
                  <h2 className="text-4xl font-extrabold leading-none tracking-tight sm:text-6xl">
                    {slide.title}
                  </h2>
                  <p className="mt-3 text-lg font-semibold tracking-wide text-[#00B4D8] sm:text-2xl">
                    {slide.subtitle}
                  </p>
                  <p className="mt-4 text-sm leading-relaxed text-slate-300 sm:text-base">
                    {slide.description}
                  </p>
                  {(slide.primaryCta || slide.secondaryCta) && (
                    <div className="mt-8 flex flex-wrap items-center gap-4">
                      {slide.primaryCta && (
                        <Link href={slide.primaryCta.href} className={CTA_PRIMARY}>
                          {slide.primaryCta.label}
                          <span aria-hidden="true" className="material-symbols-outlined text-lg">
                            arrow_forward
                          </span>
                        </Link>
                      )}
                      {slide.secondaryCta && (
                        <Link href={slide.secondaryCta.href} className={CTA_SECONDARY}>
                          {slide.secondaryCta.label}
                        </Link>
                      )}
                    </div>
                  )}
                </div>

                <div className="relative h-44 sm:h-56 lg:h-[400px]">
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 bottom-2 h-16 bg-[radial-gradient(ellipse_at_center,rgba(0,180,216,0.25),transparent_70%)]"
                  />
                  <Image
                    src={slide.image}
                    alt=""
                    fill
                    priority={slideIndex === 0}
                    sizes="(min-width: 1024px) 50vw, 100vw"
                    className="object-contain object-center drop-shadow-2xl"
                  />
                </div>
              </div>
            );
          })}
        </div>

        <div className="flex items-center gap-2 border-t border-white/10 pb-6 pt-4">
          <button type="button" onClick={goPrev} aria-label="Slide trước" className={NAV_BUTTON}>
            <span aria-hidden="true" className="material-symbols-outlined">
              chevron_left
            </span>
          </button>
          <button type="button" onClick={goNext} aria-label="Slide sau" className={NAV_BUTTON}>
            <span aria-hidden="true" className="material-symbols-outlined">
              chevron_right
            </span>
          </button>

          <div className="flex flex-1 items-center justify-center gap-1">
            {slides.map((slide, slideIndex) => (
              <button
                key={`${slide.vehicleSlug}-dot-${slideIndex}`}
                type="button"
                onClick={() => goTo(slideIndex)}
                aria-label={`Chuyển đến slide ${slideIndex + 1}: ${slide.title}`}
                aria-current={slideIndex === index ? "true" : undefined}
                className="flex h-11 w-11 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00B4D8] focus-visible:ring-offset-2 focus-visible:ring-offset-[#071326]"
              >
                <span
                  aria-hidden="true"
                  className={`block h-1.5 rounded-full transition-all ${
                    slideIndex === index ? "w-7 bg-[#00B4D8]" : "w-3 bg-white/40 hover:bg-white/70"
                  }`}
                />
              </button>
            ))}
          </div>

          {count > 1 && (
            <button
              type="button"
              onClick={() => setUserPaused((paused) => !paused)}
              aria-pressed={userPaused}
              aria-label={userPaused ? "Bật tự động chuyển slide" : "Tạm dừng tự động chuyển slide"}
              className={NAV_BUTTON}
            >
              <span aria-hidden="true" className="material-symbols-outlined">
                {userPaused ? "play_arrow" : "pause"}
              </span>
            </button>
          )}
        </div>
      </div>

      <p className="sr-only" aria-live="polite">
        {`Slide ${index + 1} / ${count}: ${active?.title ?? ""}`}
      </p>
    </section>
  );
}
