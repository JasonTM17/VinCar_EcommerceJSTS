"use client";

import Link from "next/link";
import { ArrowUp, PhoneCall } from "lucide-react";
import { LACVIET_INFO } from "@/lib/constants";
import { NewsletterSubscribe } from "./NewsletterSubscribe";

export function Footer() {
  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <footer className="bg-slate-950 text-slate-400 border-t border-slate-200/20">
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

      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-12 py-12 lg:py-16">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8 lg:gap-10 text-xs lg:text-[13px]">
          <div>
            <h2 className="text-white font-semibold mb-3 tracking-wide">Các dòng Ô tô LẠC VIỆT EV</h2>
            <ul className="space-y-1.5">
              <li><Link href="/vehicles/lv-sport-gt" className="inline-block py-0.5 hover:text-white transition">Lạc Việt LV-Sport GT</Link></li>
              <li><Link href="/vehicles/lv-urban-c5" className="hover:text-white transition">Lạc Việt LV-Urban C5</Link></li>
              <li><Link href="/vehicles/lv-5-suv" className="hover:text-white transition">Lạc Việt LV-5 SUV</Link></li>
              <li><Link href="/vehicles/lv-7-mpv" className="hover:text-white transition">Lạc Việt LV-7 MPV</Link></li>
              <li><Link href="/vehicles/lv-mini-m4" className="hover:text-white transition">Lạc Việt LV-Mini M4</Link></li>
              <li><Link href="/vehicles/lv-cargo-v9" className="hover:text-white transition">Lạc Việt LV-Cargo V9</Link></li>
              <li><Link href="/vehicles/lv-sedan-s3" className="hover:text-white transition">LV-Sedan S3</Link></li>
              <li><Link href="/vehicles/lv-7-prestige" className="hover:text-white transition">LV-7 Prestige</Link></li>
              <li><Link href="/vehicles/lv-trail-x7" className="hover:text-white transition">LV-Trail X7</Link></li>
            </ul>
          </div>

          <div>
            <h2 className="text-white font-semibold mb-3 tracking-wide">Mua xe &amp; Tài chính</h2>
            <ul className="space-y-2.5">
              <li><Link href="/configurator" className="hover:text-white transition">Cấu hình xe &amp; Đặt cọc</Link></li>
              <li><Link href="/accessories" className="hover:text-white transition">Phụ kiện chính hãng</Link></li>
              <li><Link href="/on-road" className="hover:text-white transition">Dự toán giá lăn bánh</Link></li>
              <li><Link href="/finance" className="hover:text-white transition">Bảng tính trả góp</Link></li>
              <li><Link href="/trade-in" className="hover:text-white transition">Thu cũ đổi mới</Link></li>
              <li><a href="/recommend" className="hover:text-white transition">Gợi ý xe theo nhu cầu</a></li>
              <li><Link href="/compare" className="hover:text-white transition">So sánh các dòng xe</Link></li>
              <li><Link href="/me" className="hover:text-white transition">Quản lý đơn hàng &amp; Hoàn cọc</Link></li>
            </ul>
          </div>

          <div>
            <h2 className="text-white font-semibold mb-3 tracking-wide">Hệ thống Showroom &amp; Sạc</h2>
            <ul className="space-y-2.5">
              <li><Link href="/dealers" className="hover:text-white transition">Tìm Showroom gần nhất</Link></li>
              <li><Link href="/charging" className="hover:text-white transition">Mạng lưới trạm sạc {LACVIET_INFO.chargingNetwork}</Link></li>
              <li><Link href="/services" className="hover:text-white transition">Dịch vụ bảo dưỡng định kỳ</Link></li>
              <li><Link href="/service" className="hover:text-white transition">Đặt lịch bảo dưỡng trực tuyến</Link></li>
              <li><Link href="/test-drive" className="hover:text-white transition">Đăng ký lái thử 1:1</Link></li>
            </ul>
          </div>

          <div>
            <h2 className="text-white font-semibold mb-3 tracking-wide">Chăm sóc khách hàng</h2>
            <a
              href={`tel:${LACVIET_INFO.hotline.replace(/\s+/g, "")}`}
              className="flex items-center space-x-2 text-white text-sm lg:text-base font-medium mb-2 whitespace-nowrap hover:text-[#60A5FA] transition"
            >
              <PhoneCall className="w-4 h-4 text-[#0066CC] shrink-0" />
              <span>{LACVIET_INFO.hotline}</span>
            </a>
            <p className="text-[11px] lg:text-xs text-slate-400 leading-relaxed">
              Hỗ trợ kỹ thuật, cứu hộ pin 24/7 và đặt hẹn tư vấn lái thử trực tiếp tại Showroom Lạc Việt EV toàn quốc.
            </p>
            <a href={`mailto:${LACVIET_INFO.email}`} className="mt-2 inline-block py-1 text-[11px] text-slate-400 transition hover:text-white">{LACVIET_INFO.email}</a>
          </div>
        </div>

        <div className="mt-12 pt-8 border-t border-white/10">
          <NewsletterSubscribe />
        </div>
      </div>

      <div className="border-t border-white/10 py-6 px-6 lg:px-12 max-w-[1440px] mx-auto flex flex-col sm:flex-row items-center justify-between text-xs text-slate-400 gap-4">
        <div>© 2026 LẠC VIỆT EV — Nền tảng showroom ô tô điện thuần Việt.</div>
        <div className="flex flex-wrap items-center gap-6">
          <Link href="/" className="inline-flex min-h-11 items-center hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950">Trang chủ</Link>
          <Link href="/services" className="hover:text-white transition-colors">Chính sách hậu mãi</Link>
          <Link href="/dealers" className="hover:text-white transition-colors">Mạng lưới đại lý</Link>
          <Link href="/cms" className="hover:text-white transition-colors">Tin tức &amp; chính sách</Link>
          <Link href="/unsubscribe" className="hover:text-white transition-colors">Hủy nhận bản tin</Link>
          <a href="/sitemap.xml" className="hover:text-white transition-colors">Sơ đồ trang web</a>
        </div>
      </div>
    </footer>
  );
}
