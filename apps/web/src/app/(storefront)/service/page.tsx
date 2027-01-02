"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, Loader2, Wrench } from "lucide-react";
import { apiFetch, type Vehicle } from "@/lib/api";
import { getDisplayVehicleName } from "@/lib/car-assets";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import {
  SERVICE_TYPES,
  SERVICE_TYPE_META,
  formatServiceDayVi,
  isServiceSlotPast,
  serviceStatusMeta,
  serviceTypeLabelVi,
  type ServiceType,
} from "@/components/service/service-meta";

type Dealer = { id: string; name: string; province: string; city: string; address: string; phone: string };
type Slot = { id: string; date: string; startTime: string; capacity: number; booked: number };
type BookingResult = {
  id: string;
  status: string;
  serviceType: string;
  vehiclePlate: string;
  modelSlug: string;
  dealer: { name: string; address: string };
  slot: { date: string; startTime: string };
};

/** Backend accepts plates shaped like Vietnamese plates (mirrors the DTO pattern). */
const VEHICLE_PLATE_PATTERN = /^[0-9A-Z][0-9A-Z .-]{2,19}$/i;

/** Mirrors SERVICE_BOOKING_WINDOW_DAYS on the API — slots past this horizon are rejected server-side. */
const SERVICE_BOOKING_WINDOW_DAYS = 30;

