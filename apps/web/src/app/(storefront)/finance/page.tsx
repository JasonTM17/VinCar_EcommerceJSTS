"use client";

import { useMemo, useRef, useState, useEffect, use } from "react";
import Link from "next/link";
import { Loader2, ChevronDown, ChevronUp } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { loanPrincipalVnd } from "@/lib/commerce";
import { formatVND, toBigIntOrZero } from "@/lib/formatters";
import { amortizationScheduleCsv } from "@/lib/financing";
import {useFeatureFlagState} from "@/lib/feature-flags";
import {DEFAULT_FINANCE_PRICE, parseFinancePriceParam} from "@/lib/finance-price";
import {useStorefront} from "@/components/storefront/storefront-context";
import {track} from "@/lib/growth-events";
import { TcoComparison } from "@/components/finance/TcoComparison";
import { BatteryBreakEven } from "@/components/finance/BatteryBreakEven";
import { AffordabilityCheck } from "@/components/finance/AffordabilityCheck";

type FinanceSummary = {
  monthlyPaymentVnd: string;
  finalPaymentVnd: string;
  totalInterestVnd: string;
  totalPaymentVnd: string;
};

type FinancePrepayment = {
  scheduledMonths: number;
  actualMonths: number;
  monthsSaved: number;
  scheduledFirstPaymentVnd: string;
  extraMonthlyVnd: string;
  lumpSumVnd: string;
  lumpSumMonth: number | null;
  earlyRepaymentFeeBps: number;
  earlyRepaymentFeeVnd: string;
  interestSavedVnd: string;
  totalPaymentSavedVnd: string;
};

type FinanceResult = {
  monthlyPaymentVnd: string;
  scheduledMonthlyPaymentVnd?: string;
  totalInterestVnd: string;
  totalPaymentVnd: string;
  principalVnd: string;
  schedule: { month: number; paymentVnd: string; interestVnd: string; principalVnd: string; feeVnd?: string; balanceAfterVnd: string }[];
  prepayment?: FinancePrepayment;
  comparison?: { EQUAL_PAYMENT: FinanceSummary; EQUAL_PRINCIPAL: FinanceSummary };
  disclaimer?: string;
};

// Mirrors the API disclaimer (ESTIMATION_DISCLAIMER_VI in pricing.service.ts); rendered only
// when the simulator response omits the field — the API stays the single source for the sentence.
const DISCLAIMER_FALLBACK_VI = "Kết quả ước tính chỉ mang tính tham khảo, không cấu thành cam kết tín dụng.";

