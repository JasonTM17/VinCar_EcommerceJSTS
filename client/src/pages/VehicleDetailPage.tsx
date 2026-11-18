import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, BatteryCharging, Calendar, ChevronDown, Gauge, MapPin, ShieldCheck, Users, Weight, Zap } from 'lucide-react';
import { DepositModal } from '../components/booking/DepositModal';
import { Car3DStudio } from '../components/studio/Car3DStudio';
import { LoanCalculator } from '../components/studio/LoanCalculator';
import { EV_CATEGORIES } from '../data/fallbackData';
import { formatVnd, vehiclesApi } from '../services/apiClient';
import { VehicleColor, VehicleModel, VehicleVariant } from '../types/api';

interface VehicleDetailPageProps {
  onOpenTestDrive: (modelId?: string, showroomId?: string) => void;
}

export const VehicleDetailPage: React.FC<VehicleDetailPageProps> = ({ onOpenTestDrive }) => {
  const { slug } = useParams<{ slug: string }>();
  const [vehicle, setVehicle] = useState<VehicleModel | null>(null);
  const [selectedVariant, setSelectedVariant] = useState<VehicleVariant | null>(null);
  const [selectedColor, setSelectedColor] = useState<VehicleColor | null>(null);
  const [openSpecCategory, setOpenSpecCategory] = useState<string | null>(null);
  const [depositOpen, setDepositOpen] = useState(false);

  useEffect(() => {
    window.scrollTo(0, 0);
    if (!slug) return;
    vehiclesApi.getBySlug(slug).then((data) => {
      setVehicle(data);
      if (data.variants?.length > 0) setSelectedVariant(data.variants[0]);
      if (data.colors?.length > 0) setSelectedColor(data.colors[0]);
      if (data.specificationsGrouped) {
        const firstKey = Object.keys(data.specificationsGrouped)[0];
        setOpenSpecCategory(firstKey || null);
      }
    });
  }, [slug]);

  if (!vehicle || !selectedVariant || !selectedColor) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center text-slate-500 pt-20">
        Đang tải thông tin cấu hình xe...
      </div>
    );
  }

  const totalCarPrice = Number(selectedVariant.price) + Number(selectedColor.extraPrice || 0);
  const specsGroups = vehicle.specificationsGrouped || {};

  return (
    <div className="bg-white text-slate-900 min-h-screen pt-16">
      {/* Top Breadcrumb */}
      <div className="max-w-[1440px] mx-auto px-6 lg:px-16 py-4 flex items-center justify-between border-b border-slate-200">
        <Link
          to="/"
          className="inline-flex items-center space-x-2 text-xs font-medium text-slate-600 hover:text-slate-950 transition"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Quay lại Showroom LẠC VIỆT EV</span>
        </Link>
        <div className="text-xs uppercase tracking-[0.2em] text-[#0066CC] font-semibold">
          Phòng Trưng Bày 3D & Đặt Lịch Lái Thử
        </div>
      </div>

      {/* MERCEDES E-CLASS CAMPAIGN HERO INTRO FOR THIS VEHICLE */}
      <section className="bg-gradient-to-b from-slate-50 to-white border-b border-slate-100 py-10 px-6 lg:px-16">
        <div className="max-w-[1440px] mx-auto flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="max-w-2xl">
            <span className="text-[11px] uppercase tracking-[0.24em] text-[#0066CC] font-semibold">
              {EV_CATEGORIES.find((c) => c.id === vehicle.category)?.label || 'Ô tô thuần điện LẠC VIỆT EV'}
            </span>
            <h1 className="font-serif text-4xl sm:text-5xl lg:text-6xl text-slate-950 mt-1.5 leading-tight">
              {vehicle.name} trong kỷ nguyên thuần điện
            </h1>
            <p className="text-sm sm:text-base text-slate-600 mt-3 leading-relaxed">
              {vehicle.description}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onOpenTestDrive(vehicle.id)}
              className="px-6 py-3.5 rounded-full bg-[#0066CC] hover:bg-[#0055B3] text-white text-xs font-semibold tracking-wider uppercase shadow-lg shadow-[#0066CC]/25 transition inline-flex items-center space-x-2 cursor-pointer"
            >
              <Calendar className="w-4 h-4" />
              <span>Đặt lịch lái thử miễn phí</span>
            </button>
            <Link
              to="/locations"
              className="px-5 py-3.5 rounded-full border border-slate-300 hover:border-slate-950 text-slate-800 text-xs font-semibold transition inline-flex items-center space-x-2 bg-white"
            >
              <MapPin className="w-4 h-4 text-[#0066CC]" />
              <span>Cửa hàng gần nhất</span>
            </Link>
          </div>
        </div>
      </section>

      {/* Main 3D Rotatable Model & Pure-White Configurator */}
      <section className="max-w-[1440px] mx-auto px-6 lg:px-16 py-10 grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
        {/* Left: True 360° 3D Rotatable Model + 90° Pure-White Photo */}
        <div className="lg:col-span-7 space-y-6">
          <Car3DStudio
            imageUrl={vehicle.thumbnailUrl}
            vehicleName={vehicle.name}
            vehicleSlug={vehicle.slug}
            vehicleCategory={vehicle.category}
            selectedColor={selectedColor}
          />

          {/* Quick Spec Pills */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
            <div className="bg-[#FAFAFA] border border-slate-200 rounded-2xl p-4">
              <Users className="w-5 h-5 text-[#0066CC] mb-2" />
              <div className="text-lg font-bold text-slate-950">{vehicle.passengerCapacity || 5} người</div>
              <div className="text-xs text-slate-500">Số hành khách</div>
            </div>
            <div className="bg-[#FAFAFA] border border-slate-200 rounded-2xl p-4">
              <Weight className="w-5 h-5 text-[#0066CC] mb-2" />
              <div className="text-lg font-bold text-slate-950">{vehicle.payloadKg || 450} kg</div>
              <div className="text-xs text-slate-500">Khối lượng thực tải</div>
            </div>
            <div className="bg-[#FAFAFA] border border-slate-200 rounded-2xl p-4">
              <BatteryCharging className="w-5 h-5 text-[#0066CC] mb-2" />
              <div className="text-lg font-bold text-slate-950">{selectedVariant.rangePerCharge} km</div>
              <div className="text-xs text-slate-500">Quãng đường 1 lần sạc</div>
            </div>
            <div className="bg-[#FAFAFA] border border-slate-200 rounded-2xl p-4">
              <Gauge className="w-5 h-5 text-[#0066CC] mb-2" />
              <div className="text-lg font-bold text-slate-950">
                {selectedVariant.powerHp ? `${selectedVariant.powerHp} HP` : 'Thuần điện EV'}
              </div>
              <div className="text-xs text-slate-500">
                {selectedVariant.acceleration || 'Hiệu suất vận hành'}
              </div>
            </div>
          </div>
        </div>

        {/* Right: Variant & Color Configurator Panel */}
        <div className="lg:col-span-5 bg-[#FAFAFA] border border-slate-200 rounded-3xl p-7 sm:p-8 space-y-7">
          <div>
            <div className="text-xs uppercase tracking-widest text-[#0066CC] font-semibold">
              Cấu hình cá nhân hóa
            </div>
            <h2 className="font-serif text-3xl text-slate-950 mt-1">{vehicle.name}</h2>
          </div>

          {/* 1. Select Variant */}
          <div>
            <label className="block text-xs uppercase tracking-widest text-slate-500 font-semibold mb-3">
              1. Chọn phiên bản & Gói pin
            </label>
            <div className="space-y-2.5">
              {vehicle.variants.map((variant) => {
                const active = variant.id === selectedVariant.id;
                return (
                  <button
                    key={variant.id}
                    type="button"
                    onClick={() => setSelectedVariant(variant)}
                    className={`w-full text-left p-4 rounded-2xl border transition flex items-center justify-between cursor-pointer ${
                      active
                        ? 'bg-blue-50/80 border-[#0066CC] text-slate-950 shadow-sm'
                        : 'bg-white border-slate-200 text-slate-700 hover:border-slate-400'
                    }`}
                  >
                    <div>
                      <div className="text-sm font-semibold">{variant.name}</div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        Quãng đường {variant.rangePerCharge} km
                      </div>
                    </div>
                    <div className="text-sm font-bold text-[#0066CC]">
                      {formatVnd(variant.price)}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Select Color (Updates 3D Model Live!) */}
          <div>
            <label className="block text-xs uppercase tracking-widest text-slate-500 font-semibold mb-3">
              2. Màu sơn ngoại thất (đổi trực tiếp trên mô hình 3D):{' '}
              <span className="text-slate-950 normal-case font-semibold">{selectedColor.colorName}</span>
            </label>
            <div className="flex flex-wrap items-center gap-3.5">
              {vehicle.colors.map((color) => {
                const active = color.id === selectedColor.id;
                return (
                  <button
                    key={color.id}
                    type="button"
                    onClick={() => setSelectedColor(color)}
                    title={color.colorName}
                    className={`w-10 h-10 rounded-full border-2 transition transform hover:scale-110 cursor-pointer ${
                      active ? 'ring-2 ring-[#0066CC] ring-offset-2 ring-offset-[#FAFAFA] scale-110' : 'border-slate-300'
                    }`}
                    style={{ backgroundColor: color.colorHex }}
                  />
                );
              })}
            </div>
          </div>

          {/* Price Summary & Conversion Actions */}
          <div className="pt-6 border-t border-slate-200 space-y-4">
            <div className="flex items-end justify-between">
              <div>
                <div className="text-xs text-slate-500 uppercase tracking-wider font-medium">
                  Giá cấu hình đã chọn
                </div>
                <div className="font-serif text-3xl sm:text-4xl text-slate-950 font-semibold mt-1">
                  {formatVnd(totalCarPrice)}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => onOpenTestDrive(vehicle.id)}
                className="py-3.5 px-5 rounded-full bg-[#0066CC] hover:bg-[#0055B3] text-white text-xs font-semibold tracking-wider uppercase transition shadow-md shadow-[#0066CC]/25 flex items-center justify-center space-x-2 cursor-pointer"
              >
                <Calendar className="w-4 h-4" />
                <span>Đặt lịch lái thử</span>
              </button>
              <button
                type="button"
                onClick={() => setDepositOpen(true)}
                className="py-3.5 px-5 rounded-full bg-slate-950 hover:bg-slate-800 text-white text-xs font-semibold tracking-wider uppercase transition cursor-pointer"
              >
                Đặt cọc giữ xe
              </button>
            </div>

            <Link
              to="/locations"
              className="w-full py-3 px-5 rounded-full border border-slate-300 hover:border-[#0066CC] text-slate-700 hover:text-[#0066CC] text-xs font-semibold transition flex items-center justify-center space-x-2 bg-white"
            >
              <MapPin className="w-4 h-4" />
              <span>Đến cửa hàng gần nhất để được tư vấn 1:1</span>
            </Link>
          </div>
        </div>
      </section>

      {/* Mercedes Campaign Selling Pillars */}
      <section className="bg-slate-950 text-white py-16 px-6 lg:px-16">
        <div className="max-w-[1440px] mx-auto grid grid-cols-1 md:grid-cols-3 gap-8">
          <div className="p-6 rounded-2xl bg-white/5 border border-white/10">
            <Zap className="w-6 h-6 text-blue-400 mb-3" />
            <h3 className="font-serif text-2xl mb-2">Vận hành thuần điện êm ái</h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              Không tiếng ồn động cơ, mô-men xoắn tức thì và khả năng leo dốc ổn định ngay cả khi chở đủ {vehicle.passengerCapacity} người & {vehicle.payloadKg} kg thực tải.
            </p>
          </div>
          <div className="p-6 rounded-2xl bg-white/5 border border-white/10">
            <BatteryCharging className="w-6 h-6 text-blue-400 mb-3" />
            <h3 className="font-serif text-2xl mb-2">Mạng lưới sạc VIETCHARGE 24/7</h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              Tầm di chuyển {selectedVariant.rangePerCharge} km mỗi lần sạc cùng trạm sạc siêu nhanh DC 250kW nạp 10–70% chỉ trong khoảng 22–36 phút.
            </p>
          </div>
          <div className="p-6 rounded-2xl bg-white/5 border border-white/10">
            <ShieldCheck className="w-6 h-6 text-blue-400 mb-3" />
            <h3 className="font-serif text-2xl mb-2">Bảo hành 10 năm & Lái thử tận nơi</h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              Miễn 100% lệ phí trước bạ xe điện. Đặt lịch lái thử ngay hôm nay để trải nghiệm trực tiếp tại Showroom LẠC VIỆT EV gần bạn nhất.
            </p>
          </div>
        </div>
      </section>

      {/* Specifications Accordion Section */}
      {Object.keys(specsGroups).length > 0 && (
        <section className="bg-[#FAFAFA] text-slate-900 py-16 px-6 lg:px-16 border-t border-slate-200">
          <div className="max-w-4xl mx-auto">
            <div className="text-center mb-10">
              <span className="text-xs uppercase tracking-[0.25em] text-[#0066CC] font-semibold">
                Thông số chi tiết
              </span>
              <h2 className="font-serif text-4xl text-slate-950 mt-2">
                Thông số kỹ thuật {vehicle.name}
              </h2>
            </div>

            <div className="space-y-3">
              {Object.entries(specsGroups).map(([category, items]) => {
                const isOpen = openSpecCategory === category;
                return (
                  <div
                    key={category}
                    className="bg-white rounded-2xl border border-slate-200 overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => setOpenSpecCategory(isOpen ? null : category)}
                      className="w-full px-6 py-5 flex items-center justify-between text-left font-semibold text-base text-slate-950 hover:bg-slate-50 transition cursor-pointer"
                    >
                      <span>{category}</span>
                      <ChevronDown
                        className={`w-5 h-5 text-slate-500 transition-transform ${
                          isOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    {isOpen && (
                      <div className="px-6 pb-5 divide-y divide-slate-100 border-t border-slate-100">
                        {items.map((spec) => (
                          <div
                            key={spec.key}
                            className="py-3.5 flex flex-col sm:flex-row sm:justify-between gap-1 text-sm"
                          >
                            <span className="text-slate-500">{spec.key}</span>
                            <span className="font-medium text-slate-900">{spec.value}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* Loan Calculator connected to selected price */}
      <LoanCalculator
        carPrice={totalCarPrice}
        onBookDeposit={() => setDepositOpen(true)}
      />

      <DepositModal
        isOpen={depositOpen}
        onClose={() => setDepositOpen(false)}
        vehicle={vehicle}
        variant={selectedVariant}
        color={selectedColor}
      />
    </div>
  );
};
