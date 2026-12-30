"use client";

import { useRef, useState, type FormEvent } from "react";
import {GuidedFinder,type Answers} from "@/components/vehicles/GuidedFinder";
import {SaveVehicleButton} from "@/components/vehicles/SaveVehicleButton";
import {useFeatureFlag} from "@/lib/feature-flags";
import {track} from "@/lib/growth-events";
import Link from "next/link";
import { Mic, MicOff } from "lucide-react";
import { apiFetch, type RecommendationReasonCode, type VehicleRecommendationResponse } from "@/lib/api";
import { getCarImage } from "@/lib/car-assets";
import { formatVND } from "@/lib/formatters";
import { useVoiceInput } from "@/lib/speech";
import { powertrainLabelVi } from "@/lib/storefront-ui";

const REASON_LABELS: Record<RecommendationReasonCode, string> = {
  WITHIN_BASE_PRICE_BUDGET: "Phù hợp ngân sách dự kiến",
  MEETS_MINIMUM_RANGE: "Đạt tầm hoạt động mong muốn",
  MEETS_MINIMUM_SEATS: "Đủ số chỗ ngồi cho gia đình",
  MATCHES_VEHICLE_TYPE: "Đúng phân khúc xe bạn chọn",
  MATCHES_POWERTRAIN: "Thuần điện thông minh",
};

