import type { ReactNode } from "react";
import { formatVND } from "@/lib/formatters";
import {
  amountToChartNumber,
  barHeightRatio,
  CHART_PALETTE,
  compactVnd,
  donutSegments,
  labelIndexesFor,
  monthLongLabel,
  monthShortLabel,
  monthlyFieldSum,
  niceChartMax,
  type DonutInput,
  type NormalizedMonth,
} from "./CustomerStatsModel";

function ChartEmpty({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-32 items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center text-xs font-semibold text-slate-500">
      {children}
    </div>
  );
}

function ChartCard({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="mb-4">
        <h3 className="text-sm font-black text-slate-900">{title}</h3>
        {hint ? <p className="mt-1 text-[11px] text-slate-500">{hint}</p> : null}
      </div>
      {children}
    </section>
  );
}

const TREND_W = 720;
const TREND_H = 232;
const TREND_PAD = { left: 56, right: 14, top: 16, bottom: 30 };

/** Monthly spend vs paid deposits grouped bar chart (pure SVG, no dependencies). */
export function CustomerStatsTrendChart({ months }: { months: NormalizedMonth[] }) {
  const list = Array.isArray(months) ? months : [];
  const max = niceChartMax(list.flatMap((m) => [m.spendVnd, m.depositsPaidVnd]));
  const totalSpend = monthlyFieldSum(list, "spendVnd");
  const totalDeposits = monthlyFieldSum(list, "depositsPaidVnd");

  return (
    <ChartCard title="Xu hướng chi tiêu & tiền cọc" hint="Theo tháng trong khoảng đã chọn">
      {list.length === 0 || max === 0 ? (
        <ChartEmpty>
          {list.length === 0
            ? "Chưa có dữ liệu chi tiêu theo tháng."
            : "Chưa có đơn hàng hoặc giao dịch cọc trong kỳ này."}
        </ChartEmpty>
      ) : (
        <div>
          <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-semibold text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#0066CC]" aria-hidden="true" />
              Giá trị đơn hàng
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-emerald-600" aria-hidden="true" />
              Tiền cọc đã thanh toán
            </span>
          </div>
          <svg
            viewBox={`0 0 ${TREND_W} ${TREND_H}`}
            className="h-auto w-full"
            role="img"
            aria-label={`Biểu đồ cột chi tiêu và tiền cọc theo tháng: tổng chi tiêu ${formatVND(
              String(Math.trunc(totalSpend)),
            )}, tổng tiền cọc ${formatVND(String(Math.trunc(totalDeposits)))}`}
            preserveAspectRatio="xMidYMid meet"
          >
            <title>Xu hướng chi tiêu và tiền cọc theo tháng</title>
            {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
              const y = TREND_PAD.top + (TREND_H - TREND_PAD.top - TREND_PAD.bottom) * (1 - ratio);
              return (
                <g key={ratio}>
                  <line
                    x1={TREND_PAD.left}
                    y1={y}
                    x2={TREND_W - TREND_PAD.right}
                    y2={y}
                    stroke="#e2e8f0"
                    strokeWidth={1}
                  />
                  <text
                    x={TREND_PAD.left - 6}
                    y={y + 3}
                    textAnchor="end"
                    className="fill-slate-500 text-[10px] font-semibold"
                  >
                    {ratio === 0 ? "0" : compactVnd(String(Math.trunc(max * ratio)))}
                  </text>
                </g>
              );
            })}

            {list.map((month, index) => {
              const plotH = TREND_H - TREND_PAD.top - TREND_PAD.bottom;
              const plotW = TREND_W - TREND_PAD.left - TREND_PAD.right;
              const slot = plotW / list.length;
              const barW = Math.max(4, Math.min(22, slot * 0.32));
              const gap = Math.max(1, barW * 0.16);
              const groupW = barW * 2 + gap;
              const baseX = TREND_PAD.left + slot * index + (slot - groupW) / 2;
              const baseline = TREND_H - TREND_PAD.bottom;
              const spendH = Math.max(0, barHeightRatio(month.spendVnd, max) * plotH);
              const depositH = Math.max(0, barHeightRatio(month.depositsPaidVnd, max) * plotH);
              const label = monthLongLabel(month.month);
              return (
                <g key={month.month}>
                  {spendH > 0 ? (
                    <g>
                      <title>{`${label} — Giá trị đơn hàng: ${formatVND(month.spendVnd)}`}</title>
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
                      <title>{`${label} — Tiền cọc đã thanh toán: ${formatVND(month.depositsPaidVnd)}`}</title>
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

            {labelIndexesFor(list.length, 8).map((idx) => {
              const plotW = TREND_W - TREND_PAD.left - TREND_PAD.right;
              const slot = plotW / list.length;
              return (
                <text
                  key={`x-${list[idx]?.month ?? idx}`}
                  x={TREND_PAD.left + slot * idx + slot / 2}
                  y={TREND_H - 8}
                  textAnchor="middle"
                  className="fill-slate-500 text-[10px] font-semibold"
                >
                  {monthShortLabel(list[idx]?.month ?? "")}
                </text>
              );
            })}
          </svg>
        </div>
      )}
    </ChartCard>
  );
}

/** Single-series monthly bars used for coupon savings (and any monthly money metric). */
export function CustomerStatsMonthlyBars({
  months,
  field,
  title,
  hint,
  ariaLabel,
  emptyLabel,
  color = "#059669",
}: {
  months: NormalizedMonth[];
  field: "couponSavingsVnd" | "pendingRefundsVnd";
  title: string;
  hint?: string;
  ariaLabel: string;
  emptyLabel: string;
  color?: string;
}) {
  const list = Array.isArray(months) ? months : [];
  const max = niceChartMax(list.map((m) => m[field]));
  const total = monthlyFieldSum(list, field);
  const W = 560;
  const H = 190;
  const pad = { left: 48, right: 12, top: 12, bottom: 26 };
  const plotH = H - pad.top - pad.bottom;
  const plotW = W - pad.left - pad.right;

  return (
    <ChartCard title={title} hint={hint}>
      {list.length === 0 || max === 0 ? (
        <ChartEmpty>{emptyLabel}</ChartEmpty>
      ) : (
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="h-auto w-full"
          role="img"
          aria-label={`${ariaLabel}: tổng ${formatVND(String(Math.trunc(total)))}`}
          preserveAspectRatio="xMidYMid meet"
        >
          <title>{ariaLabel}</title>
          <line
            x1={pad.left}
            y1={H - pad.bottom}
            x2={W - pad.right}
            y2={H - pad.bottom}
            stroke="#cbd5e1"
            strokeWidth={1.25}
          />
          <text x={pad.left - 6} y={pad.top + 8} textAnchor="end" className="fill-slate-500 text-[10px] font-semibold">
            {compactVnd(String(Math.trunc(max)))}
          </text>
          <text
            x={pad.left - 6}
            y={H - pad.bottom + 3}
            textAnchor="end"
            className="fill-slate-500 text-[10px] font-semibold"
          >
            0
          </text>
          {list.map((month, index) => {
            const slot = plotW / list.length;
            const barW = Math.max(5, Math.min(34, slot * 0.56));
            const x = pad.left + slot * index + (slot - barW) / 2;
            const ratio = barHeightRatio(month[field], max);
            const height = ratio > 0 ? Math.max(2, ratio * plotH) : 0;
            return (
              <g key={month.month}>
                {height > 0 ? (
                  <g>
                    <title>{`${monthLongLabel(month.month)}: ${formatVND(month[field])}`}</title>
                    <rect
                      x={x}
                      y={H - pad.bottom - height}
                      width={barW}
                      height={height}
                      rx={2}
                      fill={color}
                    />
                  </g>
                ) : null}
              </g>
            );
          })}
          {labelIndexesFor(list.length, 7).map((idx) => (
            <text
              key={`x-${list[idx]?.month ?? idx}`}
              x={pad.left + (plotW / list.length) * idx + plotW / list.length / 2}
              y={H - 8}
              textAnchor="middle"
              className="fill-slate-500 text-[10px] font-semibold"
            >
              {monthShortLabel(list[idx]?.month ?? "")}
            </text>
          ))}
        </svg>
      )}
    </ChartCard>
  );
}

/** Accessible donut + legend for order status distribution. */
export function CustomerStatsDonut({
  title,
  hint,
  items,
  emptyLabel,
}: {
  title: string;
  hint?: string;
  items: DonutInput[];
  emptyLabel: string;
}) {
  const segments = donutSegments(items);
  const total = segments.reduce((sum, segment) => sum + segment.value, 0);
  const radius = 52;
  const circumference = 2 * Math.PI * radius;

  return (
    <ChartCard title={title} hint={hint}>
      {segments.length === 0 ? (
        <ChartEmpty>{emptyLabel}</ChartEmpty>
      ) : (
        <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-center">
          <svg
            viewBox="0 0 160 160"
            className="h-40 w-40 shrink-0"
            role="img"
            aria-label={`${title}: ${segments
              .map((segment) => `${segment.label} ${segment.percent}%`)
              .join(", ")}`}
          >
            <title>{title}</title>
            <circle cx="80" cy="80" r={radius} fill="none" stroke="#e2e8f0" strokeWidth="18" />
            <g transform="rotate(-90 80 80)">
              {segments.map((segment) => (
                <circle
                  key={segment.label}
                  cx="80"
                  cy="80"
                  r={radius}
                  fill="none"
                  stroke={segment.color}
                  strokeWidth="18"
                  strokeDasharray={segment.dashArray}
                  strokeDashoffset={segment.dashOffset}
                  data-circumference={Math.round(circumference)}
                >
                  <title>{`${segment.label}: ${segment.value.toLocaleString("vi-VN")} (${segment.percent
                    .toLocaleString("vi-VN")
                    .replace(".", ",")}%)`}</title>
                </circle>
              ))}
            </g>
            <text
              x="80"
              y="76"
              textAnchor="middle"
              className="fill-slate-900 text-[20px] font-black"
            >
              {total.toLocaleString("vi-VN")}
            </text>
            <text x="80" y="94" textAnchor="middle" className="fill-slate-500 text-[9px] font-semibold">
              đơn
            </text>
          </svg>
          <ul className="w-full space-y-2" aria-label={`${title} — chú giải`}>
            {segments.map((segment) => (
              <li
                key={segment.label}
                className="flex items-center justify-between gap-3 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-xs"
              >
                <span className="flex min-w-0 items-center gap-2 font-semibold text-slate-700">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: segment.color }}
                    aria-hidden="true"
                  />
                  <span className="truncate">{segment.label}</span>
                </span>
                <span className="shrink-0 tabular-nums font-bold text-slate-900">
                  {segment.value.toLocaleString("vi-VN")} · {segment.percent.toLocaleString("vi-VN")}%
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </ChartCard>
  );
}

export interface AmountBarRow {
  key: string;
  label: string;
  count: number;
  amountVnd: string;
  color?: string;
}

/** Horizontal amount/count bars for payment or refund status groups. */
export function CustomerStatsAmountBars({
  title,
  hint,
  rows,
  emptyLabel,
  ariaLabel,
}: {
  title: string;
  hint?: string;
  rows: AmountBarRow[];
  emptyLabel: string;
  ariaLabel: string;
}) {
  const clean = (Array.isArray(rows) ? rows : []).filter((row) => row.count > 0 || amountToChartNumber(row.amountVnd) > 0);
  const maxAmount = clean.reduce((max, row) => Math.max(max, amountToChartNumber(row.amountVnd)), 0);
  const maxCount = clean.reduce((max, row) => Math.max(max, row.count), 0);
  const useCount = maxAmount === 0 && maxCount > 0;
  const max = useCount ? maxCount : maxAmount;
  const width = 560;
  const rowH = 48;
  const height = Math.max(70, clean.length * rowH + 12);

  return (
    <ChartCard title={title} hint={hint}>
      {clean.length === 0 ? (
        <ChartEmpty>{emptyLabel}</ChartEmpty>
      ) : (
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-auto w-full"
          role="img"
          aria-label={`${ariaLabel}: ${clean
            .map((row) => `${row.label} ${row.count} giao dịch, ${formatVND(row.amountVnd)}`)
            .join("; ")}`}
          preserveAspectRatio="xMidYMid meet"
        >
          <title>{ariaLabel}</title>
          {clean.map((row, index) => {
            const y = 6 + index * rowH;
            const labelW = 150;
            const trackX = labelW + 8;
            const trackW = width - trackX - 8;
            const metric = useCount ? row.count : amountToChartNumber(row.amountVnd);
            const ratio = max > 0 ? Math.min(1, metric / max) : 0;
            const barW = Math.max(ratio > 0 ? 3 : 0, ratio * trackW);
            const color = row.color ?? CHART_PALETTE[index % CHART_PALETTE.length];
            return (
              <g key={row.key}>
                <title>{`${row.label}: ${row.count} giao dịch — ${formatVND(row.amountVnd)}`}</title>
                <text x="0" y={y + 20} className="fill-slate-700 text-[11px] font-bold">
                  {row.label}
                </text>
                <text x="0" y={y + 36} className="fill-slate-500 text-[10px] font-semibold">
                  {row.count.toLocaleString("vi-VN")} giao dịch
                </text>
                <rect x={trackX} y={y + 8} width={trackW} height={12} rx={6} fill="#eef2f7" />
                {barW > 0 ? (
                  <rect x={trackX} y={y + 8} width={barW} height={12} rx={6} fill={color} />
                ) : null}
                <text
                  x={width - 4}
                  y={y + 36}
                  textAnchor="end"
                  className="fill-slate-900 text-[11px] font-extrabold tabular-nums"
                >
                  {formatVND(row.amountVnd)}
                </text>
              </g>
            );
          })}
        </svg>
      )}
    </ChartCard>
  );
}
