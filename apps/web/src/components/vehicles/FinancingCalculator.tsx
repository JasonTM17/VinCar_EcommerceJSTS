"use client";

import { useEffect, useMemo, useState, useId } from "react";
import { Calculator } from "lucide-react";
import {
  FINANCING_DEFAULT_DOWN_PAYMENT_PERCENT,
  FINANCING_DEFAULT_RATE_PERCENT,
  FINANCING_MAX_PRINCIPAL_VND,
  FINANCING_MAX_RATE_PERCENT,
  FINANCING_MIN_PRINCIPAL_VND,
  FINANCING_TERM_OPTIONS_MONTHS,
  annualRatePercentToBps,
  calculateAmortizingLoan,
  splitPriceByDownPayment,
  type VndInput,
} from "@/lib/financing";
import { formatVND } from "@/lib/formatters";

const DOWN_PAYMENT_PRESETS = [20, 30, 40] as const;

interface FinancingCalculatorProps {
  /** Reference price the loan is drawn against: vehicle price or on-road total. */
  priceVnd: VndInput;
  id?: string;
  title?: string;
  className?: string;
  accent?: "blue" | "red";
}

/** Integer-VND input parser: spaces and vi-VN dot grouping are accepted, decimals are not. */
function parseVndText(value: string): bigint | null {
  const normalized = value.replace(/[\s.]/g, "");
  if (!/^\d+$/.test(normalized)) return null;
  try {
    return BigInt(normalized);
  } catch {
    return null;
  }
}

function parseReferencePrice(value: VndInput): bigint | null {
  try {
    return splitPriceByDownPayment(value, 0).priceVnd;
  } catch {
    return null;
  }
}

const vndInputFormatter = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 });

function formatVndInput(value: bigint): string {
  return vndInputFormatter.format(value);
}

