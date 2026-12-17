"use client";

import { useMemo, useState, useEffect, use } from "react";
import Link from "next/link";
import { Loader2, ChevronDown, ChevronUp } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { loanPrincipalVnd } from "@/lib/commerce";
import { formatVND } from "@/lib/formatters";
import { TcoComparison } from "@/components/finance/TcoComparison";
import { BatteryBreakEven } from "@/components/finance/BatteryBreakEven";

type FinanceResult = {
  monthlyPaymentVnd: string;
  totalInterestVnd: string;
  totalPaymentVnd: string;
  principalVnd: string;
  schedule: { month: number; paymentVnd: string; interestVnd: string; principalVnd: string; balanceAfterVnd: string }[];
  disclaimer?: string;
};

// Mirrors the API disclaimer (ESTIMATION_DISCLAIMER_VI in pricing.service.ts); rendered only
// when the simulator response omits the field — the API stays the single source for the sentence.
const DISCLAIMER_FALLBACK_VI = "Kết quả ước tính chỉ mang tính tham khảo, không cấu thành cam kết tín dụng.";

export default function Finance({
  searchParams,
}: {
  searchParams?: Promise<{ price?: string }>;
}) {
  const sp = searchParams ? use(searchParams) : {};

  const [price, setPrice] = useState(850_000_000);
  const [downPercent, setDownPercent] = useState(20); // 20% down payment
  const [rate, setRate] = useState(5.0); // Lạc Việt EV promotional 5.0% interest rate
  const [months, setMonths] = useState(96); // 8 years (96 months)
  const [method, setMethod] = useState<"EQUAL_PAYMENT" | "EQUAL_PRINCIPAL">("EQUAL_PAYMENT");
  const [result, setResult] = useState<FinanceResult | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [showFullSchedule, setShowFullSchedule] = useState(false);

  useEffect(() => {
    if (sp?.price) {
      const p = Number(sp.price);
      if (!isNaN(p) && p > 0) setPrice(p);
    }
  }, [sp?.price]);

  const priceText = Number.isSafeInteger(price) && price > 0 ? String(price) : "";
  const principalText = loanPrincipalVnd(priceText, downPercent);
  const principal = principalText ? BigInt(principalText) : 0n;
  const downAmount = priceText && principalText ? (BigInt(priceText) - principal).toString() : "0";
  const canSubmit = principal > 0n && months > 0 && rate >= 0;

  async function simulate() {
    setLoading(true);
    setError("");
    try {
      const data = await apiFetch<FinanceResult>("/finance/simulate", {
        method: "POST",
        body: JSON.stringify({
          principalVnd: principal.toString(),
          annualRateBps: Math.round(rate * 100),
          termMonths: months,
          method,
        }),
      });
      setResult(data);
    } catch (e) {
      setError(apiErrorMessageVi(e));
      setResult(null);
    } finally {
      setLoading(false);
    }
  }

  // Auto calculate on mount or param changes (debounced, and skip invalid/empty inputs)
  useEffect(() => {
    if (!canSubmit) {
      setResult(null);
      setError("");
      return;
    }
    const timer = setTimeout(() => {
      simulate();
    }, 200);
    return () => clearTimeout(timer);
  }, [price, downPercent, rate, months, method]);

  const preview = useMemo(() => {
    if (!result) return null;
    return showFullSchedule ? result.schedule : result.schedule.slice(0, 12);
  }, [result, showFullSchedule]);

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
          Chương trình tài chính Lạc Việt EV: Hỗ trợ vay tới 80% giá trị xe trong 8 năm với lãi suất cố định ưu đãi.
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
                onChange={(e) => setPrice(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 bg-slate-50 px-4 py-2.5 text-sm text-[#003F87] font-extrabold focus:border-[#003F87] outline-none"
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
              <div className="flex justify-between text-[10px] text-slate-400 mt-1">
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
              <div className="grid grid-cols-4 gap-2">
                {[36, 60, 84, 96].map((m) => (
                  <button
                    key={m}
                    type="button"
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
                className="w-full rounded-lg border border-slate-300 bg-slate-50 px-4 py-2 text-xs text-slate-800 font-medium focus:border-[#003F87] outline-none"
              >
                <option value="EQUAL_PAYMENT">Trả đều hàng tháng (Gốc + Lãi cố định)</option>
                <option value="EQUAL_PRINCIPAL">Gốc đều hàng tháng (Lãi giảm dần theo dư nợ)</option>
              </select>
            </div>

            {/* Loan Principal Highlight */}
            <div className="p-3 bg-blue-50/70 rounded-xl border border-blue-200 text-xs flex justify-between items-center">
              <span className="text-slate-600">Số tiền cần vay ngân hàng:</span>
              <strong className="text-sm font-extrabold text-[#003F87]">{formatVND(principalText)}</strong>
            </div>

            {error && <p className="text-xs text-red-600 bg-red-50 p-3 rounded-lg">{error}</p>}
          </div>
        </div>

        {/* Results Column (7 cols) */}
        <div className="lg:col-span-7 space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-sm space-y-6">
            <span className="text-xs font-bold text-[#00B4D8] uppercase tracking-wider block">
              BẢNG TÍNH LỊCH TRẢ NỢ DỰ KIẾN
            </span>

            {result ? (
              <div className="space-y-6">
                {/* Highlight Monthly Payment */}
                <div className="p-6 rounded-2xl bg-gradient-to-tr from-[#003F87] to-[#002D62] text-white">
                  <span className="text-[10px] text-[#00B4D8] font-bold uppercase tracking-wider block">
                    SỐ TIỀN THANH TOÁN MỖI THÁNG (KỲ ĐẦU TIÊN):
                  </span>
                  <div className="text-3xl sm:text-4xl font-extrabold mt-1 text-white">
                    {formatVND(result.monthlyPaymentVnd)}
                  </div>
                  <span className="text-xs text-slate-300 mt-1 block">
                    Đã bao gồm gốc và lãi theo kỳ hạn {months} tháng
                  </span>
                </div>

                {/* Overall Summary Stats */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs">
                  <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
                    <span className="text-slate-400 block text-[11px]">Tiền trả trước ({downPercent}%):</span>
                    <strong className="text-slate-800 text-sm">{formatVND(downAmount)}</strong>
                  </div>

                  <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
                    <span className="text-slate-400 block text-[11px]">Tổng tiền lãi ước tính:</span>
                    <strong className="text-slate-800 text-sm">{formatVND(result.totalInterestVnd)}</strong>
                  </div>

                  <div className="p-3 bg-slate-50 rounded-xl border border-slate-100 col-span-2 sm:col-span-1">
                    <span className="text-slate-400 block text-[11px]">Tổng số tiền gốc + lãi:</span>
                    <strong className="text-[#003F87] text-sm">{formatVND(result.totalPaymentVnd)}</strong>
                  </div>
                </div>

                {/* Schedule Table Preview */}
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <h4 className="text-xs font-bold text-[#003F87] uppercase tracking-wider">
                      {showFullSchedule
                        ? `Toàn bộ lịch trả góp ${months} tháng:`
                        : "Lịch trả góp 12 tháng đầu tiên:"}
                    </h4>
                    {result.schedule.length > 12 && (
                      <button
                        type="button"
                        onClick={() => setShowFullSchedule((v) => !v)}
                        className="flex items-center gap-1 text-[11px] font-semibold text-[#003F87] hover:underline"
                      >
                        {showFullSchedule ? (
                          <>Thu gọn <ChevronUp className="h-3 w-3" /></>
                        ) : (
                          <>Xem đủ {months} tháng <ChevronDown className="h-3 w-3" /></>
                        )}
                      </button>
                    )}
                  </div>
                  <div className={`overflow-x-auto custom-scrollbar border border-slate-200 rounded-xl ${showFullSchedule ? "max-h-[480px] overflow-y-auto" : ""}`}>
                    <table className="w-full min-w-[540px] text-left text-xs">
                      <thead className="bg-slate-50 text-slate-500 border-b border-slate-200 sticky top-0">
                        <tr>
                          <th className="py-2.5 px-3">Kỳ</th>
                          <th className="py-2.5 px-3">Tiền trả hàng tháng</th>
                          <th className="py-2.5 px-3">Tiền gốc</th>
                          <th className="py-2.5 px-3">Tiền lãi</th>
                          <th className="py-2.5 px-3">Dư nợ còn lại</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {preview?.map((row) => (
                          <tr key={row.month} className="hover:bg-slate-50">
                            <td className="py-2 px-3 font-semibold text-slate-700">Tháng {row.month}</td>
                            <td className="py-2 px-3 font-bold text-[#003F87]">{formatVND(row.paymentVnd)}</td>
                            <td className="py-2 px-3 text-slate-700">{formatVND(row.principalVnd)}</td>
                            <td className="py-2 px-3 text-slate-500">{formatVND(row.interestVnd)}</td>
                            <td className="py-2 px-3 font-medium text-slate-600">{formatVND(row.balanceAfterVnd)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <span className="text-[11px] text-slate-400 mt-2 block italic">
                    {result.disclaimer || DISCLAIMER_FALLBACK_VI}
                  </span>
                </div>

                {/* Action button */}
                <div className="pt-2">
                  <div className="grid gap-2 sm:grid-cols-3">
                    <Link href={`/on-road?price=${priceText}`} className="rounded-xl border border-slate-200 py-3 text-center text-xs font-bold text-[#003F87]">
                      Lăn bánh
                    </Link>
                    <Link href="/test-drive" className="rounded-xl border border-slate-200 py-3 text-center text-xs font-bold text-[#003F87]">
                      Lái thử
                    </Link>
                    <Link href="/configurator" className="rounded-xl bg-[#003F87] py-3 text-center text-xs font-bold text-white hover:bg-[#002D62]">
                      Đặt cọc
                    </Link>
                  </div>
                </div>
              </div>
            ) : (
              <div className="py-20 text-center text-slate-400">
                <Loader2 className="w-9 h-9 animate-spin text-[#0066CC] mx-auto" />
                <p className="mt-2 text-xs">Đang tính toán bảng lịch trả nợ...</p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* TCO Comparison — EV vs Gasoline */}
      <section className="mt-12">
        <TcoComparison
          evPriceVnd={principal > 0n ? BigInt(priceText || "0") : 548_000_000n}
          financingInterestVnd={result ? BigInt(result.totalInterestVnd) : 0n}
        />
      </section>

      {/* Battery Rental vs Purchase Break-even */}
      <section className="mt-8">
        <BatteryBreakEven />
      </section>
    </main>
  );
}
