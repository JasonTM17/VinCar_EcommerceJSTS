import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Calculator, Calendar, MapPin, ShieldCheck } from 'lucide-react';

interface RecommendationsSectionProps {
  onOpenTestDrive: (modelId?: string, showroomId?: string) => void;
}

export const RecommendationsSection: React.FC<RecommendationsSectionProps> = ({
  onOpenTestDrive,
}) => {
  const navigate = useNavigate();

  const cards = [
    {
      badge: 'CẤU HÌNH XE TRỰC TUYẾN',
      title: 'Tùy biến màu sơn & gói pin',
      desc: 'Chọn phiên bản thuê pin hoặc kèm pin LFP, xem thông số hành khách & thực tải trước khi đặt cọc.',
      cta: 'Cấu hình LV-Sport GT',
      image: '/assets/cars/lv-sport-gt.webp',
      onClick: () => navigate('/vehicles/lv-sport-gt'),
      icon: ShieldCheck,
    },
    {
      badge: 'TRẢI NGHIỆM THỰC TẾ',
      title: 'Đặt lịch lái thử miễn phí',
      desc: 'Cảm nhận khả năng tăng tốc mượt mà của động cơ thuần điện cùng chuyên viên tư vấn 1:1.',
      cta: 'Đặt lịch ngay',
      image: '/assets/cars/lv-urban-c5.webp',
      onClick: () => onOpenTestDrive('lv-urban-c5'),
      icon: Calendar,
    },
    {
      badge: 'SHOWROOM & VIETCHARGE',
      title: 'Tìm cửa hàng gần bạn nhất',
      desc: 'Định vị GPS tức thì để đến Showroom gần nhất xem xe thật, nhận báo giá lăn bánh & ưu đãi.',
      cta: 'Tìm cửa hàng',
      image: '/assets/cars/lv-5-suv.webp',
      onClick: () => {
        document.getElementById('nearest-store')?.scrollIntoView({ behavior: 'smooth' });
      },
      icon: MapPin,
    },
    {
      badge: 'TÀI CHÍNH LINH HOẠT',
      title: 'Dự toán lăn bánh & Trả góp',
      desc: 'Miễn 100% lệ phí trước bạ xe điện, hỗ trợ vay trả góp ưu đãi cố định chỉ từ 7.5%/năm.',
      cta: 'Tính chi phí',
      image: '/assets/cars/lv-mini-m4.webp',
      onClick: () => {
        document.getElementById('calculator')?.scrollIntoView({ behavior: 'smooth' });
      },
      icon: Calculator,
    },
  ];

  return (
    <section className="bg-white text-slate-900 py-16 lg:py-20 px-6 lg:px-16 border-b border-slate-100">
      <div className="max-w-[1440px] mx-auto">
        <div className="flex flex-col md:flex-row md:items-end justify-between mb-10 gap-4">
          <div>
            <span className="text-xs uppercase tracking-[0.25em] text-[#0066CC] font-semibold">
              Trải nghiệm khách hàng
            </span>
            <h2 className="font-serif text-3xl lg:text-4xl font-normal text-slate-950 mt-2">
              Từ xem xe đến lái thử tại cửa hàng chỉ trong 1 chạm
            </h2>
          </div>
          <p className="text-sm text-slate-500 max-w-md">
            Mọi mẫu xe LẠC VIỆT EV đều được trưng bày đồng nhất góc ngang trên nền trắng để bạn dễ so sánh dáng xe, sức chở và thực tải.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          {cards.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                onClick={item.onClick}
                className="group cursor-pointer flex flex-col justify-between bg-white hover:bg-slate-50/80 transition rounded-3xl overflow-hidden border border-slate-200 hover:border-[#0066CC] shadow-sm hover:shadow-lg"
              >
                <div>
                  <div className="aspect-[16/9] overflow-hidden bg-white p-3 relative border-b border-slate-100">
                    <img
                      src={item.image}
                      alt={item.title}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-contain group-hover:scale-105 transition duration-500"
                    />
                    <div className="absolute top-3 left-3 w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-[#0066CC]">
                      <Icon className="w-4 h-4" />
                    </div>
                  </div>
                  <div className="p-6">
                    <span className="text-[11px] uppercase tracking-[0.18em] text-[#0066CC] font-semibold">
                      {item.badge}
                    </span>
                    <h3 className="font-serif text-2xl text-slate-950 mt-1.5 mb-2 leading-snug">
                      {item.title}
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">{item.desc}</p>
                  </div>
                </div>

                <div className="px-6 pb-6 pt-1 flex items-center text-xs font-semibold text-slate-900 group-hover:text-[#0066CC] transition">
                  <span>{item.cta}</span>
                  <ArrowRight className="w-4 h-4 ml-2 group-hover:translate-x-1.5 transition" />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
};
