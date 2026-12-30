import Link from "next/link";
import { Search, Store } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { type Dealer } from "@/types";
import { DealerCard } from "@/components/dealers/DealerCard";

export const dynamic = "force-dynamic";

export default async function Dealers({
  searchParams,
}: {
  searchParams?: Promise<{ q?: string; province?: string }>;
}) {
  const sp = searchParams ? await searchParams : {};
  let dealers: Dealer[] = [];
  // A failed API call must not render as "no dealers found" — track it separately.
  let loadError = false;

  try {
    dealers = await apiFetch<Dealer[]>("/dealers");
  } catch {
    loadError = true;
  }

  const retryParams = new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), ...(sp.province ? { province: sp.province } : {}) });
  const retryHref = `/dealers${retryParams.toString() ? `?${retryParams.toString()}` : ""}`;

  const filteredDealers = dealers.filter((d) => {
    if (sp.province && d.province !== sp.province) return false;
    if (sp.q) {
      const query = sp.q.toLowerCase();
      return (
        d.name.toLowerCase().includes(query) ||
        d.address.toLowerCase().includes(query) ||
        d.city.toLowerCase().includes(query)
      );
    }
    return true;
  });

  return (
    <main className="max-w-[1440px] mx-auto px-6 lg:px-16 py-12">
      <div className="border-b border-slate-200 pb-8 mb-8">
        <span className="text-xs font-semibold text-[#0066CC] uppercase tracking-[0.22em] block mb-2">
          MẠNG LƯỚI PHỦ SÓNG TOÀN QUỐC
        </span>
        <h1 className="font-display text-4xl sm:text-5xl font-medium text-slate-950 tracking-tight">
          Hệ Thống Showroom Lạc Việt EV &amp; Trạm Sạc VIETCHARGE
        </h1>
        <p className="mt-2 text-sm text-slate-500 max-w-2xl">
          Tìm kiếm Showroom 3S, Xưởng dịch vụ chính hãng và các điểm sạc siêu nhanh VIETCHARGE gần nhất tại các tỉnh thành trọng điểm.
        </p>

        <form className="mt-6 flex flex-wrap gap-3 items-center">
          <div className="relative flex-1 min-w-[240px]">
            <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              name="q"
              aria-label="Tìm theo tên showroom, quận/huyện hoặc địa chỉ"
              defaultValue={sp.q ?? ""}
              placeholder="Tìm theo tên showroom, quận/huyện, địa chỉ..."
              className="w-full rounded-full border border-slate-300 bg-white pl-10 pr-4 py-2.5 text-xs text-slate-800 focus:border-[#0066CC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1"
            />
          </div>

          <select
            name="province"
            aria-label="Lọc theo tỉnh thành"
            defaultValue={sp.province ?? ""}
            className="rounded-full border border-slate-300 bg-white px-4 py-2.5 text-xs text-slate-700 font-medium focus:border-[#0066CC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1"
          >
            <option value="">Tất cả tỉnh thành</option>
            <option value="Ha Noi">Hà Nội</option>
            <option value="Ho Chi Minh">TP. Hồ Chí Minh</option>
            <option value="Da Nang">Đà Nẵng</option>
            <option value="Hai Phong">Hải Phòng</option>
            <option value="Can Tho">Cần Thơ</option>
          </select>

          <button
            type="submit"
            className="rounded-full bg-slate-950 hover:bg-[#0066CC] px-6 py-2.5 text-xs font-semibold text-white shadow transition-colors cursor-pointer"
          >
            Tìm kiếm
          </button>

          {(sp.q || sp.province) && (
            <Link
              href="/dealers"
              className="rounded-full border border-slate-300 px-4 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors"
            >
              Xem tất cả
            </Link>
          )}
        </form>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-10">
        <div className="bg-[#FAFAFA] p-5 rounded-3xl border border-slate-200">
          <span className="font-display text-3xl font-semibold text-slate-950 block">150.000+</span>
          <span className="text-xs text-slate-500 mt-1 block">Cổng sạc VIETCHARGE toàn quốc</span>
        </div>

        <div className="bg-[#FAFAFA] p-5 rounded-3xl border border-slate-200">
          <span className="font-display text-3xl font-semibold text-[#0066CC] block">360 kW</span>
          <span className="text-xs text-slate-500 mt-1 block">Công suất sạc siêu nhanh tối đa</span>
        </div>

        <div className="bg-[#FAFAFA] p-5 rounded-3xl border border-slate-200">
          <span className="font-display text-3xl font-semibold text-slate-950 block">
            {dealers.length > 0 ? `${dealers.length} Showroom` : "Showroom 3S"}
          </span>
          <span className="text-xs text-slate-500 mt-1 block">
            {dealers.length > 0
              ? `Phủ tại ${new Set(dealers.map((d) => d.province).filter(Boolean)).size} tỉnh thành trọng điểm`
              : "Hệ thống showroom & xưởng dịch vụ 3S"}
          </span>
        </div>

        <div className="bg-[#FAFAFA] p-5 rounded-3xl border border-slate-200">
          <span className="font-display text-3xl font-semibold text-[#0066CC] block">24/7</span>
          <span className="text-xs text-slate-500 mt-1 block">Trạm sạc tự động mở cửa xuyên đêm</span>
        </div>
      </div>

      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
        {filteredDealers.map((d) => (
          <DealerCard key={d.id} dealer={d} />
        ))}
      </div>

      {loadError ? (
        <div className="py-16 text-center bg-white rounded-3xl border border-red-200">
          <Store className="w-12 h-12 mx-auto text-red-300" />
          <p className="mt-2 text-sm font-semibold text-slate-700">Không tải được dữ liệu, vui lòng thử lại.</p>
          <a
            href={retryHref}
            className="mt-4 inline-block rounded-full bg-slate-950 hover:bg-[#0066CC] px-6 py-2.5 text-xs font-semibold text-white shadow-sm transition-colors"
          >
            Thử lại
          </a>
        </div>
      ) : (
        filteredDealers.length === 0 && (
          <div className="py-16 text-center text-slate-500">
            <Store className="w-12 h-12 mx-auto text-slate-300" />
            <p className="mt-2 text-sm">Không tìm thấy showroom nào phù hợp với bộ lọc.</p>
          </div>
        )
      )}
    </main>
  );
}
