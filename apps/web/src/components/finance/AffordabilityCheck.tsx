"use client";

import { useMemo, useState } from "react";
import { ShieldCheck, TriangleAlert } from "lucide-react";
import { formatVND } from "@/lib/formatters";
import { assessAffordability, maxAffordablePrincipalVnd } from "@/lib/financing";

function parseVndInput(value: string): bigint | null {
  const normalized = value.replace(/[\s.]/g, "");
  if (!/^\d+$/.test(normalized)) return null;
  try {
    return BigInt(normalized);
  } catch {
    return null;
  }
}

const STATUS_META = {
  SAFE: { label: "An toàn", tone: "text-emerald-700 bg-emerald-50 border-emerald-200", note: "Tổng trả nợ trong ngưỡng 35% thu nhập." },
  CAUTION: { label: "Cần cân nhắc", tone: "text-amber-700 bg-amber-50 border-amber-200", note: "Tổng trả nợ vượt 35% nhưng dưới 50% thu nhập." },
  RISKY: { label: "Rủi ro cao", tone: "text-red-700 bg-red-50 border-red-200", note: "Tổng trả nợ vượt 50% thu nhập; nên giảm khoản vay hoặc kéo dài kỳ hạn." },
} as const;

export function AffordabilityCheck({
  monthlyPaymentVnd,
  annualRatePercent,
  termMonths,
  className = "",
}: {
  monthlyPaymentVnd: bigint | null;
  annualRatePercent: number;
  termMonths: number;
  className?: string;
}) {
  const [incomeText, setIncomeText] = useState("30000000");
  const [debtText, setDebtText] = useState("0");
  const income = parseVndInput(incomeText);
  const otherDebt = parseVndInput(debtText);

  const result = useMemo(() => {
    if (monthlyPaymentVnd === null || income === null || otherDebt === null || income <= 0n) return null;
    try {
      return assessAffordability({
        monthlyNetIncomeVnd: income,
        otherMonthlyDebtVnd: otherDebt,
        monthlyPaymentVnd,
      });
    } catch {
      return null;
    }
  }, [monthlyPaymentVnd, income, otherDebt]);

  const maxPrincipal = useMemo(() => {
    if (!result) return null;
    try {
      return maxAffordablePrincipalVnd({
        maxMonthlyPaymentVnd: result.availableMonthlyPaymentVnd,
        annualRatePercent,
        termMonths,
      });
    } catch {
      return null;
    }
  }, [result, annualRatePercent, termMonths]);

  return (
    <div className={`rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-sm ${className}`}>
      <div className="flex items-center gap-3 mb-5">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50">
          <ShieldCheck className="h-5 w-5 text-[#003F87]" />
        </div>
        <div>
          <h3 className="text-lg font-bold text-slate-950">Kiểm tra khả năng trả nợ (DTI)</h3>
          <p className="text-xs text-slate-500">So sánh khoản trả hàng tháng với thu nhập và nghĩa vụ nợ hiện có</p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label htmlFor="afford-income" className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
            Thu nhập ròng hàng tháng (₫)
          </label>
          <input
            id="afford-income"
            type="text"
            inputMode="numeric"
            value={incomeText}
            onChange={(e) => setIncomeText(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-bold text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1 focus:border-[#003F87]"
          />
        </div>
        <div>
          <label htmlFor="afford-debt" className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
            Trả nợ khoản khác mỗi tháng (₫)
          </label>
          <input
            id="afford-debt"
            type="text"
            inputMode="numeric"
            value={debtText}
            onChange={(e) => setDebtText(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-bold text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1 focus:border-[#003F87]"
          />
        </div>
      </div>

      {income === null || income <= 0n || otherDebt === null ? (
        <p className="mt-4 text-xs text-red-600" role="alert">
          Nhập thu nhập ròng dương và các khoản nợ hợp lệ (số nguyên VND).
        </p>
      ) : monthlyPaymentVnd === null || result === null ? (
        <p className="mt-4 text-xs text-slate-500">Nhập thông tin vay hợp lệ ở trên để xem tỷ lệ DTI.</p>
      ) : (
        <>
          <div className={`mt-5 rounded-xl border p-4 ${STATUS_META[result.status].tone}`}>
            <div className="flex items-center gap-2 text-sm font-bold">
              <TriangleAlert className="h-4 w-4" aria-hidden="true" />
              {STATUS_META[result.status].label} — DTI {(result.dtiBps / 100).toLocaleString("vi-VN", { maximumFractionDigits: 2 })}%
            </div>
            <p className="mt-1 text-xs">{STATUS_META[result.status].note}</p>
          </div>

          <dl className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="rounded-xl border border-slate-200 px-4 py-3">
              <dt className="text-slate-500">Tổng trả nợ hàng tháng (gồm khoản vay này)</dt>
              <dd className="mt-1 text-sm font-extrabold tabular-nums text-slate-950">{formatVND(result.totalMonthlyDebtVnd)}</dd>
            </div>
            <div className="rounded-xl border border-slate-200 px-4 py-3">
              <dt className="text-slate-500">Thu nhập còn lại sau trả nợ</dt>
              <dd className={`mt-1 text-sm font-extrabold tabular-nums ${result.surplusVnd < 0n ? "text-red-600" : "text-slate-950"}`}>
                {formatVND(result.surplusVnd)}
              </dd>
            </div>
            <div className="rounded-xl border border-slate-200 px-4 py-3">
              <dt className="text-slate-500">Ngân sách trả nợ mới (tối đa 35% thu nhập)</dt>
              <dd className="mt-1 text-sm font-extrabold tabular-nums text-slate-950">{formatVND(result.availableMonthlyPaymentVnd)}</dd>
            </div>
            <div className="rounded-xl border border-slate-200 px-4 py-3">
              <dt className="text-slate-500">Khoản vay tối đa gợi ý ({termMonths} tháng, {(annualRatePercent).toLocaleString("vi-VN")}%/năm)</dt>
              <dd className="mt-1 text-sm font-extrabold tabular-nums text-[#003F87]">
                {maxPrincipal === null ? "—" : formatVND(maxPrincipal)}
              </dd>
            </div>
          </dl>
          {maxPrincipal !== null && maxPrincipal < 10_000_000n ? (
            <p className="mt-3 text-[11px] text-amber-700">
              Ngân sách trả nợ hiện chưa đủ khoản vay tối thiểu 10.000.000 ₫. Hãy giảm khoản vay, tăng trả trước hoặc kéo dài kỳ hạn.
            </p>
          ) : null}
          <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
            Ngưỡng tham khảo: DTI ≤ 35% an toàn, 35–50% cần cân nhắc, trên 50% rủi ro cao. Kết quả chỉ mang tính tham khảo,
            không phải cam kết tín dụng; ngân hàng quyết định hạn mức và lãi suất thực tế.
          </p>
        </>
      )}
    </div>
  );
}
