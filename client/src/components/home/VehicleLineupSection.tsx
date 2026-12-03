import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowUpRight, BatteryCharging, Calendar, Gauge, Users, Weight } from 'lucide-react';
import { EV_CATEGORIES } from '../../data/fallbackData';
import { formatVnd, getInitialVehicles, vehiclesApi } from '../../services/apiClient';
import { VehicleCategory, VehicleModel } from '../../types/api';

type FilterTab = 'ALL' | VehicleCategory;

interface VehicleLineupSectionProps {
  activeCategory?: FilterTab;
  onChangeCategory?: (category: FilterTab) => void;
  onOpenTestDrive: (modelId?: string, showroomId?: string) => void;
}

export const VehicleLineupSection: React.FC<VehicleLineupSectionProps> = ({
  activeCategory,
  onChangeCategory,
  onOpenTestDrive,
}) => {
  const [allVehicles, setAllVehicles] = useState<VehicleModel[]>(() => getInitialVehicles());
  const [internalFilter, setInternalFilter] = useState<FilterTab>('ALL');
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  const currentFilter = activeCategory ?? internalFilter;
  const setFilter = (cat: FilterTab) => {
    setInternalFilter(cat);
    onChangeCategory?.(cat);
  };

  useEffect(() => {
    let alive = true;
    vehiclesApi.getAll().then((list) => {
      if (alive && list.length > 0) setAllVehicles(list);
    });
    return () => {
      alive = false;
    };
  }, []);

  const filteredVehicles =
    currentFilter === 'ALL'
      ? allVehicles
      : allVehicles.filter((v) => v.category === currentFilter);

  const activeMeta =
    EV_CATEGORIES.find((c) => c.id === currentFilter) || EV_CATEGORIES[0];

  return (
    <section
      id="lineup"
      className="bg-[#FAFAFA] text-slate-900 py-20 px-6 lg:px-16 border-b border-slate-200/80"
    >
      <div className="max-w-[1440px] mx-auto">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between mb-8 gap-6">
          <div>
            <span className="text-xs uppercase tracking-[0.25em] text-[#0066CC] font-semibold">
              Giao diện chọn xe theo nhu cầu
            </span>
            <h2 className="font-serif text-4xl lg:text-5xl font-normal text-slate-950 mt-2">
              Danh mục xe điện LẠC VIỆT EV
            </h2>
            <p className="text-sm text-slate-600 mt-2">
              {activeMeta.label} • Tất cả xe trưng bày đồng bộ góc quay ngang 90° trên nền trắng tinh khiết ({activeMeta.priceRange})
            </p>
          </div>
        </div>

        {/* Classification Filter Bar */}
        <div className="mb-10 overflow-x-auto pb-2">
          <div className="inline-flex bg-white p-1.5 rounded-2xl sm:rounded-full border border-slate-200 shadow-sm gap-1">
            {EV_CATEGORIES.map((tab) => {
              const count =
                tab.id === 'ALL'
                  ? allVehicles.length
                  : allVehicles.filter((v) => v.category === tab.id).length;
              const isActive = currentFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`px-4 sm:px-5 py-2.5 rounded-xl sm:rounded-full text-xs font-semibold tracking-wide whitespace-nowrap transition cursor-pointer flex items-center space-x-2 ${
                    isActive
                      ? 'bg-slate-950 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-950 hover:bg-slate-100'
                  }`}
                >
                  <span>{tab.shortLabel}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] ${
                      isActive ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-7">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-[420px] rounded-3xl bg-slate-200/60 animate-pulse" />
            ))}
          </div>
        ) : filteredVehicles.length === 0 ? (
          <div className="bg-white rounded-3xl p-12 text-center border border-slate-200">
            <p className="text-slate-600">Chưa có mẫu xe nào trong phân khúc này.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-7">
            {filteredVehicles.map((car, index) => {
              const firstVariant = car.variants?.[0];
              const categoryMeta = EV_CATEGORIES.find((c) => c.id === car.category);
              return (
                <motion.div
                  key={car.id}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.25, delay: index * 0.04 }}
                  className="group bg-white rounded-3xl overflow-hidden border border-slate-200 shadow-sm hover:shadow-xl hover:border-blue-300 transition-all duration-300 flex flex-col justify-between"
                >
                  <div>
                    {/* PURE WHITE SIDE-PROFILE STAGE */}
                    <div
                      onClick={() => navigate(`/vehicles/${car.slug}`)}
                      className="aspect-[16/9] bg-white overflow-hidden cursor-pointer relative p-4 flex items-center justify-center border-b border-slate-100"
                    >
                      <img
                        src={car.thumbnailUrl}
                        alt={car.name}
                        loading="lazy"
                        decoding="async"
                        className="w-full h-full object-contain group-hover:scale-105 transition duration-500"
                      />
                      <span className="absolute top-3.5 left-4 px-3 py-1 rounded-full bg-slate-100 text-slate-700 text-[11px] tracking-wide font-semibold">
                        {categoryMeta?.shortLabel || (car.type === 'CAR' ? 'Ô tô điện' : 'Xe máy điện')}
                      </span>
                      <span className="absolute top-3.5 right-4 px-3 py-1 rounded-full bg-blue-50 text-[#0066CC] text-[11px] font-semibold border border-blue-100">
                        {car.passengerCapacity} chỗ • {car.payloadKg} kg
                      </span>
                    </div>

                    <div className="p-6">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h3 className="font-serif text-2xl text-slate-950 font-medium">
                            {car.name}
                          </h3>
                          <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                            {car.tagline}
                          </p>
                        </div>
                      </div>

                      <div className="mt-4 pt-4 border-t border-slate-100 flex items-baseline justify-between">
                        <span className="text-[11px] uppercase tracking-wider text-slate-400 font-medium">
                          Giá định mức từ
                        </span>
                        <span className="text-xl font-bold text-[#0066CC]">
                          {formatVnd(car.basePrice)}
                        </span>
                      </div>

                      {/* Quick EV Specs */}
                      <div className="grid grid-cols-2 gap-2.5 mt-4 pt-4 border-t border-slate-100 text-xs text-slate-600">
                        <div className="flex items-center space-x-2">
                          <Users className="w-3.5 h-3.5 text-[#0066CC] shrink-0" />
                          <span>{car.passengerCapacity} hành khách</span>
                        </div>
                        <div className="flex items-center space-x-2">
                          <Weight className="w-3.5 h-3.5 text-[#0066CC] shrink-0" />
                          <span>Thực tải {car.payloadKg} kg</span>
                        </div>
                        {firstVariant && (
                          <div className="flex items-center space-x-2">
                            <BatteryCharging className="w-3.5 h-3.5 text-[#0066CC] shrink-0" />
                            <span>Cự ly {firstVariant.rangePerCharge} km</span>
                          </div>
                        )}
                        {firstVariant?.powerHp && (
                          <div className="flex items-center space-x-2">
                            <Gauge className="w-3.5 h-3.5 text-[#0066CC] shrink-0" />
                            <span>{firstVariant.powerHp} HP</span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* DUAL CONVERSION BUTTONS */}
                  <div className="px-6 pb-6 flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => navigate(`/vehicles/${car.slug}`)}
                      className="flex-1 py-3 px-4 rounded-full bg-slate-950 hover:bg-[#0066CC] text-white text-xs font-semibold tracking-wide transition flex items-center justify-center space-x-1.5 cursor-pointer"
                    >
                      <span>Cấu hình xe</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenTestDrive(car.id)}
                      className="py-3 px-4 rounded-full border border-slate-300 hover:border-[#0066CC] hover:text-[#0066CC] text-slate-700 text-xs font-semibold transition flex items-center justify-center space-x-1.5 cursor-pointer"
                      title="Đặt lịch lái thử mẫu này"
                    >
                      <Calendar className="w-3.5 h-3.5" />
                      <span>Lái thử</span>
                    </button>
                  </div>
                </motion.div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};
