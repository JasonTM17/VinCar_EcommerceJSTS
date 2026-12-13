import React from 'react';
import { VehicleModel } from '../../types/api';
import { HeroModelTheme } from './heroThemes';

const NB = '\u00A0';

export interface PosterStat {
  value: string;
  label: string;
}

export const luminance = (hex: string): number => {
  const h = hex.replace('#', '');
  const c = [0, 2, 4].map((i) => {
    const v = parseInt(h.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};

export const isLightBg = (bgHex: string, forcedLight?: boolean) =>
  forcedLight !== undefined ? forcedLight : luminance(bgHex || '#000000') > 0.36;

const price = (p: number | string) => Number(p).toLocaleString('vi-VN');

interface Props {
  vehicle: VehicleModel;
  theme: HeroModelTheme;
  isActive: boolean;
  isPrev?: boolean;
  isFirst: boolean;
  shouldLoadImage?: boolean;
  onDetail: () => void;
  onTestDrive: () => void;
}

export const PosterSlide: React.FC<Props> = ({
  vehicle,
  theme,
  isActive,
  isPrev = false,
  isFirst,
  shouldLoadImage = true,
  onDetail,
  onTestDrive,
}) => {
  const metrics = theme.buildMetrics(vehicle);
  const title = vehicle.posterTitle || vehicle.name.replace(/^Lạc Việt\s*(LV-)?/i, '').toUpperCase();
  const imgSrc = vehicle.heroImage || vehicle.thumbnailUrl;
  const summary = theme.summaryOverride || vehicle.posterSummary || vehicle.tagline;
  const slideClass = `ps-slide${isActive ? ' is-active' : isPrev ? ' is-prev' : ' is-next'}`;

  return (
    <div className={slideClass} aria-hidden={!isActive}>
      <div className="ps-watermark" aria-hidden="true">
        <span>{title}</span>
      </div>

      {/* ROW 1: Top Editorial Meta Strip */}
      <div className="ps-topbar">
        <div className="ps-edition-pill">
          <span className="ps-edition-dot" aria-hidden="true" />
          <span className="ps-edition-num">{theme.edition}</span>
          <span className="ps-edition-sep" aria-hidden="true">/</span>
          <span>{theme.categoryTag}</span>
        </div>
      </div>

      {/* ROW 2: Full-Width Centerpiece Car Stage */}
      <div className="ps-stage">
        <div className="ps-car">
          {shouldLoadImage && (
            <img
              className="ps-car-img"
              src={imgSrc}
              alt={vehicle.name}
              loading={isFirst || isActive ? 'eager' : 'lazy'}
              decoding={isFirst || isActive ? 'sync' : 'async'}
              {...(isFirst || isActive ? { fetchPriority: 'high' as const } : {})}
              draggable={false}
            />
          )}
        </div>
      </div>

      {/* ROW 3: Split Editorial Band (Title & CTAs Left + 4-Metric Glass Bar Right) */}
      <div className="ps-bottom-band">
        <div className="ps-copy">
          <div className="ps-name-row">
            <h2 className="ps-name">{vehicle.name}</h2>
            <span className="ps-price-tag">
              Từ{NB}
              {price(vehicle.basePrice)}
              {NB}VNĐ
            </span>
          </div>
          <p className="ps-summary">{summary}</p>
          <div className="ps-actions">
            <button type="button" className="ps-btn" onClick={onDetail} tabIndex={isActive ? 0 : -1}>
              Khám phá chi tiết →
            </button>
            <button type="button" className="ps-link" onClick={onTestDrive} tabIndex={isActive ? 0 : -1}>
              Đăng ký lái thử
            </button>
          </div>
        </div>

        <ul className="ps-metrics-bar" aria-label={`Thông số nổi bật ${vehicle.name}`}>
          {metrics.map((m) => (
            <li key={m.label} className="ps-metric-item">
              <span className="ps-stat-value">{m.value}</span>
              <span className="ps-stat-label">{m.label}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
};
