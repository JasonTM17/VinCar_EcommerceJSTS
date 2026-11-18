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
  imageUrl,
  vehicleName,
  vehicleSlug,
  selectedColor,
}) => {
  const slug = vehicleSlug || 'lv-sport-gt';

  const angles = [
    {
      id: 'side-left',
      label: 'Ngang Trái 90°',
      src: `/assets/cars/spin/${slug}-left.jpg`,
    },
    {
      id: '34-left',
      label: 'Chếch 3/4 Trái',
      src: `/assets/cars/spin/${slug}-34left.jpg`,
    },
    {
      id: '34-right',
      label: 'Chếch 3/4 Phải',
      src: `/assets/cars/spin/${slug}-34right.jpg`,
    },
    {
      id: 'side-right',
      label: 'Ngang Phải 90°',
      src: imageUrl || `/assets/cars/${slug}.jpg`,
    },
  ];

  // Default to Chếch 3/4 Phải so customer immediately sees dramatic 3D depth on pure white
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
    // Step through photorealistic angles every 65px drag
    const steps = Math.round(dx / 65);
    const nextIdx = (((startAngleRef.current + steps) % 4) + 4) % 4;
    if (nextIdx !== angleIdx) {
      setAngleIdx(nextIdx);
    }
    const subTilt = Math.max(-7, Math.min(7, (dx % 65) * 0.1));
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
    <div className="relative bg-white rounded-3xl p-4 sm:p-6 overflow-hidden border border-slate-200 shadow-sm">
      {/* TOP BAR: ANGLE PRESET SELECTOR */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3 pb-3 border-b border-slate-100">
        <div className="inline-flex items-center space-x-2 text-xs font-semibold text-slate-900">
          <RotateCw className="w-4 h-4 text-[#0066CC]" />
          <span>Xoay Ảnh Thực Tế 360°</span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          {angles.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setAutoSpin(false);
                setAngleIdx(idx);
              }}
              className={`px-3 py-1.5 rounded-full font-semibold transition cursor-pointer ${
                angleIdx === idx
                  ? 'bg-slate-950 text-white shadow-sm'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* PHOTOREALISTIC INTERACTIVE TURNTABLE VIEWPORT */}
      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="relative w-full h-[340px] sm:h-[430px] bg-white rounded-2xl overflow-hidden flex items-center justify-center cursor-grab active:cursor-grabbing select-none touch-none"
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

          {/* Dynamic Color Filter (keeps pure white floor clean while shifting paint hue) */}
          {!isNeutralOrDefault && (
            <div
              className="absolute inset-0 pointer-events-none mix-blend-color opacity-35 transition-all duration-500"
              style={{ backgroundColor: selectedColor?.colorHex }}
            />
          )}

          {/* Subtle LED Headlight Glow Overlay */}
          <div
            className={`absolute inset-0 pointer-events-none transition-opacity duration-500 ${
              lightsOn ? 'opacity-100' : 'opacity-0'
            }`}
            style={{
              background:
                angleIdx <= 1
                  ? 'radial-gradient(circle at 22% 52%, rgba(56,189,248,0.28), transparent 28%)'
                  : 'radial-gradient(circle at 78% 52%, rgba(56,189,248,0.28), transparent 28%)',
            }}
          />
        </div>

        {/* Floating Drag Hint Badge */}
        <div className="absolute bottom-3 left-1/2 -translate-x-1/2 px-3.5 py-1 rounded-full bg-slate-900/75 backdrop-blur text-white text-[11px] font-medium pointer-events-none flex items-center space-x-1.5 shadow">
          <RotateCw className="w-3 h-3 text-blue-300" />
          <span>Kéo trái / phải trên xe để đổi góc nhìn ({angles[angleIdx].label})</span>
        </div>
      </div>

      {/* BOTTOM STUDIO CONTROLS */}
      <div className="flex flex-wrap items-center justify-between gap-3 mt-3 pt-3 border-t border-slate-100 text-xs text-slate-500">
        <div className="flex items-center space-x-2">
          <span className="font-medium text-slate-700">
            Góc hiện tại: {angles[angleIdx].label}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(1.25, Number((z + 0.1).toFixed(2))))}
            className="p-2 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
            title="Phóng to"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.9, Number((z - 0.1).toFixed(2))))}
            className="p-2 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
            title="Thu nhỏ"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setAutoSpin((p) => !p)}
            className={`flex items-center space-x-1.5 px-3.5 py-1.5 rounded-full border transition cursor-pointer ${
              autoSpin
                ? 'bg-slate-950 border-slate-950 text-white'
                : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
            }`}
          >
            {autoSpin ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            <span>{autoSpin ? 'Dừng xoay' : 'Tự động xoay'}</span>
          </button>
          <button
            type="button"
            onClick={() => setLightsOn((prev) => !prev)}
            className={`flex items-center space-x-1.5 px-3.5 py-1.5 rounded-full border transition cursor-pointer ${
              lightsOn
                ? 'bg-[#0066CC] border-[#0066CC] text-white'
                : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Lightbulb className="w-3.5 h-3.5" />
            <span>{lightsOn ? 'Đèn LED: Bật' : 'Bật đèn LED'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