/** Local wall-clock date as a `<input type="date">` value (toISOString would be UTC-shifted). */
function dateInputValue(d: Date): string {
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${month}-${day}`;
}

export default function ServiceBooking({
  searchParams,
}: {
  searchParams?: Promise<{ model?: string; dealerId?: string }>;
}) {
  const sp = searchParams ? use(searchParams) : {};
  const router = useRouter();
  const [dealers, setDealers] = useState<Dealer[]>([]);
  const [dealerId, setDealerId] = useState("");
  const [date, setDate] = useState(() => dateInputValue(new Date(Date.now() + 24 * 60 * 60 * 1000)));
  const [slots, setSlots] = useState<Slot[]>([]);
  const [nearestAvailableDate, setNearestAvailableDate] = useState<string | null>(null);
  const [slotId, setSlotId] = useState("");
  const [serviceType, setServiceType] = useState<ServiceType>("MAINTENANCE");
  const [modelSlug, setModelSlug] = useState(sp?.model || "");
  const [vehiclePlate, setVehiclePlate] = useState("");
  const [note, setNote] = useState("");
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  // A failed fetch must not look like "nothing available" — each loader tracks
  // its own error so the UI can offer a retry instead of an empty state.
  const [dealersError, setDealersError] = useState(false);
  const [vehiclesError, setVehiclesError] = useState(false);
  const [slotsError, setSlotsError] = useState(false);

  const [booking, setBooking] = useState<BookingResult | null>(null);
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
    apiFetch<{ data: Vehicle[] }>("/vehicles?limit=50")
      .then((res) => {
        // Unlike test-drive (a showroom experience) this picker identifies the
        // customer's OWN vehicle, so every catalog model stays eligible —
        // including legacy ones no longer on the showroom floor.
        const list = res.data;
        setVehicles(list);
        const preferredCar = sp?.model ? list.find((v) => v.slug === sp.model) : null;
        if (preferredCar) setModelSlug(preferredCar.slug);
        else if (list[0]) setModelSlug(list[0].slug);
      })
      .catch(() => setVehiclesError(true));
  }

  const [slotsLoading, setSlotsLoading] = useState(false);

  function loadSlots(signal?: AbortSignal) {
    if (!dealerId) return;
    setSlotsError(false);
    setSlotsLoading(true);
    setNearestAvailableDate(null);
    const query = date ? `&date=${date}` : "";
    apiFetch<Slot[]>(`/service-slots?dealerId=${dealerId}${query}`, { signal })
      .then((data) => {
        if (signal?.aborted) return;
        setSlots(data);
        // Pre-select the first slot that is both in the future and still has capacity.
        const firstOpen = data.find((s) => s.booked < s.capacity && !isServiceSlotPast(s.date, s.startTime));
        setSlotId(firstOpen?.id ?? "");
        if (!firstOpen && date) {
          apiFetch<Slot[]>(`/service-slots?dealerId=${dealerId}`)
            .then((all) => {
              const next = all.find((s) => s.booked < s.capacity && !isServiceSlotPast(s.date, s.startTime));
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

    try {
      const token = localStorage.getItem(STORAGE_KEYS.token);
      if (!token) {
        // Preserve the preselected model/dealer so login returns to the same form.
        const params = new URLSearchParams();
        if (modelSlug) params.set("model", modelSlug);
        if (dealerId) params.set("dealerId", dealerId);
        const query = params.toString();
        router.push("/login?next=" + encodeURIComponent("/service" + (query ? "?" + query : "")));
        return;
      }

      if (!modelSlug) {
        setError("Vui lòng chọn mẫu xe của bạn.");
        return;
      }
      const plate = vehiclePlate.trim().toUpperCase();
      if (!plate) {
        setError("Vui lòng nhập biển số xe của bạn.");
        return;
      }
      if (plate.length < 4 || plate.length > 20 || !VEHICLE_PLATE_PATTERN.test(plate)) {
        setError("Biển số xe chưa hợp lệ. Vui lòng nhập đúng biển số xe của bạn (ví dụ: 30A-123.45).");
        return;
      }
      if (!dealerId) {
        setError("Vui lòng chọn xưởng dịch vụ Lạc Việt EV tiếp nhận.");
        return;
      }
      if (!slotId) {
        setError("Vui lòng chọn khung giờ bảo dưỡng.");
        return;
      }

      const trimmedNote = note.trim();
      const created = await apiFetch<BookingResult>("/service-bookings", {
        method: "POST",
        token,
        body: JSON.stringify({
          dealerId,
          slotId,
          serviceType,
          vehiclePlate: plate,
          modelSlug,
          ...(trimmedNote ? { note: trimmedNote } : {}),
        }),
      });

      setBooking(created);
      setSlots((current) => current.map((s) => (s.id === slotId ? { ...s, booked: s.booked + 1 } : s)));
    } catch (e) {
      setError(apiErrorMessageVi(e));
    } finally {
      setLoading(false);
    }
  }

  const selectedDealer = dealers.find((d) => d.id === dealerId);
  const selectedVehicle = vehicles.find((v) => v.slug === modelSlug);
  const selectedName = getDisplayVehicleName(modelSlug, selectedVehicle?.name || "Xe điện Lạc Việt");
  const selectedSlot = slots.find((s) => s.id === slotId);
  const selectedTypeMeta = SERVICE_TYPE_META[serviceType];

  return (
    <main className="max-w-[1440px] mx-auto px-6 lg:px-16 py-10">
      <div className="border-b border-slate-200 pb-6 mb-8">
        <span className="text-xs font-semibold text-[#0066CC] uppercase tracking-[0.22em] block mb-1">
          DỊCH VỤ HẬU MÃI
        </span>
        <h1 className="font-display text-4xl sm:text-5xl font-medium text-slate-950 tracking-tight">
          Đặt Lịch Bảo Dưỡng &amp; Dịch Vụ Xe
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Chọn loại dịch vụ, xưởng tiếp nhận và khung giờ phù hợp — xưởng xác nhận lịch hẹn của bạn trước giờ đến.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
        <div className="lg:col-span-7 space-y-6">
          {booking ? (
            <div className="bg-white p-6 sm:p-8 rounded-3xl border border-emerald-200 shadow-sm space-y-5">
              <div className="flex items-center gap-3">
                <span className="w-11 h-11 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-6 h-6" />
                </span>
                <div>
                  <h2 className="text-base font-extrabold text-slate-950">Đặt lịch bảo dưỡng thành công!</h2>
                  <p className="text-xs text-slate-500">
                    Trạng thái: <strong>{serviceStatusMeta(booking.status).label}</strong>
                  </p>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-[#FAFAFA] border border-slate-200 text-xs space-y-2">
                <p>
                  Mã lịch hẹn: <strong className="font-mono text-slate-900">{booking.id}</strong>
                </p>
                <p>
                  Dịch vụ: <strong>{serviceTypeLabelVi(booking.serviceType)}</strong>
                </p>
                <p>
                  Xe:{" "}
                  <strong>
                    {getDisplayVehicleName(booking.modelSlug, booking.modelSlug.toUpperCase())} — {booking.vehiclePlate}
                  </strong>
                </p>
                <p>
                  Xưởng dịch vụ: <strong>{booking.dealer?.name}</strong>
                </p>
                <p>
                  Thời gian hẹn:{" "}
                  <strong>
                    {formatServiceDayVi(booking.slot?.date ?? "")} lúc {booking.slot?.startTime}
                  </strong>
                </p>
              </div>

              <p className="text-[11px] text-slate-500 leading-relaxed">
                Quý khách vui lòng đến đúng giờ hẹn và mang theo giấy đăng ký xe. Nếu cần thay đổi, bạn có thể hủy
                lịch trong mục Tài khoản trước giờ hẹn.
              </p>

              <div className="flex flex-wrap gap-3">
                <Link
                  href="/me?tab=service"
                  className="bg-slate-950 hover:bg-[#0066CC] text-white text-xs font-semibold px-5 py-3 rounded-full shadow transition-all"
                >
                  Xem lịch bảo dưỡng của tôi
                </Link>
                <button
                  type="button"
                  onClick={() => setBooking(null)}
                  className="border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-semibold px-5 py-3 rounded-full transition-all cursor-pointer"
                >
                  Đặt thêm lịch khác
                </button>
              </div>
            </div>
          ) : (
            <>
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
                  Chọn loại dịch vụ bạn cần
                </h2>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {SERVICE_TYPES.map((type) => {
                    const meta = SERVICE_TYPE_META[type];
                    const active = serviceType === type;
                    return (
                      <button
                        key={type}
                        type="button"
                        onClick={() => setServiceType(type)}
                        aria-pressed={active}
                        className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                          active ? "border-[#0066CC] bg-blue-50/50 shadow-sm" : "border-slate-200 hover:border-slate-300"
                        }`}
                      >
                        <span className={`text-xs font-bold block ${active ? "text-slate-950" : "text-slate-900"}`}>
                          {meta.label}
                        </span>
                        <span className="text-[11px] text-slate-500 leading-snug block mt-1">{meta.description}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="bg-white p-6 rounded-3xl border border-slate-200 space-y-4 shadow-sm">
                <h2 className="text-xs font-bold text-slate-950 uppercase tracking-wider flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-slate-950 text-white text-[11px] flex items-center justify-center">
                    2
                  </span>
                  Thông tin xe của bạn
                </h2>

                {vehiclesError ? (
                  <div className="p-4 rounded-2xl border border-red-200 bg-red-50 text-xs text-red-700 space-y-2">
                    <p className="font-semibold">Không tải được danh sách xe, vui lòng thử lại.</p>
                    <button
                      type="button"
                      onClick={loadVehicles}
                      className="px-4 py-2 rounded-full bg-slate-950 hover:bg-[#0066CC] text-white text-xs font-semibold transition-colors cursor-pointer"
                    >
                      Thử lại
                    </button>
                  </div>
                ) : (
                  <div>
                    <label htmlFor="service-model" className="block text-[11px] text-slate-600 mb-1 font-semibold">
                      Mẫu xe:
                    </label>
                    <select
                      id="service-model"
                      value={modelSlug}
                      onChange={(e) => setModelSlug(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-2.5 text-xs text-slate-950 font-semibold focus:border-[#0066CC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1"
                    >
                      {vehicles.map((v) => (
                        <option key={v.id} value={v.slug}>
                          {getDisplayVehicleName(v.slug, v.name)}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label htmlFor="service-plate" className="block text-[11px] text-slate-600 mb-1 font-semibold">
                    Biển số xe:
                  </label>
                  <input
                    type="text"
                    id="service-plate"
                    value={vehiclePlate}
                    onChange={(e) => setVehiclePlate(e.target.value.toUpperCase())}
                    placeholder="Ví dụ: 30A-123.45"
                    maxLength={20}
                    autoComplete="off"
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-2.5 text-xs text-slate-950 font-semibold focus:border-[#0066CC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1 uppercase"
                  />
                </div>

                <div>
                  <label htmlFor="service-note" className="block text-[11px] text-slate-600 mb-1 font-semibold">
                    Ghi chú cho xưởng (không bắt buộc):
                  </label>
                  <textarea
                    id="service-note"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Ví dụ: xe có tiếng ồn lạ ở bánh trước khi phanh"
                    maxLength={500}
                    rows={3}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-2.5 text-xs text-slate-800 focus:border-[#0066CC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1 resize-none"
                  />
                </div>
              </div>

              <div className="bg-white p-6 rounded-3xl border border-slate-200 space-y-3 shadow-sm">
                <h2 className="text-xs font-bold text-slate-950 uppercase tracking-wider flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-slate-950 text-white text-[11px] flex items-center justify-center">
                    3
                  </span>
                  Chọn xưởng dịch vụ Lạc Việt EV tiếp nhận
                </h2>

                {dealersError ? (
                  <div className="p-4 rounded-2xl border border-red-200 bg-red-50 text-xs text-red-700 space-y-2">
                    <p className="font-semibold">Không tải được danh sách xưởng dịch vụ, vui lòng thử lại.</p>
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
                    aria-label="Xưởng dịch vụ Lạc Việt EV tiếp nhận"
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
                  Chọn ngày và khung giờ bảo dưỡng
                </h2>

                <div>
                  <label htmlFor="service-date" className="block text-[11px] text-slate-600 mb-1 font-semibold">
                    Ngày hẹn:
                  </label>
                  <input
                    type="date"
                    id="service-date"
                    value={date}
                    min={dateInputValue(new Date())}
                    max={dateInputValue(new Date(Date.now() + SERVICE_BOOKING_WINDOW_DAYS * 24 * 60 * 60 * 1000))}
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
                        const past = isServiceSlotPast(s.date, s.startTime);
                        const unavailable = full || past;
                        return (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => !unavailable && setSlotId(s.id)}
                            disabled={unavailable}
                            aria-pressed={slotId === s.id}
                            className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                              slotId === s.id
                                ? "border-[#0066CC] bg-blue-50/50 shadow-sm"
                                : "border-slate-200 hover:bg-slate-50"
                            } ${unavailable ? "opacity-40 cursor-not-allowed" : ""}`}
                          >
                            <div className="flex justify-between items-center">
                              <strong className="text-xs text-slate-900">{s.startTime}</strong>
                              <span className="text-[10px] text-slate-500">
                                {past ? "Đã qua giờ" : full ? "Hết chỗ" : `Còn ${s.capacity - s.booked} chỗ`}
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
                  Xác nhận đặt lịch
                </h2>
                <button
                  type="button"
                  onClick={submit}
                  disabled={loading || !slotId}
                  className="w-full bg-slate-950 hover:bg-[#0066CC] text-white text-xs font-semibold py-3.5 rounded-full shadow transition-all disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Đang đặt lịch bảo dưỡng...</span>
                    </>
                  ) : (
                    <>
                      <Wrench className="w-4 h-4" />
                      <span>Xác nhận đặt lịch bảo dưỡng</span>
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
              TÓM TẮT LỊCH HẸN
            </span>

            <div className="space-y-3 text-xs text-slate-700">
              <div className="flex justify-between gap-3">
                <span className="text-slate-500">Dịch vụ:</span>
                <strong className="text-right">{selectedTypeMeta.label}</strong>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-500">Mẫu xe:</span>
                <strong className="text-right">{modelSlug ? selectedName : "—"}</strong>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-500">Biển số:</span>
                <strong className="text-right font-mono">{vehiclePlate.trim() || "—"}</strong>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-500">Xưởng dịch vụ:</span>
                <strong className="text-right">{selectedDealer?.name ?? "—"}</strong>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-500">Ngày hẹn:</span>
                <strong className="text-right">{date ? formatServiceDayVi(date) : "—"}</strong>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-500">Khung giờ:</span>
                <strong className="text-right">{selectedSlot?.startTime ?? "—"}</strong>
              </div>
            </div>

            <div className="space-y-3 text-xs text-slate-600 border-t border-slate-100 pt-4">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>Đặt lịch trực tuyến mọi lúc, không cần gọi điện hay đến trực tiếp</span>
              </div>
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>Theo dõi trạng thái xác nhận của xưởng trong mục Tài khoản</span>
              </div>
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>Hủy lịch dễ dàng trước giờ hẹn khi bạn bận đột xuất</span>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-blue-50/60 border border-blue-200 text-xs text-slate-700">
              <strong className="text-[#0066CC] block mb-1">Lưu ý khi đến xưởng:</strong>
              Quý khách vui lòng đến đúng giờ hẹn và mang theo giấy đăng ký xe để xưởng xác nhận thông tin bảo hành.
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
