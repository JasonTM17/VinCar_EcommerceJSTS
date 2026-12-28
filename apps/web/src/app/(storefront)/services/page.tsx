"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Banknote, CheckCircle2, PhoneCall, ShieldCheck, Wrench, XCircle, Zap } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { LACVIET_INFO } from "@/lib/constants";

const PROVINCE_LABELS: Record<string, string> = {
  "Ho Chi Minh": "TP. Hồ Chí Minh",
  "Ha Noi": "Hà Nội",
  "Hai Phong": "Hải Phòng",
  "Da Nang": "Đà Nẵng",
  "Can Tho": "Cần Thơ",
};

type Dealer = {
  id: string;
  name: string;
  province: string;
  city: string;
  address: string;
  phone: string;
};

export default function ServicesPage() {
  const [dealers, setDealers] = useState<Dealer[]>([]);
  const [loadError, setLoadError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [selectedProvince, setSelectedProvince] = useState("ALL");

  useEffect(() => {
    apiFetch<Dealer[]>("/dealers")
      .then((list) => setDealers(Array.isArray(list) ? list : []))
      .catch(() => setLoadError(true))
      .finally(() => setLoading(false));
  }, []);

  const provinces = ["ALL", ...Array.from(new Set(dealers.map((d) => d.province || d.city).filter(Boolean)))];
  const filteredDealers =
    selectedProvince === "ALL"
      ? dealers
      : dealers.filter((d) => (d.province || d.city) === selectedProvince);

  return (
    <main className="bg-[#FAFAFA] min-h-screen text-slate-900 pb-20">
      <section className="relative bg-[#0B0B0C] text-[#F5F3EE] py-20 px-6 lg:px-16 overflow-hidden">
        <div className="max-w-[1440px] mx-auto relative z-10">
          <div className="max-w-3xl">
            <span className="inline-flex items-center gap-2 text-[#C9C5BD] text-xs font-semibold uppercase tracking-[0.22em] mb-4">
              Chính sách hậu mãi Lạc Việt EV
            </span>
            <h1 className="font-display text-4xl sm:text-5xl font-medium tracking-tight leading-tight mb-4 text-[#F5F3EE]">
              Dịch vụ &amp; Hậu mãi Đẳng cấp Toàn cầu
            </h1>
            <p className="text-[#F5F3EE]/75 text-sm sm:text-base leading-relaxed mb-8 font-light">
              Lạc Việt EV đặt khách hàng làm trọng tâm với chính sách bảo hành chính hãng lên tới {LACVIET_INFO.warrantyYears} năm,
              mạng lưới xưởng dịch vụ 3S phủ sóng toàn quốc cùng dịch vụ cứu hộ pin 24/7.
            </p>

            <div className="flex flex-wrap items-center gap-4">
              <Link
                href="/service"
                className="bg-[#0066CC] hover:bg-[#3385D6] text-white text-xs font-semibold px-6 py-3.5 rounded-full shadow-lg transition-all inline-flex items-center gap-2"
              >
                <Wrench className="w-4 h-4" />
                <span>Đặt lịch bảo dưỡng trực tuyến</span>
              </Link>
              <a
                href="#workshops"
                className="bg-white/10 hover:bg-white/20 text-white text-xs font-semibold px-6 py-3.5 rounded-full border border-white/20 transition-all inline-flex items-center gap-2"
              >
                <span>Tìm xưởng dịch vụ gần bạn</span>
              </a>
              <a
                href={`tel:${LACVIET_INFO.hotline.replace(/\s+/g, "")}`}
                className="bg-white/10 hover:bg-white/20 text-white text-xs font-semibold px-6 py-3.5 rounded-full border border-white/20 transition-all inline-flex items-center gap-2"
              >
                <PhoneCall className="w-4 h-4 text-[#C9C5BD]" />
                <span>Cứu hộ 24/7: {LACVIET_INFO.hotline}</span>
              </a>
            </div>
          </div>
        </div>
      </section>

      <section className="max-w-[1440px] mx-auto px-6 lg:px-16 -mt-10 relative z-20">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          <div className="bg-white p-6 rounded-3xl shadow-xl border border-slate-200/80">
            <div className="w-11 h-11 rounded-2xl bg-blue-50 text-[#0066CC] flex items-center justify-center mb-4">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <h2 className="text-base font-bold text-slate-900 mb-2">Bảo hành 10 năm</h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Bảo hành {LACVIET_INFO.warrantyYears} năm hoặc {LACVIET_INFO.warrantyKm.toLocaleString("vi-VN")} km cho toàn bộ dải ô tô điện Lạc Việt EV.
            </p>
          </div>

          <div className="bg-white p-6 rounded-3xl shadow-xl border border-slate-200/80">
            <div className="w-11 h-11 rounded-2xl bg-blue-50 text-[#0066CC] flex items-center justify-center mb-4">
              <PhoneCall className="w-5 h-5" />
            </div>
            <h2 className="text-base font-bold text-slate-900 mb-2">Cứu hộ 24/7 Miễn phí</h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Đội ngũ kỹ thuật ứng cứu trên toàn quốc 24/7 hoàn toàn miễn phí trong thời hạn bảo hành.
            </p>
          </div>

          <div className="bg-white p-6 rounded-3xl shadow-xl border border-slate-200/80">
            <div className="w-11 h-11 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center mb-4">
              <Zap className="w-5 h-5" />
            </div>
            <h2 className="text-base font-bold text-slate-900 mb-2">Mobile Service &amp; Charging</h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Xe sửa chữa và sạc pin lưu động hỗ trợ tận nơi theo yêu cầu của chủ xe Lạc Việt EV.
            </p>
          </div>

          <div className="bg-white p-6 rounded-3xl shadow-xl border border-slate-200/80">
            <div className="w-11 h-11 rounded-2xl bg-amber-50 text-amber-700 flex items-center justify-center mb-4">
              <Banknote className="w-5 h-5" />
            </div>
            <h2 className="text-base font-bold text-slate-900 mb-2">Cam kết hỗ trợ lưu xưởng</h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Hỗ trợ chi phí đi lại minh bạch nếu xe phải lưu xưởng bảo hành quá thời gian cam kết.
            </p>
          </div>
        </div>
      </section>

      <section className="max-w-[1440px] mx-auto px-6 lg:px-16 mt-20">
        <div className="text-center max-w-2xl mx-auto mb-12">
          <span className="text-xs font-semibold text-[#0066CC] uppercase tracking-[0.2em]">Tối ưu chi phí sở hữu</span>
          <h2 className="font-display text-3xl sm:text-4xl font-medium text-slate-950 mt-2">
            Chi phí bảo dưỡng Xe điện tiết kiệm tới 70% so với xe xăng
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-2">
            Xe điện ít chi tiết chuyển động hơn, không cần thay nhớt máy, bugi, dây curoa hay bảo dưỡng hộp số phức tạp.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-stretch">
          <div className="bg-[#0B0B0C] text-[#F5F3EE] rounded-3xl p-8 shadow-xl">
            <div className="inline-block bg-[#0066CC] text-white text-[10px] font-bold uppercase px-3 py-1 rounded-full mb-4">
              Ô tô điện Lạc Việt EV
            </div>
            <h3 className="font-display text-2xl font-medium mb-2">Chu kỳ bảo dưỡng định kỳ thông minh</h3>
            <p className="text-xs text-[#C9C5BD] mb-6">Mỗi 12.000 km hoặc 1 năm mới cần kiểm tra định kỳ.</p>

            <ul className="space-y-3 text-xs text-[#F5F3EE]/85 mb-8">
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#60A5FA] shrink-0" />
                <span>Không thay dầu nhớt, lọc nhớt động cơ, bugi</span>
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#60A5FA] shrink-0" />
                <span>Má phanh ít mòn nhờ cơ chế phanh tái sinh (Regenerative Braking)</span>
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#60A5FA] shrink-0" />
                <span>Cập nhật phần mềm và chuẩn đoán qua mạng không dây (FOTA) miễn phí</span>
              </li>
              <li className="flex items-center gap-2 font-semibold text-[#60A5FA]">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>Chi phí bảo dưỡng tiêu chuẩn chỉ từ ~600.000 ₫ - 1.200.000 ₫ / lần</span>
              </li>
            </ul>

            <div className="p-4 rounded-2xl bg-white/5 border border-white/15">
              <span className="text-xs text-[#C9C5BD]">Tổng chi phí bảo dưỡng sau 100.000 km:</span>
              <p className="font-display text-2xl font-medium text-white mt-1">~8.000.000 ₫ - 12.000.000 ₫</p>
            </div>
          </div>

          <div className="bg-white rounded-3xl p-8 border border-slate-200 shadow-sm">
            <div className="inline-block bg-slate-100 text-slate-700 text-[10px] font-bold uppercase px-3 py-1 rounded-full mb-4">
              Xe xăng truyền thống cùng phân khúc
            </div>
            <h3 className="font-display text-2xl font-medium text-slate-950 mb-2">Bảo dưỡng định kỳ phức tạp</h3>
            <p className="text-xs text-slate-600 mb-6">Mỗi 5.000 km hoặc 6 tháng phải thay dầu và kiểm tra liên tục.</p>

            <ul className="space-y-3 text-xs text-slate-600 mb-8">
              <li className="flex items-center gap-2">
                <XCircle className="w-4 h-4 text-red-500 shrink-0" />
                <span>Bắt buộc thay nhớt động cơ + lọc nhớt mỗi 5.000 - 10.000 km</span>
              </li>
              <li className="flex items-center gap-2">
                <XCircle className="w-4 h-4 text-red-500 shrink-0" />
                <span>Thay bugi, vệ sinh kim phun, họng hút, buồng đốt định kỳ</span>
              </li>
              <li className="flex items-center gap-2">
                <XCircle className="w-4 h-4 text-red-500 shrink-0" />
                <span>Thay thế dây curoa cam, dầu hộp số phức tạp, nước làm mát máy</span>
              </li>
              <li className="flex items-center gap-2 font-bold text-red-600">
                <XCircle className="w-4 h-4 shrink-0" />
                <span>Chi phí trung bình ~2.500.000 ₫ - 5.000.000 ₫ / lần</span>
              </li>
            </ul>

            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200">
              <span className="text-xs text-slate-600">Tổng chi phí bảo dưỡng sau 100.000 km:</span>
              <p className="font-display text-2xl font-semibold text-slate-700 mt-1">~35.000.000 ₫ - 50.000.000 ₫</p>
            </div>
          </div>
        </div>
      </section>

      <section id="workshops" className="max-w-[1440px] mx-auto px-6 lg:px-16 mt-20">
        <div className="bg-white rounded-3xl p-8 sm:p-10 shadow-xl border border-slate-200 space-y-6">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-100 pb-6">
            <div>
              <span className="text-xs font-semibold text-[#0066CC] uppercase tracking-[0.2em]">Xưởng dịch vụ chính hãng 3S</span>
              <h2 className="font-display text-3xl font-medium text-slate-950 mt-1">
                Showroom &amp; Xưởng dịch vụ Lạc Việt EV gần bạn
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 mt-1">
                Liên hệ trực tiếp xưởng dịch vụ chính hãng hoặc đặt lịch lái thử trực tuyến qua Lạc Việt ID.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {provinces.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setSelectedProvince(p)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                    selectedProvince === p
                      ? "bg-slate-950 text-white border-slate-950"
                      : "bg-slate-50 text-slate-600 border-slate-200 hover:border-slate-400"
                  }`}
                >
                  {p === "ALL" ? "Tất cả khu vực" : (PROVINCE_LABELS[p] ?? p)}
                </button>
              ))}
            </div>
          </div>

          {loadError && (
            <div className="mb-4 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
              Không tải được danh sách xưởng dịch vụ. Vui lòng tải lại trang hoặc gọi hotline {LACVIET_INFO.hotline}.
            </div>
          )}
          {!loading && !loadError && filteredDealers.length === 0 && (
            <div className="mb-4 rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-600">
              {selectedProvince === "ALL"
                ? "Chưa có xưởng dịch vụ nào trong hệ thống."
                : "Chưa có xưởng dịch vụ nào tại khu vực này — chọn “Tất cả khu vực” để xem toàn quốc."}
            </div>
          )}
          {loading && !loadError && (
            <div className="mb-4 rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-500">
              Đang tải danh sách xưởng dịch vụ…
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredDealers.map((d) => (
              <div
                key={d.id}
                className="p-5 rounded-2xl border border-slate-200 bg-[#FAFAFA] flex flex-col justify-between space-y-4"
              >
                <div>
                  <span className="inline-block text-[10px] font-bold uppercase tracking-wider text-[#0066CC] bg-blue-50 px-2.5 py-0.5 rounded-full mb-2">
                    {PROVINCE_LABELS[d.province || d.city] ?? (d.province || d.city)}
                  </span>
                  <h3 className="font-display text-lg font-medium text-slate-950">{d.name}</h3>
                  <p className="text-xs text-slate-600 mt-1">{d.address}</p>
                </div>
                <div className="flex items-center gap-2 pt-2 border-t border-slate-200/80">
                  <a
                    href={`tel:${d.phone.replace(/\s+/g, "")}`}
                    className="flex-1 bg-slate-950 hover:bg-[#0066CC] text-white text-xs font-semibold py-2 px-3 rounded-full text-center transition-colors inline-flex items-center justify-center gap-1.5"
                  >
                    <PhoneCall className="w-3.5 h-3.5" />
                    <span>{d.phone}</span>
                  </a>
                  <Link
                    href={`/service?dealerId=${d.id}`}
                    className="px-4 py-2 rounded-full border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors"
                  >
                    Đặt bảo dưỡng
                  </Link>
                  <Link
                    href={`/test-drive?dealerId=${d.id}`}
                    className="px-4 py-2 rounded-full border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors"
                  >
                    Lái thử
                  </Link>
                </div>
              </div>
            ))}
          </div>

          <div className="p-5 rounded-2xl bg-blue-50/70 border border-blue-200 flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="text-xs text-slate-700">
              <strong className="text-[#0066CC] block text-sm mb-0.5">
                Cần cứu hộ khẩn cấp hoặc Mobile Service lưu động?
              </strong>
              Đội ngũ kỹ thuật viên Lạc Việt EV trực chiến 24/7 trên toàn quốc qua tổng đài{" "}
              <strong className="text-[#0066CC]">{LACVIET_INFO.hotline}</strong>.
            </div>
            <div className="flex gap-3 shrink-0">
              <a
                href={`tel:${LACVIET_INFO.hotline.replace(/\s+/g, "")}`}
                className="bg-slate-950 hover:bg-[#0066CC] text-white text-xs font-semibold px-5 py-2.5 rounded-full shadow transition-colors"
              >
                Gọi {LACVIET_INFO.hotline}
              </a>
              <Link
                href="/dealers"
                className="bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-semibold px-5 py-2.5 rounded-full transition-colors"
              >
                Mạng lưới showroom →
              </Link>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