export default function Finance({
  searchParams,
}: {
  searchParams?: Promise<{ price?: string;model?:string;trimId?:string; battery?:string } & Record<string,string|undefined>>;
}) {
  const sp = searchParams ? use(searchParams) : {};

  const previewState = useFeatureFlagState("costPreview");
  const preview = previewState.value;
  const { vehicles, vehiclesStatus } = useStorefront();
  const selected = vehicles.find((v) => v.slug === sp.model);
  const trim = selected?.trims.find((t) => t.id === sp.trimId);
  const hasBindingParams = Boolean(sp.model || sp.trimId);
  const bound = preview === true && hasBindingParams;
  const query = new URLSearchParams(
    Object.entries(sp).filter((pair): pair is [string, string] => typeof pair[1] === "string"),
  ).toString();
  const [priceInput, setPrice] = useState(() => {
    const initial = parseFinancePriceParam(sp.price);
    return initial === undefined || Number.isNaN(initial) ? (initial === undefined ? DEFAULT_FINANCE_PRICE : Number.NaN) : initial;
  });
  const [downPercent, setDownPercent] = useState(20); // 20% down payment
  const [rate, setRate] = useState(5.0); // Lạc Việt EV promotional 5.0% interest rate
  const [months, setMonths] = useState(96); // 8 years (96 months)
  const [method, setMethod] = useState<"EQUAL_PAYMENT" | "EQUAL_PRINCIPAL">("EQUAL_PAYMENT");
  const [extraMonthly, setExtraMonthly] = useState("");
  const [lumpSum, setLumpSum] = useState("");
  const [lumpSumMonth, setLumpSumMonth] = useState("12");
  const [earlyFeePercent, setEarlyFeePercent] = useState("0");
  const [result, setResult] = useState<FinanceResult | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [showFullSchedule, setShowFullSchedule] = useState(false);
  const simAbortRef = useRef<AbortController | null>(null);
  const simSeqRef = useRef(0);

  useEffect(() => {
    if (bound) return;
    const parsed = parseFinancePriceParam(sp?.price);
    if (parsed !== undefined) setPrice(parsed);
  }, [sp?.price, bound]);

  // Bound links use the live public trim price synchronously on first paint;
  // never show the generic 850M sample while an effect catches up.
  const boundPrice = bound && trim ? Number(trim.basePriceVnd) : NaN;
  const price = bound ? (Number.isSafeInteger(boundPrice) && boundPrice > 0 ? boundPrice : NaN) : priceInput;
  const priceText = Number.isSafeInteger(price) && price > 0 ? String(price) : "";
  const principalText = loanPrincipalVnd(priceText, downPercent);
  const principal = toBigIntOrZero(principalText);
  const downAmount = priceText && principalText ? (toBigIntOrZero(priceText) - principal).toString() : "0";
  const canSubmit = principal > 0n && months > 0 && rate >= 0;

  async function simulate() {
    simAbortRef.current?.abort();
    const controller = new AbortController();
    simAbortRef.current = controller;
    const seq = ++simSeqRef.current;
    setLoading(true);
    setError("");
    const extraValue = Number(extraMonthly.trim() || "0");
    const lumpValue = Number(lumpSum.trim() || "0");
    const feeValue = Number(earlyFeePercent.trim().replace(",", ".") || "0");
    const lumpMonthValue = Number(lumpSumMonth.trim());
    if (!Number.isFinite(extraValue) || extraValue < 0 || !Number.isFinite(lumpValue) || lumpValue < 0) {
      setError("Khoản trả thêm phải là số tiền không âm.");
      setResult(null);
      setLoading(false);
      return;
    }
    if (!Number.isFinite(feeValue) || feeValue < 0 || feeValue > 100) {
      setError("Phí trả nợ trước hạn phải từ 0 đến 100%.");
      setResult(null);
      setLoading(false);
      return;
    }
    if (lumpValue > 0 && (!Number.isInteger(lumpMonthValue) || lumpMonthValue < 1 || lumpMonthValue > months)) {
      setError(`Tháng trả trước hạn phải nằm trong kỳ hạn vay (1-${months}).`);
      setResult(null);
      setLoading(false);
      return;
    }
    try {
      const data = await apiFetch<FinanceResult>("/finance/simulate", {
        method: "POST",
        signal: controller.signal,
        body: JSON.stringify({
          principalVnd: principal.toString(),
          annualRateBps: Math.round(rate * 100),
          termMonths: months,
          method,
          extraMonthlyVnd: String(Math.round(extraValue)),
          lumpSumVnd: String(Math.round(lumpValue)),
          ...(lumpValue > 0 ? { lumpSumMonth: lumpMonthValue } : {}),
          earlyRepaymentFeeBps: Math.round(feeValue * 100),
        }),
      });
      if (controller.signal.aborted || seq !== simSeqRef.current) return;
      setResult(data);
      track("finance_calculated", { model: sp.model, trimId: sp.trimId });
    } catch (e) {
      if (controller.signal.aborted || seq !== simSeqRef.current) return;
      setError(apiErrorMessageVi(e));
      setResult(null);
    } finally {
      if (!controller.signal.aborted && seq === simSeqRef.current) setLoading(false);
    }
  }

  // Auto calculate on mount or param changes (debounced, and skip invalid/empty inputs)
  useEffect(() => {
    if (!canSubmit) {
      simAbortRef.current?.abort();
      simSeqRef.current += 1;
      setResult(null);
      setLoading(false);
      setError("Vui lòng nhập giá xe hợp lệ (lớn hơn 0 ₫) để tính lịch trả nợ.");
      return;
    }
    const timer = setTimeout(() => {
      void simulate();
    }, 200);
    return () => {
      clearTimeout(timer);
      simAbortRef.current?.abort();
    };
  }, [price, downPercent, rate, months, method, extraMonthly, lumpSum, lumpSumMonth, earlyFeePercent]);

  const schedulePreview = useMemo(() => {
    if (!result) return null;
    return showFullSchedule ? result.schedule : result.schedule.slice(0, 12);
  }, [result, showFullSchedule]);

  const prepaymentActive = Boolean(
    result?.prepayment && (result.prepayment.extraMonthlyVnd !== "0" || result.prepayment.lumpSumVnd !== "0"),
  );
  const hasFeeColumn = Boolean(result?.schedule.some((row) => (row.feeVnd ?? "0") !== "0"));
  const contractMonthlyPayment = result?.scheduledMonthlyPaymentVnd ?? result?.monthlyPaymentVnd ?? "0";

  function downloadScheduleCsv() {
    if (!result) return;
    const csv = amortizationScheduleCsv(
      result.schedule.map((row) => ({
        month: row.month,
        paymentVnd: toBigIntOrZero(row.paymentVnd),
        principalVnd: toBigIntOrZero(row.principalVnd),
        interestVnd: toBigIntOrZero(row.interestVnd),
        balanceAfterVnd: toBigIntOrZero(row.balanceAfterVnd),
        feeVnd: toBigIntOrZero(row.feeVnd ?? "0"),
      })),
    );
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `lich-tra-no-${months}-thang.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  if (hasBindingParams && !previewState.settled) {
    return (
      <main className="p-12 text-center" role="status">
        Đang tải công cụ so chi phí…
      </main>
    );
  }
  if (bound && !trim) {
    const loading = vehiclesStatus === "loading";
    const catalogFailed = vehiclesStatus === "error";
    return (
      <main className="p-12 text-center text-sm text-slate-700">
        <p role={catalogFailed ? "alert" : "status"}>
          {loading
            ? "Đang tải giá xe…"
            : catalogFailed
              ? "Không tải được danh mục xe để xác định giá phiên bản."
              : "Phiên bản xe không còn phù hợp hoặc đã ngừng bán."}
        </p>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-4">
          {catalogFailed && (
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex min-h-11 items-center rounded-full bg-slate-950 px-5 font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
            >
              Thử lại
            </button>
          )}
          <Link className="font-semibold underline" href="/vehicles">
            Chọn lại xe
          </Link>
        </div>
      </main>
    );
  }
  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      {/* Title */}
      <div className="border-b border-slate-200 pb-6 mb-8">
        <span className="text-[11px] font-semibold text-[#0066CC] uppercase tracking-[0.2em] block mb-1">
          CHÍNH SÁCH TÀI CHÍNH ƯU ĐÃI
        </span>
        <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#0B0B0C] tracking-tight">
          Ước Tính Vay Mua Xe Trả Góp Lạc Việt EV
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Chương trình tài chính Lạc Việt EV: Hỗ trợ vay tới 80% giá trị xe lên tới 10 năm với lãi suất cố định ưu đãi.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
        {/* Controls Column (5 cols) */}
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white p-6 sm:p-8 rounded-2xl border border-slate-200 shadow-sm space-y-5">
            {/* Price */}
            <div>
              <label htmlFor="finance-price" className="block text-xs font-bold text-[#003F87] uppercase tracking-wider mb-2">
                1. Giá trị xe dự kiến (VNĐ)
              </label>
              <input
                type="number"
                id="finance-price"
                step="10000000"
                value={price}
                readOnly={!!bound}
                onChange={(e) => setPrice(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 bg-slate-50 px-4 py-2.5 text-sm text-[#003F87] font-extrabold focus:border-[#003F87] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1"
              />
              <span className="text-xs text-slate-500 mt-1 block">Hiện tại: {formatVND(priceText || 0)}</span>
            </div>

            {/* Down Payment Percent Slider */}
            <div>
              <div className="flex justify-between items-center mb-2">
                <label htmlFor="finance-down-percent" className="text-xs font-bold text-[#003F87] uppercase tracking-wider">
                  2. Tỷ lệ trả trước: {downPercent}%
                </label>
                <strong className="text-xs text-[#003F87]">{formatVND(downAmount)}</strong>
              </div>
              <input
                type="range"
                id="finance-down-percent"
                min="20"
                max="80"
                step="5"
                value={downPercent}
                onChange={(e) => setDownPercent(Number(e.target.value))}
                className="w-full h-2 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-[#003F87]"
              />
              <div className="flex justify-between text-[10px] text-slate-500 mt-1">
                <span>20% (Tối thiểu)</span>
                <span>50%</span>
                <span>80%</span>
              </div>
            </div>

            {/* Loan Term */}
            <div>
              <label className="block text-xs font-bold text-[#003F87] uppercase tracking-wider mb-2">
                3. Kỳ hạn vay: {months} tháng ({Math.round(months / 12)} năm)
              </label>
              <div className="grid grid-cols-5 gap-2">
                {[36, 60, 84, 96, 120].map((m) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={months === m}
                    onClick={() => setMonths(m)}
                    className={`py-2 rounded-lg text-xs font-bold border transition-all ${
                      months === m
                        ? "bg-[#003F87] text-white border-[#003F87] shadow-sm"
                        : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    {m / 12} năm
                  </button>
                ))}
              </div>
            </div>

            {/* Interest Rate */}
            <div>
              <label className="block text-xs font-bold text-[#003F87] uppercase tracking-wider mb-2">
                4. Gói lãi suất (%/năm)
              </label>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { r: 5.0, label: "5.0% (Lạc Việt)" },
                  { r: 7.0, label: "7.0% (Cố định)" },
                  { r: 8.5, label: "8.5% (Tiêu chuẩn)" },
                ].map((item) => (
                  <button
                    key={item.r}
                    type="button"
                    aria-pressed={rate === item.r}
                    onClick={() => setRate(item.r)}
                    className={`py-2 rounded-lg text-xs font-bold border transition-all ${
                      rate === item.r
                        ? "bg-[#003F87] text-white border-[#003F87] shadow-sm"
                        : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Repayment Method */}
            <div>
              <label htmlFor="finance-method" className="block text-xs font-bold text-[#003F87] uppercase tracking-wider mb-2">
                5. Phương thức trả nợ
              </label>
              <select
                id="finance-method"
                value={method}
                onChange={(e) => setMethod(e.target.value as "EQUAL_PAYMENT" | "EQUAL_PRINCIPAL")}
                className="w-full rounded-lg border border-slate-300 bg-slate-50 px-4 py-2 text-xs text-slate-800 font-medium focus:border-[#003F87] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1"
              >
                <option value="EQUAL_PAYMENT">Trả đều hàng tháng (Gốc + Lãi cố định)</option>
                <option value="EQUAL_PRINCIPAL">Gốc đều hàng tháng (Lãi giảm dần theo dư nợ)</option>
              </select>
            </div>

            {/* Prepayment / early payoff options */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#003F87] uppercase tracking-wider">
                  6. Trả nợ trước hạn (tùy chọn)
                </span>
                {(extraMonthly || lumpSum) && (
                  <button
                    type="button"
                    onClick={() => {
                      setExtraMonthly("");
                      setLumpSum("");
                      setLumpSumMonth("12");
                      setEarlyFeePercent("0");
                    }}
                    className="inline-flex min-h-9 items-center text-[11px] font-semibold text-[#003F87] hover:underline"
                  >
                    Đặt lại
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="finance-extra-monthly" className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Trả thêm gốc mỗi tháng (₫)
                  </label>
                  <input
                    id="finance-extra-monthly"
                    type="number"
                    min={0}
                    step={500000}
                    value={extraMonthly}
                    onChange={(e) => setExtraMonthly(e.target.value)}
                    placeholder="0"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:outline-none focus:border-[#003F87] focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1"
                  />
                </div>
                <div>
                  <label htmlFor="finance-early-fee" className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Phí trả trước hạn (% khoản trả trước hạn)
                  </label>
                  <input
                    id="finance-early-fee"
                    type="number"
                    min={0}
                    max={100}
                    step={0.01}
                    value={earlyFeePercent}
                    onChange={(e) => setEarlyFeePercent(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:outline-none focus:border-[#003F87] focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1"
                  />
                </div>
                <div>
                  <label htmlFor="finance-lump-sum" className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Trả trước hạn một lần (₫)
                  </label>
                  <input
                    id="finance-lump-sum"
                    type="number"
                    min={0}
                    step={1000000}
                    value={lumpSum}
                    onChange={(e) => setLumpSum(e.target.value)}
                    placeholder="0"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:outline-none focus:border-[#003F87] focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1"
                  />
                </div>
                <div>
                  <label htmlFor="finance-lump-sum-month" className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Trả một lần vào tháng
                  </label>
                  <input
                    id="finance-lump-sum-month"
                    type="number"
                    min={1}
                    max={months}
                    step={1}
                    value={lumpSumMonth}
                    onChange={(e) => setLumpSumMonth(e.target.value)}
                    disabled={!lumpSum || Number(lumpSum) <= 0}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:outline-none focus:border-[#003F87] focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1 disabled:opacity-50"
                  />
                </div>
              </div>
              <p className="text-[11px] text-slate-500">
                Phí trả nợ trước hạn chỉ tính trên khoản trả một lần thực tế; trả thêm gốc hàng tháng giúp giảm lãi ngay.
              </p>
            </div>

            {/* Loan Principal Highlight */}
            <div className="p-3 bg-blue-50/70 rounded-xl border border-blue-200 text-xs flex justify-between items-center">
              <span className="text-slate-600">Số tiền cần vay ngân hàng:</span>
              <strong className="text-sm font-extrabold text-[#003F87]">{formatVND(principalText)}</strong>
            </div>

            {error && <p role="alert" className="text-xs text-red-700 bg-red-50 p-3 rounded-lg">{error}</p>}
          </div>
        </div>

        {/* Results Column (7 cols) */}
        <div className="lg:col-span-7 space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-sm space-y-6">
            <span className="text-xs font-bold text-[#0E7490] uppercase tracking-wider block">
              BẢNG TÍNH LỊCH TRẢ NỢ DỰ KIẾN
            </span>

            {result ? (
              <div className="space-y-6">
                {/* Highlight Monthly Payment */}
                <div className="p-6 rounded-2xl bg-gradient-to-tr from-[#003F87] to-[#002D62] text-white">
                  <span className="text-[10px] text-[#7DD3FC] font-bold uppercase tracking-wider block">
                    SỐ TIỀN THANH TOÁN HỢP ĐỒNG MỖI THÁNG (KỲ ĐẦU TIÊN):
                  </span>
                  <div className="text-3xl sm:text-4xl font-extrabold mt-1 text-white">
                    {formatVND(contractMonthlyPayment)}
                  </div>
                  <span className="text-xs text-slate-300 mt-1 block">
                    {method === "EQUAL_PAYMENT" ? "Trả đều gốc + lãi" : "Gốc đều, lãi giảm dần"} theo kỳ hạn {months} tháng
                    {(result.prepayment?.actualMonths ?? result.schedule.length) < months
                      ? ` · tất toán dự kiến tháng ${result.prepayment?.actualMonths ?? result.schedule.length}`
                      : ""}
                  </span>
                  {prepaymentActive && (
                    <span className="text-xs text-slate-300 mt-1 block">
                      Kỳ thanh toán đầu tiên gồm khoản trả thêm: {formatVND(result.monthlyPaymentVnd)}
                    </span>
                  )}
                </div>

                {/* Overall Summary Stats */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs">
                  <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
                    <span className="text-slate-500 block text-[11px]">Tiền trả trước ({downPercent}%):</span>
                    <strong className="text-slate-800 text-sm">{formatVND(downAmount)}</strong>
                  </div>

                  <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
                    <span className="text-slate-500 block text-[11px]">Tổng tiền lãi ước tính:</span>
                    <strong className="text-slate-800 text-sm">{formatVND(result.totalInterestVnd)}</strong>
                  </div>

                  <div className="p-3 bg-slate-50 rounded-xl border border-slate-100 col-span-2 sm:col-span-1">
                    <span className="text-slate-500 block text-[11px]">Tổng số tiền gốc + lãi + phí:</span>
                    <strong className="text-[#003F87] text-sm">{formatVND(result.totalPaymentVnd)}</strong>
                  </div>
                </div>

                {prepaymentActive && result.prepayment && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div className="p-3 bg-emerald-50/70 rounded-xl border border-emerald-200">
                      <span className="text-emerald-700 block text-[11px]">Thời gian trả hết:</span>
                      <strong className="text-emerald-800 text-sm">{result.prepayment.actualMonths} tháng</strong>
                      <span className="block text-[10px] text-emerald-700">Tiết kiệm {result.prepayment.monthsSaved} tháng</span>
                    </div>
                    <div className="p-3 bg-emerald-50/70 rounded-xl border border-emerald-200">
                      <span className="text-emerald-700 block text-[11px]">Lãi tiết kiệm:</span>
                      <strong className="text-emerald-800 text-sm">{formatVND(result.prepayment.interestSavedVnd)}</strong>
                    </div>
                    <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                      <span className="text-slate-500 block text-[11px]">Phí trả nợ trước hạn:</span>
                      <strong className="text-slate-800 text-sm">{formatVND(result.prepayment.earlyRepaymentFeeVnd)}</strong>
                    </div>
                    <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                      <span className="text-slate-500 block text-[11px]">Tổng tiết kiệm (gồm phí):</span>
                      <strong
                        className={`text-sm ${
                          result.prepayment.totalPaymentSavedVnd.startsWith("-") ? "text-red-600" : "text-[#003F87]"
                        }`}
                      >
                        {formatVND(result.prepayment.totalPaymentSavedVnd)}
                      </strong>
                    </div>
                  </div>
                )}

                {/* Schedule Table Preview */}
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <h2 className="text-xs font-bold text-[#003F87] uppercase tracking-wider">
                      {showFullSchedule
                        ? `Toàn bộ lịch trả góp ${result.schedule.length} tháng:`
                        : "Lịch trả góp 12 tháng đầu tiên:"}
                    </h2>
                    <div className="flex flex-wrap items-center gap-3">
                      {result.schedule.length > 12 && (
                        <button
                          type="button"
                          onClick={() => setShowFullSchedule((v) => !v)}
                          className="inline-flex min-h-9 items-center gap-1 text-[11px] font-semibold text-[#003F87] hover:underline"
                        >
                          {showFullSchedule ? (
                            <>Thu gọn <ChevronUp className="h-3 w-3" /></>
                          ) : (
                            <>Xem đủ {result.schedule.length} tháng <ChevronDown className="h-3 w-3" /></>
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={downloadScheduleCsv}
                        className="inline-flex min-h-9 items-center text-[11px] font-semibold text-[#003F87] hover:underline"
                      >
                        Tải CSV lịch trả nợ
                      </button>
                    </div>
                  </div>
                  <div className={`overflow-x-auto custom-scrollbar border border-slate-200 rounded-xl ${showFullSchedule ? "max-h-[480px] overflow-y-auto" : ""}`}>
                    <table className="w-full min-w-[620px] text-left text-xs">
                      <thead className="bg-slate-50 text-slate-500 border-b border-slate-200 sticky top-0">
                        <tr>
                          <th className="py-2.5 px-3">Kỳ</th>
                          <th className="py-2.5 px-3">Tiền trả hàng tháng</th>
                          <th className="py-2.5 px-3">Tiền gốc</th>
                          <th className="py-2.5 px-3">Tiền lãi</th>
                          {hasFeeColumn && <th className="py-2.5 px-3">Phí trả trước hạn</th>}
                          <th className="py-2.5 px-3">Dư nợ còn lại</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {schedulePreview?.map((row) => (
                          <tr key={row.month} className="hover:bg-slate-50">
                            <td className="py-2 px-3 font-semibold text-slate-700">Tháng {row.month}</td>
                            <td className="py-2 px-3 font-bold text-[#003F87]">{formatVND(row.paymentVnd)}</td>
                            <td className="py-2 px-3 text-slate-700">{formatVND(row.principalVnd)}</td>
                            <td className="py-2 px-3 text-slate-500">{formatVND(row.interestVnd)}</td>
                            {hasFeeColumn && (
                              <td className="py-2 px-3 text-slate-500">{formatVND(row.feeVnd ?? "0")}</td>
                            )}
                            <td className="py-2 px-3 font-medium text-slate-600">{formatVND(row.balanceAfterVnd)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <span className="text-[11px] text-slate-500 mt-2 block italic">
                    {result.disclaimer || DISCLAIMER_FALLBACK_VI}
                  </span>
                </div>

                {result.comparison && (
                  <div>
                    <h2 className="text-xs font-bold text-[#003F87] uppercase tracking-wider mb-3">
                      So sánh phương thức trả nợ (cùng số tiền vay, lãi suất, kỳ hạn; chưa gồm trả trước hạn)
                    </h2>
                    <div className="overflow-x-auto rounded-xl border border-slate-200">
                      <table className="w-full min-w-[520px] text-left text-xs">
                        <thead className="bg-slate-50 border-b border-slate-200">
                          <tr>
                            <th className="py-2.5 px-3 text-slate-500 font-semibold">Hạng mục</th>
                            <th className={`py-2.5 px-3 font-bold ${method === "EQUAL_PAYMENT" ? "text-[#003F87]" : "text-slate-700"}`}>
                              Trả đều hàng tháng
                            </th>
                            <th className={`py-2.5 px-3 font-bold ${method === "EQUAL_PRINCIPAL" ? "text-[#003F87]" : "text-slate-700"}`}>
                              Gốc đều hàng tháng
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          <tr>
                            <td className="py-2.5 px-3 text-slate-600">Kỳ thanh toán đầu tiên</td>
                            <td className="py-2.5 px-3 font-semibold tabular-nums text-slate-800">{formatVND(result.comparison.EQUAL_PAYMENT.monthlyPaymentVnd)}</td>
                            <td className="py-2.5 px-3 font-semibold tabular-nums text-slate-800">{formatVND(result.comparison.EQUAL_PRINCIPAL.monthlyPaymentVnd)}</td>
                          </tr>
                          <tr>
                            <td className="py-2.5 px-3 text-slate-600">Kỳ thanh toán cuối</td>
                            <td className="py-2.5 px-3 tabular-nums text-slate-700">{formatVND(result.comparison.EQUAL_PAYMENT.finalPaymentVnd)}</td>
                            <td className="py-2.5 px-3 tabular-nums text-slate-700">{formatVND(result.comparison.EQUAL_PRINCIPAL.finalPaymentVnd)}</td>
                          </tr>
                          <tr>
                            <td className="py-2.5 px-3 text-slate-600">Tổng tiền lãi</td>
                            <td className="py-2.5 px-3 font-semibold tabular-nums text-slate-800">{formatVND(result.comparison.EQUAL_PAYMENT.totalInterestVnd)}</td>
                            <td className="py-2.5 px-3 font-semibold tabular-nums text-slate-800">{formatVND(result.comparison.EQUAL_PRINCIPAL.totalInterestVnd)}</td>
                          </tr>
                          <tr>
                            <td className="py-2.5 px-3 text-slate-600">Tổng gốc + lãi</td>
                            <td className="py-2.5 px-3 font-bold tabular-nums text-slate-900">{formatVND(result.comparison.EQUAL_PAYMENT.totalPaymentVnd)}</td>
                            <td className="py-2.5 px-3 font-bold tabular-nums text-slate-900">{formatVND(result.comparison.EQUAL_PRINCIPAL.totalPaymentVnd)}</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Action button */}
                <div className="pt-2">
                  <div className="grid gap-2 sm:grid-cols-3">
                    <Link href={`/on-road?price=${priceText}`} className="rounded-xl border border-slate-200 py-3 text-center text-xs font-bold text-[#003F87]">
                      Lăn bánh
                    </Link>
                    <Link
                      href={bound && sp.model ? `/test-drive?model=${encodeURIComponent(sp.model)}` : "/test-drive"}
                      className="rounded-xl border border-slate-200 py-3 text-center text-xs font-bold text-[#003F87]"
                    >
                      Lái thử
                    </Link>
                    <Link
                      href={
                        bound && sp.model && sp.trimId
                          ? `/configurator?model=${encodeURIComponent(sp.model)}&trim=${encodeURIComponent(sp.trimId)}`
                          : "/configurator"
                      }
                      className="rounded-xl bg-[#003F87] py-3 text-center text-xs font-bold text-white hover:bg-[#002D62]"
                    >
                      Đặt cọc
                    </Link>
                  </div>
                </div>
              </div>
            ) : loading ? (
              <div className="py-20 text-center text-slate-500">
                <Loader2 className="w-9 h-9 animate-spin text-[#0066CC] mx-auto" />
                <p className="mt-2 text-xs">Đang tính toán bảng lịch trả nợ...</p>
              </div>
            ) : (
              <div className="py-16 text-center text-xs text-slate-500">
                Nhập giá xe và thông số vay hợp lệ để xem bảng lịch trả nợ chi tiết.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Affordability / DTI check */}
      <section className="mt-8">
        <AffordabilityCheck
          monthlyPaymentVnd={result ? toBigIntOrZero(contractMonthlyPayment) : null}
          annualRatePercent={rate}
          termMonths={months}
        />
      </section>

      {/* TCO Comparison — EV vs Gasoline */}
      <section id="cost" className="mt-12 scroll-mt-24">
        {bound&&<h2 className="mb-4 font-bold">{selected?.name} · {trim?.name} · {formatVND(trim?.basePriceVnd??0)}</h2>}
        {preview && sp.battery === "rent" ? (
          <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            So tổng chi phí chỉ hỗ trợ xe mua pin. Phí thuê pin chưa được tính.
          </p>
        ) : !priceText ? (
          <p className="text-sm text-slate-600">Nhập giá xe hợp lệ.</p>
        ) : (
          <TcoComparison key={String(preview) + query} query={query} enhanced={preview === true} model={bound ? sp.model ?? "" : ""} trimId={bound ? sp.trimId ?? "" : ""}
          evPriceVnd={toBigIntOrZero(priceText)}
          financingInterestVnd={result ? toBigIntOrZero(result.totalInterestVnd) : 0n}
          />
        )}
      </section>

      {/* Battery Rental vs Purchase Break-even */}
      <section className="mt-8">
        <BatteryBreakEven />
      </section>
    </main>
  );
}
