"use client";

import {journeyHeaders} from "@/lib/growth-events";
import { use, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AlertCircle, Building2, CheckCircle2, Home, Loader2, UserCheck } from "lucide-react";
import { apiFetch, type Vehicle } from "@/lib/api";
import { getCarImage, getDisplayVehicleName, isShowroomVehicle } from "@/lib/car-assets";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import {
  AT_HOME_ARRANGEMENT_NOTE,
  DELIVERY_MODE_LABEL,
  HOME_FIELD_CAPS,
  formatHomeAddress,
  validateHomeAddressVi,
  type TestDriveDeliveryMode,
} from "@/lib/test-drive-home";

type Dealer = { id: string; name: string; province: string; city: string; address: string; phone: string };
type Slot = { id: string; date: string; startTime: string; capacity: number; booked: number };

// Raw API enum codes never render customer-facing — always through this map.
const TEST_DRIVE_STATUS_LABEL: Record<string, string> = {
  CONFIRMED: "Đã xác nhận",
  CANCELLED: "Đã hủy",
  COMPLETED: "Đã hoàn thành",
};

function formatLocalIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export default function TestDrive({
  searchParams,
}: {
  searchParams?: Promise<{ model?: string; dealerId?: string }>;
}) {
  const sp = searchParams ? use(searchParams) : {};
  const router = useRouter();
  const todayIso = useMemo(() => formatLocalIsoDate(new Date()), []);
  const [dealers, setDealers] = useState<Dealer[]>([]);
  const [dealerId, setDealerId] = useState("");
  const [date, setDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return formatLocalIsoDate(d);
  });
  const [slots, setSlots] = useState<Slot[]>([]);
  const [nearestAvailableDate, setNearestAvailableDate] = useState<string | null>(null);
  const [slotId, setSlotId] = useState("");
  const [modelSlug, setModelSlug] = useState(sp?.model || "");
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [deliveryMode, setDeliveryMode] = useState<TestDriveDeliveryMode>("AT_DEALER");
  const [homeAddress, setHomeAddress] = useState("");
  const [homeWard, setHomeWard] = useState("");
  const [homeDistrict, setHomeDistrict] = useState("");
  const [homeCity, setHomeCity] = useState("");
  // A failed fetch must not look like "nothing available" — each loader tracks
  // its own error so the UI can offer a retry instead of an empty state.
  const [dealersError, setDealersError] = useState(false);
  const [vehiclesError, setVehiclesError] = useState(false);
  const [slotsError, setSlotsError] = useState(false);
  const [vehiclesLoading, setVehiclesLoading] = useState(true);
  const [slotsLoading, setSlotsLoading] = useState(false);

  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  function loadDealers() {
    setDealersError(false);
    apiFetch<Dealer[]>("/dealers")
      .then((data) => {
        setDealers(data);
        const preferred = sp?.dealerId ? data.find((d) => d.id === sp.dealerId) : null;
        if (preferred) setDealerId(preferred.id);
        else if (data[0]) setDealerId(data[0].id);
      })
      .catch((e) => {
        setDealersError(true);
        setError(apiErrorMessageVi(e));
      });
  }

  function loadVehicles() {
    setVehiclesError(false);
    setVehiclesLoading(true);
    apiFetch<{ data: Vehicle[] }>("/vehicles?limit=50")
      .then((res) => {
        const list = res.data.filter((v) => isShowroomVehicle(v.slug));
        setVehicles(list);
        const preferredCar = sp?.model ? list.find((v) => v.slug === sp.model) : null;
        if (preferredCar) setModelSlug(preferredCar.slug);
        else if (list[0]) setModelSlug(list[0].slug);
      })
      .catch(() => setVehiclesError(true))
      .finally(() => setVehiclesLoading(false));
  }

  function loadSlots(signal?: AbortSignal) {
    if (!dealerId) return;
    setSlotsError(false);
    setSlotsLoading(true);
    setNearestAvailableDate(null);
    const query = date ? `&date=${date}` : "";
    apiFetch<Slot[]>(`/test-drive-slots?dealerId=${dealerId}${query}`, { signal })
      .then((data) => {
        if (signal?.aborted) return;
        setSlots(data);
        const firstOpen = data.find((s) => s.booked < s.capacity);
        setSlotId(firstOpen?.id ?? "");
        if (!firstOpen && date) {
          apiFetch<Slot[]>(`/test-drive-slots?dealerId=${dealerId}`)
            .then((all) => {
              const next = all.find((s) => s.booked < s.capacity);
              if (next) setNearestAvailableDate(next.date.slice(0, 10));
            })
            .catch(() => {});
        }
      })
      .catch(() => {
        if (signal?.aborted) return;
        setSlots([]);
        setSlotId("");
        setSlotsError(true);
      })
      .finally(() => {
        if (!signal?.aborted) setSlotsLoading(false);
      });
  }

  useEffect(() => {
    loadDealers();
    loadVehicles();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sp?.dealerId, sp?.model]);

  useEffect(() => {
    const controller = new AbortController();
    loadSlots(controller.signal);
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dealerId, date]);

  async function submit() {
    setLoading(true);
    setError("");
    setMessage("");

    try {
      if (!modelSlug) {
        setError("Vui lòng chọn mẫu xe muốn lái thử.");
        return;
      }
      if (!dealerId) {
        setError("Vui lòng chọn Showroom Lạc Việt EV tiếp nhận.");
        return;
      }

      // Client-side mirror of the server rules: an AT_HOME booking without a
      // complete address fails here in vi-VN instead of as a raw 400.
      if (deliveryMode === "AT_HOME") {
        const addressError = validateHomeAddressVi({ homeAddress, homeWard, homeDistrict, homeCity });
        if (addressError) {
          setError(addressError);
          return;
        }
      }

      const token = localStorage.getItem(STORAGE_KEYS.token);
      if (!token) {
        // Preserve the selected model/dealer so returning to the booking form
        // after login does not make the customer start over.
        const params = new URLSearchParams();
        if (modelSlug) params.set("model", modelSlug);
        if (dealerId) params.set("dealerId", dealerId);
        const query = params.toString();
        router.push("/login?next=" + encodeURIComponent("/test-drive" + (query ? "?" + query : "")));
        return;
      }

      const booking = await apiFetch<{ id: string; status: string; deliveryMode?: string }>("/test-drives", {
        headers:journeyHeaders(),
        method: "POST",
        token,
        body: JSON.stringify({
          dealerId,
          slotId,
          modelSlug,
          deliveryMode,
          ...(deliveryMode === "AT_HOME"
            ? {
                homeAddress: homeAddress.trim(),
                homeWard: homeWard.trim(),
                homeDistrict: homeDistrict.trim(),
                homeCity: homeCity.trim(),
              }
            : {}),
        }),
      });

      const statusLabel = TEST_DRIVE_STATUS_LABEL[booking.status] ?? "Đang xử lý";
      setMessage(
        deliveryMode === "AT_HOME"
          ? `Đăng ký lái thử tại nhà thành công! Mã lịch hẹn: ${booking.id} (${statusLabel}). ${AT_HOME_ARRANGEMENT_NOTE}`
          : `Đăng ký lái thử thành công! Mã lịch hẹn: ${booking.id} (${statusLabel})`,
      );
      setSlots((current) => current.map((s) => (s.id === slotId ? { ...s, booked: s.booked + 1 } : s)));
      // Clear the selection so a double-click cannot submit the same slot twice.
      setSlotId("");
    } catch (e) {
      setError(apiErrorMessageVi(e));
    } finally {
      setLoading(false);
    }
  }

  const selectedDealer = dealers.find((d) => d.id === dealerId);
  const selectedVehicle = vehicles.find((v) => v.slug === modelSlug);
  const selectedName = getDisplayVehicleName(modelSlug, selectedVehicle?.name || "Xe điện Lạc Việt");

  return (
    <main className="max-w-[1440px] mx-auto px-6 lg:px-16 py-10">
      <div className="border-b border-slate-200 pb-6 mb-8">
        <span className="text-xs font-semibold text-[#0066CC] uppercase tracking-[0.22em] block mb-1">
          TRẢI NGHIỆM THỰC TẾ
        </span>
        <h1 className="font-display text-4xl sm:text-5xl font-medium text-slate-950 tracking-tight">
          Đăng Ký Lái Thử Xe Điện Lạc Việt EV
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Trải nghiệm khả năng tăng tốc mượt mà, công nghệ thông minh ADAS Lv.2 và khoang lái tương lai hoàn toàn miễn phí.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
        <div className="lg:col-span-7 space-y-6">
          {message && (
            <div role="status" className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold space-y-3">
              <span className="flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />
                <span>{message}</span>
              </span>
              <div className="flex flex-wrap gap-x-5 gap-y-2 font-bold">
                <Link href="/me?tab=testdrives" className="underline">
                  Xem lịch hẹn của tôi
                </Link>
                <Link href={`/configurator?model=${encodeURIComponent(modelSlug)}`} className="underline">
                  Cấu hình và đặt cọc
                </Link>
                <Link href={`/vehicles/${encodeURIComponent(modelSlug)}`} className="underline">
                  Xem chi tiết mẫu xe
                </Link>
              </div>
            </div>
          )}

          {error && (
            <div role="alert" className="p-4 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold flex items-center gap-2">
              <AlertCircle className="w-5 h-5 text-red-700 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="bg-white p-6 rounded-3xl border border-slate-200 space-y-3 shadow-sm">
            <h2 className="text-xs font-bold text-slate-950 uppercase tracking-wider flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-slate-950 text-white text-[11px] flex items-center justify-center">
                1
              </span>
              Chọn dòng xe bạn muốn lái thử
            </h2>

            <div className="grid grid-cols-1 min-[400px]:grid-cols-2 sm:grid-cols-3 gap-3">
              {vehiclesError ? (
                <div className="col-span-full p-4 rounded-2xl border border-red-200 bg-red-50 text-xs text-red-700 space-y-2">
                  <p className="font-semibold">Không tải được danh sách xe, vui lòng thử lại.</p>
                  <button
                    type="button"
                    onClick={loadVehicles}
                    className="px-4 py-2 rounded-full bg-slate-950 hover:bg-[#0066CC] text-white text-xs font-semibold transition-colors cursor-pointer"
                  >
                    Thử lại
                  </button>
                </div>
              ) : null}
              {!vehiclesError && !vehiclesLoading && vehicles.length === 0 ? (
                <p className="col-span-full text-xs text-slate-500 py-2 text-center">
                  Hiện chưa có mẫu xe nào khả dụng.
                </p>
              ) : null}
              {vehicles.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setModelSlug(v.slug)}
                  aria-pressed={modelSlug === v.slug}
                  className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                    modelSlug === v.slug
                      ? "border-[#0066CC] bg-blue-50/50 shadow-sm font-bold"
                      : "border-slate-200 hover:border-slate-300"
                  }`}
                >
                  <span className="text-xs font-bold text-slate-900 block">
                    {getDisplayVehicleName(v.slug, v.name)}
                  </span>
                  <span className="text-[10px] text-slate-500">
                    {v.category} • {v.seats} chỗ
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="bg-white p-6 rounded-3xl border border-slate-200 space-y-3 shadow-sm">
            <h2 className="text-xs font-bold text-slate-950 uppercase tracking-wider flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-slate-950 text-white text-[11px] flex items-center justify-center">
                2
              </span>
              Chọn hình thức lái thử
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setDeliveryMode("AT_DEALER")}
                aria-pressed={deliveryMode === "AT_DEALER"}
                className={`p-4 rounded-2xl border text-left transition-all cursor-pointer ${
                  deliveryMode === "AT_DEALER"
                    ? "border-[#0066CC] bg-blue-50/50 shadow-sm"
                    : "border-slate-200 hover:border-slate-300"
                }`}
              >
                <span className="flex items-center gap-2 text-xs font-bold text-slate-900">
                  <Building2 className="w-4 h-4 text-[#0066CC] shrink-0" />
                  {DELIVERY_MODE_LABEL.AT_DEALER}
                </span>
                <span className="text-[11px] text-slate-500 block mt-1">
                  Đến showroom trải nghiệm xe theo khung giờ đã chọn.
                </span>
              </button>

              <button
                type="button"
                onClick={() => setDeliveryMode("AT_HOME")}
                aria-pressed={deliveryMode === "AT_HOME"}
                className={`p-4 rounded-2xl border text-left transition-all cursor-pointer ${
                  deliveryMode === "AT_HOME"
                    ? "border-[#0066CC] bg-blue-50/50 shadow-sm"
                    : "border-slate-200 hover:border-slate-300"
                }`}
              >
                <span className="flex items-center gap-2 text-xs font-bold text-slate-900">
                  <Home className="w-4 h-4 text-[#0066CC] shrink-0" />
                  {DELIVERY_MODE_LABEL.AT_HOME}
                </span>
                <span className="text-[11px] text-slate-500 block mt-1">
                  Xe được mang đến nhà hoặc nơi làm việc của bạn. {AT_HOME_ARRANGEMENT_NOTE}
                </span>
              </button>
            </div>

            {deliveryMode === "AT_HOME" && (
              <div className="pt-2 space-y-3">
                <div>
                  <label htmlFor="home-address" className="block text-[11px] text-slate-600 mb-1 font-semibold">
                    Địa chỉ nhận xe (số nhà, đường/phố)
                  </label>
                  <input
                    type="text"
                    id="home-address"
                    value={homeAddress}
                    maxLength={HOME_FIELD_CAPS.homeAddress}
                    onChange={(e) => setHomeAddress(e.target.value)}
                    placeholder="Ví dụ: Số 12 ngõ 34 đường Láng"
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-2.5 text-xs text-slate-950 font-semibold focus:border-[#0066CC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label htmlFor="home-ward" className="block text-[11px] text-slate-600 mb-1 font-semibold">
                      Phường/Xã
                    </label>
                    <input
                      type="text"
                      id="home-ward"
                      value={homeWard}
                      maxLength={HOME_FIELD_CAPS.homeWard}
                      onChange={(e) => setHomeWard(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-2.5 text-xs text-slate-950 font-semibold focus:border-[#0066CC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1"
                    />
                  </div>
                  <div>
                    <label htmlFor="home-district" className="block text-[11px] text-slate-600 mb-1 font-semibold">
                      Quận/Huyện
                    </label>
                    <input
                      type="text"
                      id="home-district"
                      value={homeDistrict}
                      maxLength={HOME_FIELD_CAPS.homeDistrict}
                      onChange={(e) => setHomeDistrict(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-2.5 text-xs text-slate-950 font-semibold focus:border-[#0066CC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1"
                    />
                  </div>
                  <div>
                    <label htmlFor="home-city" className="block text-[11px] text-slate-600 mb-1 font-semibold">
                      Tỉnh/Thành phố
                    </label>
                    <input
                      type="text"
                      id="home-city"
                      value={homeCity}
                      maxLength={HOME_FIELD_CAPS.homeCity}
                      onChange={(e) => setHomeCity(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-2.5 text-xs text-slate-950 font-semibold focus:border-[#0066CC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="bg-white p-6 rounded-3xl border border-slate-200 space-y-3 shadow-sm">
            <h2 className="text-xs font-bold text-slate-950 uppercase tracking-wider flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-slate-950 text-white text-[11px] flex items-center justify-center">
                3
              </span>
              Chọn Showroom Lạc Việt EV tiếp nhận
            </h2>

            {dealersError ? (
              <div className="p-4 rounded-2xl border border-red-200 bg-red-50 text-xs text-red-700 space-y-2">
                <p className="font-semibold">Không tải được danh sách showroom, vui lòng thử lại.</p>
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
                aria-label="Showroom Lạc Việt EV tiếp nhận"
                onChange={(e) => setDealerId(e.target.value)}
                className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-2.5 text-xs text-slate-950 font-semibold focus:border-[#0066CC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1"
              >
                {dealers.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} — {d.city}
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

          <div className="bg-white p-6 rounded-3xl border border-slate-200 space-y-3 shadow-sm">
            <h2 className="text-xs font-bold text-slate-950 uppercase tracking-wider flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-slate-950 text-white text-[11px] flex items-center justify-center">
                4
              </span>
              Chọn ngày và khung giờ lái thử
            </h2>

            <div>
              <label htmlFor="test-drive-date" className="block text-[11px] text-slate-600 mb-1 font-semibold">Ngày hẹn:</label>
              <input
                type="date"
                id="test-drive-date"
                value={date}
                min={todayIso}
                onChange={(e) => setDate(e.target.value)}
                className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-2 text-xs text-slate-800 font-semibold focus:border-[#0066CC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1"
              />
            </div>

            <div>
              <label className="block text-[11px] text-slate-600 mb-2 font-semibold">Khung giờ có sẵn:</label>
              {slotsError ? (
                <div className="py-3 text-center border border-dashed border-red-200 rounded-xl space-y-2">
                  <p className="text-xs text-red-700 font-semibold">Không tải được khung giờ, vui lòng thử lại.</p>
                  <button
                    type="button"
                    onClick={() => loadSlots()}
                    className="px-4 py-1.5 rounded-full bg-slate-950 hover:bg-[#0066CC] text-white text-[11px] font-semibold transition-colors cursor-pointer"
                  >
                    Thử lại
                  </button>
                </div>
              ) : slotsLoading ? (
                <p className="text-xs text-slate-500 py-3 text-center">Đang tải khung giờ trống...</p>
              ) : slots.length === 0 ? (
                <div className="text-xs text-slate-500 py-3 px-3 text-center border border-dashed rounded-xl space-y-2">
                  <p>Không còn khung giờ trống trong ngày này. Vui lòng chọn ngày khác.</p>
                  {nearestAvailableDate && (
                    <button
                      type="button"
                      onClick={() => setDate(nearestAvailableDate)}
                      className="inline-flex items-center rounded-full bg-blue-50 px-3.5 py-1.5 text-[11px] font-semibold text-[#0066CC] hover:bg-blue-100 cursor-pointer"
                    >
                      Chọn ngày gần nhất còn chỗ ({nearestAvailableDate})
                    </button>
                  )}
                </div>
              ) : (
                <div role="group" aria-label="Khung giờ" className="grid grid-cols-2 gap-3">
                  {slots.map((s) => {
                    const full = s.booked >= s.capacity;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => !full && setSlotId(s.id)}
                        disabled={full}
                        aria-pressed={slotId === s.id}
                        className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                          slotId === s.id
                            ? "border-[#0066CC] bg-blue-50/50 shadow-sm"
                            : "border-slate-200 hover:bg-slate-50"
                        } ${full ? "opacity-40 cursor-not-allowed" : ""}`}
                      >
                        <div className="flex justify-between items-center">
                          <strong className="text-xs text-slate-900">{s.startTime}</strong>
                          <span className="text-[10px] text-slate-500">
                            {full ? "Hết chỗ" : `Còn ${s.capacity - s.booked} chỗ`}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm">
            <h2 className="text-xs font-bold text-slate-950 uppercase tracking-wider flex items-center gap-2 mb-4">
              <span className="w-5 h-5 rounded-full bg-slate-950 text-white text-[11px] flex items-center justify-center">
                5
              </span>
              Xác nhận lịch hẹn
            </h2>

            <div className="mb-4 p-4 bg-[#FAFAFA] rounded-2xl text-xs space-y-1.5 border border-slate-100">
              <p>
                Hình thức: <strong>{DELIVERY_MODE_LABEL[deliveryMode]}</strong>
              </p>
              {deliveryMode === "AT_HOME" ? (
                <>
                  <p>
                    Địa chỉ nhận xe:{" "}
                    <strong>{formatHomeAddress({ homeAddress, homeWard, homeDistrict, homeCity }) || "Chưa nhập"}</strong>
                  </p>
                  <p className="text-slate-500">{AT_HOME_ARRANGEMENT_NOTE}</p>
                </>
              ) : (
                selectedDealer && (
                  <p>
                    Địa điểm:{" "}
                    <strong>
                      {selectedDealer.name} — {selectedDealer.address}
                    </strong>
                  </p>
                )
              )}
            </div>

            <button
              type="button"
              onClick={submit}
              disabled={loading || !slotId}
              className="w-full bg-slate-950 hover:bg-[#0066CC] text-white text-xs font-semibold py-3.5 rounded-full shadow transition-all disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Đang đăng ký lịch hẹn...</span>
                </>
              ) : (
                <>
                  <UserCheck className="w-4 h-4" />
                  <span>Xác nhận đăng ký lái thử</span>
                </>
              )}
            </button>
            <p className="mt-3 text-center text-[11px] text-slate-500">
              Miễn phí, không cần thanh toán khi đặt lịch lái thử.
            </p>
          </div>
        </div>

        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-sm space-y-6 sticky top-24">
            <span className="text-xs font-semibold text-[#0066CC] uppercase tracking-wider block">
              MẪU XE LỰA CHỌN TRẢI NGHIỆM
            </span>

            <div className="bg-white p-6 rounded-2xl border border-slate-100 text-center">
              <img
                src={getCarImage(modelSlug)}
                alt={selectedName}
                className="max-h-40 mx-auto object-contain mb-3"
              />
              <h2 className="font-display text-2xl font-medium text-slate-950">{selectedName}</h2>
              <p className="text-xs text-slate-500 mt-1">Động cơ điện thông minh • ADAS Cấp độ 2</p>
            </div>

            <div className="space-y-3 text-xs text-slate-600 border-t border-slate-100 pt-4">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>Miễn phí 100% chi phí lái thử tại showroom</span>
              </div>
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>Chuyên viên Lạc Việt EV hướng dẫn trực tiếp 1:1 các tính năng an toàn</span>
              </div>
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>Tư vấn gói tài chính và nhận ưu đãi đặt cọc trực tiếp tại Showroom</span>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-blue-50/60 border border-blue-200 text-xs text-slate-700">
              <strong className="text-[#0066CC] block mb-1">Lưu ý khi tham gia lái thử:</strong>
              Quý khách vui lòng mang theo Giấy phép lái xe ô tô (Bằng B1/B2 hoặc tương đương) còn hiệu lực khi nhận xe.
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
