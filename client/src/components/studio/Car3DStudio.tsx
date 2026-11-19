import React, { useEffect, useRef, useState } from 'react';
import { Lightbulb, Pause, Play, RotateCw, ZoomIn, ZoomOut } from 'lucide-react';
import { VehicleCategory, VehicleColor } from '../../types/api';

interface Car3DStudioProps {
  imageUrl: string;
  vehicleName: string;
  vehicleSlug?: string;
  vehicleCategory?: VehicleCategory;
  selectedColor: VehicleColor | null;
}

export const Car3DStudio: React.FC<Car3DStudioProps> = ({
  vehicleName,
  vehicleSlug,
  selectedColor,
}) => {
  const slug = vehicleSlug || 'lv-sport-gt';

  // Dark studio turntable assets blending into #0B0B0C / #111113 without white card
  const angles = [
    {
      id: 'side-left',
      label: 'Ngang trái 90°',
      src: `/assets/cars/spin-dark/${slug}-left.jpg`,
    },
    {
      id: '34-left',
      label: 'Góc 3/4 trái',
      src: `/assets/cars/spin-dark/${slug}-34left.jpg`,
    },
    {
      id: '34-right',
      label: 'Góc 3/4 phải',
      src: `/assets/cars/spin-dark/${slug}-34right.jpg`,
    },
    {
      id: 'side-right',
      label: 'Ngang phải 90°',
      src: `/assets/cars/spin-dark/${slug}-right.jpg`,
    },
  ];

  const [angleIdx, setAngleIdx] = useState(2);
  const [autoSpin, setAutoSpin] = useState(false);
  const [lightsOn, setLightsOn] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [tiltDeg, setTiltDeg] = useState(0);

  const isDraggingRef = useRef(false);
  const dragStartXRef = useRef(0);
  const startAngleRef = useRef(2);

  useEffect(() => {
    setAngleIdx(2);
    setTiltDeg(0);
    setZoom(1);
  }, [slug]);

  useEffect(() => {
    if (!autoSpin) return;
    const timer = setInterval(() => {
      setAngleIdx((prev) => (prev + 1) % 4);
    }, 1500);
    return () => clearInterval(timer);
  }, [autoSpin]);

  const handlePointerDown = (e: React.PointerEvent) => {
    setAutoSpin(false);
    isDraggingRef.current = true;
    dragStartXRef.current = e.clientX;
    startAngleRef.current = angleIdx;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDraggingRef.current) return;
    const dx = e.clientX - dragStartXRef.current;
    const steps = Math.round(dx / 65);
    const nextIdx = (((startAngleRef.current + steps) % 4) + 4) % 4;
    if (nextIdx !== angleIdx) {
      setAngleIdx(nextIdx);
    }
    const subTilt = Math.max(-6, Math.min(6, (dx % 65) * 0.09));
    setTiltDeg(subTilt);
  };

  const handlePointerUp = () => {
    isDraggingRef.current = false;
    setTiltDeg(0);
  };

  const hex = selectedColor?.colorHex?.toLowerCase() || '';
  const isNeutralOrDefault =
    !hex ||
    hex === '#b91c1c' ||
    hex === '#1e3a8a' ||
    hex === '#1e4e68' ||
    hex === '#d6b88d' ||
    hex === '#cbd5e1' ||
    hex === '#f8fafc';

  return (
    <div className="relative bg-[#111113] rounded-[2px] flex items-stretch overflow-hidden">
      {/* MAIN LARGE DARK VIEWPORT */}
      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="relative flex-1 h-[340px] sm:h-[460px] bg-[#111113] overflow-hidden flex items-center justify-center cursor-grab active:cursor-grabbing select-none touch-none"
        style={{ perspective: '1200px' }}
      >
        <div
          className="relative w-full h-full flex items-center justify-center transition-transform duration-300 ease-out"
          style={{
            transform: `scale(${zoom}) rotateY(${tiltDeg}deg)`,
          }}
        >
          {angles.map((item, idx) => (
            <img
              key={item.id}
              src={item.src}
              alt={`${vehicleName} - ${item.label}`}
              className={`absolute inset-0 w-full h-full object-contain pointer-events-none transition-opacity duration-300 ${
                idx === angleIdx ? 'opacity-100' : 'opacity-0'
              }`}
            />
          ))}

          {/* Dynamic paint color filter */}
          {!isNeutralOrDefault && (
            <div
              className="absolute inset-0 pointer-events-none mix-blend-color opacity-35 transition-all duration-500"
              style={{ backgroundColor: selectedColor?.colorHex }}
            />
          )}

          {/* Subtle LED Headlight Overlay */}
          <div
            className={`absolute inset-0 pointer-events-none transition-opacity duration-500 ${
              lightsOn ? 'opacity-100' : 'opacity-0'
            }`}
            style={{
              background:
                angleIdx <= 1
                  ? 'radial-gradient(circle at 22% 52%, rgba(245,243,238,0.22), transparent 24%)'
                  : 'radial-gradient(circle at 78% 52%, rgba(245,243,238,0.22), transparent 24%)',
            }}
          />
        </div>

        {/* Minimal angle caption bottom-left */}
        <div className="absolute bottom-3 left-4 text-[11px] uppercase tracking-[0.18em] text-[#C9C5BD]/70 pointer-events-none">
          Kéo xoay 360° · {angles[angleIdx].label}
        </div>
      </div>

      {/* COMPACT MUTED VERTICAL ICON CONTROL BAR BESIDE THE IMAGE */}
      <div className="w-11 shrink-0 border-l border-[#C9C5BD]/15 bg-[#0E0E10] flex flex-col items-center justify-center gap-2 py-3 opacity-65 hover:opacity-100 transition-opacity">
        <button
          type="button"
          onClick={() => {
            setAutoSpin(false);
            setAngleIdx((prev) => (prev + 1) % 4);
          }}
          className="w-8 h-8 rounded-[2px] flex items-center justify-center text-[#F5F3EE] hover:bg-white/10 transition cursor-pointer"
          title="Đổi góc xoay tiếp theo"
          aria-label="Đổi góc xoay"
        >
          <RotateCw className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() => setAutoSpin((p) => !p)}
          className={`w-8 h-8 rounded-[2px] flex items-center justify-center transition cursor-pointer ${
            autoSpin ? 'bg-[#C9C5BD] text-[#0B0B0C]' : 'text-[#F5F3EE] hover:bg-white/10'
          }`}
          title={autoSpin ? 'Dừng tự xoay' : 'Tự động xoay'}
          aria-label="Tự động xoay"
        >
          {autoSpin ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
        </button>

        <div className="w-5 h-px bg-[#C9C5BD]/20 my-0.5" />

        <button
          type="button"
          onClick={() => setZoom((z) => Math.min(1.25, Number((z + 0.1).toFixed(2))))}
          className="w-8 h-8 rounded-[2px] flex items-center justify-center text-[#F5F3EE] hover:bg-white/10 transition cursor-pointer"
          title="Phóng to"
          aria-label="Phóng to"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() => setZoom((z) => Math.max(0.9, Number((z - 0.1).toFixed(2))))}
          className="w-8 h-8 rounded-[2px] flex items-center justify-center text-[#F5F3EE] hover:bg-white/10 transition cursor-pointer"
          title="Thu nhỏ"
          aria-label="Thu nhỏ"
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>

        <div className="w-5 h-px bg-[#C9C5BD]/20 my-0.5" />

        <button
          type="button"
          onClick={() => setLightsOn((prev) => !prev)}
          className={`w-8 h-8 rounded-[2px] flex items-center justify-center transition cursor-pointer ${
            lightsOn ? 'bg-[#C9C5BD] text-[#0B0B0C]' : 'text-[#F5F3EE] hover:bg-white/10'
          }`}
          title={lightsOn ? 'Tắt đèn định vị' : 'Bật đèn định vị'}
          aria-label="Bật tắt đèn"
        >
          <Lightbulb className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
