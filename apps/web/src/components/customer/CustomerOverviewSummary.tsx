import Link from "next/link";
import type { ReactNode } from "react";
import { CalendarClock, Car, Coins, RotateCcw, Ticket, TrendingUp, Wallet } from "lucide-react";
import { formatVND } from "@/lib/formatters";
import {
  OVERVIEW_FOCUS_RING,
  overviewLabelIndexes,
  compactOverviewVnd,
  buildCustomerOverviewModel,
  type CustomerOverviewInput,
  type CustomerOverviewTab,
  type OverviewUiState,
} from "./CustomerOverviewModel";

export interface CustomerOverviewSummaryProps extends CustomerOverviewInput {
  onRetry?: () => void;
  onOpenTab?: (tab: CustomerOverviewTab) => void;
}

const QUICK_LINKS: ReadonlyArray<{ tab: CustomerOverviewTab; label: string }> = [
  { tab: "orders", label: "Đơn hàng" },
  { tab: "testdrives", label: "Lịch lái thử" },
  { tab: "service", label: "Bảo dưỡng" },
  { tab: "club", label: "Thành viên & voucher" },
  { tab: "notifications", label: "Thông báo" },
];

const CHART_W = 640;
const CHART_H = 150;
const CHART_PAD = { left: 52, right: 12, top: 10, bottom: 24 };

