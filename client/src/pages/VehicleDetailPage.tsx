import React, { Suspense, lazy, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ChevronDown } from 'lucide-react';
import { Car3DStudio } from '../components/studio/Car3DStudio';
import { formatVnd, vehiclesApi } from '../services/apiClient';
import { VehicleColor, VehicleModel, VehicleVariant } from '../types/api';

const DepositModal = lazy(() =>
  import('../components/booking/DepositModal').then((m) => ({ default: m.DepositModal })),
);

interface VehicleDetailPageProps {
  onOpenTestDrive: (modelId?: string, showroomId?: string) => void;
}

const REVEAL_MOTION = {
  initial: { opacity: 0, y: 12 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, amount: 0.15 },
  transition: { duration: 0.8, ease: [0.22, 1, 0.36, 1] as const },
};

function formatAccelerationOnly(raw?: string | null): string {
  if (!raw) return '3,1 giây';
  const match = raw.match(/[\d.,]+/);
  return match ? `${match[0].replace('.', ',')} giây` : raw;
}

export const VehicleDetailPage: React.FC<VehicleDetailPageProps> = ({ onOpenTestDrive }) => {
  const { slug } = useParams<{ slug: string }>();
  const initialVehicle = slug ? vehiclesApi.getCachedBySlug(slug) ?? null : null;
  const [vehicle, setVehicle] = useState<VehicleModel | null>(initialVehicle);
  const [selectedVariant, setSelectedVariant] = useState<VehicleVariant | null>(
    initialVehicle?.variants?.[0] ?? null,
  );
  const [selectedColor, setSelectedColor] = useState<VehicleColor | null>(
    initialVehicle?.colors?.[0] ?? null,
  );
  const [openSpecCategory, setOpenSpecCategory] = useState<string | null>(() => {
    if (!initialVehicle?.specificationsGrouped) return null;
    return Object.keys(initialVehicle.specificationsGrouped)[0] || null;
  });
  const [depositOpen, setDepositOpen] = useState(false);

  useEffect(() => {
    window.scrollTo(0, 0);
    if (!slug) return;
    const cached = vehiclesApi.getCachedBySlug(slug);
    if (cached) {
      setVehicle(cached);
      if (cached.variants?.length > 0) setSelectedVariant(cached.variants[0]);
      if (cached.colors?.length > 0) setSelectedColor(cached.colors[0]);
      if (cached.specificationsGrouped) {
        setOpenSpecCategory(Object.keys(cached.specificationsGrouped)[0] || null);
      }
    }
    let alive = true;
    vehiclesApi.getBySlug(slug).then((data) => {
      if (!alive) return;
      setVehicle(data);
      if (data.variants?.length > 0) setSelectedVariant(data.variants[0]);
      if (data.colors?.length > 0) setSelectedColor(data.colors[0]);
      if (data.specificationsGrouped) {
        const firstKey = Object.keys(data.specificationsGrouped)[0];
        setOpenSpecCategory(firstKey || null);
      }
    });
    return () => {
      alive = false;
    };
  }, [slug]);

  if (!vehicle || !selectedVariant || !selectedColor) {
    return (
      <div className="campaign-theme min-h-screen flex items-center justify-center text-[#C9C5BD] pt-24">
        Đang tải thông tin cấu hình xe...
      </div>
    );
  }

  // Highest variant for consistent hero stats ("Bản Track" on LV-Sport GT, or top trim on other models)
  const topVariant = vehicle.variants[vehicle.variants.length - 1] || selectedVariant;
  const baseVariant = vehicle.variants[0] || selectedVariant;
  const topLabel = vehicle.slug === 'lv-sport-gt' ? 'Bản Track' : topVariant.name.split('(')[0].trim();
  const baseLabel = vehicle.slug === 'lv-sport-gt' ? 'bản Base' : 'bản tiêu chuẩn';

  const heroImage =
    vehicle.slug === 'lv-sport-gt'
      ? '/assets/cars/lv-sport-hero-dark.webp'
      : `/assets/cars/spin-dark/${vehicle.slug}-34right.webp`;

  const totalCarPrice = Number(selectedVariant.price) + Number(selectedColor.extraPrice || 0);
  const specsGroups = vehicle.specificationsGrouped || {};

  const scrollToConfigurator = () => {
    document.getElementById('configurator')?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <div className="campaign-theme min-h-screen pt-16 bg-[#0B0B0C] text-[#F5F3EE]">
      {/* 1. FULL-BLEED CAMPAIGN HERO (NO BORDER, NO RADIUS, GRADIENT TO #000 AT BOTTOM) */}
      <section className="relative w-full overflow-hidden bg-black">
        <div className="relative w-full h-[64vh] sm:h-[74vh] min-h-[460px] max-h-[760px]">
          <img
            src={heroImage}
            alt={vehicle.name}
            className="w-full h-full object-cover object-center block"
          />
          {/* Smooth bottom transition into solid #000000 */}
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                'linear-gradient(to bottom, rgba(11,11,12,0.28) 0%, rgba(0,0,0,0.08) 38%, rgba(0,0,0,0.82) 76%, #000000 100%)',
            }}
          />
        </div>

        {/* Hero Copy sitting cleanly on solid black gradient */}
        <div className="relative bg-black px-6 lg:px-16 pb-16 -mt-20 sm:-mt-28 z-10">
          <div className="max-w-[1280px] mx-auto pt-4">
            <h1 className="font-display text-3xl sm:text-5xl lg:text-[54px] font-medium text-[#F5F3EE] leading-[1.24] tracking-tight sm:whitespace-nowrap py-1">
              {vehicle.name}
            </h1>

            <p className="mt-4 max-w-2xl text-[15px] text-[#F5F3EE]/85 font-light leading-[1.7]">
              Mẫu ô tô điện {vehicle.passengerCapacity} chỗ với khối lượng thực tải {vehicle.payloadKg} kg, thiết kế cho nhu cầu di chuyển cá nhân hàng ngày. Phiên bản cao nhất ({topLabel}) đạt tầm hoạt động {topVariant.rangePerCharge} km mỗi lần sạc.
            </p>

            <p className="mt-4 text-xs tracking-wide text-[#C9C5BD]">
              Giá bán lẻ khuyến nghị: {formatVnd(baseVariant.price)} ({baseLabel})
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-6">
              {/* Single Primary CTA */}
              <button
                type="button"
                onClick={() => onOpenTestDrive(vehicle.id)}
                className="px-7 py-3.5 rounded-[2px] bg-[#C9C5BD] hover:bg-[#F5F3EE] text-[#0B0B0C] text-xs font-medium uppercase tracking-[0.18em] transition-colors cursor-pointer"
              >
                Đăng ký lái thử
              </button>

              {/* Subtle underlined text links */}
              <button
                type="button"
                onClick={scrollToConfigurator}
                className="text-xs uppercase tracking-[0.14em] text-[#F5F3EE] underline underline-offset-4 decoration-[0.5px] decoration-[#C9C5BD] hover:text-[#C9C5BD] transition-colors cursor-pointer"
              >
                Xoay mô hình 3D
              </button>

              <Link
                to="/locations"
                className="text-xs uppercase tracking-[0.14em] text-[#F5F3EE] underline underline-offset-4 decoration-[0.5px] decoration-[#C9C5BD] hover:text-[#C9C5BD] transition-colors"
              >
                Cửa hàng gần nhất
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* 2. EXACTLY 3 KEY METRICS (NO ICON, NO CARD, NO BORDER, VERTICAL HAIRLINE DIVIDERS) */}
      <motion.section
        {...REVEAL_MOTION}
        className="bg-[#0B0B0C] px-6 lg:px-16 py-16 sm:py-20 border-b border-[#C9C5BD]/15"
      >
        <div className="max-w-[1280px] mx-auto">
          <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[#C9C5BD]/20">
            <div className="py-5 sm:py-2 sm:pr-8">
              <div className="font-display text-[2.5rem] font-medium leading-none text-[#F5F3EE]">
                {formatAccelerationOnly(topVariant.acceleration)}
              </div>
              <div className="mt-3 text-[11px] uppercase tracking-[0.18em] text-[#C9C5BD]">
                0–100 KM/H · {topLabel}
              </div>
            </div>

            <div className="py-5 sm:py-2 sm:px-8">
              <div className="font-display text-[2.5rem] font-medium leading-none text-[#F5F3EE]">
                {topVariant.rangePerCharge} km
              </div>
              <div className="mt-3 text-[11px] uppercase tracking-[0.18em] text-[#C9C5BD]">
                Quãng đường · {topLabel}
              </div>
            </div>

            <div className="py-5 sm:py-2 sm:pl-8">
              <div className="font-display text-[2.5rem] font-medium leading-none text-[#F5F3EE]">
                22 phút
              </div>
              <div className="mt-3 text-[11px] uppercase tracking-[0.18em] text-[#C9C5BD]">
                Sạc 10–80% · DC 250kW
              </div>
            </div>
          </div>

          <p className="mt-8 text-[11px] text-[#C9C5BD]/70 tracking-wide">
            Quãng đường theo chuẩn WLTP, {topLabel}.
          </p>
        </div>
      </motion.section>

      {/* 3. STORYTELLING SECTION: 4 ALTERNATING BLOCKS (>=120px DESKTOP, 72px MOBILE) */}
      <section className="bg-[#0B0B0C] px-6 lg:px-16 py-[72px] lg:py-[128px]">
        <div className="max-w-[1280px] mx-auto space-y-[72px] lg:space-y-[128px]">
          {/* Block a) Sạc nhanh — Image Left */}
          <motion.div
            {...REVEAL_MOTION}
            className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-16 items-center"
          >
            <div className="lg:col-span-7">
              <div className="aspect-[4/3] w-full overflow-hidden rounded-none bg-[#121214]">
                <img
                  src="/assets/cars/campaign/story-charging.webp"
                  alt="Sạc nhanh DC 250kW"
                  loading="lazy"
                  decoding="async"
                  className="w-full h-full object-cover rounded-none block"
                />
              </div>
            </div>
            <div className="lg:col-span-5 space-y-4">
              <h2 className="font-display text-3xl sm:text-4xl font-medium text-[#F5F3EE]">
                Nạp năng lượng trong 22 phút
              </h2>
              <p className="text-[15px] text-[#F5F3EE]/75 font-light leading-[1.7]">
                Bộ pin LFP 82 kWh hỗ trợ cổng sạc nhanh một chiều công suất 250 kW, nạp từ 10% lên 80% dung lượng trong 22 phút tại hệ thống trạm sạc VIETCHARGE.
              </p>
            </div>
          </motion.div>

          {/* Block b) Vận hành — Text Left, Image Right */}
          <motion.div
            {...REVEAL_MOTION}
            className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-16 items-center"
          >
            <div className="lg:col-span-5 space-y-4 order-2 lg:order-1">
              <h2 className="font-display text-3xl sm:text-4xl font-medium text-[#F5F3EE]">
                Truyền động điện hai cầu
              </h2>
              <p className="text-[15px] text-[#F5F3EE]/75 font-light leading-[1.7]">
                Động cơ điện đạt công suất tối đa {topVariant.powerHp || 450} mã lực trên {topLabel}, đưa xe tăng tốc từ 0 lên 100 km/h trong {formatAccelerationOnly(topVariant.acceleration)} với độ bám đường ổn định.
              </p>
            </div>
            <div className="lg:col-span-7 order-1 lg:order-2">
              <div className="aspect-[4/3] w-full overflow-hidden rounded-none bg-[#121214]">
                <img
                  src="/assets/cars/campaign/story-motion.webp"
                  alt="Vận hành ổn định trên đường trường"
                  loading="lazy"
                  decoding="async"
                  className="w-full h-full object-cover rounded-none block"
                />
              </div>
            </div>
          </motion.div>

          {/* Block c) Thiết kế — Image Left */}
          <motion.div
            {...REVEAL_MOTION}
            className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-16 items-center"
          >
            <div className="lg:col-span-7">
              <div className="aspect-[4/3] w-full overflow-hidden rounded-none bg-[#121214]">
                <img
                  src="/assets/cars/campaign/story-detail.webp"
                  alt="Chi tiết thiết kế ngoại thất"
                  loading="lazy"
                  decoding="async"
                  className="w-full h-full object-cover rounded-none block"
                />
              </div>
            </div>
            <div className="lg:col-span-5 space-y-4">
              <h2 className="font-display text-3xl sm:text-4xl font-medium text-[#F5F3EE]">
                Tỷ lệ khí động học
              </h2>
              <p className="text-[15px] text-[#F5F3EE]/75 font-light leading-[1.7]">
                Cụm đèn LED định vị thanh mảnh nối liền hốc gió trước, kết hợp bộ mâm hợp kim đa chấu và mui kính đen liền mạch giúp giảm hệ số cản gió xuống 0,21 Cd.
              </p>
            </div>
          </motion.div>
        </div>
      </section>

      {/* 4. DEDICATED CAR CONFIGURATOR SECTION ("Thiết kế cấu hình xe") */}
      <motion.section
        {...REVEAL_MOTION}
        id="configurator"
        className="bg-[#0B0B0C] border-t border-[#C9C5BD]/20 px-6 lg:px-16 pt-24 pb-20 scroll-mt-20"
      >
        <div className="max-w-[1280px] mx-auto">
          <h2 className="font-display text-3xl sm:text-4xl font-medium text-[#F5F3EE] mb-12">
            Thiết kế cấu hình xe
          </h2>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-start">
            {/* LEFT COLUMN: Large Dark Turntable Viewport + Compact Vertical Icon Bar */}
            <div className="lg:col-span-7 space-y-6">
              <Car3DStudio
                imageUrl={vehicle.thumbnailUrl}
                vehicleName={vehicle.name}
                vehicleSlug={vehicle.slug}
                vehicleCategory={vehicle.category}
                selectedColor={selectedColor}
              />

              {/* Live metrics updated according to the currently selected variant */}
              <div className="grid grid-cols-3 divide-x divide-[#C9C5BD]/20 pt-2">
                <div className="pr-4">
                  <div className="text-lg font-medium text-[#F5F3EE]">
                    {selectedVariant.rangePerCharge} km
                  </div>
                  <div className="text-[11px] uppercase tracking-[0.14em] text-[#C9C5BD]/80 mt-0.5">
                    Quãng đường
                  </div>
                </div>
                <div className="px-4">
                  <div className="text-lg font-medium text-[#F5F3EE]">
                    {selectedVariant.powerHp ? `${selectedVariant.powerHp} HP` : 'Thuần điện'}
                  </div>
                  <div className="text-[11px] uppercase tracking-[0.14em] text-[#C9C5BD]/80 mt-0.5">
                    Công suất
                  </div>
                </div>
                <div className="pl-4">
                  <div className="text-lg font-medium text-[#F5F3EE]">
                    {selectedVariant.acceleration || `${vehicle.payloadKg} kg`}
                  </div>
                  <div className="text-[11px] uppercase tracking-[0.14em] text-[#C9C5BD]/80 mt-0.5">
                    {selectedVariant.acceleration ? 'Tăng tốc' : 'Thực tải'}
                  </div>
                </div>
              </div>
            </div>

            {/* RIGHT COLUMN: Minimalist Line-Divided Variant List (no boxes, no pills), Price Once at Bottom, 1 Primary CTA */}
            <div className="lg:col-span-5 flex flex-col justify-between space-y-8">
              {/* 1. Minimalist hairline-divided version selector */}
              <div>
                <div className="text-[11px] uppercase tracking-[0.18em] text-[#C9C5BD] mb-3">
                  Phiên bản cấu hình
                </div>
                <div className="divide-y divide-[#C9C5BD]/20 border-t border-b border-[#C9C5BD]/20">
                  {vehicle.variants.map((variant) => {
                    const active = variant.id === selectedVariant.id;
                    return (
                      <button
                        key={variant.id}
                        type="button"
                        onClick={() => setSelectedVariant(variant)}
                        className="w-full py-4 text-left flex items-baseline justify-between gap-4 transition-colors cursor-pointer group"
                      >
                        <div>
                          <div
                            className={`text-sm transition-colors ${
                              active
                                ? 'text-[#F5F3EE] font-medium'
                                : 'text-[#F5F3EE]/60 group-hover:text-[#F5F3EE]'
                            }`}
                          >
                            {active ? `— ${variant.name}` : variant.name}
                          </div>
                          <div className="text-[11px] text-[#C9C5BD]/70 mt-1">
                            {variant.rangePerCharge} km · {variant.powerHp || 280} HP
                          </div>
                        </div>
                        <div
                          className={`text-xs shrink-0 ${
                            active ? 'text-[#C9C5BD] font-medium' : 'text-[#C9C5BD]/55'
                          }`}
                        >
                          {formatVnd(variant.price)}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 2. Exterior Color Selector */}
              <div>
                <div className="text-[11px] uppercase tracking-[0.18em] text-[#C9C5BD] mb-3">
                  Màu ngoại thất: <span className="text-[#F5F3EE] normal-case">{selectedColor.colorName}</span>
                </div>
                <div className="flex items-center gap-3">
                  {vehicle.colors.map((color) => {
                    const active = color.id === selectedColor.id;
                    return (
                      <button
                        key={color.id}
                        type="button"
                        onClick={() => setSelectedColor(color)}
                        title={color.colorName}
                        className={`w-7 h-7 rounded-[2px] border transition cursor-pointer ${
                          active
                            ? 'border-[#F5F3EE] ring-1 ring-[#C9C5BD] ring-offset-2 ring-offset-[#0B0B0C]'
                            : 'border-[#C9C5BD]/30 opacity-75 hover:opacity-100'
                        }`}
                        style={{ backgroundColor: color.colorHex }}
                      />
                    );
                  })}
                </div>
              </div>

              {/* 3. Large Single Price Display + Single Primary CTA + Secondary Link */}
              <div className="pt-6 border-t border-[#C9C5BD]/20 space-y-5">
                <div>
                  <div className="text-[11px] uppercase tracking-[0.18em] text-[#C9C5BD]">
                    Tổng giá cấu hình
                  </div>
                  <div className="font-display text-4xl font-medium text-[#F5F3EE] mt-1">
                    {formatVnd(totalCarPrice)}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-6">
                  <button
                    type="button"
                    onClick={() => onOpenTestDrive(vehicle.id)}
                    className="px-7 py-3.5 rounded-[2px] bg-[#C9C5BD] hover:bg-[#F5F3EE] text-[#0B0B0C] text-xs font-medium uppercase tracking-[0.18em] transition-colors cursor-pointer"
                  >
                    Đặt lịch lái thử
                  </button>

                  <button
                    type="button"
                    onClick={() => setDepositOpen(true)}
                    className="text-xs uppercase tracking-[0.14em] text-[#F5F3EE] underline underline-offset-4 decoration-[0.5px] decoration-[#C9C5BD] hover:text-[#C9C5BD] transition-colors cursor-pointer"
                  >
                    Đặt cọc giữ xe
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </motion.section>

      {/* 5. SPECIFICATIONS ACCORDION */}
      {Object.keys(specsGroups).length > 0 && (
        <section className="bg-[#0B0B0C] border-t border-[#C9C5BD]/15 px-6 lg:px-16 py-16">
          <div className="max-w-4xl mx-auto">
            <h2 className="font-display text-3xl text-[#F5F3EE] font-medium mb-8">
              Thông số kỹ thuật {vehicle.name}
            </h2>

            <div className="divide-y divide-[#C9C5BD]/20 border-t border-b border-[#C9C5BD]/20">
              {Object.entries(specsGroups).map(([category, items]) => {
                const isOpen = openSpecCategory === category;
                return (
                  <div key={category}>
                    <button
                      type="button"
                      onClick={() => setOpenSpecCategory(isOpen ? null : category)}
                      className="w-full py-5 flex items-center justify-between text-left text-sm font-normal text-[#F5F3EE] hover:text-[#C9C5BD] transition-colors cursor-pointer"
                    >
                      <span>{category}</span>
                      <ChevronDown
                        className={`w-4 h-4 text-[#C9C5BD] transition-transform ${
                          isOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    {isOpen && (
                      <div className="pb-5 space-y-2.5 text-xs">
                        {items.map((spec) => (
                          <div
                            key={spec.key}
                            className="flex flex-col sm:flex-row sm:justify-between gap-1 py-1.5 border-t border-[#C9C5BD]/10"
                          >
                            <span className="text-[#C9C5BD]/75">{spec.key}</span>
                            <span className="text-[#F5F3EE]">{spec.value}</span>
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

      {/* 6. STORYTELLING BLOCK d) POLICY SECTION AT BOTTOM (TEXT ONLY, NO IMAGE) */}
      <motion.section
        {...REVEAL_MOTION}
        className="bg-[#0B0B0C] border-t border-[#C9C5BD]/20 px-6 lg:px-16 py-[72px] lg:py-[128px]"
      >
        <div className="max-w-[1280px] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-5">
            <div className="text-[11px] uppercase tracking-[0.18em] text-[#C9C5BD] mb-3">
              Chính sách & Hậu mãi
            </div>
            <h2 className="font-display text-3xl sm:text-4xl font-medium text-[#F5F3EE]">
              Bảo hành và ưu đãi thuế
            </h2>
          </div>
          <div className="lg:col-span-7 space-y-4 text-[15px] text-[#F5F3EE]/80 font-light leading-[1.7]">
            <p>
              Xe và bộ pin cao áp được bảo hành chính hãng 10 năm hoặc 200.000 km tùy điều kiện nào đến trước. Ô tô thuần điện được áp dụng mức lệ phí trước bạ 0% theo chính sách hiện hành dành cho phương tiện không phát thải.
            </p>
            <div>
              <Link
                to="/locations"
                className="text-xs uppercase tracking-[0.14em] text-[#F5F3EE] underline underline-offset-4 decoration-[0.5px] decoration-[#C9C5BD] hover:text-[#C9C5BD] transition-colors"
              >
                Tìm cửa hàng gần nhất để tư vấn chính sách chi tiết
              </Link>
            </div>
          </div>
        </div>
      </motion.section>

      {depositOpen && (
        <Suspense fallback={null}>
          <DepositModal
            isOpen={depositOpen}
            onClose={() => setDepositOpen(false)}
            vehicle={vehicle}
            variant={selectedVariant}
            color={selectedColor}
          />
        </Suspense>
      )}
    </div>
  );
};