export function FinancingCalculator({
  priceVnd,
  id,
  title = "Tính trả góp",
  className = "",
  accent = "blue",
}: FinancingCalculatorProps) {
  const inputId = useId();
  const referencePrice = useMemo(() => parseReferencePrice(priceVnd), [priceVnd]);
  const initialSplit = useMemo(
    () =>
      referencePrice !== null
        ? splitPriceByDownPayment(referencePrice, FINANCING_DEFAULT_DOWN_PAYMENT_PERCENT)
        : null,
    [referencePrice],
  );

  const [principalText, setPrincipalText] = useState(initialSplit ? formatVndInput(initialSplit.principalVnd) : "");
  const [downPaymentText, setDownPaymentText] = useState(initialSplit ? formatVndInput(initialSplit.downPaymentVnd) : "");
  const [rateText, setRateText] = useState(FINANCING_DEFAULT_RATE_PERCENT);
  const [termMonths, setTermMonths] = useState(60);

  useEffect(() => {
    if (referencePrice === null) return;
    const split = splitPriceByDownPayment(referencePrice, FINANCING_DEFAULT_DOWN_PAYMENT_PERCENT);
    setPrincipalText(formatVndInput(split.principalVnd));
    setDownPaymentText(formatVndInput(split.downPaymentVnd));
  }, [referencePrice]);

  function handlePrincipalChange(raw: string) {
    setPrincipalText(raw);
    if (referencePrice === null) return;
    const principal = parseVndText(raw);
    if (principal !== null && principal <= referencePrice) {
      setDownPaymentText(formatVndInput(referencePrice - principal));
    }
  }

  function handleDownPaymentChange(raw: string) {
    setDownPaymentText(raw);
    if (referencePrice === null) return;
    const downPayment = parseVndText(raw);
    if (downPayment !== null && downPayment <= referencePrice) {
      setPrincipalText(formatVndInput(referencePrice - downPayment));
    }
  }

  function handlePrincipalBlur() {
    const principal = parseVndText(principalText);
    if (principal !== null) setPrincipalText(formatVndInput(principal));
  }

  function handleDownPaymentBlur() {
    const downPayment = parseVndText(downPaymentText);
    if (downPayment !== null) setDownPaymentText(formatVndInput(downPayment));
  }

  function applyDownPaymentPercent(percent: number) {
    if (referencePrice === null) return;
    const split = splitPriceByDownPayment(referencePrice, percent);
    setPrincipalText(formatVndInput(split.principalVnd));
    setDownPaymentText(formatVndInput(split.downPaymentVnd));
  }

  const model = useMemo(() => {
    const principal = parseVndText(principalText);
    const downPayment = parseVndText(downPaymentText);
    let principalError = "";
    let downPaymentError = "";
    let rateError = "";

    if (principal === null) {
      principalError = "Nhập số tiền vay nguyên.";
    } else if (principal < FINANCING_MIN_PRINCIPAL_VND) {
      principalError = `Tối thiểu ${formatVND(FINANCING_MIN_PRINCIPAL_VND)}.`;
    } else if (principal > FINANCING_MAX_PRINCIPAL_VND) {
      principalError = `Tối đa ${formatVND(FINANCING_MAX_PRINCIPAL_VND)}.`;
    } else if (referencePrice !== null && principal > referencePrice) {
      principalError = "Không vượt quá giá tham chiếu.";
    }

    if (downPayment === null) {
      downPaymentError = "Nhập khoản trả trước nguyên.";
    } else if (referencePrice !== null && downPayment >= referencePrice) {
      downPaymentError = "Phải nhỏ hơn giá tham chiếu.";
    }

    try {
      annualRatePercentToBps(rateText);
    } catch {
      rateError = `Nhập 0–${FINANCING_MAX_RATE_PERCENT}%/năm, tối đa 2 số thập phân.`;
    }

    if (principalError || downPaymentError || rateError || principal === null) {
      return { principal, downPayment, principalError, downPaymentError, rateError, calculation: null };
    }

    try {
      return {
        principal,
        downPayment,
        principalError,
        downPaymentError,
        rateError,
        calculation: calculateAmortizingLoan({
          principalVnd: principal,
          annualRatePercent: rateText,
          termMonths,
        }),
      };
    } catch {
      return {
        principal,
        downPayment,
        principalError,
        downPaymentError,
        rateError: rateError || "Không tính được khoản vay này.",
        calculation: null,
      };
    }
  }, [principalText, downPaymentText, rateText, termMonths, referencePrice]);

  const activeDownPaymentPreset = useMemo(() => {
    if (referencePrice === null || model.downPayment === null) return null;
    for (const percent of DOWN_PAYMENT_PRESETS) {
      if (splitPriceByDownPayment(referencePrice, percent).downPaymentVnd === model.downPayment) return percent;
    }
    return null;
  }, [referencePrice, model.downPayment]);

  const accentText = accent === "red" ? "text-[#D01828]" : "text-[#0066CC]";
  const accentButton =
    accent === "red"
      ? "border-[#D01828] bg-[#D01828] text-white"
      : "border-[#0066CC] bg-[#0066CC] text-white";

  if (referencePrice === null) {
    return (
      <div id={id} className={`rounded-[24px] border border-slate-200 bg-white p-5 text-sm text-slate-500 ${className}`}>
        Chưa có giá tham chiếu hợp lệ.
      </div>
    );
  }

  const calculation = model.calculation;
  const principalErrorId = `${inputId}-principal-error`;
  const downPaymentErrorId = `${inputId}-down-error`;
  const rateErrorId = `${inputId}-rate-error`;

  return (
    <div
      id={id}
      className={`min-w-0 overflow-hidden rounded-[24px] border border-slate-200 bg-white shadow-[0_18px_48px_-28px_rgba(15,23,42,0.28)] ${className}`}
    >
      <div className="border-b border-slate-100 px-4 py-5 sm:px-6">
        <p className={`text-[11px] font-bold tracking-[0.08em] ${accentText}`}>Ước tính tham khảo</p>
        <h2 className="mt-2 flex items-center gap-2 text-xl font-extrabold tracking-[-0.01em] text-slate-950 sm:text-2xl">
          <Calculator className="h-5 w-5 shrink-0" aria-hidden="true" />
          {title}
        </h2>
      </div>

      <div className="grid min-w-0 grid-cols-1 gap-6 p-4 sm:p-6 lg:grid-cols-2">
        <div className="min-w-0 space-y-5">
          <div className="flex items-center justify-between gap-4 rounded-2xl bg-slate-50 px-4 py-3 text-sm">
            <span className="text-slate-500">Giá tham chiếu</span>
            <strong className="break-words text-right font-extrabold tabular-nums text-slate-950">{formatVND(referencePrice)}</strong>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="min-w-0">
              <label htmlFor={`${inputId}-principal`} className="mb-2 block text-xs font-bold tracking-[0.04em] text-slate-600">
                Số tiền vay
              </label>
              <div className="relative">
                <input
                  type="text"
                  id={`${inputId}-principal`}
                  value={principalText}
                  onChange={(event) => handlePrincipalChange(event.target.value)}
                  onBlur={handlePrincipalBlur}
                  inputMode="numeric"
                  autoComplete="off"
                  aria-invalid={Boolean(model.principalError)}
                  aria-describedby={model.principalError ? principalErrorId : undefined}
                  className="h-12 w-full min-w-0 rounded-xl border border-slate-300 bg-white px-4 pr-10 text-base font-bold tabular-nums text-slate-950 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1 transition focus:border-[#0066CC]"
                />
                <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center text-sm font-semibold text-slate-500">₫</span>
              </div>
              {model.principalError ? (
                <p id={principalErrorId} role="alert" className="mt-1.5 text-xs font-medium text-red-600">
                  {model.principalError}
                </p>
              ) : null}
            </div>

            <div className="min-w-0">
              <label htmlFor={`${inputId}-down-payment`} className="mb-2 block text-xs font-bold tracking-[0.04em] text-slate-600">
                Trả trước
              </label>
              <div className="relative">
                <input
                  type="text"
                  id={`${inputId}-down-payment`}
                  value={downPaymentText}
                  onChange={(event) => handleDownPaymentChange(event.target.value)}
                  onBlur={handleDownPaymentBlur}
                  inputMode="numeric"
                  autoComplete="off"
                  aria-invalid={Boolean(model.downPaymentError)}
                  aria-describedby={model.downPaymentError ? downPaymentErrorId : undefined}
                  className="h-12 w-full min-w-0 rounded-xl border border-slate-300 bg-white px-4 pr-10 text-base font-bold tabular-nums text-slate-950 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1 transition focus:border-[#0066CC]"
                />
                <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center text-sm font-semibold text-slate-500">₫</span>
              </div>
              <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Chọn nhanh tỷ lệ trả trước">
                {DOWN_PAYMENT_PRESETS.map((percent) => (
                  <button
                    key={percent}
                    type="button"
                    aria-pressed={activeDownPaymentPreset === percent}
                    onClick={() => applyDownPaymentPercent(percent)}
                    className={`min-h-11 rounded-full border px-3.5 text-xs font-bold transition ${
                      activeDownPaymentPreset === percent
                        ? accentButton
                        : "border-slate-200 bg-white text-slate-600 hover:border-slate-400"
                    }`}
                  >
                    {percent}%
                  </button>
                ))}
              </div>
              {model.downPaymentError ? (
                <p id={downPaymentErrorId} role="alert" className="mt-1.5 text-xs font-medium text-red-600">
                  {model.downPaymentError}
                </p>
              ) : null}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="min-w-0">
              <label htmlFor={`${inputId}-rate`} className="mb-2 block text-xs font-bold tracking-[0.04em] text-slate-600">
                Lãi suất
              </label>
              <div className="relative">
                <input
                  type="text"
                  id={`${inputId}-rate`}
                  value={rateText}
                  onChange={(event) => setRateText(event.target.value)}
                  inputMode="decimal"
                  autoComplete="off"
                  aria-invalid={Boolean(model.rateError)}
                  aria-describedby={model.rateError ? rateErrorId : undefined}
                  className="h-12 w-full min-w-0 rounded-xl border border-slate-300 bg-white px-4 pr-16 text-base font-bold tabular-nums text-slate-950 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1 transition focus:border-[#0066CC]"
                />
                <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center text-sm font-semibold text-slate-500">%/năm</span>
              </div>
              {model.rateError ? (
                <p id={rateErrorId} role="alert" className="mt-1.5 text-xs font-medium text-red-600">
                  {model.rateError}
                </p>
              ) : null}
            </div>

            <div className="min-w-0">
              <label htmlFor={`${inputId}-term`} className="mb-2 block text-xs font-bold tracking-[0.04em] text-slate-600">
                Kỳ hạn
              </label>
              <select
                id={`${inputId}-term`}
                value={termMonths}
                onChange={(event) => setTermMonths(Number(event.target.value))}
                className="h-12 w-full min-w-0 rounded-xl border border-slate-300 bg-white px-4 text-base font-bold text-slate-950 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1 transition focus:border-[#0066CC]"
              >
                {FINANCING_TERM_OPTIONS_MONTHS.map((months) => (
                  <option key={months} value={months}>
                    {months} tháng
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <div className="min-w-0" aria-live="polite">
          {calculation ? (
            <div className="space-y-4">
              <div className="rounded-2xl bg-slate-950 p-5 text-white">
                <span className="block text-[11px] font-bold tracking-[0.08em] text-slate-300">Trả mỗi tháng</span>
                <strong className="mt-2 block break-words text-3xl font-extrabold tabular-nums leading-tight text-white sm:text-4xl">
                  {formatVND(calculation.monthlyPaymentVnd)}
                </strong>
                <span className="mt-2 block text-xs font-medium text-slate-300">
                  {calculation.termMonths} tháng • {(calculation.annualRateBps / 100).toLocaleString("vi-VN")}%/năm
                </span>
              </div>

              <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
                <div className="rounded-2xl border border-slate-200 px-4 py-3">
                  <dt className="text-xs text-slate-500">Tổng tiền lãi</dt>
                  <dd className="mt-1 break-words font-extrabold tabular-nums text-slate-950">{formatVND(calculation.totalInterestVnd)}</dd>
                </div>
                <div className="rounded-2xl border border-slate-200 px-4 py-3">
                  <dt className="text-xs text-slate-500">Tổng gốc + lãi</dt>
                  <dd className="mt-1 break-words font-extrabold tabular-nums text-slate-950">{formatVND(calculation.totalPayableVnd)}</dd>
                </div>
              </dl>

              <div className="rounded-2xl bg-slate-50 p-4 text-sm">
                <h3 className="text-xs font-bold tracking-[0.04em] text-slate-600">Tháng đầu</h3>
                <dl className="mt-3 space-y-2 text-xs sm:text-sm">
                  <div className="flex justify-between gap-4">
                    <dt className="text-slate-500">Tiền lãi</dt>
                    <dd className="break-words text-right font-bold tabular-nums text-slate-900">{formatVND(calculation.firstMonth.interestVnd)}</dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-slate-500">Tiền gốc</dt>
                    <dd className="break-words text-right font-bold tabular-nums text-slate-900">{formatVND(calculation.firstMonth.principalVnd)}</dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-slate-500">Dư nợ còn lại</dt>
                    <dd className="break-words text-right font-bold tabular-nums text-slate-900">{formatVND(calculation.firstMonth.balanceAfterVnd)}</dd>
                  </div>
                  <div className="flex justify-between gap-4 border-t border-slate-200 pt-2">
                    <dt className="text-slate-500">Tháng cuối trả</dt>
                    <dd className="break-words text-right font-bold tabular-nums text-slate-900">{formatVND(calculation.finalMonth.paymentVnd)}</dd>
                  </div>
                </dl>
              </div>

              <p className="text-xs leading-relaxed text-slate-500">
                Ước tính tham khảo, không phải cam kết tín dụng; ngân hàng quyết định lãi suất và điều kiện thực tế.
              </p>
            </div>
          ) : (
            <div className="flex min-h-56 items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-sm font-medium text-slate-500">
              Nhập thông tin hợp lệ để xem ước tính.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
