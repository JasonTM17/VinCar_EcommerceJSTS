import React, { useEffect, useState } from 'react';

interface CarStageImageProps {
  src?: string;
  alt: string;
  colorName?: string;
  colorHex?: string;
  missingFront34?: boolean;
  darkSurface?: boolean;
  className?: string;
  imgClassName?: string;
  loading?: 'lazy' | 'eager';
}

/**
 * Shared 16:9 vehicle stage renderer ensuring consistent framing, 200ms fade swap,
 * zero layout shift, and a dedicated same-ratio placeholder when a front 3/4
 * color photo is missing (never substituting side-profile photos).
 */
export const CarStageImage: React.FC<CarStageImageProps> = ({
  src,
  alt,
  colorName,
  colorHex = '#94A3B8',
  missingFront34 = false,
  darkSurface = false,
  className = '',
  imgClassName = '',
  loading = 'lazy',
}) => {
  const [fading, setFading] = useState(false);
  const [displaySrc, setDisplaySrc] = useState(src);

  useEffect(() => {
    if (src === displaySrc) return;
    setFading(true);
    const t = window.setTimeout(() => {
      setDisplaySrc(src);
      setFading(false);
    }, 100);
    return () => window.clearTimeout(t);
  }, [src, displaySrc]);

  if (missingFront34 || !displaySrc) {
    return (
      <div
        className={`relative aspect-video w-full flex flex-col items-center justify-center rounded-2xl border border-dashed ${
          darkSurface
            ? 'border-white/15 bg-white/[0.04] text-slate-300'
            : 'border-slate-200 bg-slate-50/80 text-slate-500'
        } ${className}`}
        role="img"
        aria-label={`${alt} — Chưa có ảnh góc 3/4 phía trước`}
      >
        {/* Minimal lower-left 3/4 wire silhouette placeholder */}
        <svg
          viewBox="0 0 360 180"
          className="w-3/5 max-w-[210px] h-auto opacity-45"
          fill="none"
          aria-hidden="true"
        >
          <ellipse cx="180" cy="148" rx="135" ry="12" fill="currentColor" opacity="0.12" />
          <path
            d="M44 126 C44 108 58 92 86 84 L124 54 C146 42 208 40 250 52 L294 74 C312 84 322 100 322 118 L322 128 L296 130 C294 114 272 114 270 130 L122 132 C120 116 96 116 94 132 L44 126 Z"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          <circle cx="108" cy="132" r="22" stroke="currentColor" strokeWidth="2.4" />
          <circle cx="283" cy="129" r="19" stroke="currentColor" strokeWidth="2.4" />
          <path d="M56 106 L88 102 M138 62 L236 60 L272 80 L114 82 Z" stroke="currentColor" strokeWidth="1.8" />
        </svg>
        <div className="mt-2.5 flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/95 border border-slate-200 shadow-xs text-[13px] sm:text-sm font-semibold text-slate-700 max-w-[92%]">
          <span
            className="w-3 h-3 rounded-full border border-slate-300 shrink-0"
            style={{ backgroundColor: colorHex }}
          />
          <span className="text-center leading-snug">
            {colorName ? `Đang cập nhật ảnh 3/4 • ${colorName}` : 'Đang cập nhật ảnh 3/4'}
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className={`relative aspect-video w-full flex items-center justify-center overflow-hidden ${className}`}>
      <img
        src={displaySrc}
        alt={alt}
        loading={loading}
        decoding="async"
        className={`w-full h-full object-contain transition-all duration-200 motion-reduce:transition-none ${
          fading ? 'opacity-30' : 'opacity-100'
        } ${imgClassName}`}
      />
    </div>
  );
};
