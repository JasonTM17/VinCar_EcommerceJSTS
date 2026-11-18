import React, { useEffect, useState } from 'react';
import { Clock, MapPin, Navigation, Phone, Zap } from 'lucide-react';
import { locationsApi } from '../services/apiClient';
import { ChargingStation, Showroom } from '../types/api';

export const LocationsPage: React.FC = () => {
  const [tab, setTab] = useState<'SHOWROOMS' | 'CHARGING'>('SHOWROOMS');
  const [cityFilter, setCityFilter] = useState('');
  const [showrooms, setShowrooms] = useState<Showroom[]>([]);
  const [stations, setStations] = useState<ChargingStation[]>([]);
  const [gpsStatus, setGpsStatus] = useState<string | null>(null);

  useEffect(() => {
    window.scrollTo(0, 0);
    locationsApi.getShowrooms(cityFilter || undefined).then(setShowrooms);
    locationsApi.getChargingStations(cityFilter || undefined).then(setStations);
  }, [cityFilter]);

  const handleFindNearby = () => {
    if (!navigator.geolocation) {
      setGpsStatus('Trình duyệt không hỗ trợ định vị GPS.');
      return;
    }
    setGpsStatus('Đang định vị tọa độ của bạn...');
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const res = await locationsApi.getNearby(pos.coords.latitude, pos.coords.longitude, 50);
        setShowrooms(res.showrooms);
        setStations(res.chargingStations);
        setGpsStatus('Đã sắp xếp theo khoảng cách gần vị trí của bạn nhất.');
      },
      async () => {
        // Fallback tọa độ trung tâm TP.HCM nếu người dùng từ chối quyền GPS
        const res = await locationsApi.getNearby(10.795, 106.7218, 50);
        setShowrooms(res.showrooms);
        setStations(res.chargingStations);
        setGpsStatus('Đang hiển thị khoảng cách tính từ trung tâm TP. Hồ Chí Minh.');
      },
    );
  };

  return (
    <div className="bg-white text-slate-900 min-h-screen pt-24 pb-20 px-6 lg:px-16">
      <div className="max-w-[1440px] mx-auto">
        <div className="max-w-2xl mb-10">
          <span className="text-xs uppercase tracking-[0.25em] text-[#0066CC] font-semibold">
            Mạng lưới toàn quốc
          </span>
          <h1 className="font-serif text-4xl sm:text-5xl text-slate-950 mt-2">
            Showroom Lạc Việt EV & Trạm Sạc VIETCHARGE
          </h1>
          <p className="text-slate-600 text-sm mt-3">
            Tra cứu nhanh hệ thống cửa hàng chính hãng gần nhất để lái thử, tư vấn chuyên sâu và định vị trụ sạc siêu nhanh 250kW.
          </p>
        </div>

        {/* Filter & GPS Toolbar */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8 pb-6 border-b border-slate-200">
          <div className="inline-flex bg-slate-100 p-1 rounded-full border border-slate-200 self-start">
            <button
              type="button"
              onClick={() => setTab('SHOWROOMS')}
              className={`px-6 py-2 rounded-full text-xs font-semibold transition cursor-pointer ${
                tab === 'SHOWROOMS' ? 'bg-slate-950 text-white shadow-sm' : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              Showroom ({showrooms.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('CHARGING')}
              className={`px-6 py-2 rounded-full text-xs font-semibold transition cursor-pointer ${
                tab === 'CHARGING' ? 'bg-slate-950 text-white shadow-sm' : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              Trạm Sạc ({stations.length})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <select
              value={cityFilter}
              onChange={(e) => setCityFilter(e.target.value)}
              className="bg-slate-50 border border-slate-200 rounded-full px-5 py-2.5 text-xs text-slate-900 focus:outline-none focus:border-[#0066CC]"
            >
              <option value="">Tất cả Tỉnh / Thành phố</option>
              <option value="Hồ Chí Minh">TP. Hồ Chí Minh</option>
              <option value="Hà Nội">Hà Nội</option>
              <option value="Đồng Nai">Đồng Nai</option>
            </select>

            <button
              type="button"
              onClick={handleFindNearby}
              className="inline-flex items-center space-x-2 px-5 py-2.5 rounded-full bg-[#0066CC] hover:bg-[#0055B3] text-white text-xs font-semibold transition cursor-pointer"
            >
              <Navigation className="w-3.5 h-3.5" />
              <span>Tìm gần tôi nhất (GPS)</span>
            </button>
          </div>
        </div>

        {gpsStatus && (
          <div className="mb-6 px-4 py-2.5 rounded-xl bg-blue-50 border border-blue-200 text-blue-800 text-xs font-medium">
            {gpsStatus}
          </div>
        )}

        {tab === 'SHOWROOMS' ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {showrooms.map((sr) => (
              <div
                key={sr.id}
                className="bg-[#FAFAFA] border border-slate-200 rounded-2xl p-6 hover:border-[#0066CC] transition space-y-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-serif text-2xl text-slate-950">{sr.name}</h3>
                  {sr.distanceKm !== undefined && (
                    <span className="px-2.5 py-1 rounded-full bg-blue-50 text-[#0066CC] border border-blue-200 text-[11px] font-semibold shrink-0">
                      {sr.distanceKm} km
                    </span>
                  )}
                </div>

                <div className="space-y-2.5 text-xs text-slate-600">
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
                    <span>Giờ mở cửa: {sr.openHours}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {stations.map((cs) => (
              <div
                key={cs.id}
                className="bg-[#FAFAFA] border border-slate-200 rounded-2xl p-6 hover:border-emerald-500 transition space-y-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-serif text-2xl text-slate-950">{cs.name}</h3>
                  {cs.distanceKm !== undefined && (
                    <span className="px-2.5 py-1 rounded-full bg-blue-50 text-[#0066CC] border border-blue-200 text-[11px] font-semibold shrink-0">
                      {cs.distanceKm} km
                    </span>
                  )}
                </div>

                <div className="space-y-2.5 text-xs text-slate-600">
                  <div className="flex items-start space-x-2.5">
                    <MapPin className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <span>{cs.address}</span>
                  </div>
                  <div className="flex items-center space-x-2.5">
                    <Zap className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>Công suất: {cs.powerType}</span>
                  </div>
                  <div className="pt-2 flex items-center justify-between border-t border-slate-200">
                    <span className="text-emerald-700 font-semibold">
                      Còn trống {cs.availablePorts}/{cs.totalPorts} trụ sạc
                    </span>
                    {cs.is247 && (
                      <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-medium">
                        Hoạt động 24/7
                      </span>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
