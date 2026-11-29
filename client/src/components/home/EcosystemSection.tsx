import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Cpu, Shield, Zap } from 'lucide-react';

export const EcosystemSection: React.FC = () => {
  const navigate = useNavigate();

  return (
    <section id="heritage" className="bg-[#FAFAFA] text-slate-900 py-20 px-6 lg:px-16 border-b border-slate-200/80">
      <div className="max-w-[1440px] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
        <div className="lg:col-span-6 space-y-6">
          <span className="text-xs uppercase tracking-[0.25em] text-[#0066CC] font-semibold">
            Hệ sinh thái năng lượng VIETCHARGE
          </span>
          <h2 className="font-serif text-4xl lg:text-5xl font-normal text-slate-950 leading-tight">
            An tâm di chuyển trên mọi hành trình cùng LẠC VIỆT EV
          </h2>
          <p className="text-slate-600 text-sm sm:text-base leading-relaxed">
            Mỗi chiếc xe LẠC VIỆT EV được bảo chứng bởi hệ thống trạm sạc nhanh VIETCHARGE phủ khắp các trung tâm thương mại, khu đô thị và cao tốc — kết hợp bảo hành pin lên đến 10 năm.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 pt-6 border-t border-slate-200">
            <div>
              <Zap className="w-6 h-6 text-[#0066CC] mb-2.5" />
              <div className="text-2xl font-serif text-slate-950 font-semibold">150.000+</div>
              <div className="text-xs text-slate-500 mt-1">Cổng sạc VIETCHARGE toàn quốc</div>
            </div>
            <div>
              <Shield className="w-6 h-6 text-[#0066CC] mb-2.5" />
              <div className="text-2xl font-serif text-slate-950 font-semibold">10 Năm</div>
              <div className="text-xs text-slate-500 mt-1">Bảo hành chính hãng hàng đầu</div>
            </div>
            <div>
              <Cpu className="w-6 h-6 text-[#0066CC] mb-2.5" />
              <div className="text-2xl font-serif text-slate-950 font-semibold">ADAS Lv.2</div>
              <div className="text-xs text-slate-500 mt-1">Trợ lái nâng cao thông minh</div>
            </div>
          </div>

          <div className="pt-2">
            <button
              type="button"
              onClick={() => navigate('/locations')}
              className="px-7 py-3.5 rounded-full bg-slate-950 text-white hover:bg-[#0066CC] text-xs font-semibold tracking-wider transition cursor-pointer"
            >
              Xem bản đồ Showroom & Trạm sạc VIETCHARGE
            </button>
          </div>
        </div>

        <div className="lg:col-span-6">
          <div className="relative rounded-3xl overflow-hidden border border-slate-200 bg-white p-8 shadow-sm">
            <img
              src="/assets/cars/lv-7-mpv.webp"
              alt="Lạc Việt EV Ecosystem"
              loading="lazy"
              decoding="async"
              className="w-full h-[320px] object-contain"
            />
            <div className="mt-4 pt-4 border-t border-slate-100 flex items-center justify-between">
              <div>
                <div className="text-xs uppercase tracking-[0.2em] text-[#0066CC] font-semibold">
                  VIETCHARGE Fast Network
                </div>
                <div className="font-serif text-xl text-slate-950 mt-0.5">
                  Sạc siêu nhanh 10% – 70% chỉ trong 22 – 36 phút
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