function KpiCard({
  label,
  icon,
  value,
  hint,
  state,
  note,
}: {
  label: string;
  icon: ReactNode;
  value: string;
  hint: string;
  state: OverviewUiState;
  note?: string;
}) {
  return (
    <div
      className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
      aria-busy={state === "loading" ? true : undefined}
    >
      <div className="flex items-center gap-2">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-[#0066CC]">
          {icon}
        </span>
        <p className="text-[10px] font-bold uppercase leading-tight tracking-wider text-slate-500">{label}</p>
      </div>
      {state === "loading" ? (
        <>
          <div className="mt-3 h-6 w-24 animate-pulse rounded-lg bg-slate-200" aria-hidden="true" />
          <span className="sr-only">Đang tải...</span>
        </>
      ) : state === "error" ? (
        <>
          <p className="mt-2 break-words text-lg font-extrabold tabular-nums text-slate-300" aria-hidden="true">
            —
          </p>
          <p className="mt-0.5 text-[11px] font-semibold text-red-700">Không tải được</p>
          <span className="sr-only">{label}: không tải được</span>
        </>
      ) : (
        <>
          <p className="mt-2 break-words text-base font-extrabold tabular-nums text-slate-950 sm:text-lg">{value}</p>
          <p className="mt-0.5 text-[11px] leading-snug text-slate-500">{hint}</p>
          {state === "partial" ? (
            <p className="mt-1 text-[11px] font-semibold leading-snug text-amber-700">
              {note ?? "Một phần dữ liệu chưa tải được"}
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}

/**
 * Compact account overview for `/me`: KPI strip + a small monthly spend chart,
 * built entirely from data the portal already loaded (no extra fetches). Every
 * KPI carries its own loading/error/partial state so a failed endpoint reads as
 * unavailable instead of a fake zero.
 */
export function CustomerOverviewSummary({
  onRetry,
  onOpenTab,
  ...input
}: CustomerOverviewSummaryProps) {
  const model = buildCustomerOverviewModel(input);
  const chart = model.chart;
  const states = model.states;

  const loyaltyHint = !model.loyalty.available
    ? "Chưa có dữ liệu thành viên"
    : model.loyalty.nextTier
      ? `${model.loyalty.tierLabel} · còn ${model.loyalty.nextTier.remainingPoints.toLocaleString("vi-VN")} điểm lên ${model.loyalty.nextTier.tierLabel}`
      : model.loyalty.tierLabel;
  const voucherHint = !model.loyalty.available
    ? "Chưa có dữ liệu thành viên"
    : model.loyalty.vouchersRedeemed > 0
      ? `Đã đổi ${model.loyalty.vouchersRedeemed.toLocaleString("vi-VN")} voucher`
      : "Chưa đổi voucher nào";
  const refundHint =
    model.totals.pendingRefundsCount > 0
      ? `${model.totals.pendingRefundsCount.toLocaleString("vi-VN")} yêu cầu đang chờ`
      : model.totals.pendingRefundsVnd !== "0"
        ? "Đang chờ xử lý"
        : "Không có yêu cầu chờ";
  const appointmentHint = model.appointments.nextLabel
    ? `${model.appointments.nextKind === "service" ? "Bảo dưỡng" : "Lái thử"} · ${model.appointments.nextLabel}`
    : "Chưa có lịch hẹn";
  const kpis: ReadonlyArray<{
    key: string;
    label: string;
    icon: ReactNode;
    state: OverviewUiState;
    value: string;
    hint: string;
  }> = [
    {
      key: "spend",
      label: "Tổng chi tiêu",
      icon: <Wallet className="h-4 w-4" aria-hidden="true" />,
      state: states.finance,
      value: formatVND(model.totals.totalOrderValueVnd),
      hint: `Đã cọc ${formatVND(model.totals.totalDepositsPaidVnd)}`,
    },
    {
      key: "orders",
      label: "Đơn đang xử lý",
      icon: <Car className="h-4 w-4" aria-hidden="true" />,
      state: states.orders,
      value: model.totals.activeOrders.toLocaleString("vi-VN"),
      hint: `${model.totals.deliveredOrders.toLocaleString("vi-VN")} đã giao · ${model.totals.orders.toLocaleString("vi-VN")} tổng`,
    },
    {
      key: "refunds",
      label: "Hoàn cọc đang chờ",
      icon: <RotateCcw className="h-4 w-4" aria-hidden="true" />,
      state: states.finance,
      value: formatVND(model.totals.pendingRefundsVnd),
      hint: refundHint,
    },
    {
      key: "loyalty",
      label: "Điểm thành viên",
      icon: <Coins className="h-4 w-4" aria-hidden="true" />,
      state: states.loyalty,
      value: model.loyalty.points.toLocaleString("vi-VN"),
      hint: loyaltyHint,
    },
    {
      key: "vouchers",
      label: "Voucher khả dụng",
      icon: <Ticket className="h-4 w-4" aria-hidden="true" />,
      state: states.loyalty,
      value: model.loyalty.vouchersAvailable.toLocaleString("vi-VN"),
      hint: voucherHint,
    },
    {
      key: "appointments",
      label: "Lịch hẹn sắp tới",
      icon: <CalendarClock className="h-4 w-4" aria-hidden="true" />,
      state: states.appointments,
      value: model.appointments.upcomingCount.toLocaleString("vi-VN"),
      hint: appointmentHint,
    },
  ];

  const plotW = CHART_W - CHART_PAD.left - CHART_PAD.right;
  const plotH = CHART_H - CHART_PAD.top - CHART_PAD.bottom;
  const baseline = CHART_H - CHART_PAD.bottom;

  return (
    <section aria-labelledby="me-overview-title" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 id="me-overview-title" className="font-display text-xl font-medium tracking-tight text-slate-950 sm:text-2xl">
          Tổng quan của bạn
        </h2>
        <Link
          href="/me/stats"
          className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-800 transition-colors hover:border-[#0066CC] hover:text-[#0066CC] ${OVERVIEW_FOCUS_RING}`}
        >
          <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
          Thống kê &amp; phân tích AI
        </Link>
      </div>

      <nav aria-label="Truy cập nhanh" className="flex flex-wrap gap-2">
        {QUICK_LINKS.map((link) => (
          <button
            key={link.tab}
            type="button"
            onClick={() => onOpenTab?.(link.tab)}
            className={`inline-flex min-h-11 items-center justify-center rounded-full border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 shadow-sm transition-colors hover:border-[#0066CC] hover:text-[#0066CC] cursor-pointer ${OVERVIEW_FOCUS_RING}`}
          >
            {link.label}
          </button>
        ))}
      </nav>

      {model.hasError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-white px-4 py-3"
        >
          <p className="text-xs font-semibold text-red-700">Không tải được một phần tổng quan tài khoản.</p>
          {onRetry ? (
            <button
              type="button"
              onClick={onRetry}
              className={`inline-flex min-h-11 items-center justify-center rounded-full bg-slate-950 px-4 text-xs font-semibold text-white transition-colors hover:bg-[#0066CC] cursor-pointer ${OVERVIEW_FOCUS_RING}`}
            >
              Thử lại
            </button>
          ) : null}
        </div>
      ) : null}

      <div role="group" aria-label="Chỉ số tổng quan" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {kpis.map((kpi) => (
          <KpiCard
            key={kpi.key}
            label={kpi.label}
            icon={kpi.icon}
            value={kpi.value}
            hint={kpi.hint}
            state={kpi.state}
          />
        ))}
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-50 text-[#0066CC]">
              <TrendingUp className="h-4 w-4" aria-hidden="true" />
            </span>
            <h3 className="text-sm font-black text-slate-900">Chi tiêu theo tháng</h3>
          </div>
          {states.finance === "ready" && chart.hasData ? (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-semibold text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#0066CC]" aria-hidden="true" />
                Giá trị đơn hàng
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-emerald-600" aria-hidden="true" />
                Tiền cọc đã thanh toán
              </span>
            </div>
          ) : null}
        </div>

        {states.finance === "loading" ? (
          <div role="status" aria-live="polite" aria-busy="true" className="space-y-2 rounded-xl border border-slate-100 bg-slate-50 p-4">
            <div className="h-24 w-full animate-pulse rounded-lg bg-slate-200" aria-hidden="true" />
            <span className="sr-only">Đang tải dữ liệu chi tiêu theo tháng...</span>
          </div>
        ) : states.finance === "error" ? (
          <div
            role="alert"
            className="flex min-h-24 items-center justify-center rounded-xl border border-dashed border-red-200 bg-red-50/40 px-4 py-6 text-center text-xs font-semibold text-red-700"
          >
            Không tải được dữ liệu chi tiêu theo tháng.
          </div>
        ) : chart.hasData ? (
          <svg
            viewBox={`0 0 ${CHART_W} ${CHART_H}`}
            className="h-auto w-full"
            role="img"
            aria-label={`Biểu đồ chi tiêu theo tháng: tổng chi tiêu ${formatVND(
              String(Math.trunc(chart.totalSpendValue)),
            )}, tổng tiền cọc ${formatVND(String(Math.trunc(chart.totalDepositsValue)))} trong ${chart.bars.length} tháng`}
            preserveAspectRatio="xMidYMid meet"
          >
            <title>Chi tiêu và tiền cọc theo tháng</title>
            {[0, 0.5, 1].map((ratio) => {
              const y = CHART_PAD.top + plotH * (1 - ratio);
              return (
                <g key={ratio}>
                  <line x1={CHART_PAD.left} y1={y} x2={CHART_W - CHART_PAD.right} y2={y} stroke="#e2e8f0" strokeWidth={1} />
                  <text
                    x={CHART_PAD.left - 6}
                    y={y + 3}
                    textAnchor="end"
                    className="fill-slate-500 text-[10px] font-semibold"
                  >
                    {ratio === 0 ? "0" : compactOverviewVnd(chart.maxValue * ratio)}
                  </text>
                </g>
              );
            })}

            {chart.bars.map((bar, index) => {
              const slot = plotW / chart.bars.length;
              const barW = Math.max(4, Math.min(16, slot * 0.3));
              const gap = Math.max(1, barW * 0.15);
              const groupW = barW * 2 + gap;
              const baseX = CHART_PAD.left + slot * index + (slot - groupW) / 2;
              const spendH = Math.max(0, bar.spendRatio * plotH);
              const depositH = Math.max(0, bar.depositRatio * plotH);
              return (
                <g key={bar.month}>
                  {spendH > 0 ? (
                    <g>
                      <title>{`${bar.longLabel} — Giá trị đơn hàng: ${formatVND(bar.spendVnd)}`}</title>
                      <rect
                        x={baseX}
                        y={baseline - spendH}
                        width={barW}
                        height={Math.max(2, spendH)}
                        rx={2}
                        fill="#0066CC"
                      />
                    </g>
                  ) : null}
                  {depositH > 0 ? (
                    <g>
                      <title>{`${bar.longLabel} — Tiền cọc đã thanh toán: ${formatVND(bar.depositsVnd)}`}</title>
                      <rect
                        x={baseX + barW + gap}
                        y={baseline - depositH}
                        width={barW}
                        height={Math.max(2, depositH)}
                        rx={2}
                        fill="#059669"
                      />
                    </g>
                  ) : null}
                </g>
              );
            })}

            {overviewLabelIndexes(chart.bars.length, 6).map((idx) => {
              const bar = chart.bars[idx];
              if (!bar) return null;
              const slot = plotW / chart.bars.length;
              return (
                <text
                  key={`x-${bar.month}`}
                  x={CHART_PAD.left + slot * idx + slot / 2}
                  y={CHART_H - 8}
                  textAnchor="middle"
                  className="fill-slate-500 text-[10px] font-semibold"
                >
                  {bar.shortLabel}
                </text>
              );
            })}
          </svg>
        ) : (
          <div className="flex min-h-24 items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center text-xs font-semibold text-slate-500">
            Chưa có dữ liệu chi tiêu theo tháng.
          </div>
        )}
      </div>
    </section>
  );
}
