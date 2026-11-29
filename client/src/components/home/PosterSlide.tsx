import React from 'react';
import { Maximize2 } from 'lucide-react';
import { VehicleModel } from '../../types/api';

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

export const isLightBg = (v: VehicleModel) => luminance(v.bgColor || '#000000') > 0.36;

const parseAccel = (s?: string | null): number | null => {
  if (!s) return null;
  if (/\(/.test(s) && !/0\s*[–-]\s*100/.test(s)) return null; // e.g. 0–50 km/h: not comparable
  const m = s.match(/(\d+(?:[.,]\d+)?)\s*giây/i);
  return m ? parseFloat(m[1].replace(',', '.')) : null;
};

/** Build up to 4 specs from real data only; missing ones are omitted. */
export const buildStats = (v: VehicleModel): PosterStat[] => {
  const vs = v.variants || [];
  const stats: PosterStat[] = [];
  const acc = vs.map((x) => parseAccel(x.acceleration)).filter((x): x is number => x !== null);
  if (acc.length) stats.push({ value: `${Math.min(...acc).toString().replace('.', ',')}${NB}s`, label: '0–100 km/h' });
  const hp = vs.map((x) => x.powerHp).filter((x): x is number => !!x);
  if (hp.length) stats.push({ value: `${Math.max(...hp)}${NB}HP`, label: 'Công suất' });
  const rng = vs.map((x) => x.rangePerCharge).filter((x): x is number => !!x);
  if (rng.length) stats.push({ value: `${Math.max(...rng)}${NB}km`, label: 'Quãng đường' });
  if (v.passengerCapacity) stats.push({ value: `${v.passengerCapacity}${NB}chỗ`, label: 'Số chỗ' });
  return stats.slice(0, 4);
};

const price = (p: number | string) => Number(p).toLocaleString('vi-VN');

interface Props {
  vehicle: VehicleModel;
  isActive: boolean;
  isPrev?: boolean;
  isFirst: boolean;
  shouldLoadImage?: boolean;
  direction: 1 | -1;
  onDetail: () => void;
  onTestDrive: () => void;
  onInspect: () => void;
}

export const PosterSlide: React.FC<Props> = ({
  vehicle,
  isActive,
  isPrev = false,
  isFirst,
  shouldLoadImage = true,
  onDetail,
  onTestDrive,
  onInspect,
}) => {
  const stats = buildStats(vehicle);
  const title = vehicle.posterTitle || vehicle.name.replace(/^Lạc Việt\s*(LV-)?/i, '').toUpperCase();
  const imgSrc = vehicle.heroImage || vehicle.thumbnailUrl;
  const slideClass = `ps-slide${isActive ? ' is-active' : isPrev ? ' is-prev' : ' is-next'}`;

  return (
    <div className={slideClass} aria-hidden={!isActive}>
      <div className="ps-watermark" aria-hidden="true">
        <span>{title}</span>
      </div>

      <ul className="ps-stats">
        {stats.map((s, i) => (
          <li key={s.label} style={{ transitionDelay: isActive ? `${240 + i * 70}ms` : '0ms' }}>
            <span className="ps-stat-value">{s.value}</span>
            <span className="ps-stat-label">{s.label}</span>
          </li>
        ))}
      </ul>

      <div className="ps-stage">
        <div className="ps-car">
          {shouldLoadImage && (
            <button
              type="button"
              className="ps-car-trigger"
              onClick={onInspect}
              tabIndex={isActive ? 0 : -1}
              aria-label={`Phóng to xem chi tiết ${vehicle.name}`}
              title="Nhấn để phóng to & soi chi tiết xe"
            >
              <span className="ps-zoom-hint" aria-hidden="true">
                <Maximize2 size={12} />
                <span>Soi chi tiết</span>
              </span>
              <img
                className="ps-car-img"
                src={imgSrc}
                alt={vehicle.name}
                loading={isFirst ? 'eager' : 'lazy'}
                decoding={isFirst ? 'sync' : 'async'}
                {...(isFirst ? { fetchPriority: 'high' as const } : {})}
                draggable={false}
              />
              <div className="ps-reflection-wrap" aria-hidden="true">
                <img
                  className="ps-reflection"
                  src={imgSrc}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  draggable={false}
                />
              </div>
            </button>
          )}
        </div>
      </div>

      <div className="ps-copy">
        <div className="ps-copy-text">
          <p className="ps-eyebrow">{vehicle.posterCategoryLabel}</p>
          <h2 className="ps-name">{vehicle.name}</h2>
          <p className="ps-summary">{vehicle.posterSummary}</p>
          <p className="ps-price">
            Từ{NB}
            {price(vehicle.basePrice)}
            {NB}VNĐ
          </p>
        </div>
        <div className="ps-actions">
          <button type="button" className="ps-btn" onClick={onDetail} tabIndex={isActive ? 0 : -1}>
            Xem chi tiết →
          </button>
          <button type="button" className="ps-link" onClick={onTestDrive} tabIndex={isActive ? 0 : -1}>
            Đăng ký lái thử
          </button>
        </div>
      </div>
    </div>
  );
};
