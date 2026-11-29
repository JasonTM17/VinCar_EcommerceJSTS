import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowUp, PhoneCall } from 'lucide-react';

export const Footer: React.FC = () => {
  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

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

      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-12 py-10 lg:py-16 overflow-x-auto">
        <div className="grid grid-cols-4 gap-4 sm:gap-6 lg:gap-10 min-w-[540px] text-[11px] sm:text-xs lg:text-[13px]">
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
