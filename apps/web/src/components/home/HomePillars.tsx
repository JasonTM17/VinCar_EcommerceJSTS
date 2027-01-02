"use client";

import Link from "next/link";
import { ArrowRight, Calculator, Calendar, Cpu, MapPin, Shield, ShieldCheck, Zap } from "lucide-react";

const EXPERIENCE_CARDS = [
  {
    badge: "CẤU HÌNH XE TRỰC TUYẾN",
    title: "Tùy biến màu sơn & gói pin",
    desc: "Chọn phiên bản thuê pin hoặc kèm pin LFP, xem thông số hành khách & thực tải trước khi đặt cọc.",
    cta: "Cấu hình LV-Sport GT",
    image: "/assets/cars/lv-sport-gt.webp",
    href: "/vehicles/lv-sport-gt",
    icon: ShieldCheck,
  },
  {
    badge: "TRẢI NGHIỆM THỰC TẾ",
    title: "Đặt lịch lái thử miễn phí",
    desc: "Cảm nhận khả năng tăng tốc mượt mà của động cơ thuần điện cùng chuyên viên tư vấn 1:1.",
    cta: "Đặt lịch ngay",
    image: "/assets/cars/lv-urban-c5.webp",
    href: "/test-drive?model=lv-urban-c5",
    icon: Calendar,
  },
  {
    badge: "SHOWROOM & VIETCHARGE",
    title: "Tìm cửa hàng gần bạn nhất",
    desc: "Khám phá mạng lưới showroom 3S trên toàn quốc để xem xe thật, nhận báo giá lăn bánh & ưu đãi.",
    cta: "Tìm cửa hàng",
    image: "/assets/cars/lv-5-suv.webp",
    href: "/dealers",
    icon: MapPin,
  },
  {
    badge: "TÀI CHÍNH LINH HOẠT",
    title: "Dự toán lăn bánh & Trả góp",
    desc: "Miễn 100% lệ phí trước bạ xe điện, hỗ trợ vay trả góp ưu đãi cố định chỉ từ 7.5%/năm.",
    cta: "Tính chi phí",
    image: "/assets/cars/lv-mini-m4.webp",
    href: "/on-road",
    icon: Calculator,
  },
];

export function HomePillars() {
  return (
    <>
      <section className="bg-white text-slate-900 py-16 lg:py-20 px-6 lg:px-16 border-b border-slate-100">
        <div className="max-w-[1440px] mx-auto">
          <div className="flex flex-col md:flex-row md:items-end justify-between mb-10 gap-4">
            <div>
              <span className="text-xs uppercase tracking-[0.25em] text-[#0066CC] font-semibold block">
                Trải nghiệm khách hàng
              </span>
              <h2 className="font-display text-3xl lg:text-4xl font-medium text-slate-950 mt-2">
                Từ xem xe đến lái thử tại cửa hàng chỉ trong 1 chạm
              </h2>
            </div>
            <p className="text-sm text-slate-500 max-w-md">
              Mọi mẫu xe LẠC VIỆT EV đều được trưng bày đồng nhất góc ngang trên nền trắng để bạn dễ so sánh dáng xe, sức chở và thực tải.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            {EXPERIENCE_CARDS.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.title}
                  href={item.href}
                  className="group flex flex-col justify-between bg-white hover:bg-slate-50/80 transition rounded-3xl overflow-hidden border border-slate-200 hover:border-[#0066CC] shadow-sm hover:shadow-lg"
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
                      <span className="text-[11px] uppercase tracking-[0.18em] text-[#0066CC] font-semibold block">
                        {item.badge}
                      </span>
                      <h3 className="font-display text-2xl text-slate-950 mt-1.5 mb-2 leading-snug font-medium">
                        {item.title}
                      </h3>
                      <p className="text-xs text-slate-600 leading-relaxed">{item.desc}</p>
                    </div>
                  </div>

                  <div className="px-6 pb-6 pt-1 flex items-center text-xs font-semibold text-slate-900 group-hover:text-[#0066CC] transition">
                    <span>{item.cta}</span>
                    <ArrowRight className="w-4 h-4 ml-2 group-hover:translate-x-1.5 transition" />
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      <section id="heritage" className="scroll-mt-16 bg-[#FAFAFA] text-slate-900 py-20 px-6 lg:scroll-mt-[7rem] lg:px-16 border-b border-slate-200/80">
        <div className="max-w-[1440px] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
          <div className="lg:col-span-6 space-y-6">
            <span className="text-xs uppercase tracking-[0.25em] text-[#0066CC] font-semibold block">
              Hệ sinh thái năng lượng VIETCHARGE
            </span>
            <h2 className="font-display text-4xl lg:text-5xl font-medium text-slate-950 leading-tight">
              An tâm di chuyển trên mọi hành trình cùng LẠC VIỆT EV
            </h2>
            <p className="text-slate-600 text-sm sm:text-base leading-relaxed">
              Mỗi chiếc xe LẠC VIỆT EV được bảo chứng bởi hệ thống trạm sạc nhanh VIETCHARGE phủ khắp các trung tâm thương mại, khu đô thị và cao tốc — kết hợp bảo hành pin lên đến 10 năm.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 pt-6 border-t border-slate-200">
              <div>
                <Zap className="w-6 h-6 text-[#0066CC] mb-2.5" />
                <div className="text-2xl font-display text-slate-950 font-semibold">150.000+</div>
                <div className="text-xs text-slate-500 mt-1">Cổng sạc VIETCHARGE toàn quốc</div>
              </div>
              <div>
                <Shield className="w-6 h-6 text-[#0066CC] mb-2.5" />
                <div className="text-2xl font-display text-slate-950 font-semibold">10 Năm</div>
                <div className="text-xs text-slate-500 mt-1">Bảo hành chính hãng hàng đầu</div>
              </div>
              <div>
                <Cpu className="w-6 h-6 text-[#0066CC] mb-2.5" />
                <div className="text-2xl font-display text-slate-950 font-semibold">ADAS Lv.2</div>
                <div className="text-xs text-slate-500 mt-1">Trợ lái nâng cao thông minh</div>
              </div>
            </div>

            <div className="pt-2 flex flex-wrap gap-3">
              <Link
                href="/charging"
                className="px-7 py-3.5 rounded-full bg-slate-950 text-white hover:bg-[#0066CC] text-xs font-semibold tracking-wider transition"
              >
                Khám phá trạm sạc VIETCHARGE
              </Link>
              <Link
                href="/services"
                className="px-6 py-3.5 rounded-full border border-slate-300 hover:border-slate-950 text-slate-800 text-xs font-semibold tracking-wider transition"
              >
                Chính sách hậu mãi
              </Link>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="relative rounded-3xl overflow-hidden border border-slate-200 bg-white p-8 shadow-sm">
              <img
                src="/assets/cars/lv-7-mpv.webp"
                alt="Lạc Việt EV Ecosystem"
                loading="lazy"
                decoding="async"
                className="w-full h-[300px] sm:h-[320px] object-contain"
              />
              <div className="mt-4 pt-4 border-t border-slate-100">
                <div className="text-xs uppercase tracking-[0.2em] text-[#0066CC] font-semibold">
                  VIETCHARGE Fast Network
                </div>
                <div className="font-display text-xl text-slate-950 mt-0.5 font-medium">
                  Sạc siêu nhanh 10% – 70% chỉ trong 22 – 36 phút
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
