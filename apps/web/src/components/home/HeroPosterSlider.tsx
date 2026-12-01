"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw, X, ZoomIn, ZoomOut } from "lucide-react";
import { apiFetch, type Vehicle } from "@/lib/api";
import { EDITORIAL_VEHICLES, FLAGSHIP_SLUGS } from "@/lib/car-assets";
import { isLightBg, PosterSlide, type HeroPosterVehicle } from "./PosterSlide";
import "./HeroPosterSlider.css";

const DEFAULT_PRICES: Record<string, string> = {
  "vf-7": "850000000",
  "vf-5-plus": "468000000",
  "vf-3": "240000000",
  "vf-6": "675000000",
  "vf-9": "1566000000",
  "vf-cargo": "245000000",
};

function buildInitialSlides(): HeroPosterVehicle[] {
  return FLAGSHIP_SLUGS.map((slug) => {
    const ed = EDITORIAL_VEHICLES[slug];
    return {
      slug,
      name: ed.displayName,
      posterTitle: ed.posterTitle,
      posterCategoryLabel: ed.posterCategoryLabel,
      posterSummary: ed.posterSummary,
      bgColor: ed.bgColor,
      bgColorDark: ed.bgColorDark,
      heroImage: ed.heroTransparent,
      basePriceVnd: DEFAULT_PRICES[slug] ?? "500000000",
      passengerCapacity: ed.passengerCapacity,
      rangeKm: ed.rangeKm,
      powerHp: ed.powerHp,
      accelerationSec: ed.accelerationSec,
    };
  });
}

const SLIDE_MS = 6000;

