"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Calendar, MapPin, Navigation, Phone, Search } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";

type Dealer = {
  id: string;
  name: string;
  province: string;
  city: string;
  address: string;
  phone: string;
};

export function HomeChargingNetwork() {
  const router = useRouter();
  const [dealers, setDealers] = useState<Dealer[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [gpsStatus, setGpsStatus] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  // A failed dealer fetch must not render as an empty grid with no
  // explanation — show the shared error copy plus a retry.
  const [dealersError, setDealersError] = useState("");

  function loadDealers() {
    setDealersError("");
    apiFetch<Dealer[]>("/dealers")
      .then((list) => {
        if (Array.isArray(list)) setDealers(list);
        else setDealersError(apiErrorMessageVi(null));
      })
      .catch((err) => setDealersError(apiErrorMessageVi(err)));
  }

  useEffect(() => {
    loadDealers();
  }, []);

  function handleFindNearest() {
    setLocating(true);
    if (!navigator.geolocation) {
      setGpsStatus("Trình duyệt không hỗ trợ GPS. Đang hiển thị các showroom tiêu biểu.");
      setLocating(false);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      () => {
        setGpsStatus("Đã xác định vị trí của bạn — hiển thị các showroom & trạm VIETCHARGE sẵn sàng phục vụ.");
        setLocating(false);
      },
      () => {
        setGpsStatus("Đang hiển thị mạng lưới showroom chính hãng trên toàn quốc.");
        setLocating(false);
      },
      { timeout: 4000 },
    );
  }

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    router.push(`/dealers?q=${encodeURIComponent(searchQuery.trim())}`);
  }

  return (
    <section id="nearest-store" className="bg-white text-slate-900 py-20 px-6 lg:px-16 border-b border-slate-200/80 scroll-mt-16 lg:scroll-mt-[7rem]">
      <div className="max-w-[1440px] mx-auto space-y-10">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div>
            <span className="text-xs uppercase tracking-[0.25em] text-[#0066CC] font-semibold block">
              Showroom &amp; Trạm sạc VIETCHARGE
            </span>
            <h2 className="font-display text-4xl lg:text-5xl font-medium text-slate-950 mt-2">
              Tìm cửa hàng gần bạn nhất
            </h2>
            <p className="text-sm text-slate-500 mt-2 max-w-2xl">
              Ghé showroom LẠC VIỆT EV để xem xe trực tiếp, sạc nhanh DC tại hệ thống VIETCHARGE hoặc đặt lịch lái thử cùng chuyên viên tư vấn.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleFindNearest}
              disabled={locating}
              className="px-5 py-3 rounded-full bg-slate-950 hover:bg-[#0066CC] text-white text-xs font-semibold inline-flex items-center gap-2 transition cursor-pointer disabled:opacity-60"
            >
              <Navigation className="w-3.5 h-3.5" />
              <span>{locating ? "Đang định vị..." : "Định vị Showroom gần tôi"}</span>
            </button>
            <Link
              href="/dealers"
              className="px-5 py-3 rounded-full border border-slate-300 hover:border-slate-950 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 transition"
            >
              <span>Xem tất cả showroom</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>

        <form onSubmit={handleSearchSubmit} className="max-w-xl flex gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              aria-label="Tìm theo tên showroom, quận/huyện hoặc tỉnh thành"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm theo tên showroom, quận/huyện hoặc tỉnh thành..."
              className="w-full rounded-full border border-slate-300 bg-[#FAFAFA] pl-11 pr-4 py-2.5 text-xs sm:text-sm text-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1 focus:border-[#0066CC]"
            />
          </div>
          <button
            type="submit"
            className="px-5 py-2.5 rounded-full bg-[#0066CC] hover:bg-[#0055B3] text-white text-xs font-semibold transition cursor-pointer"
          >
            Tìm kiếm
          </button>
        </form>

        {gpsStatus && (
          <div className="rounded-2xl bg-blue-50 border border-blue-200 px-4 py-3 text-xs font-medium text-[#0066CC]">
            {gpsStatus}
          </div>
        )}

        {dealersError && (
          <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700 flex flex-wrap items-center justify-between gap-3">
            <span>Không tải được danh sách showroom. {dealersError}</span>
            <button
              type="button"
              onClick={loadDealers}
              className="rounded-full bg-slate-950 px-4 py-1.5 text-white transition-colors hover:bg-[#0066CC] cursor-pointer"
            >
              Thử lại
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {dealers.slice(0, 6).map((d) => (
            <div
              key={d.id}
              className="rounded-3xl border border-slate-200 bg-[#FAFAFA] p-6 flex flex-col justify-between space-y-5 hover:border-[#0066CC]/50 transition"
            >
              <div>
                <span className="inline-block text-[10px] font-semibold uppercase tracking-wider text-[#0066CC] bg-blue-50 px-2.5 py-0.5 rounded-full mb-2">
                  {d.city || d.province}
                </span>
                <h3 className="font-display text-xl font-medium text-slate-950">{d.name}</h3>
                <p className="text-xs text-slate-600 mt-1.5 flex items-start gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-[#0066CC] shrink-0 mt-0.5" />
                  <span>{d.address}</span>
                </p>
              </div>
              <div className="flex items-center gap-2 pt-3 border-t border-slate-200">
                <Link
                  href={`/test-drive?dealerId=${d.id}`}
                  className="flex-1 py-2.5 px-3 rounded-full bg-slate-950 hover:bg-[#0066CC] text-white text-xs font-semibold text-center transition inline-flex items-center justify-center gap-1.5"
                >
                  <Calendar className="w-3.5 h-3.5" />
                  <span>Đăng ký lái thử</span>
                </Link>
                <a
                  href={`tel:${d.phone.replace(/\s+/g, "")}`}
                  className="py-2.5 px-3 rounded-full border border-slate-300 bg-white hover:border-[#0066CC] text-slate-700 text-xs font-semibold inline-flex items-center gap-1 transition"
                >
                  <Phone className="w-3.5 h-3.5 text-[#0066CC]" />
                  <span>{d.phone}</span>
                </a>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
