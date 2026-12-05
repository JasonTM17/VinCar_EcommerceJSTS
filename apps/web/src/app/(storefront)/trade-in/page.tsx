"use client";

import { use, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowLeftRight, CheckCircle2, Loader2 } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";

type Dealer = { id: string; name: string; province: string; city: string; address: string; phone: string };
type TradeInCreated = {
  id: string;
  status: string;
  brand: string;
  model: string;
  year: number;
  mileageKm: number;
  plate?: string | null;
  dealer?: { id: string; name: string; province: string; city: string } | null;
};

/** Mirrors the backend DTO bounds exactly so client errors match the trust boundary. */
const VEHICLE_PLATE_PATTERN = /^[0-9A-Z][0-9A-Z .-]{2,19}$/i;
const MIN_VEHICLE_YEAR = 1990;
const MAX_VEHICLE_YEAR = new Date().getUTCFullYear() + 1;
const MAX_MILEAGE_KM = 2_000_000;
const MAX_PHOTOS = 12;

function isHttpUrl(value: string): boolean {
  if (value.length > 2048) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function parsePhotoInput(value: string): string[] {
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

export default function TradeInPage({
  searchParams,
}: {
  searchParams?: Promise<{ dealerId?: string }>;
}) {
  const sp = searchParams ? use(searchParams) : {};
  const router = useRouter();

  const [brand, setBrand] = useState("");
  const [model, setModel] = useState("");
  const [year, setYear] = useState("");
  const [mileageKm, setMileageKm] = useState("");
  const [plate, setPlate] = useState("");
  const [conditionNotes, setConditionNotes] = useState("");
  const [photosText, setPhotosText] = useState("");
  const [dealers, setDealers] = useState<Dealer[]>([]);
  const [dealerId, setDealerId] = useState("");
  const [dealersError, setDealersError] = useState(false);

  const [created, setCreated] = useState<TradeInCreated | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  function loadDealers() {
    setDealersError(false);
    apiFetch<Dealer[]>("/dealers")
      .then((data) => {
        const list = Array.isArray(data) ? data : [];
        setDealers(list);
        const preferred = sp?.dealerId ? list.find((dealer) => dealer.id === sp.dealerId) : null;
        if (preferred) setDealerId(preferred.id);
      })
      .catch(() => setDealersError(true));
  }

  useEffect(() => {
    loadDealers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sp?.dealerId]);

  const photoUrls = useMemo(() => parsePhotoInput(photosText), [photosText]);
  const selectedDealer = dealers.find((dealer) => dealer.id === dealerId);
  const mileageDisplay = useMemo(() => {
    if (!/^\d+$/.test(mileageKm.trim())) return mileageKm.trim() || "—";
    return `${Number(mileageKm.trim()).toLocaleString("vi-VN")} km`;
  }, [mileageKm]);

  async function submit() {
    setLoading(true);
    setError("");

    try {
      const token = localStorage.getItem(STORAGE_KEYS.token);
      if (!token) {
        router.push("/login?next=/trade-in");
        return;
      }

      const trimmedBrand = brand.trim();
      if (!trimmedBrand) {
        setError("Vui lòng nhập hãng xe hiện tại.");
        return;
      }
      if (trimmedBrand.length > 80) {
        setError("Hãng xe tối đa 80 ký tự.");
        return;
      }

      const trimmedModel = model.trim();
      if (!trimmedModel) {
        setError("Vui lòng nhập mẫu xe hiện tại.");
        return;
      }
      if (trimmedModel.length > 100) {
        setError("Mẫu xe tối đa 100 ký tự.");
        return;
      }

      const yearText = year.trim();
      if (!/^\d+$/.test(yearText)) {
        setError(`Năm sản xuất phải là số nguyên từ ${MIN_VEHICLE_YEAR} đến ${MAX_VEHICLE_YEAR}.`);
        return;
      }
      const yearNumber = Number(yearText);
      if (!Number.isInteger(yearNumber) || yearNumber < MIN_VEHICLE_YEAR || yearNumber > MAX_VEHICLE_YEAR) {
        setError(`Năm sản xuất phải là số nguyên từ ${MIN_VEHICLE_YEAR} đến ${MAX_VEHICLE_YEAR}.`);
        return;
      }

      const mileageText = mileageKm.trim();
      if (!/^\d+$/.test(mileageText)) {
        setError(`Số km đã đi phải là số nguyên từ 0 đến ${MAX_MILEAGE_KM.toLocaleString("vi-VN")}.`);
        return;
      }
      const mileageNumber = Number(mileageText);
      if (!Number.isInteger(mileageNumber) || mileageNumber < 0 || mileageNumber > MAX_MILEAGE_KM) {
        setError(`Số km đã đi phải là số nguyên từ 0 đến ${MAX_MILEAGE_KM.toLocaleString("vi-VN")}.`);
        return;
      }

      const plateValue = plate.trim().toUpperCase();
      if (plateValue && (plateValue.length < 4 || plateValue.length > 20 || !VEHICLE_PLATE_PATTERN.test(plateValue))) {
        setError("Biển số xe chưa hợp lệ. Vui lòng nhập đúng biển số xe của bạn (ví dụ: 30A-123.45).");
        return;
      }

      const notesValue = conditionNotes.trim();
      if (notesValue.length > 1000) {
        setError("Ghi chú tình trạng xe tối đa 1.000 ký tự.");
        return;
      }

      if (photoUrls.length > MAX_PHOTOS) {
        setError(`Vui lòng nhập tối đa ${MAX_PHOTOS} đường dẫn ảnh.`);
        return;
      }
      if (new Set(photoUrls).size !== photoUrls.length) {
        setError("Các đường dẫn ảnh không được trùng nhau.");
        return;
      }
      if (photoUrls.some((url) => !isHttpUrl(url))) {
        setError("Mỗi đường dẫn ảnh phải bắt đầu bằng http:// hoặc https://.");
        return;
      }

      const result = await apiFetch<TradeInCreated>("/trade-in-requests", {
        method: "POST",
        token,
        body: JSON.stringify({
          brand: trimmedBrand,
          model: trimmedModel,
          year: yearNumber,
          mileageKm: mileageNumber,
          ...(plateValue ? { plate: plateValue } : {}),
          ...(notesValue ? { conditionNotes: notesValue } : {}),
          ...(photoUrls.length > 0 ? { photos: photoUrls } : {}),
          ...(dealerId ? { dealerId } : {}),
        }),
      });
      setCreated(result);
    } catch (e) {
      setError(apiErrorMessageVi(e));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="max-w-[1440px] mx-auto px-6 lg:px-16 py-10">
      <div className="border-b border-slate-200 pb-6 mb-8">
        <span className="text-xs font-semibold text-[#0066CC] uppercase tracking-[0.22em] block mb-1">
          THU CŨ ĐỔI MỚI
        </span>
        <h1 className="font-display text-4xl sm:text-5xl font-medium text-slate-950 tracking-tight">
          Định giá xe hiện tại của bạn
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Gửi thông tin xe để nhân viên Lạc Việt EV thẩm định và liên hệ báo giá.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
        <div className="lg:col-span-7 space-y-6">
          {created ? (
            <div className="bg-white p-6 sm:p-8 rounded-3xl border border-emerald-200 shadow-sm space-y-5">
              <div className="flex items-center gap-3">
                <span className="w-11 h-11 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-6 h-6" />
                </span>
                <div>
                  <h2 className="text-base font-extrabold text-slate-950">Đã gửi yêu cầu thu cũ đổi mới</h2>
                  <p className="text-xs text-slate-500">Nhân viên sẽ liên hệ thẩm định xe của bạn.</p>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-[#FAFAFA] border border-slate-200 text-xs space-y-2">
                <p>
                  Mã yêu cầu: <strong className="font-mono text-slate-900">{created.id}</strong>
                </p>
                <p>
                  Xe:{" "}
                  <strong>
                    {created.brand} {created.model} {created.year}
                  </strong>
                </p>
                <p>
                  Đại lý tiếp nhận: <strong>{created.dealer?.name ?? "Nhân viên phân bổ"}</strong>
                </p>
              </div>

              <p className="text-[11px] text-slate-500 leading-relaxed">
                Khi có báo giá, bạn có thể xem và chấp nhận trong tài khoản. Sau khi chấp nhận, nhân viên sẽ liên hệ hoàn tất thủ tục.
              </p>

              <div className="flex flex-wrap gap-3">
                <Link
                  href="/me?tab=tradein"
                  className="bg-slate-950 hover:bg-[#0066CC] text-white text-xs font-semibold px-5 py-3 rounded-full shadow transition-all"
                >
                  Theo dõi yêu cầu
                </Link>
                <button
                  type="button"
                  onClick={() => setCreated(null)}
                  className="border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-semibold px-5 py-3 rounded-full transition-all cursor-pointer"
                >
                  Gửi thêm yêu cầu
                </button>
              </div>
            </div>
          ) : (
            <>
              {error && (
                <div className="p-4 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold flex items-center gap-2">
                  <AlertCircle className="w-5 h-5 text-red-600 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div className="bg-white p-6 rounded-3xl border border-slate-200 space-y-4 shadow-sm">
                <h3 className="text-xs font-bold text-slate-950 uppercase tracking-wider flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-slate-950 text-white text-[11px] flex items-center justify-center">
                    1
                  </span>
                  Thông tin xe hiện tại
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="tradein-brand" className="block text-[11px] text-slate-600 mb-1 font-semibold">
                      Hãng xe:
                    </label>
                    <input
                      type="text"
                      id="tradein-brand"
                      value={brand}
                      onChange={(e) => setBrand(e.target.value)}
                      placeholder="Ví dụ: Toyota"
                      maxLength={80}
                      autoComplete="off"
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-2.5 text-xs text-slate-950 font-semibold focus:border-[#0066CC] outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="tradein-model" className="block text-[11px] text-slate-600 mb-1 font-semibold">
                      Mẫu xe:
                    </label>
                    <input
                      type="text"
                      id="tradein-model"
                      value={model}
                      onChange={(e) => setModel(e.target.value)}
                      placeholder="Ví dụ: Vios G"
                      maxLength={100}
                      autoComplete="off"
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-2.5 text-xs text-slate-950 font-semibold focus:border-[#0066CC] outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="tradein-year" className="block text-[11px] text-slate-600 mb-1 font-semibold">
                      Năm sản xuất:
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      id="tradein-year"
                      value={year}
                      onChange={(e) => setYear(e.target.value)}
                      placeholder="Ví dụ: 2020"
                      minLength={4}
                      maxLength={4}
                      autoComplete="off"
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-2.5 text-xs text-slate-950 font-semibold focus:border-[#0066CC] outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="tradein-mileage" className="block text-[11px] text-slate-600 mb-1 font-semibold">
                      Số km đã đi:
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      id="tradein-mileage"
                      value={mileageKm}
                      onChange={(e) => setMileageKm(e.target.value)}
                      placeholder="Ví dụ: 45200"
                      autoComplete="off"
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-2.5 text-xs text-slate-950 font-semibold focus:border-[#0066CC] outline-none"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="tradein-plate" className="block text-[11px] text-slate-600 mb-1 font-semibold">
                      Biển số xe (không bắt buộc):
                    </label>
                    <input
                      type="text"
                      id="tradein-plate"
                      value={plate}
                      onChange={(e) => setPlate(e.target.value.toUpperCase())}
                      placeholder="Ví dụ: 30A-123.45"
                      maxLength={20}
                      autoComplete="off"
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-2.5 text-xs text-slate-950 font-semibold focus:border-[#0066CC] outline-none uppercase"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="tradein-notes" className="block text-[11px] text-slate-600 mb-1 font-semibold">
                    Tình trạng xe (không bắt buộc):
                  </label>
                  <textarea
                    id="tradein-notes"
                    value={conditionNotes}
                    onChange={(e) => setConditionNotes(e.target.value)}
                    placeholder="Ví dụ: xe bảo dưỡng định kỳ, không tai nạn"
                    maxLength={1000}
                    rows={3}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-2.5 text-xs text-slate-800 focus:border-[#0066CC] outline-none resize-none"
                  />
                </div>
              </div>

              <div className="bg-white p-6 rounded-3xl border border-slate-200 space-y-3 shadow-sm">
                <h3 className="text-xs font-bold text-slate-950 uppercase tracking-wider flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-slate-950 text-white text-[11px] flex items-center justify-center">
                    2
                  </span>
                  Ảnh xe
                </h3>

                <div>
                  <label htmlFor="tradein-photos" className="block text-[11px] text-slate-600 mb-1 font-semibold">
                    Đường dẫn ảnh (không bắt buộc):
                  </label>
                  <textarea
                    id="tradein-photos"
                    value={photosText}
                    onChange={(e) => setPhotosText(e.target.value)}
                    placeholder="https://example.com/anh-xe-1.jpg"
                    rows={4}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-2.5 text-xs text-slate-800 focus:border-[#0066CC] outline-none resize-none font-mono"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">Mỗi dòng một đường dẫn http(s), tối đa 12 ảnh.</p>
                </div>
              </div>

              <div className="bg-white p-6 rounded-3xl border border-slate-200 space-y-3 shadow-sm">
                <h3 className="text-xs font-bold text-slate-950 uppercase tracking-wider flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-slate-950 text-white text-[11px] flex items-center justify-center">
                    3
                  </span>
                  Đại lý thẩm định
                </h3>

                {dealersError ? (
                  <div className="p-4 rounded-2xl border border-red-200 bg-red-50 text-xs text-red-700 space-y-2">
                    <p className="font-semibold">Không tải được danh sách đại lý, vui lòng thử lại.</p>
                    <button
                      type="button"
                      onClick={loadDealers}
                      className="px-4 py-2 rounded-full bg-slate-950 hover:bg-[#0066CC] text-white text-xs font-semibold transition-colors cursor-pointer"
                    >
                      Thử lại
                    </button>
                  </div>
                ) : (
                  <select
                    value={dealerId}
                    aria-label="Đại lý thẩm định"
                    onChange={(e) => setDealerId(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-2.5 text-xs text-slate-950 font-semibold focus:border-[#0066CC] outline-none"
                  >
                    <option value="">Để nhân viên phân bổ</option>
                    {dealers.map((dealer) => (
                      <option key={dealer.id} value={dealer.id}>
                        {dealer.name} — {dealer.city}
                      </option>
                    ))}
                  </select>
                )}

                {selectedDealer && (
                  <p className="text-[11px] text-slate-500">
                    Địa chỉ: {selectedDealer.address} • Hotline: {selectedDealer.phone}
                  </p>
                )}
              </div>

              <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm">
                <h3 className="text-xs font-bold text-slate-950 uppercase tracking-wider flex items-center gap-2 mb-4">
                  <span className="w-5 h-5 rounded-full bg-slate-950 text-white text-[11px] flex items-center justify-center">
                    4
                  </span>
                  Gửi yêu cầu
                </h3>
                <button
                  type="button"
                  onClick={submit}
                  disabled={loading}
                  className="w-full bg-slate-950 hover:bg-[#0066CC] text-white text-xs font-semibold py-3.5 rounded-full shadow transition-all disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Đang gửi yêu cầu...</span>
                    </>
                  ) : (
                    <>
                      <ArrowLeftRight className="w-4 h-4" />
                      <span>Gửi yêu cầu định giá</span>
                    </>
                  )}
                </button>
              </div>
            </>
          )}
        </div>

        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-sm space-y-5 sticky top-24">
            <span className="text-xs font-semibold text-[#0066CC] uppercase tracking-wider block">
              TÓM TẮT XE THU CŨ
            </span>

            <div className="space-y-3 text-xs text-slate-700">
              <div className="flex justify-between gap-3">
                <span className="text-slate-500">Xe:</span>
                <strong className="text-right">
                  {brand.trim() || model.trim() ? `${brand.trim()} ${model.trim()}`.trim() : "—"}
                </strong>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-500">Năm sản xuất:</span>
                <strong className="text-right">{year.trim() || "—"}</strong>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-500">Số km:</span>
                <strong className="text-right">{mileageDisplay}</strong>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-500">Biển số:</span>
                <strong className="text-right font-mono">{plate.trim() || "—"}</strong>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-500">Ảnh:</span>
                <strong className="text-right">{photoUrls.length.toLocaleString("vi-VN")}</strong>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-500">Đại lý:</span>
                <strong className="text-right">{selectedDealer?.name ?? "Nhân viên phân bổ"}</strong>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-blue-50/60 border border-blue-200 text-xs text-slate-700 leading-relaxed">
              Báo giá do nhân viên xác nhận sau thẩm định. Khi chấp nhận, nhân viên sẽ liên hệ hoàn tất thủ tục;
              khoản thu cũ chưa tự trừ vào đơn trực tuyến.
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
