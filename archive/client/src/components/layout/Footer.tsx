import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowUp, Mail, MapPin, PhoneCall } from 'lucide-react';

export const Footer: React.FC = () => {
  const { pathname } = useLocation();
  const isVehicleEditorial = pathname.startsWith('/vehicles/');

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (isVehicleEditorial) {
    return (
      <footer className="bg-[#111111] text-white border-t border-white/10 font-['Montserrat',sans-serif] pb-24">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-14 lg:py-16">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-10 items-start">
            {/* Brand & Identity */}
            <div className="md:col-span-4 space-y-4">
              <Link to="/" className="inline-flex items-center gap-3">
                <div className="w-10 h-10 rounded-full border border-white/20 overflow-hidden bg-black flex items-center justify-center">
                  <img
                    src="/assets/cars/lacviet-logo.webp"
                    alt="Lạc Việt EV"
                    width={40}
                    height={40}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="flex flex-col leading-none">
                  <span className="text-sm font-extrabold tracking-[0.18em] text-white uppercase">
                    LẠC VIỆT
                  </span>
                  <span className="text-[9px] font-bold tracking-[0.26em] mt-1 text-[#FF1B2D] uppercase">
                    ELECTRIC
                  </span>
                </div>
              </Link>
              <p className="text-xs text-white/65 leading-relaxed max-w-xs">
                Thương hiệu xe điện hiệu năng cao thuần Việt. Kiến tạo chuẩn mực di chuyển sang trọng, bền vững và giàu cảm xúc.
              </p>
              <button
                type="button"
                onClick={scrollToTop}
                className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/75 hover:text-[#FF1B2D] transition cursor-pointer pt-1"
              >
                <ArrowUp className="w-3.5 h-3.5" />
                <span>Lên đầu trang</span>
              </button>
            </div>

            {/* Showroom Address */}
            <div className="md:col-span-4 space-y-3">
              <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#FF1B2D]">
                SHOWROOM FLAGSHIP
              </p>
              <div className="flex items-start gap-2.5 text-xs text-white/80 leading-relaxed">
                <MapPin className="w-4 h-4 text-[#FF1B2D] shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold text-white">Lạc Việt Flagship — Landmark 81</p>
                  <p className="text-white/65 mt-0.5">
                    Tầng B1, Vinhomes Central Park, 720A Điện Biên Phủ, Bình Thạnh, TP. Hồ Chí Minh
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-4 text-[11px] text-white/60 pt-1">
                <Link to="/locations" className="hover:text-white transition">
                  Hệ thống trạm sạc
                </Link>
                <Link to="/track-order" className="hover:text-white transition">
                  Tra cứu đơn cọc
                </Link>
              </div>
            </div>

            {/* Contact & Social */}
            <div className="md:col-span-4 space-y-3">
              <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#FF1B2D]">
                LIÊN HỆ &amp; TƯ VẤN
              </p>
              <div className="space-y-2 text-xs text-white/85">
                <div className="flex items-center gap-2.5 tabular-nums font-semibold">
                  <PhoneCall className="w-4 h-4 text-[#FF1B2D] shrink-0" />
                  <span>1900 26 02 88</span>
                </div>
                <div className="flex items-center gap-2.5 text-white/75">
                  <Mail className="w-4 h-4 text-[#FF1B2D] shrink-0" />
                  <span>concierge@lacvietev.vn</span>
                </div>
              </div>
              <div className="flex items-center gap-3 pt-2">
                <a
                  href="#booking"
                  aria-label="Facebook Lạc Việt EV"
                  className="w-9 h-9 rounded-full border border-white/15 bg-white/5 hover:bg-[#FF1B2D] hover:border-[#FF1B2D] flex items-center justify-center text-white transition"
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M13.5 22v-8h2.7l.4-3h-3.1V9.1c0-.9.2-1.5 1.5-1.5H16.7V5a22 22 0 0 0-2.4-.1c-2.4 0-4 1.4-4 4.1V11H7.5v3h2.8v8h3.2z" />
                  </svg>
                </a>
                <a
                  href="#booking"
                  aria-label="Instagram Lạc Việt EV"
                  className="w-9 h-9 rounded-full border border-white/15 bg-white/5 hover:bg-[#FF1B2D] hover:border-[#FF1B2D] flex items-center justify-center text-white transition"
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
                    <rect x="3" y="3" width="18" height="18" rx="5" />
                    <circle cx="12" cy="12" r="4" />
                    <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
                  </svg>
                </a>
                <a
                  href="#booking"
                  aria-label="YouTube Lạc Việt EV"
                  className="w-9 h-9 rounded-full border border-white/15 bg-white/5 hover:bg-[#FF1B2D] hover:border-[#FF1B2D] flex items-center justify-center text-white transition"
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M21.6 7.2a2.7 2.7 0 0 0-1.9-1.9C18 4.8 12 4.8 12 4.8s-6 0-7.7.5A2.7 2.7 0 0 0 2.4 7.2 28.4 28.4 0 0 0 2 12a28.4 28.4 0 0 0 .4 4.8 2.7 2.7 0 0 0 1.9 1.9c1.7.5 7.7.5 7.7.5s6 0 7.7-.5a2.7 2.7 0 0 0 1.9-1.9A28.4 28.4 0 0 0 22 12a28.4 28.4 0 0 0-.4-4.8zM10 15.2V8.8L15.6 12 10 15.2z" />
                  </svg>
                </a>
              </div>
            </div>
          </div>

          <div className="mt-12 pt-6 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-3 text-[11px] text-white/50">
            <div>© 2026 LẠC VIỆT ELECTRIC. Bảo lưu mọi quyền.</div>
            <div className="flex items-center gap-6">
              <span>Chính sách bảo mật</span>
              <span>Điều khoản đặt cọc</span>
              <span>Bảo hành 10 năm pin</span>
            </div>
          </div>
        </div>
      </footer>
    );
  }

  return (
    <footer className="bg-slate-950 text-slate-400 border-t border-slate-200">
      {/* Top Scroll Back Strip */}
      <div className="border-b border-white/10 py-6 flex justify-center">
        <button
          type="button"
          onClick={scrollToTop}
          className="flex flex-col items-center space-y-1 text-xs uppercase tracking-[0.2em] text-slate-300 hover:text-white transition cursor-pointer"
        >
          <ArrowUp className="w-4 h-4" />
          <span>Lên đầu trang</span>
        </button>
      </div>

      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-12 py-10 lg:py-16">
        <div className="grid grid-cols-1 min-[480px]:grid-cols-2 lg:grid-cols-4 gap-8 lg:gap-10 text-xs lg:text-[13px]">
          <div className="min-w-0">
            <h4 className="text-white font-semibold mb-3 tracking-wide">Các dòng Ô tô LẠC VIỆT EV</h4>
            <ul className="space-y-2">
              <li><Link to="/vehicles/lv-sport-gt" className="hover:text-white transition">Lạc Việt LV-Sport GT</Link></li>
              <li><Link to="/vehicles/lv-urban-c5" className="hover:text-white transition">Lạc Việt LV-Urban C5</Link></li>
              <li><Link to="/vehicles/lv-5-suv" className="hover:text-white transition">Lạc Việt LV-5 SUV</Link></li>
              <li><Link to="/vehicles/lv-7-mpv" className="hover:text-white transition">Lạc Việt LV-7 MPV</Link></li>
              <li><Link to="/vehicles/lv-mini-m4" className="hover:text-white transition">Lạc Việt LV-Mini M4</Link></li>
            </ul>
          </div>

          <div className="min-w-0">
            <h4 className="text-white font-semibold mb-3 tracking-wide">Mua xe & Tài chính</h4>
            <ul className="space-y-2">
              <li><a href="/#calculator" className="hover:text-white transition">Dự toán giá lăn bánh</a></li>
              <li><a href="/#calculator" className="hover:text-white transition">Bảng tính trả góp</a></li>
              <li><Link to="/track-order" className="hover:text-white transition">Tra cứu đơn đặt cọc</Link></li>
              <li><Link to="/my-orders" className="hover:text-white transition">Lịch sử giao dịch VNPay</Link></li>
            </ul>
          </div>

          <div className="min-w-0">
            <h4 className="text-white font-semibold mb-3 tracking-wide">Hệ thống Showroom & Sạc</h4>
            <ul className="space-y-2">
              <li><a href="/#nearest-store" className="hover:text-white transition">Tìm Showroom gần nhất</a></li>
              <li><Link to="/locations" className="hover:text-white transition">Mạng lưới trạm sạc VIETCHARGE</Link></li>
              <li><Link to="/locations" className="hover:text-white transition">Dịch vụ bảo dưỡng định kỳ</Link></li>
            </ul>
          </div>

          <div className="min-w-0">
            <h4 className="text-white font-semibold mb-3 tracking-wide">Chăm sóc khách hàng</h4>
            <div className="flex items-center space-x-2 text-white text-sm lg:text-base font-medium mb-2 whitespace-nowrap">
              <PhoneCall className="w-4 h-4 text-[#0066CC] shrink-0" />
              <span>1900 26 02 88</span>
            </div>
            <p className="text-[11px] lg:text-xs text-slate-500 leading-relaxed">
              Hỗ trợ kỹ thuật, cứu hộ pin 24/7 và đặt hẹn tư vấn lái thử trực tiếp tại Showroom Lạc Việt EV toàn quốc.
            </p>
          </div>
        </div>
      </div>

      <div className="border-t border-white/10 py-6 px-6 lg:px-12 max-w-[1440px] mx-auto flex flex-col sm:flex-row items-center justify-between text-xs text-slate-500 gap-4">
        <div>© 2026 LẠC VIỆT EV — Nền tảng showroom ô tô điện thuần Việt.</div>
        <div className="flex space-x-6">
          <span>Chính sách bảo mật</span>
          <span>Điều khoản đặt cọc</span>
          <span>Quyền riêng tư</span>
        </div>
      </div>
    </footer>
  );
};
