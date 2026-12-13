import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Globe, Phone, Sparkles } from 'lucide-react';
import { HERO_SLIDES, HeroSlideData } from '../../data/heroSlidesData';
import './HeroPosterSlider.css';

interface Props {
  onOpenTestDrive: (modelId?: string, showroomId?: string) => void;
  onOpenCarDetail?: (carId: string) => void;
  onToneChange?: (light: boolean) => void;
}

const SLIDE_MS = 6000;
const CROSSFADE_MS = 700;

export const HeroPosterSlider: React.FC<Props> = ({
  onOpenTestDrive,
  onOpenCarDetail,
  onToneChange,
}) => {
  const [idx, setIdx] = useState(() => {
    if (typeof window === 'undefined') return 0;
    const param = new URLSearchParams(window.location.search).get('slide');
    if (!param) return 0;
    const byId = HERO_SLIDES.findIndex((s) => s.id === param);
    if (byId >= 0) return byId;
    const num = Number(param);
    if (Number.isInteger(num) && num >= 1 && num <= HERO_SLIDES.length) return num - 1;
    return 0;
  });

  const [prevIdx, setPrevIdx] = useState<number | null>(null);
  const [hover, setHover] = useState(false);
  const [draggingHero, setDraggingHero] = useState(false);
  const prevTimerRef = useRef<number | null>(null);

  const heroDragRef = useRef<{ active: boolean; startX: number; lastDx: number; moved: boolean }>({
    active: false,
    startX: 0,
    lastDx: 0,
    moved: false,
  });
  const wheelLockRef = useRef(0);
  const sectionRef = useRef<HTMLElement | null>(null);

  const reduced = useRef(
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );

  const n = HERO_SLIDES.length;

  const go = useCallback(
    (target: number) => {
      const next = ((target % n) + n) % n;
      setIdx((current) => {
        if (current === next) return current;
        setPrevIdx(current);
        if (prevTimerRef.current) window.clearTimeout(prevTimerRef.current);
        prevTimerRef.current = window.setTimeout(() => setPrevIdx(null), CROSSFADE_MS + 60);
        return next;
      });
    },
    [n],
  );

  useEffect(() => {
    return () => {
      if (prevTimerRef.current) window.clearTimeout(prevTimerRef.current);
    };
  }, []);

  const isAutoPaused = hover || draggingHero || reduced.current;

  useEffect(() => {
    if (isAutoPaused) return;
    const t = window.setTimeout(() => go(idx + 1), SLIDE_MS);
    return () => window.clearTimeout(t);
  }, [idx, isAutoPaused, go]);

  // Sync Navbar tone per active slide background (pastel Slide 2 uses light mode dark ink)
  const activeToneLight = HERO_SLIDES[idx]?.tone === 'light';
  useEffect(() => {
    onToneChange?.(activeToneLight);
    window.dispatchEvent(new CustomEvent('hero-tone', { detail: { light: activeToneLight } }));
  }, [activeToneLight, onToneChange]);

  useEffect(() => {
    return () => {
      window.dispatchEvent(new CustomEvent('hero-tone', { detail: { light: null } }));
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowRight') go(idx + 1);
      if (e.key === 'ArrowLeft') go(idx - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [idx, go]);

  const handleHeroPointerDown = useCallback((e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('.ps-glide-wrap, .ps-edge-arrow, .ps-actions, button, a')) return;
    heroDragRef.current = { active: true, startX: e.clientX, lastDx: 0, moved: false };
  }, []);

  const handleHeroPointerMove = useCallback((e: React.PointerEvent<HTMLElement>) => {
    if (!heroDragRef.current.active) return;
    const dx = e.clientX - heroDragRef.current.startX;
    heroDragRef.current.lastDx = dx;
    if (Math.abs(dx) > 8) {
      heroDragRef.current.moved = true;
      setDraggingHero(true);
    }
  }, []);

  const finishHeroDrag = useCallback(() => {
    if (!heroDragRef.current.active) return;
    const { lastDx, moved } = heroDragRef.current;
    heroDragRef.current.active = false;
    setDraggingHero(false);
    if (moved && Math.abs(lastDx) > 42) {
      go(idx + (lastDx < 0 ? 1 : -1));
    }
  }, [go, idx]);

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

  const handlePrimaryCta = useCallback(
    (slide: HeroSlideData) => {
      if (slide.primaryCta.openDetail && onOpenCarDetail) {
        onOpenCarDetail(slide.carId);
        return;
      }
      document.getElementById('lineup')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    },
    [onOpenCarDetail],
  );

  const renderSlideCopy = (slide: HeroSlideData, isActive: boolean) => {
    const tabIndex = isActive ? 0 : -1;

    if (slide.id === 'offer') {
      return (
        <div className="ps-offer-layout">
          <div className="ps-offer-top ps-anim" style={{ '--stagger': 0 } as React.CSSProperties}>
            <h1 className="ps-offer-headline">{slide.headline}</h1>
            {slide.offerPercent && (
              <div className="ps-offer-percent-wrap" aria-label="Giảm thẳng 10%">
                <span className="ps-offer-flat">{slide.offerPercent.flat}</span>
                <span className="ps-offer-num">{slide.offerPercent.value}</span>
                <span className="ps-offer-off">{slide.offerPercent.suffix}</span>
              </div>
            )}
          </div>

          <div className="ps-offer-bottom">
            <p className="ps-offer-sub ps-anim" style={{ '--stagger': 1 } as React.CSSProperties}>
              {slide.subtitle}
            </p>
            <p className="ps-price-line ps-anim" style={{ '--stagger': 2 } as React.CSSProperties}>
              {slide.price}
            </p>
            <div className="ps-actions ps-anim" style={{ '--stagger': 3 } as React.CSSProperties}>
              <button
                type="button"
                className="ps-btn-primary"
                onClick={() => handlePrimaryCta(slide)}
                tabIndex={tabIndex}
              >
                {slide.primaryCta.label}
              </button>
              {slide.secondaryCta && (
                <button
                  type="button"
                  className="ps-btn-ghost"
                  onClick={() => onOpenTestDrive()}
                  tabIndex={tabIndex}
                >
                  {slide.secondaryCta.label}
                </button>
              )}
            </div>
            {slide.contactLine && (
              <p
                className="ps-offer-contact ps-anim"
                style={{ '--stagger': 4 } as React.CSSProperties}
              >
                {slide.contactLine}
              </p>
            )}
          </div>
        </div>
      );
    }

    if (slide.id === 'sedan-s3') {
      return (
        <div className="ps-sedan-layout">
          <div className="ps-sedan-panel">
            <span className="ps-eyebrow ps-anim" style={{ '--stagger': 0 } as React.CSSProperties}>
              {slide.eyebrow}
            </span>
            <h2 className="ps-headline ps-anim" style={{ '--stagger': 1 } as React.CSSProperties}>
              {slide.headline}
            </h2>
            <p className="ps-subtitle ps-anim" style={{ '--stagger': 2 } as React.CSSProperties}>
              {slide.subtitle}
            </p>
            {slide.badge && (
              <div
                className="ps-sedan-badge ps-anim"
                style={{ '--stagger': 3 } as React.CSSProperties}
              >
                <Sparkles size={13} aria-hidden="true" />
                <span>{slide.badge}</span>
              </div>
            )}
            <p className="ps-price-line ps-anim" style={{ '--stagger': 4 } as React.CSSProperties}>
              {slide.price}
            </p>
            <div className="ps-actions ps-anim" style={{ '--stagger': 5 } as React.CSSProperties}>
              <button
                type="button"
                className="ps-btn-primary"
                onClick={() => handlePrimaryCta(slide)}
                tabIndex={tabIndex}
              >
                {slide.primaryCta.label}
              </button>
              {slide.secondaryCta && (
                <button
                  type="button"
                  className="ps-btn-ghost ps-btn-ghost--light-bg"
                  onClick={() => onOpenTestDrive(slide.carId)}
                  tabIndex={tabIndex}
                >
                  {slide.secondaryCta.label}
                </button>
              )}
            </div>
          </div>
        </div>
      );
    }

    if (slide.id === 'prestige') {
      return (
        <div className="ps-prestige-layout">
          <div className="ps-prestige-top">
            <span
              className="ps-eyebrow ps-eyebrow--gold ps-anim"
              style={{ '--stagger': 0 } as React.CSSProperties}
            >
              {slide.eyebrow}
            </span>
            <h2
              className="ps-headline ps-headline--gold ps-anim"
              style={{ '--stagger': 1 } as React.CSSProperties}
            >
              {slide.headline}
            </h2>
            <p
              className="ps-subtitle ps-subtitle--gold ps-anim"
              style={{ '--stagger': 2 } as React.CSSProperties}
            >
              {slide.subtitle}
            </p>
            {slide.features && (
              <div
                className="ps-prestige-features ps-anim"
                style={{ '--stagger': 3 } as React.CSSProperties}
              >
                {slide.features.map((feat) => (
                  <span key={feat} className="ps-prestige-feature">
                    {feat}
                  </span>
                ))}
              </div>
            )}
            <div
              className="ps-prestige-cta-row ps-anim"
              style={{ '--stagger': 4 } as React.CSSProperties}
            >
              <div className="ps-actions">
                <button
                  type="button"
                  className="ps-btn-primary"
                  onClick={() => handlePrimaryCta(slide)}
                  tabIndex={tabIndex}
                >
                  {slide.primaryCta.label}
                </button>
                {slide.secondaryCta && (
                  <button
                    type="button"
                    className="ps-btn-ghost"
                    onClick={() => onOpenTestDrive(slide.carId)}
                    tabIndex={tabIndex}
                  >
                    {slide.secondaryCta.label}
                  </button>
                )}
              </div>
              <p className="ps-price-line ps-price-line--gold">{slide.price}</p>
            </div>
          </div>
        </div>
      );
    }

    if (slide.id === 'trail-x7') {
      return (
        <div className="ps-trail-layout">
          <div className="ps-trail-bottom">
            {slide.badge && (
              <span
                className="ps-trail-accent ps-anim"
                style={{ '--stagger': 0 } as React.CSSProperties}
              >
                {slide.badge}
              </span>
            )}
            <span className="ps-eyebrow ps-anim" style={{ '--stagger': 1 } as React.CSSProperties}>
              {slide.tagline || slide.eyebrow}
            </span>
            <h2 className="ps-headline ps-anim" style={{ '--stagger': 2 } as React.CSSProperties}>
              {slide.headline}
            </h2>
            <p className="ps-subtitle ps-anim" style={{ '--stagger': 3 } as React.CSSProperties}>
              {slide.subtitle}
            </p>
            <p className="ps-price-line ps-anim" style={{ '--stagger': 4 } as React.CSSProperties}>
              {slide.price}
            </p>
            <div className="ps-actions ps-anim" style={{ '--stagger': 5 } as React.CSSProperties}>
              <button
                type="button"
                className="ps-btn-primary"
                onClick={() => handlePrimaryCta(slide)}
                tabIndex={tabIndex}
              >
                {slide.primaryCta.label}
              </button>
              {slide.secondaryCta && (
                <button
                  type="button"
                  className="ps-btn-ghost"
                  onClick={() => onOpenTestDrive(slide.carId)}
                  tabIndex={tabIndex}
                >
                  {slide.secondaryCta.label}
                </button>
              )}
            </div>
          </div>
        </div>
      );
    }

    // Slide 5 — "BẢO VỆ MỌI HÀNH TRÌNH"
    return (
      <div className="ps-warranty-layout">
        <div className="ps-warranty-panel">
          <span className="ps-eyebrow ps-anim" style={{ '--stagger': 0 } as React.CSSProperties}>
            {slide.eyebrow}
          </span>
          <h2
            className="ps-headline ps-headline--italic ps-anim"
            style={{ '--stagger': 1 } as React.CSSProperties}
          >
            {slide.headline}
          </h2>
          <p className="ps-subtitle ps-anim" style={{ '--stagger': 2 } as React.CSSProperties}>
            {slide.subtitle}
          </p>
          <p className="ps-price-line ps-anim" style={{ '--stagger': 3 } as React.CSSProperties}>
            {slide.price}
          </p>
          <div className="ps-actions ps-anim" style={{ '--stagger': 4 } as React.CSSProperties}>
            <button
              type="button"
              className="ps-btn-primary"
              onClick={() => handlePrimaryCta(slide)}
              tabIndex={tabIndex}
            >
              {slide.primaryCta.label}
            </button>
          </div>
        </div>

        {slide.bottomBar && (
          <div className="ps-warranty-bottom-bar">
            <a
              href="tel:1900260288"
              className="ps-warranty-meta"
              tabIndex={tabIndex}
            >
              <Phone size={14} aria-hidden="true" />
              <span>{slide.bottomBar.hotline}</span>
            </a>
            <span className="ps-warranty-meta">
              <Globe size={14} aria-hidden="true" />
              <span>{slide.bottomBar.website}</span>
            </span>
          </div>
        )}
      </div>
    );
  };

  return (
    <section
      ref={sectionRef}
      className={`ps-hero${isAutoPaused ? ' is-paused' : ''}${draggingHero ? ' is-dragging' : ''}${activeToneLight ? ' is-light-tone' : ''}`}
      style={{ '--slide-duration': `${SLIDE_MS}ms` } as React.CSSProperties}
      aria-roledescription="carousel"
      aria-label="Trang bìa chiến dịch Lạc Việt EV"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => {
        finishHeroDrag();
        setHover(false);
      }}
      onPointerDown={handleHeroPointerDown}
      onPointerMove={handleHeroPointerMove}
      onPointerUp={finishHeroDrag}
      onPointerCancel={finishHeroDrag}
      onWheel={handleHeroWheel}
    >
      {HERO_SLIDES.map((slide, i) => {
        const isActive = i === idx;
        const isPrev = i === prevIdx;
        return (
          <div
            key={slide.id}
            className={`ps-slide ps-slide--${slide.id}${isActive ? ' is-active' : ''}${isPrev ? ' is-prev' : ''}`}
            aria-hidden={!isActive}
          >
            <div className="ps-bg-wrap">
              <img
                src={slide.image}
                srcSet={slide.srcSet}
                sizes="100vw"
                width={1920}
                height={1072}
                alt={slide.alt}
                className="ps-bg-img"
                loading="eager"
                decoding={i === 0 ? 'sync' : 'async'}
                fetchPriority={i === 0 ? 'high' : undefined}
                draggable={false}
              />
            </div>
            <div className="ps-scrim" aria-hidden="true" />
            {renderSlideCopy(slide, isActive)}
          </div>
        );
      })}

      {/* Shared Bottom-Left Legal Footnote */}
      <p className="ps-footnote">* Hình ảnh mang tính minh họa.</p>

      {/* Edge Arrows */}
      <button
        type="button"
        className="ps-edge-arrow is-left"
        onClick={() => go(idx - 1)}
        aria-label="Lướt sang bìa trước"
        title="Lướt sang bìa trước (←)"
      >
        <ChevronLeft size={18} />
      </button>
      <button
        type="button"
        className="ps-edge-arrow is-right"
        onClick={() => go(idx + 1)}
        aria-label="Lướt sang bìa tiếp theo"
        title="Lướt sang bìa tiếp theo (→)"
      >
        <ChevronRight size={18} />
      </button>

      {/* Minimalist Pill-Dot Carousel Indicator */}
      <div className="ps-glide-wrap">
        <div
          className="ps-glide-dock"
          role="tablist"
          aria-label="Chọn trang bìa chiến dịch"
        >
          {HERO_SLIDES.map((s, i) => (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={i === idx}
              aria-current={i === idx}
              aria-label={`Xem trang ${s.tabLabel}`}
              title={s.tabLabel}
              className="ps-dot-btn"
              onClick={() => go(i)}
            />
          ))}
        </div>
      </div>
    </section>
  );
};
