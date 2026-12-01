"use client";

import { Maximize2 } from "lucide-react";

const NB = "\u00A0";

export type HeroPosterVehicle = {
  slug: string;
  name: string;
  posterTitle: string;
  posterCategoryLabel: string;
  posterSummary: string;
  bgColor: string;
  bgColorDark: string;
  heroImage: string;
  basePriceVnd: string | number;
  passengerCapacity: number;
  rangeKm: number;
  powerHp: number;
  accelerationSec: string;
};

export function luminance(hex: string): number {
  const h = hex.replace("#", "");
  if (h.length < 6) return 0;
  const c = [0, 2, 4].map((i) => {
    const v = parseInt(h.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

export function isLightBg(bgColor?: string): boolean {
  return luminance(bgColor || "#000000") > 0.36;
}

const price = (p: number | string) => Number(p || 0).toLocaleString("vi-VN");

interface PosterSlideProps {
  vehicle: HeroPosterVehicle;
  isActive: boolean;
  isPrev?: boolean;
  isFirst: boolean;
  shouldLoadImage?: boolean;
  onDetail: () => void;
  onTestDrive: () => void;
  onInspect: () => void;
}

export function PosterSlide({
  vehicle,
  isActive,
  isPrev = false,
  isFirst,
  shouldLoadImage = true,
  onDetail,
  onTestDrive,
  onInspect,
}: PosterSlideProps) {
  const stats = [
    { value: vehicle.accelerationSec, label: "0–100 km/h" },
    { value: `${vehicle.powerHp}${NB}HP`, label: "Công suất" },
    { value: `${vehicle.rangeKm}${NB}km`, label: "Quãng đường" },
    { value: `${vehicle.passengerCapacity}${NB}chỗ`, label: "Số chỗ" },
  ];

  const slideClass = `ps-slide${isActive ? " is-active" : isPrev ? " is-prev" : " is-next"}`;

  return (
    <div className={slideClass} aria-hidden={!isActive}>
      <div className="ps-watermark" aria-hidden="true">
        <span>{vehicle.posterTitle}</span>
      </div>

      <ul className="ps-stats">
        {stats.map((s, i) => (
          <li key={s.label} style={{ transitionDelay: isActive ? `${240 + i * 70}ms` : "0ms" }}>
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
                src={vehicle.heroImage}
                alt={vehicle.name}
                loading={isFirst ? "eager" : "lazy"}
                decoding={isFirst ? "sync" : "async"}
                draggable={false}
              />
              <div className="ps-stage-floor" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <div className="ps-copy">
        <div className="ps-copy-text">
          <p className="ps-eyebrow">
            <span className="ps-eyebrow-dot" aria-hidden="true" />
            <span>{vehicle.posterCategoryLabel}</span>
          </p>
          <h2 className="ps-name">{vehicle.name}</h2>
          <p className="ps-summary">{vehicle.posterSummary}</p>
          <p className="ps-price">
            <span className="ps-price-label">Từ</span>{" "}
            <strong className="ps-price-val">
              {price(vehicle.basePriceVnd)}
              {NB}VNĐ
            </strong>
            <span className="ps-price-tag">0% Trước bạ</span>
          </p>
        </div>
        <div className="ps-actions">
          <button type="button" className="ps-btn" onClick={onDetail} tabIndex={isActive ? 0 : -1}>
            Xem chi tiết &amp; 3D →
          </button>
          <button type="button" className="ps-btn-secondary" onClick={onTestDrive} tabIndex={isActive ? 0 : -1}>
            Đăng ký lái thử
          </button>
          <button
            type="button"
            className="ps-link ps-link-inspect"
            onClick={onInspect}
            tabIndex={isActive ? 0 : -1}
          >
            Soi chi tiết
          </button>
        </div>
      </div>
    </div>
  );
}