export default function RecommendPage() {
  const [need, setNeed] = useState("");
  const [result, setResult] = useState<VehicleRecommendationResponse | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  // Monotonic sequence so a slow stale response can never overwrite a newer one.
  const requestSeq = useRef(0);

  const guided = useFeatureFlag("guidedFinder");
  const costPreview = useFeatureFlag("costPreview");
  async function runSearch(requestNeed: string,filters?:Answers,start=Date.now()) {
    if(!filters)track("finder_start",{result:"text"});
    const seq = ++requestSeq.current;
    setLoading(true);
    setError("");
    // Keep the previous result visible while loading / on error (e.g. 429) —
    // only a successful response replaces it.
    try {
      const response = await apiFetch<VehicleRecommendationResponse>("/recommendations", {
        method: "POST",
        ...(filters?{body:JSON.stringify({filters})}:{body: JSON.stringify({ need: requestNeed })}),
      });
      if (seq !== requestSeq.current) return; // a newer search already started
      setResult(response);
      track("finder_complete",{duration:Date.now()-start,count:response.recommendations.length,result:filters?"guided":"text"});
      requestAnimationFrame(()=>document.getElementById("recommendation-results")?.scrollIntoView({block:"center"}));
    } catch (cause) {
      if (seq !== requestSeq.current) return;
      setError(messageFor(cause));
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const requestNeed = need.trim();
    if (!requestNeed) {
      setError("Hãy nhập ngân sách hoặc nhu cầu cụ thể về xe.");
      setResult(null);
      return;
    }
    await runSearch(requestNeed);
  }

  // Voice input: nói nhu cầu, AI tự điền và tìm xe ngay khi hết câu.
  const [voiceInterim, setVoiceInterim] = useState("");
  const [voiceTruncated, setVoiceTruncated] = useState(false);
  const voice = useVoiceInput({
    onInterim: (text) => setVoiceInterim(text),
    onFinal: (transcript) => {
      setVoiceInterim("");
      // Merge with anything the user already typed instead of clobbering it.
      const base = need.trim();
      const full = base ? `${base} ${transcript}` : transcript;
      const merged = full.slice(0, 600);
      setVoiceTruncated(full.length > 600);
      setNeed(merged);
      void runSearch(merged);
    },
  });

  function setExample(text: string) {
    setNeed(text);
  }

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-16">
      <section className="mx-auto max-w-3xl text-center">
        <span className="text-[11px] font-semibold text-[#0066CC] uppercase tracking-[0.2em] block mb-1">
          TRÍ TUỆ NHÂN TẠO LẠC VIỆT EV
        </span>
        <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-[#0B0B0C]">
          AI Tư Vấn Chọn Xe Phù Hợp Nhu Cầu
        </h1>
        <p className="mt-3 text-sm text-slate-600 max-w-xl mx-auto leading-relaxed">
          Mô tả phong cách sống, mục đích sử dụng và ngân sách dự tính. Hệ thống AI sẽ phân tích và đề xuất chiếc xe điện Lạc Việt EV tối ưu nhất cho bạn.
        </p>

        {/* Quick Example Prompts */}
        <div className="mt-6 flex flex-wrap justify-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setExample("Tôi muốn mua xe đô thị nhỏ gọn, giá dưới 300 triệu để đi làm hàng ngày trong phố.")}
            className="px-3 py-1.5 rounded-full bg-white border border-slate-200 text-slate-700 hover:border-[#003F87] transition-colors"
          >
            Xe đô thị dưới 300 triệu
          </button>
          <button
            type="button"
            onClick={() => setExample("Cần tìm SUV điện gia đình 5 chỗ, tầm di chuyển trên 400 km, thiết kế thể thao mạnh mẽ dưới 1 tỷ.")}
            className="px-3 py-1.5 rounded-full bg-white border border-slate-200 text-slate-700 hover:border-[#003F87] transition-colors"
          >
            SUV thể thao dưới 1 tỷ
          </button>
          <button
            type="button"
            onClick={() => setExample("Tìm xe 7 chỗ rộng rãi sang trọng cho doanh nghiệp tiếp đón đối tác và gia đình đi du lịch xa.")}
            className="px-3 py-1.5 rounded-full bg-white border border-slate-200 text-slate-700 hover:border-[#003F87] transition-colors"
          >
            SUV 7 chỗ hạng sang
          </button>
        </div>

        {/* Form Container */}
        {guided&&<GuidedFinder busy={loading} submit={(filters,start)=>void runSearch("",filters,start)}/>}
        <form onSubmit={submit} noValidate className="mt-8 rounded-3xl border border-slate-200 bg-white p-6 sm:p-8 shadow-lg text-left">
          <label htmlFor="vehicle-need" className="block text-xs font-bold uppercase tracking-wider text-[#003F87] mb-2">
            Mô tả chiếc xe bạn mong muốn:
          </label>
          <textarea
            id="vehicle-need"
            name="need"
            value={need}
            onChange={(event) => setNeed(event.target.value)}
            maxLength={600}
            rows={4}
            required
            placeholder="Ví dụ: Tôi cần một chiếc xe SUV điện 5 chỗ cho gia đình, thường xuyên đi lại giữa Hà Nội và Hải Phòng, ngân sách khoảng 800 - 900 triệu..."
            className="w-full resize-y rounded-xl border border-slate-300 bg-slate-50 px-4 py-3 text-xs sm:text-sm leading-6 text-slate-800 transition focus:border-[#003F87] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC]"
          />
          <div className="mt-2 flex flex-wrap justify-between gap-2 text-[11px] text-slate-500">
            <span>
              {voice.listening
                ? voiceInterim
                  ? `Đang nghe: “${voiceInterim}”…`
                  : "Đang nghe… bạn cứ nói tự nhiên, hết câu là AI tìm xe ngay."
                : "Yêu cầu được phân tích bằng mô hình ngôn ngữ lớn bảo mật."}
            </span>
            <span>{need.length}/600 ký tự</span>
          </div>
          {voice.error ? <p role="alert" className="mt-1 text-[11px] font-medium text-red-700">{voice.error}</p> : null}
          {voiceTruncated ? (
            <p className="mt-1 text-[11px] font-medium text-amber-800">Giọng nói bị cắt ở 600 ký tự — phần thừa không được gửi đi.</p>
          ) : null}

          <div className="mt-5 flex items-center justify-end gap-2">
            {voice.supported && (
              <button
                type="button"
                onClick={() => (voice.listening ? voice.stop() : voice.start())}
                disabled={loading && !voice.listening}
                aria-pressed={voice.listening}
                aria-label={voice.listening ? "Dừng ghi âm giọng nói" : "Tìm xe bằng giọng nói"}
                title={voice.listening ? "Dừng ghi âm" : "Nhấn rồi nói nhu cầu xe — AI sẽ tự tìm"}
                className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-5 py-3 text-xs font-semibold transition-all disabled:opacity-60 cursor-pointer ${
                  voice.listening
                    ? "border-red-300 bg-red-50 text-red-700 animate-pulse"
                    : "border-slate-300 bg-white text-slate-700 hover:border-[#003F87] hover:text-[#003F87]"
                }`}
              >
                {voice.listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                <span>{voice.listening ? "Dừng" : "Nói để tìm xe"}</span>
              </button>
            )}
            <button
              type="submit"
              disabled={loading}
              className="inline-flex min-h-11 items-center justify-center rounded-full bg-slate-950 hover:bg-[#0066CC] px-7 py-3 text-xs font-semibold text-white shadow transition-all disabled:opacity-60 gap-2 cursor-pointer"
            >
              {loading ? (
                <span>Đang phân tích tiêu chí…</span>
              ) : (
                <span>Nhận tư vấn ngay</span>
              )}
            </button>
          </div>
        </form>
      </section>

      {error && (
        <div role="alert" className="mx-auto mt-8 max-w-3xl rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs font-semibold text-amber-900">
          <span>{error}</span>
        </div>
      )}

      {result && result.recommendations.length === 0 && (
        <div className="mx-auto mt-8 max-w-3xl rounded-3xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-600 shadow-sm">
          <p className="font-semibold text-slate-800">Chưa tìm thấy mẫu xe phù hợp với toàn bộ các tiêu chí này.</p>
          <p className="mt-1">Bạn có thể sửa lại một điều kiện ở trên để xem thêm phương án.</p>
          <a
            href={guided ? "#guided-finder" : "#vehicle-need"}
            className="mt-3 inline-flex min-h-11 items-center rounded-full bg-slate-950 px-5 font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
          >
            Sửa một điều kiện
          </a>
        </div>
      )}

      {result && result.recommendations.length > 0 && (
        <section className="mt-14" aria-labelledby="recommendation-results">
          <div className="text-center max-w-xl mx-auto mb-8">
            <span className="text-xs font-semibold text-[#0066CC] uppercase tracking-[0.2em] block mb-1">
              KẾT QUẢ ĐỀ XUẤT TỐI ƯU
            </span>
            <h2 id="recommendation-results" className="font-display text-3xl sm:text-4xl font-medium text-slate-950">
              Các Mẫu Xe Lạc Việt EV Phù Hợp Với Bạn
            </h2>
          </div>

          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {result.recommendations.map((vehicle, position) => {
              const trimId = vehicle.trimId ?? vehicle.trim.id;
              return (
              <div
                key={vehicle.vehicleId}
                className="flex flex-col rounded-3xl border border-slate-200 bg-white overflow-hidden shadow-sm hover:shadow-lg transition-all"
              >
                <div className="bg-white p-5 h-48 flex items-center justify-center relative border-b border-slate-100">
                  <span className="absolute top-3 left-3 bg-slate-950 text-white text-[10px] font-semibold px-2.5 py-0.5 rounded-full">
                    {vehicle.category} • {vehicle.seats} chỗ
                  </span>
                  <img
                    src={getCarImage(vehicle.slug)}
                    alt={vehicle.name}
                    className="max-h-36 object-contain"
                  />
                </div>

                <div className="p-6 flex-1 flex flex-col justify-between">
                  <div>
                    <h3 className="font-display text-2xl font-medium text-slate-950">{vehicle.name}</h3>
                    <p className="text-xs text-slate-500 mt-0.5">Phiên bản {vehicle.trim.name}</p>

                    <div className="my-4 p-3 bg-blue-50/60 rounded-2xl border border-blue-100">
                      <span className="text-[10px] text-slate-500 block uppercase font-bold">Giá niêm yết:</span>
                      <span className="text-xl font-bold text-[#0066CC]">
                        {formatVnd(vehicle.trim.basePriceVnd)}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs text-slate-700 mb-4">
                      <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                        <span className="text-slate-500 block text-[10px]">Tầm hoạt động:</span>
                        <strong className="text-slate-800">{vehicle.trim.rangeKm} km</strong>
                      </div>
                      <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                        <span className="text-slate-500 block text-[10px]">Hệ truyền động:</span>
                        <strong className="text-slate-800">{powertrainLabelVi(vehicle.powertrain)}</strong>
                      </div>
                    </div>

                    <div className="space-y-1 mb-6">
                      <span className="text-[10px] text-slate-500 block uppercase font-bold">Điểm tương thích:</span>
                      <div className="flex flex-wrap gap-1.5">
                        {vehicle.reasonCodes.map((reason) => (
                          <span
                            key={reason}
                            className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-[11px] font-semibold text-emerald-800"
                          >
                            {REASON_LABELS[reason]}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div
                    onClickCapture={() => track("finder_result_click", { position: position + 1, model: vehicle.slug, trimId })}
                    className="grid grid-cols-2 gap-2 text-xs pt-4 border-t border-slate-100"
                  >
                    {guided && (
                      <>
                        {costPreview === true && (
                          <Link
                            className="inline-flex min-h-11 items-center justify-center p-3 text-center font-semibold text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
                            href={`/finance?model=${vehicle.slug}&trimId=${trimId}#cost`}
                          >
                            So chi phí
                          </Link>
                        )}
                        <Link
                          className="inline-flex min-h-11 items-center justify-center p-3 text-center font-semibold text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
                          href={`/test-drive?model=${vehicle.slug}`}
                        >
                          Lái thử
                        </Link>
                        <div className="col-span-2">
                          <SaveVehicleButton slug={vehicle.slug} />
                        </div>
                      </>
                    )}
                    <Link
                      href={`/vehicles/${vehicle.slug}`}
                      className="border border-slate-300 hover:bg-slate-50 text-slate-700 font-semibold py-2.5 rounded-full text-center transition-colors"
                    >
                      Chi tiết xe
                    </Link>
                    <Link
                      href={`/configurator?model=${vehicle.slug}&trimId=${trimId}`}
                      className="bg-slate-950 hover:bg-[#0066CC] text-white font-semibold py-2.5 rounded-full text-center transition-colors shadow-sm"
                    >
                      Đặt cọc ngay
                    </Link>
                  </div>
                </div>
              </div>
              );
            })}
          </div>
        </section>
      )}
    </main>
  );
}

function formatVnd(value: string): string {
  return formatVND(value);
}

function messageFor(cause: unknown): string {
  const message = cause instanceof Error ? cause.message : "";
  if (message.startsWith("API 429:")) return "Bạn vừa gửi nhiều yêu cầu. Vui lòng đợi một phút rồi thử lại.";
  if (message.startsWith("API 400:")) return "Chưa nhận ra tiêu chí xe. Hãy nêu ngân sách, tầm hoạt động, số chỗ hoặc kiểu xe cụ thể hơn.";
  if (message.startsWith("API 503:")) return "Dịch vụ gợi ý đang tạm thời chưa sẵn sàng. Vui lòng thử lại sau.";
  return "Không kết nối được với dịch vụ gợi ý. Hãy kiểm tra kết nối rồi thử lại.";
}
