import React, { useEffect, useState } from 'react';
import { Calendar, Clock, ExternalLink, MapPin, Navigation, Phone } from 'lucide-react';
import { getInitialShowrooms, locationsApi } from '../../services/apiClient';
import { Showroom } from '../../types/api';

interface NearestStoreSectionProps {
  onOpenTestDrive: (modelId?: string, showroomId?: string) => void;
}

export const NearestStoreSection: React.FC<NearestStoreSectionProps> = ({
  onOpenTestDrive,
}) => {
  const [showrooms, setShowrooms] = useState<Showroom[]>(() => getInitialShowrooms());
  const [gpsStatus, setGpsStatus] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);

  useEffect(() => {
    let alive = true;
    locationsApi.getShowrooms().then((list) => {
      if (alive && list.length > 0) setShowrooms(list);
    });
    return () => {
      alive = false;
    };
  }, []);

  const handleFindNearest = () => {
    setLocating(true);
    if (!navigator.geolocation) {
      setGpsStatus('Trình duyệt không hỗ trợ GPS. Đang hiển thị các cửa hàng tiêu biểu.');
      setLocating(false);
      return;
    }

    setGpsStatus('Đang xác định vị trí của bạn để tìm cửa hàng gần nhất...');
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const res = await locationsApi.getNearby(pos.coords.latitude, pos.coords.longitude, 50);
        setShowrooms(res.showrooms);
        setGpsStatus('Đã sắp xếp các cửa hàng theo khoảng cách gần vị trí bạn nhất.');
        setLocating(false);
      },
      async () => {
        const res = await locationsApi.getNearby(10.795, 106.7218, 50);
        setShowrooms(res.showrooms);
        setGpsStatus('Đang hiển thị khoảng cách tính từ khu vực trung tâm TP. Hồ Chí Minh.');
        setLocating(false);
      },
    );
  };

  return (
    <section
      id="nearest-store"
      className="bg-white text-slate-900 py-16 sm:py-20 px-4 sm:px-6 lg:px-12 border-b border-slate-200/80 scroll-mt-[calc(var(--header-h)+16px)]"
    >
      <div className="max-w-[1440px] mx-auto">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-10">
          <div className="max-w-2xl">
            <span className="text-xs uppercase tracking-[0.25em] text-[#0066CC] font-semibold">
              Tư vấn trực tiếp 1:1 & Trải nghiệm xe thực tế
            </span>
            <h2 className="font-serif text-4xl lg:text-5xl font-normal text-slate-950 mt-2">
              Đến cửa hàng gần nhất để lái thử & nhận ưu đãi
            </h2>
            <p className="text-sm text-slate-600 mt-3 leading-relaxed">
              Chuyên viên LẠC VIỆT EV luôn sẵn sàng đón tiếp bạn trực tiếp tại Showroom để lái thử xe thật, tư vấn chi tiết pin/sạc VIETCHARGE và tính phương án trả góp tối ưu.
            </p>
          </div>

          <button
            type="button"
            onClick={handleFindNearest}
            disabled={locating}
            className="self-start lg:self-auto px-6 py-3.5 rounded-full bg-[#0066CC] hover:bg-[#0055B3] text-white text-xs font-semibold tracking-wide shadow-md shadow-[#0066CC]/20 transition inline-flex items-center space-x-2 cursor-pointer disabled:opacity-60"
          >
            <Navigation className="w-4 h-4" />
            <span>{locating ? 'Đang định vị...' : 'Tìm cửa hàng gần tôi nhất (GPS)'}</span>
          </button>
        </div>

        {gpsStatus && (
          <div className="mb-6 px-4 py-3 rounded-2xl bg-blue-50 border border-blue-200 text-blue-800 text-xs font-medium">
            {gpsStatus}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {showrooms.map((sr, index) => (
            <div
              key={sr.id}
              className={`rounded-3xl p-7 border transition flex flex-col justify-between ${
                index === 0 && sr.distanceKm !== undefined
                  ? 'bg-blue-50/40 border-[#0066CC] shadow-md'
                  : 'bg-[#FAFAFA] border-slate-200 hover:border-slate-300'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <span className="text-[11px] uppercase tracking-widest font-semibold text-[#0066CC]">
                    {sr.city}
                  </span>
                  {sr.distanceKm !== undefined && (
                    <span className="px-2.5 py-1 rounded-full bg-[#0066CC] text-white text-[11px] font-semibold">
                      Cách {sr.distanceKm} km
                    </span>
                  )}
                </div>

                <h3 className="font-serif text-2xl text-slate-950 mt-2">{sr.name}</h3>

                <div className="mt-4 space-y-2.5 text-xs text-slate-600">
                  <div className="flex items-start space-x-2.5">
                    <MapPin className="w-4 h-4 text-[#0066CC] shrink-0 mt-0.5" />
                    <span>{sr.address}</span>
                  </div>
                  <div className="flex items-center space-x-2.5">
                    <Phone className="w-4 h-4 text-[#0066CC] shrink-0" />
                    <span className="font-semibold text-slate-800">{sr.phoneNumber}</span>
                  </div>
                  <div className="flex items-center space-x-2.5">
                    <Clock className="w-4 h-4 text-[#0066CC] shrink-0" />
                    <span>Mở cửa: {sr.openHours}</span>
                  </div>
                </div>
              </div>

              <div className="mt-6 pt-5 border-t border-slate-200/80 flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => onOpenTestDrive(undefined, sr.id)}
                  className="flex-1 py-2.5 px-4 rounded-full bg-slate-950 hover:bg-[#0066CC] text-white text-xs font-semibold transition inline-flex items-center justify-center space-x-1.5 cursor-pointer"
                >
                  <Calendar className="w-3.5 h-3.5" />
                  <span>Đặt hẹn cửa hàng này</span>
                </button>
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${sr.latitude},${sr.longitude}`}
                  target="_blank"
                  rel="noreferrer"
                  className="py-2.5 px-4 rounded-full border border-slate-300 hover:border-slate-900 text-slate-700 text-xs font-semibold transition inline-flex items-center space-x-1"
                >
                  <span>Chỉ đường</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};