export function HeroPosterSlider() {
  const router = useRouter();
  const [vehicles, setVehicles] = useState<HeroPosterVehicle[]>(() => buildInitialSlides());
  const [idx, setIdx] = useState(0);
  const [hover, setHover] = useState(false);
  const [paused, setPaused] = useState(false);
  const [draggingHero, setDraggingHero] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);

  const dockRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [thumbStyle, setThumbStyle] = useState<{ left: number; width: number }>({ left: 0, width: 0 });
  const dockScrubRef = useRef(false);

  const heroDragRef = useRef<{ active: boolean; startX: number; lastDx: number; moved: boolean }>({
    active: false,
    startX: 0,
    lastDx: 0,
    moved: false,
  });
  const suppressClickRef = useRef(false);
  const wheelLockRef = useRef(0);

  const [inspectOpen, setInspectOpen] = useState(false);
  const [inspectZoom, setInspectZoom] = useState(1);
  const [inspectOffset, setInspectOffset] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ active: boolean; sx: number; sy: number; ox: number; oy: number }>({
    active: false,
    sx: 0,
    sy: 0,
    ox: 0,
    oy: 0,
  });

  const sectionRef = useRef<HTMLElement | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    setReducedMotion(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    let alive = true;
    apiFetch<{ data: Vehicle[] }>("/vehicles?limit=50")
      .then((res) => {
        if (!alive || !Array.isArray(res?.data)) return;
        const bySlug = new Map(res.data.map((v) => [v.slug, v]));
        setVehicles((curr) =>
          curr.map((slide) => {
            const live = bySlug.get(slide.slug);
            if (!live) return slide;
            const lowestTrim = live.trims[0];
            const maxRange = Math.max(slide.rangeKm, ...live.trims.map((t) => t.rangeKm || 0));
            return {
              ...slide,
              basePriceVnd: lowestTrim?.basePriceVnd ?? slide.basePriceVnd,
              rangeKm: maxRange,
              passengerCapacity: live.seats || slide.passengerCapacity,
            };
          }),
        );
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const n = vehicles.length;
  const go = useCallback((i: number) => n && setIdx(((i % n) + n) % n), [n]);

  const isAutoPaused = paused || hover || inspectOpen || draggingHero || reducedMotion;

  useEffect(() => {
    if (!n || isAutoPaused) return;
    const t = window.setTimeout(() => go(idx + 1), SLIDE_MS);
    return () => window.clearTimeout(t);
  }, [idx, n, isAutoPaused, go]);

  const syncThumb = useCallback(() => {
    const btn = itemRefs.current[idx];
    if (!btn) return;
    setThumbStyle({ left: btn.offsetLeft, width: btn.offsetWidth });
  }, [idx]);

  useLayoutEffect(() => {
    syncThumb();
    const ro = new ResizeObserver(syncThumb);
    if (dockRef.current) ro.observe(dockRef.current);
    window.addEventListener("resize", syncThumb);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", syncThumb);
    };
  }, [syncThumb, vehicles.length]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (inspectOpen) {
        if (e.key === "Escape") setInspectOpen(false);
        if (e.key === "+" || e.key === "=") setInspectZoom((z) => Math.min(2.6, Number((z + 0.25).toFixed(2))));
        if (e.key === "-") setInspectZoom((z) => Math.max(1, Number((z - 0.25).toFixed(2))));
        return;
      }
      if (e.key === "ArrowRight") go(idx + 1);
      if (e.key === "ArrowLeft") go(idx - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [idx, go, inspectOpen]);

  useEffect(() => {
    if (inspectZoom <= 1) setInspectOffset({ x: 0, y: 0 });
  }, [inspectZoom]);

  const handleHeroPointerDown = useCallback((e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const target = e.target as HTMLElement | null;
    if (target?.closest(".ps-glide-wrap, .ps-edge-arrow, .ps-actions")) return;
    heroDragRef.current = { active: true, startX: e.clientX, lastDx: 0, moved: false };
    suppressClickRef.current = false;
  }, []);

  const handleHeroPointerMove = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (heroDragRef.current.active && sectionRef.current) {
        const dx = e.clientX - heroDragRef.current.startX;
        heroDragRef.current.lastDx = dx;
        if (Math.abs(dx) > 8) {
          heroDragRef.current.moved = true;
          suppressClickRef.current = true;
          setDraggingHero(true);
          const damped = Math.max(-160, Math.min(160, dx * 0.55));
          sectionRef.current.style.setProperty("--drag-x", `${damped.toFixed(1)}px`);
        }
        return;
      }
      if (reducedMotion || e.pointerType === "touch" || !sectionRef.current) return;
      const rect = sectionRef.current.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
      const sx = ((e.clientX - rect.left) / rect.width) * 100;
      const sy = ((e.clientY - rect.top) / rect.height) * 100;

      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(() => {
        if (!sectionRef.current) return;
        sectionRef.current.style.setProperty("--px", nx.toFixed(3));
        sectionRef.current.style.setProperty("--py", ny.toFixed(3));
        sectionRef.current.style.setProperty("--spot-x", `${Math.max(20, Math.min(80, sx)).toFixed(1)}%`);
        sectionRef.current.style.setProperty("--spot-y", `${Math.max(18, Math.min(72, sy)).toFixed(1)}%`);
      });
    },
    [reducedMotion],
  );

  const finishHeroDrag = useCallback(() => {
    if (!heroDragRef.current.active) return;
    const { lastDx, moved } = heroDragRef.current;
    heroDragRef.current.active = false;
    setDraggingHero(false);
    if (sectionRef.current) {
      sectionRef.current.style.setProperty("--drag-x", "0px");
    }
    if (moved && Math.abs(lastDx) > 52) {
      go(idx + (lastDx < 0 ? 1 : -1));
    }
    if (moved) {
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 60);
    }
  }, [go, idx]);

  const handleHeroPointerLeave = useCallback(() => {
    finishHeroDrag();
    setHover(false);
    if (!sectionRef.current) return;
    sectionRef.current.style.setProperty("--px", "0");
    sectionRef.current.style.setProperty("--py", "0");
    sectionRef.current.style.setProperty("--spot-x", "54%");
    sectionRef.current.style.setProperty("--spot-y", "44%");
  }, [finishHeroDrag]);

  const handleHeroWheel = useCallback(
    (e: React.WheelEvent<HTMLElement>) => {
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY) || Math.abs(e.deltaX) < 28) return;
      const now = Date.now();
      if (now - wheelLockRef.current < 550) return;
      wheelLockRef.current = now;
      go(idx + (e.deltaX > 0 ? 1 : -1));
    },
    [go, idx],
  );

  const scrubDockAt = useCallback(
    (clientX: number) => {
      for (let i = 0; i < itemRefs.current.length; i++) {
        const el = itemRefs.current[i];
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (clientX >= r.left && clientX <= r.right) {
          if (i !== idx) go(i);
          break;
        }
      }
    },
    [go, idx],
  );

  useEffect(() => {
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const cur = vehicles[idx];
  const light = cur ? isLightBg(cur.bgColor) : false;

  useEffect(() => {
    window.dispatchEvent(new CustomEvent("hero-tone", { detail: { light } }));
    return () => {
      window.dispatchEvent(new CustomEvent("hero-tone", { detail: { light: null } }));
    };
  }, [light]);

  const openInspector = useCallback(() => {
    if (suppressClickRef.current) return;
    setInspectZoom(1.2);
    setInspectOffset({ x: 0, y: 0 });
    setInspectOpen(true);
  }, []);

  if (!cur) return <section className="ps-hero" style={{ background: "#0B0B0C" }} />;

  const vars = {
    "--poster-bg": cur.bgColor,
    "--poster-bg-dark": cur.bgColorDark,
    "--poster-ink": light ? "#141414" : "#F5F3EE",
    "--poster-line": light ? "rgba(20,20,20,0.22)" : "rgba(255,255,255,0.18)",
    "--poster-watermark": light ? "rgba(20,20,20,0.08)" : "rgba(255,255,255,0.075)",
    "--poster-scrim": light ? "0.22" : "1",
    "--slide-duration": `${SLIDE_MS}ms`,
    backgroundColor: light ? cur.bgColorDark : "#08090B",
    backgroundImage: light
      ? `radial-gradient(ellipse 68% 58% at var(--spot-x, 54%) var(--spot-y, 44%), color-mix(in srgb, ${cur.bgColor} 88%, white 12%) 0%, ${cur.bgColor} 52%, ${cur.bgColorDark} 100%)`
      : `radial-gradient(ellipse 62% 52% at var(--spot-x, 54%) var(--spot-y, 42%), color-mix(in srgb, ${cur.bgColor} 78%, white 10%) 0%, color-mix(in srgb, ${cur.bgColorDark} 86%, ${cur.bgColor} 14%) 52%, #07080A 100%)`,
  } as CSSProperties;

  const nextIdx = n > 1 ? (idx + 1) % n : -1;
  const prevIdx = n > 1 ? (idx - 1 + n) % n : -1;

  return (
    <>
      <section
        ref={sectionRef}
        data-light={light ? "true" : undefined}
        className={`ps-hero${isAutoPaused ? " is-paused" : ""}${draggingHero ? " is-dragging" : ""}`}
        style={vars}
        aria-roledescription="carousel"
        aria-label="Các mẫu xe Lạc Việt EV"
        onMouseEnter={() => setHover(true)}
        onMouseLeave={handleHeroPointerLeave}
        onPointerDown={handleHeroPointerDown}
        onPointerMove={handleHeroPointerMove}
        onPointerUp={finishHeroDrag}
        onPointerCancel={finishHeroDrag}
        onWheel={handleHeroWheel}
      >
        {vehicles.map((v, i) => (
          <PosterSlide
            key={v.slug}
            vehicle={v}
            isActive={i === idx}
            isPrev={i === prevIdx}
            isFirst={i === 0}
            shouldLoadImage={i === idx || i === nextIdx || i === prevIdx}
            onDetail={() => router.push(`/vehicles/${v.slug}`)}
            onTestDrive={() => router.push(`/test-drive?model=${v.slug}`)}
            onInspect={openInspector}
          />
        ))}

        <button
          type="button"
          className="ps-edge-arrow is-left"
          onClick={() => go(idx - 1)}
          aria-label="Lướt sang xe trước"
          title="Lướt sang xe trước (←)"
        >
          <ChevronLeft size={18} />
        </button>
        <button
          type="button"
          className="ps-edge-arrow is-right"
          onClick={() => go(idx + 1)}
          aria-label="Lướt sang xe tiếp theo"
          title="Lướt sang xe tiếp theo (→)"
        >
          <ChevronRight size={18} />
        </button>

        <div className="ps-glide-wrap">
          <div
            ref={dockRef}
            className="ps-glide-dock"
            role="tablist"
            aria-label="Lướt chọn mẫu xe"
            onPointerDown={(e) => {
              if (e.pointerType === "mouse") {
                dockScrubRef.current = true;
                scrubDockAt(e.clientX);
              }
            }}
            onPointerMove={(e) => {
              if (dockScrubRef.current) scrubDockAt(e.clientX);
            }}
            onPointerUp={() => {
              dockScrubRef.current = false;
            }}
            onPointerLeave={() => {
              dockScrubRef.current = false;
            }}
          >
            <div className="ps-glide-track">
              {thumbStyle.width > 0 && (
                <div
                  className="ps-glide-thumb"
                  aria-hidden="true"
                  style={{
                    width: `${thumbStyle.width}px`,
                    transform: `translate3d(${thumbStyle.left}px, 0, 0)`,
                  }}
                >
                  <span key={`prog-${idx}`} className="ps-glide-progress" />
                </div>
              )}

              {vehicles.map((v, i) => (
                <button
                  key={v.slug}
                  ref={(el) => {
                    itemRefs.current[i] = el;
                  }}
                  type="button"
                  role="tab"
                  aria-selected={i === idx}
                  aria-current={i === idx}
                  className="ps-glide-item"
                  onClick={() => go(i)}
                >
                  {v.posterTitle}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            className="ps-glide-pause"
            onClick={() => setPaused((p) => !p)}
            aria-label={paused ? "Tiếp tục tự lướt" : "Tạm dừng tự lướt"}
            title={paused ? "Tiếp tục tự lướt" : "Tạm dừng tự lướt"}
          >
            {paused ? <Play size={13} /> : <Pause size={13} />}
          </button>
        </div>
      </section>

      {inspectOpen && (
        <div
          className="ps-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={`Xem chi tiết ${cur.name}`}
          style={
            {
              "--lb-bg": cur.bgColor,
              "--lb-bg-dark": cur.bgColorDark,
            } as CSSProperties
          }
          onClick={(e) => {
            if (e.target === e.currentTarget) setInspectOpen(false);
          }}
        >
          <div className="ps-lightbox-bar">
            <div>
              <div className="text-[11px] uppercase tracking-[0.2em] opacity-75">
                {cur.posterCategoryLabel} · Soi chi tiết ngoại thất
              </div>
              <div className="font-display text-2xl sm:text-3xl font-medium">{cur.name}</div>
            </div>
            <button
              type="button"
              className="ps-lb-btn"
              onClick={() => setInspectOpen(false)}
              aria-label="Đóng trình xem chi tiết"
            >
              <X size={16} />
              <span>Đóng</span>
            </button>
          </div>

          <div
            className="ps-lightbox-stage"
            style={{ cursor: inspectZoom > 1 ? "grab" : "zoom-in" }}
            onWheel={(e) => {
              e.preventDefault();
              const delta = e.deltaY < 0 ? 0.18 : -0.18;
              setInspectZoom((z) => Math.max(1, Math.min(2.6, Number((z + delta).toFixed(2)))));
            }}
            onDoubleClick={() => {
              setInspectZoom((z) => (z > 1.05 ? 1 : 1.75));
            }}
            onPointerDown={(e) => {
              if (inspectZoom <= 1) return;
              dragRef.current = {
                active: true,
                sx: e.clientX,
                sy: e.clientY,
                ox: inspectOffset.x,
                oy: inspectOffset.y,
              };
              (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              if (!dragRef.current.active) return;
              const dx = e.clientX - dragRef.current.sx;
              const dy = e.clientY - dragRef.current.sy;
              setInspectOffset({ x: dragRef.current.ox + dx, y: dragRef.current.oy + dy });
            }}
            onPointerUp={() => {
              dragRef.current.active = false;
            }}
            onPointerCancel={() => {
              dragRef.current.active = false;
            }}
          >
            <img
              src={cur.heroImage}
              alt={cur.name}
              style={{
                transform: `translate3d(${inspectOffset.x}px, ${inspectOffset.y}px, 0) scale(${inspectZoom})`,
                transition: dragRef.current.active ? "none" : "transform 220ms cubic-bezier(0.22,1,0.36,1)",
              }}
              draggable={false}
            />
          </div>

          <div className="ps-lightbox-toolbar">
            <button
              type="button"
              className="ps-lb-btn"
              onClick={() => setInspectZoom((z) => Math.max(1, Number((z - 0.25).toFixed(2))))}
              aria-label="Thu nhỏ"
            >
              <ZoomOut size={15} />
            </button>
            <span className="text-xs font-medium tracking-wider tabular-nums min-w-[3.5rem] text-center">
              {Math.round(inspectZoom * 100)}%
            </span>
            <button
              type="button"
              className="ps-lb-btn"
              onClick={() => setInspectZoom((z) => Math.min(2.6, Number((z + 0.25).toFixed(2))))}
              aria-label="Phóng to"
            >
              <ZoomIn size={15} />
            </button>
            <button
              type="button"
              className="ps-lb-btn"
              onClick={() => {
                setInspectZoom(1);
                setInspectOffset({ x: 0, y: 0 });
              }}
              aria-label="Đặt lại tỉ lệ"
            >
              <RotateCcw size={14} />
              <span>100%</span>
            </button>
            <button
              type="button"
              className="ps-lb-btn"
              onClick={() => {
                setInspectOpen(false);
                router.push(`/vehicles/${cur.slug}`);
              }}
            >
              <span>Cấu hình 360° →</span>
            </button>
          </div>
        </div>
      )}
    </>
  );
}
