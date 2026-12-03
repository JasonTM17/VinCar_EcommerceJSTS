import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, BatteryCharging, Calendar, MapPin, ShieldCheck, Zap } from 'lucide-react';

interface CampaignHighlightSectionProps {
  onOpenTestDrive: (modelId?: string, showroomId?: string) => void;
}

export const CampaignHighlightSection: React.FC<CampaignHighlightSectionProps> = ({
  onOpenTestDrive,
}) => {
  const navigate = useNavigate();

  const highlights = [
    {
      icon: Zap,
      stat: '3.1 giây',
      label: 'Tăng tốc 0 – 100 km/h',
      desc: 'Mô-men xoắn tức thì từ hai mô-tơ điện hiệu suất cao lên tới 450 HP — phản hồi chân ga mượt mà không độ trễ.',
    },
    {
      icon: BatteryCharging,
      stat: '22 phút',
      label: 'Sạc nhanh VIETCHARGE 10–80%',
      desc: 'Quãng đường di chuyển thực tế lên đến 540 km/lần sạc, kết nối 150.000+ trụ sạc siêu nhanh trên toàn quốc.',
    },
    {
      icon: ShieldCheck,
      stat: '0 VNĐ',
      label: 'Lệ phí trước bạ & Bảo hành 10 năm',
      desc: 'Hưởng trọn ưu đãi thuế trước bạ 0% cho xe thuần điện cùng gói bảo dưỡng và cứu hộ pin 24/7 chính hãng.',
    },
    {
      icon: MapPin,
      stat: '30 giây',
      label: 'Đặt lịch lái thử & Tư vấn 1:1',
      desc: 'Trải nghiệm thực tế xe ngay tại Showroom gần nhà bạn cùng chuyên viên tư vấn tài chính trả góp tối ưu.',
    },
  ];

  return (
    <section className="bg-white text-slate-900 py-20 px-6 lg:px-16 border-b border-slate-200/80">
      <div className="max-w-[1440px] mx-auto">
        {/* Mercedes E-Class 350 e Inspired Asymmetric Campaign Showcase */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center mb-16">
          <div className="lg:col-span-6 space-y-5">
            <span className="text-xs uppercase tracking-[0.25em] text-[#0066CC] font-semibold">
              LẠC VIỆT EV trong kỷ nguyên điện hóa
            </span>
            <h2 className="font-serif text-4xl sm:text-5xl text-slate-950 leading-[1.12]">
              Thiết kế để chinh phục ngay từ cái nhìn đầu tiên
            </h2>
            <p className="text-slate-600 text-sm sm:text-base leading-relaxed">
              Tham khảo chuẩn mực trình diễn xe sang Châu Âu: chúng tôi tách riêng từng phân khúc ô tô điện theo <strong className="font-semibold text-slate-900">số hành khách</strong> và <strong className="font-semibold text-slate-900">khối lượng thực tải</strong>, giúp bạn chọn đúng mẫu xe tối ưu chi phí mà vẫn tận hưởng công nghệ dẫn đầu.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => navigate('/vehicles/lv-sport-gt')}
                className="px-6 py-3.5 rounded-full bg-slate-950 hover:bg-[#0066CC] text-white text-xs font-semibold tracking-wider transition inline-flex items-center space-x-2 cursor-pointer"
              >
                <span>Trải nghiệm mô hình 3D xoay 360°</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onOpenTestDrive('lv-sport-gt')}
                className="px-6 py-3.5 rounded-full border border-slate-300 hover:border-slate-950 text-slate-800 text-xs font-semibold tracking-wider transition inline-flex items-center space-x-2 cursor-pointer"
              >
                <Calendar className="w-4 h-4 text-[#0066CC]" />
                <span>Đăng ký lái thử ngay</span>
              </button>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div
              onClick={() => navigate('/vehicles/lv-sport-gt')}
              className="group cursor-pointer bg-white rounded-3xl border border-slate-200 p-6 shadow-sm hover:shadow-xl transition"
            >
              <div className="aspect-[16/9] flex items-center justify-center overflow-hidden bg-white">
                <img
                  src="/assets/cars/lv-sport-gt.webp"
                  alt="Lạc Việt LV-Sport GT"
                  loading="lazy"
                  decoding="async"
                  className="w-full h-full object-contain group-hover:scale-105 transition duration-500"
                />
              </div>
              <div className="mt-4 pt-4 border-t border-slate-100 flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-950">
                  Lạc Việt LV-Sport GT • 2 hành khách • Thực tải 220 kg
                </span>
                <span className="text-[#0066CC] font-bold">Từ 690.000.000 VNĐ →</span>
              </div>
            </div>
          </div>
        </div>

        {/* 4 PERSUASIVE VALUE PILLARS */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {highlights.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.label}
                className="bg-[#FAFAFA] border border-slate-200/90 rounded-3xl p-7 hover:border-[#0066CC] transition"
              >
                <Icon className="w-6 h-6 text-[#0066CC] mb-4" />
                <div className="font-serif text-3xl text-slate-950 font-semibold">{item.stat}</div>
                <div className="text-sm font-semibold text-slate-900 mt-1">{item.label}</div>
                <p className="text-xs text-slate-600 leading-relaxed mt-2">{item.desc}</p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
};
