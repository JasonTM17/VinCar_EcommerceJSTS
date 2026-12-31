"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Card, Form, Input, Skeleton, Space, Table, Typography } from "antd";
import type { TableProps } from "antd";
import { ReloadOutlined } from "@ant-design/icons";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { CsvDownloadButton } from "@/components/finance/CsvDownloadButton";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";
import { AdminAiInsightPanel } from "@/components/admin/AdminAiInsightPanel";
import {
  DonutChart,
  GroupedBarChart,
  KpiCard,
  RankingBar,
  TrendLineChart,
} from "@/components/admin/AdminStatCharts";
import {
  CHART_COLORS,
  formatCompactNumber,
  toChartNumber,
} from "@/components/admin/AdminStatChartCore";
import { StatusDotChip } from "@/components/admin/cockpit/StatusDotChip";
import { formatCount, formatVnd, shortDateTimeVi } from "@/lib/admin-finance-insights";
import { toBigIntOrZero } from "@/lib/formatters";

type PacingStatus =
  | "OVER_BUDGET"
  | "OVER_PACING"
  | "UNDER_PACING"
  | "ON_TRACK"
  | "NO_SPEND"
  | "SCHEDULED"
  | "ENDED";

type PacingLifecycle = "SCHEDULED" | "RUNNING" | "ENDED";
type AlertSeverity = "CRITICAL" | "WARNING" | "INFO";
type AlertCode = "OVER_BUDGET" | "OVER_PACING" | "NO_SPEND" | "UNDER_PACING" | "LOW_ROAS";

type PacingCampaign = {
  id: string;
  code: string;
  name: string;
  channel: string;
  objective: string;
  status: string;
  startsAt: string;
  endsAt: string;
  budgetVnd: string;
  spendVnd: string;
  remainingBudgetVnd: string;
  attributedValueVnd: string;
  roas: number | null;
  funnel: {
    sent: number;
    opened: number;
    clicked: number;
    subscribed: number;
    converted: number;
  };
  ctr: number;
  cvr: number;
  lifecycle: PacingLifecycle;
  totalDays: number;
  timeProgressBps: number;
  daysRemaining: number;
  spendProgressBps: number;
  expectedSpendVnd: string;
  pacingDeltaVnd: string;
  pacingGapBps: number;
  projectedSpendVnd: string;
  projectedOverrunVnd: string;
  projectedRoas: number | null;
  projectedRemainingVnd: string;
  pacingStatus: PacingStatus;
  budgeted: boolean;
};

type PacingAlert = {
  code: AlertCode;
  severity: AlertSeverity;
  campaignId: string;
  campaignCode: string;
  campaignName: string;
  message: string;
  budgetVnd: string;
  spendVnd: string;
  expectedSpendVnd: string;
  attributedValueVnd: string;
  pacingGapBps: number;
  spendProgressBps: number;
  timeProgressBps: number;
  roas: number | null;
};

type PacingSuggestion = {
  fromCampaignId: string;
  fromCode: string;
  fromName: string;
  toCampaignId: string;
  toCode: string;
  toName: string;
  amountVnd: string;
  sourceGapBps: number;
  targetRoas: number;
  reason: string;
};

type PacingDailyPoint = {
  date: string;
  spendVnd: string;
  attributedValueVnd: string;
  conversions: number;
};

type PacingSummary = {
  totalCampaigns: number;
  totalBudgetVnd: string;
  totalSpendVnd: string;
  totalRemainingBudgetVnd: string;
  totalAttributedValueVnd: string;
  blendedRoas: number | null;
  totalProjectedSpendVnd: string;
  totalProjectedOverrunVnd: string;
  pacingCounts: Record<PacingStatus, number>;
  activeRunningCount: number;
  alertCount: number;
};

type PacingReport = {
  asOf: string;
  truncated: boolean;
  truncation: { campaigns: boolean; batches: boolean; dailySeries: boolean };
  definitions: Record<string, string>;
  summary: PacingSummary;
  campaigns: PacingCampaign[];
  alerts: PacingAlert[];
  suggestions: PacingSuggestion[];
  dailySeries: PacingDailyPoint[];
};

const token = () => localStorage.getItem(STORAGE_KEYS.token);

const PACING_STATUS_STYLE: Record<PacingStatus, { label: string; color: string }> = {
  OVER_BUDGET: { label: "Vượt ngân sách", color: "#ffb4ab" },
  OVER_PACING: { label: "Chi nhanh", color: "#fbbf24" },
  UNDER_PACING: { label: "Chi chậm", color: "#22d3ee" },
  ON_TRACK: { label: "Đúng nhịp", color: "#34d399" },
  NO_SPEND: { label: "Chưa chi", color: "#fbbf24" },
  SCHEDULED: { label: "Sắp chạy", color: "#8c8fff" },
  ENDED: { label: "Kết thúc", color: "#c0c7d4" },
};

const SEVERITY_STYLE: Record<AlertSeverity, { label: string; color: string }> = {
  CRITICAL: { label: "Nghiêm trọng", color: "#ffb4ab" },
  WARNING: { label: "Cảnh báo", color: "#fbbf24" },
  INFO: { label: "Thông tin", color: "#22d3ee" },
};

const LIFECYCLE_LABEL: Record<PacingLifecycle, string> = {
  SCHEDULED: "Sắp chạy",
  RUNNING: "Đang chạy",
  ENDED: "Đã kết thúc",
};

const DEFINITION_LABELS: Record<string, string> = {
  asOf: "Mốc đánh giá",
  pacing: "Nhịp chi tiêu",
  status: "Xếp loại nhịp",
  projection: "Dự báo cuối kỳ",
  roas: "ROAS & batch",
  alerts: "Cảnh báo",
  suggestions: "Đề xuất điều chuyển",
  dailySeries: "Chuỗi 14 ngày",
  bounds: "Giới hạn dữ liệu",
};

function signedBps(value: number): string {
  return `${value > 0 ? "+" : ""}${value} bps`;
}

function signedVnd(value: string): string {
  const formatted = formatVnd(value);
  return value.startsWith("-") ? formatted : `+${formatted}`;
}

function percentLabel(bps: number): string {
  return `${(bps / 100).toFixed(1)}%`;
}

function hasPositiveVnd(value: string): boolean {
  return /^\d+$/.test(value) && BigInt(value) > 0n;
}

function sumVnd(values: string[]): string {
  return values
    .reduce((total, value) => total + (/^-?\d+$/.test(value) ? BigInt(value) : 0n), 0n)
    .toString();
}

function vndBigInt(value: string): bigint {
  return /^-?\d+$/.test(value) ? BigInt(value) : 0n;
}

function compareVndDesc(a: string, b: string): number {
  const left = vndBigInt(a);
  const right = vndBigInt(b);
  return left === right ? 0 : left > right ? -1 : 1;
}

function maxVndBig(...values: string[]): bigint {
  return values.reduce((max, value) => {
    const current = vndBigInt(value);
    return current > max ? current : max;
  }, 0n);
}

function PillChip({ label, color }: { label: string; color: string }) {
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold leading-4"
      style={{ color, backgroundColor: `${color}1a`, borderColor: `${color}40` }}
    >
      <span aria-hidden className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: color }} />
      {label}
    </span>
  );
}

function ProgressBar({ value, color, label }: { value: number; color: string; label: string }) {
  const width = Math.max(0, Math.min(100, value / 100));
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 min-w-[80px] flex-1 overflow-hidden rounded-full bg-white/10" aria-hidden>
        <div className="h-full rounded-full" style={{ width: `${width}%`, backgroundColor: color }} />
      </div>
      <span className="w-20 shrink-0 text-right text-[11px] tabular-nums text-[#8a919e]">{label}</span>
    </div>
  );
}

export default function AdminMarketingPacingPage() {
  const [asOfInput, setAsOfInput] = useState("");
  const [appliedAt, setAppliedAt] = useState("");
  const [report, setReport] = useState<PacingReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");

  const fetchReport = useCallback(async (atIso: string) => {
    setLoading(true);
    setError("");
    try {
      const query = atIso ? `?at=${encodeURIComponent(atIso)}` : "";
      const data = await apiFetch<PacingReport>(`/admin/marketing/pacing${query}`, { token: token() });
      setReport(data);
    } catch (e) {
      setReport(null);
      setError(apiErrorMessageVi(e));
    } finally {
      setLoading(false);
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void fetchReport(appliedAt);
  }, [fetchReport, appliedAt]);

  function applyFilters() {
    const trimmed = asOfInput.trim();
    if (!trimmed) {
      setError("");
      setAppliedAt("");
      if (!appliedAt) void fetchReport("");
      return;
    }
    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) {
      setError("Mốc thời gian không hợp lệ. Vui lòng chọn ngày giờ hợp lệ.");
      return;
    }
    setError("");
    setAppliedAt(parsed.toISOString());
  }

  function resetFilters() {
    setAsOfInput("");
    setError("");
    setAppliedAt("");
    if (!appliedAt) void fetchReport("");
  }

  const summary = report?.summary;
  const campaigns = report?.campaigns ?? [];
  const alerts = report?.alerts ?? [];
  const suggestions = report?.suggestions ?? [];
  const dailySeries = report?.dailySeries ?? [];
  const csvPath = `/admin/reports/marketing-pacing.csv${appliedAt ? `?at=${encodeURIComponent(appliedAt)}` : ""}`;

  const offTrackCount = summary
    ? summary.pacingCounts.OVER_BUDGET +
      summary.pacingCounts.OVER_PACING +
      summary.pacingCounts.UNDER_PACING +
      summary.pacingCounts.NO_SPEND
    : 0;

  const budgetBig = summary ? toBigIntOrZero(summary.totalBudgetVnd) : 0n;
  const spendBig = summary ? toBigIntOrZero(summary.totalSpendVnd) : 0n;
  const spentShareText =
    budgetBig > 0n
      ? `${(Number((spendBig * 10_000n) / budgetBig) / 100).toLocaleString("vi-VN", { maximumFractionDigits: 1 })}% ngân sách`
      : spendBig > 0n
        ? "Ngân sách 0 · đã chi"
        : "0% ngân sách";

  const campaignColumns: TableProps<PacingCampaign>["columns"] = [
    {
      title: "Chiến dịch",
      key: "campaign",
      width: 240,
      render: (_, row) => (
        <div className="min-w-[200px]">
          <div className="font-semibold">{row.name}</div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-[#8a919e]">
            <span className="font-mono">{row.code}</span>
            <span>·</span>
            <span>{row.channel}</span>
            <span>·</span>
            <span>{row.objective}</span>
            <StatusDotChip status={row.status} />
          </div>
        </div>
      ),
    },
    {
      title: "Ngân sách & chi",
      key: "budget",
      width: 280,
      render: (_, row) => {
        const spendColor =
          row.pacingStatus === "OVER_BUDGET"
            ? "#ffb4ab"
            : row.pacingGapBps >= 1500
              ? "#fbbf24"
              : "#3b9dff";
        if (!row.budgeted) {
          return (
            <div className="min-w-[230px] space-y-1.5">
              <div className="flex items-baseline justify-between gap-2 text-xs">
                <span className="tabular-nums font-semibold">{formatVnd(row.spendVnd)}</span>
                <span className="text-[11px] text-[#8a919e]">đã chi</span>
              </div>
              <div className="text-[11px] text-[#8a919e]">Chưa đặt ngân sách</div>
              <ProgressBar value={row.timeProgressBps} color="#22d3ee" label={`TG ${percentLabel(row.timeProgressBps)}`} />
            </div>
          );
        }
        return (
          <div className="min-w-[230px] space-y-1.5">
            <div className="flex items-baseline justify-between gap-2 text-xs">
              <span className="tabular-nums font-semibold">{formatVnd(row.spendVnd)}</span>
              <span className="text-[11px] text-[#8a919e]">/ {formatVnd(row.budgetVnd)}</span>
            </div>
            <ProgressBar value={row.spendProgressBps} color={spendColor} label={`Chi ${percentLabel(row.spendProgressBps)}`} />
            <ProgressBar value={row.timeProgressBps} color="#22d3ee" label={`TG ${percentLabel(row.timeProgressBps)}`} />
            <div className="text-[11px] text-[#8a919e]">Còn lại {formatVnd(row.remainingBudgetVnd)}</div>
          </div>
        );
      },
    },
    {
      title: "Nhịp",
      key: "pacing",
      width: 200,
      render: (_, row) => {
        const style = PACING_STATUS_STYLE[row.pacingStatus];
        return (
          <div className="min-w-[170px] space-y-1">
            <PillChip label={style.label} color={style.color} />
            <div className="text-[11px] tabular-nums text-[#8a919e]">
              Lệch {signedBps(row.pacingGapBps)} · dự kiến {formatVnd(row.expectedSpendVnd)}
            </div>
            <div className="text-[11px] tabular-nums text-[#8a919e]">Chênh {signedVnd(row.pacingDeltaVnd)}</div>
          </div>
        );
      },
    },
    {
      title: "Dự báo cuối kỳ",
      key: "projection",
      width: 190,
      render: (_, row) => (
        <div className="min-w-[150px]">
          <div className="tabular-nums font-semibold">{formatVnd(row.projectedSpendVnd)}</div>
          {hasPositiveVnd(row.projectedOverrunVnd) ? (
            <div className="text-[11px] text-[#ffb4ab]">Vượt {formatVnd(row.projectedOverrunVnd)}</div>
          ) : (
            <div className="text-[11px] text-[#8a919e]">Trong ngân sách</div>
          )}
          <div className="text-[11px] text-[#8a919e]">
            ROAS dự báo {row.projectedRoas === null ? "—" : row.projectedRoas.toFixed(2)}
          </div>
        </div>
      ),
    },
    {
      title: "ROAS",
      key: "roas",
      width: 150,
      align: "right",
      render: (_, row) => (
        <div>
          <div className={`tabular-nums font-semibold ${row.roas !== null && row.roas < 1 ? "text-[#ffb4ab]" : ""}`}>
            {row.roas === null ? "—" : row.roas.toFixed(2)}
          </div>
          <div className="text-[11px] text-[#8a919e]">{formatVnd(row.attributedValueVnd)}</div>
          {row.roas !== null && row.roas < 1 ? <div className="text-[11px] text-[#fbbf24]">Dưới hòa vốn</div> : null}
        </div>
      ),
    },
    {
      title: "Phễu",
      key: "funnel",
      width: 210,
      render: (_, row) => (
        <div className="min-w-[190px] text-[11px] leading-5 text-[#8a919e]">
          <div className="tabular-nums text-[#e2e8f0]">
            {formatCount(row.funnel.sent)} gửi · {formatCount(row.funnel.clicked)} nhấp · {formatCount(row.funnel.converted)} chuyển đổi
          </div>
          <div>
            Mở {formatCount(row.funnel.opened)} · Đăng ký {formatCount(row.funnel.subscribed)}
          </div>
          <div>
            CTR {row.ctr.toFixed(2)}% · CVR {row.cvr.toFixed(2)}%
          </div>
        </div>
      ),
    },
    {
      title: "Thời gian",
      key: "time",
      width: 190,
      render: (_, row) => (
        <div className="min-w-[160px]">
          <div className="text-xs font-medium">{LIFECYCLE_LABEL[row.lifecycle] ?? row.lifecycle}</div>
          <div className="text-[11px] text-[#8a919e]">
            {row.lifecycle === "RUNNING"
              ? `Còn ${formatCount(row.daysRemaining)} ngày`
              : row.lifecycle === "SCHEDULED"
                ? `Kỳ ${formatCount(row.totalDays)} ngày`
                : "Đã kết thúc"}
          </div>
          <div className="text-[11px] text-[#8a919e]">
            {shortDateTimeVi(row.startsAt)} → {shortDateTimeVi(row.endsAt)}
          </div>
        </div>
      ),
    },
  ];

  const suggestionColumns: TableProps<PacingSuggestion>["columns"] = [
    {
      title: "Nguồn (giảm chi)",
      key: "from",
      width: 230,
      render: (_, row) => (
        <div>
          <div className="font-semibold">{row.fromName}</div>
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#8a919e]">
            <span className="font-mono">{row.fromCode}</span>
            <span className="tabular-nums">Lệch {signedBps(row.sourceGapBps)}</span>
          </div>
        </div>
      ),
    },
    {
      title: "Đích (tăng chi)",
      key: "to",
      width: 230,
      render: (_, row) => (
        <div>
          <div className="font-semibold">{row.toName}</div>
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#8a919e]">
            <span className="font-mono">{row.toCode}</span>
            <span className="tabular-nums">ROAS {row.targetRoas.toFixed(2)}</span>
          </div>
        </div>
      ),
    },
    {
      title: "Số tiền đề xuất",
      key: "amount",
      width: 160,
      align: "right",
      render: (_, row) => <span className="tabular-nums font-semibold text-[#34d399]">{formatVnd(row.amountVnd)}</span>,
    },
    {
      title: "Lý do",
      key: "reason",
      render: (_, row) => <span className="text-xs leading-5 text-[#c0c7d4]">{row.reason}</span>,
    },
  ];

  const dailyColumns: TableProps<PacingDailyPoint>["columns"] = [
    {
      title: "Ngày (UTC)",
      dataIndex: "date",
      key: "date",
      width: 130,
      render: (value: string) => <span className="tabular-nums">{value.split("-").reverse().join("/")}</span>,
    },
    {
      title: "Chi tiêu",
      dataIndex: "spendVnd",
      key: "spendVnd",
      align: "right",
      render: (value: string) => <span className="tabular-nums">{formatVnd(value)}</span>,
    },
    {
      title: "Giá trị chuyển đổi",
      dataIndex: "attributedValueVnd",
      key: "attributedValueVnd",
      align: "right",
      render: (value: string) => <span className="tabular-nums">{formatVnd(value)}</span>,
    },
    {
      title: "Chuyển đổi",
      dataIndex: "conversions",
      key: "conversions",
      width: 110,
      align: "right",
      render: (value: number) => <span className="tabular-nums font-semibold">{formatCount(value)}</span>,
    },
  ];

  const dailySpendTotal = sumVnd(dailySeries.map((point) => point.spendVnd));
  const dailyAttributedTotal = sumVnd(dailySeries.map((point) => point.attributedValueVnd));
  const dailyConversionsTotal = dailySeries.reduce((total, point) => total + point.conversions, 0);

  const truncatedParts = report
    ? [
        report.truncation.campaigns ? "chiến dịch (tối đa 500)" : null,
        report.truncation.batches ? "sự kiện batch (tối đa 5.000)" : null,
        report.truncation.dailySeries ? "sự kiện chuỗi ngày (tối đa 10.000)" : null,
      ].filter((part): part is string => Boolean(part))
    : [];

  const campaignChartRows = [...campaigns]
    .sort((a, b) => {
      const left = maxVndBig(a.budgetVnd, a.spendVnd);
      const right = maxVndBig(b.budgetVnd, b.spendVnd);
      return left === right ? 0 : left > right ? -1 : 1;
    })
    .slice(0, 8);
  const campaignChartBuckets = campaignChartRows.map((row) => row.code);
  const campaignChartSeries = [
    {
      label: "Ngân sách",
      color: CHART_COLORS.blue,
      values: campaignChartRows.map((row) => toChartNumber(row.budgetVnd)),
    },
    {
      label: "Đã chi",
      color: CHART_COLORS.cyan,
      values: campaignChartRows.map((row) => toChartNumber(row.spendVnd)),
    },
    {
      label: "Dự báo cuối kỳ",
      color: CHART_COLORS.purple,
      values: campaignChartRows.map((row) => toChartNumber(row.projectedSpendVnd)),
    },
  ];
  const spendProgressItems = [...campaigns]
    .filter((row) => row.budgeted)
    .sort((a, b) => b.spendProgressBps - a.spendProgressBps)
    .slice(0, 10)
    .map((row) => {
      const style = PACING_STATUS_STYLE[row.pacingStatus] ?? { label: row.pacingStatus, color: CHART_COLORS.blue };
      return {
        label: `${row.name} (${row.code})`,
        value: row.spendProgressBps,
        formatted: `${percentLabel(row.spendProgressBps)} ngân sách`,
        color: style.color,
        secondary: `Đã chi ${formatVnd(row.spendVnd)} / ${formatVnd(row.budgetVnd)} · còn ${formatVnd(
          row.remainingBudgetVnd,
        )} · ${style.label}`,
      };
    });
  const projectedOverrunItems = [...campaigns]
    .filter((row) => hasPositiveVnd(row.projectedOverrunVnd))
    .sort((a, b) => compareVndDesc(a.projectedOverrunVnd, b.projectedOverrunVnd))
    .slice(0, 10)
    .map((row) => ({
      label: `${row.name} (${row.code})`,
      value: toChartNumber(row.projectedOverrunVnd),
      formatted: formatVnd(row.projectedOverrunVnd),
      color:
        row.pacingStatus === "OVER_BUDGET" ? CHART_COLORS.rose : PACING_STATUS_STYLE[row.pacingStatus]?.color ?? CHART_COLORS.amber,
      secondary: `Dự kiến chi ${formatVnd(row.projectedSpendVnd)} · ngân sách ${formatVnd(row.budgetVnd)}`,
    }));
  const pacingStatusDonut = (
    [
      "OVER_BUDGET",
      "OVER_PACING",
      "UNDER_PACING",
      "ON_TRACK",
      "NO_SPEND",
      "SCHEDULED",
      "ENDED",
    ] as PacingStatus[]
  )
    .map((status) => {
      const style = PACING_STATUS_STYLE[status] ?? { label: status, color: CHART_COLORS.slate };
      const count = summary?.pacingCounts?.[status] ?? 0;
      return {
        label: style.label,
        value: count,
        formatted: `${formatCount(count)} chiến dịch`,
        color: style.color,
      };
    })
    .filter((entry) => entry.value > 0);
  const roasCampaigns = campaigns.filter(
    (row): row is PacingCampaign & { roas: number } => typeof row.roas === "number" && Number.isFinite(row.roas),
  );
  const roasRankingItems = [...roasCampaigns]
    .sort((a, b) => b.roas - a.roas)
    .slice(0, 10)
    .map((row) => ({
      label: `${row.name} (${row.code})`,
      value: row.roas,
      formatted: `${row.roas.toFixed(2)}x`,
      color: row.roas < 1 ? CHART_COLORS.rose : CHART_COLORS.green,
      secondary: `Chi ${formatVnd(row.spendVnd)} · giá trị ${formatVnd(
        row.attributedValueVnd,
      )} · dự báo ${row.projectedRoas === null ? "—" : row.projectedRoas.toFixed(2)}x`,
    }));
  const dailyBuckets = dailySeries.map((point) => point.date);
  const dailySpendValues = dailySeries.map((point) => toChartNumber(point.spendVnd));
  const dailyAttributedValues = dailySeries.map((point) => toChartNumber(point.attributedValueVnd));
  const dailyConversionValues = dailySeries.map((point) => Number(point.conversions ?? 0));
  const dailySpendSeries = [
    {
      label: "Chi tiêu",
      color: CHART_COLORS.blue,
      values: dailySpendValues,
    },
    {
      label: "Giá trị chuyển đổi",
      color: CHART_COLORS.green,
      values: dailyAttributedValues,
    },
  ];
  const pacingAlertDonut = [
    { key: "CRITICAL" as AlertSeverity, label: SEVERITY_STYLE.CRITICAL.label, color: SEVERITY_STYLE.CRITICAL.color },
    { key: "WARNING" as AlertSeverity, label: SEVERITY_STYLE.WARNING.label, color: SEVERITY_STYLE.WARNING.color },
    { key: "INFO" as AlertSeverity, label: SEVERITY_STYLE.INFO.label, color: SEVERITY_STYLE.INFO.color },
  ]
    .map((meta) => ({
      label: meta.label,
      color: meta.color,
      value: alerts.filter((alert) => alert.severity === meta.key).length,
    }))
    .filter((entry) => entry.value > 0);
  const suggestionTotal = sumVnd(suggestions.map((row) => row.amountVnd));
  const suggestionItems = [...suggestions]
    .sort((a, b) => compareVndDesc(a.amountVnd, b.amountVnd))
    .slice(0, 10)
    .map((row) => ({
    label: `${row.fromCode} → ${row.toCode}`,
    value: toChartNumber(row.amountVnd),
    formatted: formatVnd(row.amountVnd),
    color: CHART_COLORS.green,
    secondary: `${row.fromName} → ${row.toName} · ROAS đích ${row.targetRoas.toFixed(2)} · lệch nguồn ${signedBps(
      row.sourceGapBps,
    )}`,
  }));
  const aiContext = `Mốc đánh giá: ${report ? shortDateTimeVi(report.asOf) : "hiện tại"}`;
  const aiContextNote =
    "Tín hiệu AI tổng hợp theo cửa sổ 30 ngày gần nhất; mốc đánh giá đang chọn chỉ là ngữ cảnh cho câu hỏi.";
  const aiPrompts = [
    "Chiến dịch nào đang vượt nhịp hoặc vượt ngân sách cần xử lý?",
    "Đề xuất điều chuyển ngân sách nào nên thực hiện trước?",
    "Vì sao blended ROAS thay đổi và nên cắt chi ở đâu?",
    "Chiến dịch nào chi chậm nên tăng hoặc dừng?",
    "Dự báo vượt ngân sách cuối kỳ đến từ chiến dịch nào?",
    "Cảnh báo nhịp ngân sách nào nghiêm trọng nhất?",
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Typography.Title level={2} style={{ margin: 0 }}>
            Nhịp ngân sách tiếp thị
          </Typography.Title>
          {report ? (
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              Tính đến {shortDateTimeVi(report.asOf)}
            </Typography.Text>
          ) : null}
        </div>
        <Space wrap>
          <CsvDownloadButton path={csvPath} label="Tải CSV" />
        </Space>
      </div>

      <Card size="small">
        <Form layout="vertical" className="flex flex-wrap gap-3" onFinish={applyFilters}>
          <Form.Item label="Mốc đánh giá (asOf)" style={{ marginBottom: 0 }}>
            <Input
              aria-label="Mốc đánh giá nhịp ngân sách"
              type="datetime-local"
              value={asOfInput}
              onChange={(event) => setAsOfInput(event.target.value)}
              style={{ width: 220 }}
            />
          </Form.Item>
          <Form.Item label=" " colon={false} style={{ marginBottom: 0 }}>
            <Space wrap>
              <Button type="primary" htmlType="submit" loading={loading}>
                Áp dụng
              </Button>
              <Button htmlType="button" onClick={resetFilters}>
                Đặt lại
              </Button>
              <Button
                htmlType="button"
                icon={<ReloadOutlined />}
                loading={loading}
                onClick={() => void fetchReport(appliedAt)}
              >
                Làm mới
              </Button>
            </Space>
          </Form.Item>
        </Form>
        <Typography.Paragraph type="secondary" style={{ marginTop: 8, marginBottom: 0, fontSize: 12 }}>
          Để trống để dùng thời điểm hiện tại; múi giờ được chuẩn hóa về ISO-8601 (UTC).
        </Typography.Paragraph>
      </Card>

      {error ? (
        <Alert
          type="error"
          showIcon
          title={error}
          closable
          onClose={() => setError("")}
          action={
            <Button
              size="small"
              className="min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC]"
              onClick={() => void fetchReport(appliedAt)}
            >
              Thử lại
            </Button>
          }
        />
      ) : null}

      <AdminAiInsightPanel
        role="ADMIN"
        title="Phân tích bằng AI · Nhịp ngân sách tiếp thị"
        context={aiContext}
        contextNote={aiContextNote}
        prompts={aiPrompts}
        placeholder="Hỏi về nhịp ngân sách, ROAS, dự báo vượt ngân sách hoặc điều chuyển…"
      />

      {report?.truncated ? (
        <Alert
          type="warning"
          showIcon
          title="Dữ liệu đã được giới hạn"
          description={`Một phần dữ liệu bị cắt theo giới hạn: ${truncatedParts.join(", ")}.`}
        />
      ) : null}

      {!report && loading ? (
        <>
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-hidden="true">
            {Array.from({ length: 6 }, (_, index) => (
              <KpiCard key={index} title="" value="" loading />
            ))}
          </section>
          <Skeleton active title={false} paragraph={{ rows: 8 }} />
        </>
      ) : report && summary ? (
        <>
          <Card title={`Cảnh báo nhịp ngân sách (${formatCount(alerts.length)})`} size="small">
            {alerts.length === 0 ? (
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                Không có cảnh báo nhịp ngân sách.
              </Typography.Text>
            ) : (
              <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_260px]">
                <ul className="m-0 list-none space-y-2 p-0">
                  {alerts.map((alert, index) => {
                    const severity = SEVERITY_STYLE[alert.severity] ?? { label: alert.severity, color: "#c0c7d4" };
                    return (
                      <li
                        key={`${alert.campaignId}-${alert.code}-${index}`}
                        className="flex flex-wrap items-start gap-2 rounded-lg border border-white/10 p-2.5"
                      >
                        <PillChip label={severity.label} color={severity.color} />
                        <span className="rounded bg-white/5 px-1.5 py-0.5 font-mono text-[11px] text-[#c0c7d4]">
                          {alert.campaignCode}
                        </span>
                        <span className="min-w-[220px] flex-1 text-xs leading-5 text-[#e2e8f0]">{alert.message}</span>
                      </li>
                    );
                  })}
                </ul>
                <div role="group" aria-label="Phân bố cảnh báo nhịp ngân sách theo mức độ">
                  <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 8 }}>
                    Mức độ cảnh báo
                  </Typography.Title>
                  <DonutChart
                    title="Phân bố cảnh báo nhịp ngân sách theo mức độ"
                    ariaLabel="Số cảnh báo nhịp ngân sách theo mức độ nghiêm trọng"
                    data={pacingAlertDonut}
                    centerLabel="Cảnh báo"
                    formatValue={(value) => `${formatCount(value)} cảnh báo`}
                    emptyTitle="Không có cảnh báo"
                    emptyHint="Không có cảnh báo nhịp ngân sách tại mốc đánh giá."
                  />
                </div>
              </div>
            )}
          </Card>

          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <KpiCard
              title="Tổng ngân sách"
              value={formatVnd(summary.totalBudgetVnd)}
              meta={`${formatCount(summary.totalCampaigns)} chiến dịch`}
            />
            <KpiCard
              title="Đã chi"
              value={formatVnd(summary.totalSpendVnd)}
              meta={`${spentShareText} · còn ${formatVnd(summary.totalRemainingBudgetVnd)}`}
              sparklineValues={dailySpendValues}
              sparkColor={CHART_COLORS.blue}
            />
            <KpiCard
              title="Dự báo chi cuối kỳ"
              value={formatVnd(summary.totalProjectedSpendVnd)}
              meta={`Giá trị chuyển đổi ${formatVnd(summary.totalAttributedValueVnd)}`}
            />
            <KpiCard
              title="Dự báo vượt ngân sách"
              value={formatVnd(summary.totalProjectedOverrunVnd)}
              meta={
                summary.totalProjectedOverrunVnd === "0"
                  ? "Trong kế hoạch ngân sách"
                  : "Cần điều chỉnh ngân sách hoặc nhịp chi"
              }
            />
            <KpiCard
              title="Blended ROAS"
              value={summary.blendedRoas === null ? "—" : summary.blendedRoas.toFixed(2)}
              meta={
                summary.blendedRoas === null
                  ? "Chưa có chi tiêu"
                  : `Trên ${formatVnd(summary.totalSpendVnd)} đã chi`
              }
            />
            <KpiCard
              title="Chiến dịch lệch nhịp"
              value={formatCount(offTrackCount)}
              meta={`${formatCount(summary.alertCount)} cảnh báo · ${formatCount(summary.activeRunningCount)} đang chạy`}
            />
          </section>

          <Card title="Ngân sách vs chi tiêu theo chiến dịch" size="small">
            <div className="grid gap-6 lg:grid-cols-2">
              <div role="group" aria-label="Biểu đồ ngân sách, chi tiêu và dự báo cuối kỳ">
                <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 10 }}>
                  Ngân sách, đã chi và dự báo
                </Typography.Title>
                <GroupedBarChart
                  title="Ngân sách, chi tiêu và dự báo cuối kỳ"
                  ariaLabel="So sánh ngân sách, chi tiêu thực tế và dự báo cuối kỳ của các chiến dịch lớn"
                  buckets={campaignChartBuckets}
                  series={campaignChartSeries}
                  formatValue={formatVnd}
                  formatAxis={formatCompactNumber}
                  height={260}
                  emptyTitle="Chưa có chiến dịch để so sánh ngân sách"
                  emptyHint="Chiến dịch có ngân sách hoặc chi tiêu sẽ hiển thị tại đây."
                />
              </div>
              <div role="group" aria-label="Tiến độ chi ngân sách theo chiến dịch">
                <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 10 }}>
                  Tiến độ chi ngân sách
                </Typography.Title>
                <RankingBar
                  title="Tiến độ chi ngân sách theo chiến dịch"
                  ariaLabel="Xếp hạng chiến dịch theo tỷ lệ ngân sách đã chi"
                  items={spendProgressItems}
                  formatValue={(value) => `${percentLabel(value)} ngân sách`}
                  maxItems={10}
                  emptyTitle="Chưa có chiến dịch có ngân sách"
                  emptyHint="Chiến dịch có ngân sách sẽ hiển thị tiến độ chi tại đây."
                />
              </div>
            </div>
          </Card>

          <Card title="Trạng thái nhịp &amp; dự báo vượt ngân sách" size="small">
            <div className="grid gap-6 lg:grid-cols-2">
              <div role="group" aria-label="Cơ cấu trạng thái nhịp ngân sách">
                <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 10 }}>
                  Trạng thái nhịp ngân sách
                </Typography.Title>
                <DonutChart
                  title="Cơ cấu trạng thái nhịp ngân sách"
                  ariaLabel="Tỷ trọng chiến dịch theo trạng thái nhịp ngân sách"
                  data={pacingStatusDonut}
                  centerLabel="Chiến dịch"
                  totalFormatted={`${formatCount(summary.totalCampaigns)} chiến dịch`}
                  formatValue={(value) => `${formatCount(value)} chiến dịch`}
                  emptyTitle="Chưa có chiến dịch để phân loại nhịp"
                  emptyHint="Chiến dịch tại mốc đánh giá sẽ được xếp loại theo nhịp ngân sách."
                />
              </div>
              <div role="group" aria-label="Dự báo vượt ngân sách theo chiến dịch">
                <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 10 }}>
                  Dự báo vượt ngân sách
                </Typography.Title>
                <RankingBar
                  title="Dự báo vượt ngân sách theo chiến dịch"
                  ariaLabel="Xếp hạng chiến dịch theo số tiền dự kiến vượt ngân sách"
                  items={projectedOverrunItems}
                  formatValue={formatVnd}
                  maxItems={10}
                  emptyTitle="Không có chiến dịch dự kiến vượt ngân sách"
                  emptyHint="Tất cả chiến dịch có ngân sách đều được dự báo nằm trong ngân sách tại mốc này."
                />
              </div>
            </div>
          </Card>

          <Card title="Xếp hạng ROAS theo chiến dịch" size="small">
            <RankingBar
              title="Xếp hạng ROAS theo chiến dịch"
              ariaLabel="Xếp hạng chiến dịch theo ROAS thực tế"
              items={roasRankingItems}
              formatValue={(value) => `${value.toFixed(2)}x`}
              maxItems={10}
              emptyTitle="Chưa có ROAS để xếp hạng"
              emptyHint="Chiến dịch có chi tiêu và giá trị chuyển đổi sẽ xuất hiện tại đây."
            />
          </Card>

          <Card
            title="Chiến dịch theo nhịp ngân sách"
            size="small"
            extra={
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                {`Tổng hợp ${formatCount(summary.totalCampaigns)} chiến dịch · ${formatCount(summary.activeRunningCount)} đang chạy`}
              </Typography.Text>
            }
          >
            <Table<PacingCampaign>
              size="small"
              rowKey="id"
              loading={loading}
              dataSource={campaigns}
              columns={campaignColumns}
              pagination={{ pageSize: 20, hideOnSinglePage: true }}
              scroll={{ x: 1460 }}
              locale={{
                emptyText: (
                  <TableEmpty
                    title="Chưa có chiến dịch nào"
                    hint="Không có chiến dịch tiếp thị phù hợp tại mốc đánh giá đã chọn."
                  />
                ),
              }}
            />
          </Card>

          <Card title="Đề xuất điều chuyển ngân sách" size="small">
            <div role="group" aria-label="Trực quan đề xuất điều chuyển ngân sách" className="mb-5">
              <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 10 }}>
                Trực quan điều chuyển
              </Typography.Title>
              <RankingBar
                title="Đề xuất điều chuyển ngân sách"
                ariaLabel="Xếp hạng đề xuất điều chuyển ngân sách theo số tiền"
                items={suggestionItems}
                formatValue={formatVnd}
                maxItems={10}
                showShare
                shareTotal={toChartNumber(suggestionTotal)}
                emptyTitle="Không có đề xuất điều chuyển"
                emptyHint="Cần ít nhất một chiến dịch chi chậm/chưa chi và một chiến dịch đúng nhịp còn dư địa ngân sách."
              />
            </div>
            <Table<PacingSuggestion>
              size="small"
              rowKey="fromCampaignId"
              loading={loading}
              dataSource={suggestions}
              columns={suggestionColumns}
              pagination={false}
              scroll={{ x: 820 }}
              locale={{
                emptyText: (
                  <TableEmpty
                    title="Không có đề xuất điều chuyển"
                    hint="Cần ít nhất một chiến dịch chi chậm/chưa chi và một chiến dịch đúng nhịp còn dư địa ngân sách."
                  />
                ),
              }}
            />
          </Card>

          <Card
            title="Chuỗi 14 ngày: chi tiêu vs giá trị chuyển đổi"
            size="small"
            extra={
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                {`Chi ${formatVnd(dailySpendTotal)} · Giá trị ${formatVnd(dailyAttributedTotal)} · ${formatCount(dailyConversionsTotal)} chuyển đổi`}
              </Typography.Text>
            }
          >
            <div className="grid gap-6 lg:grid-cols-2">
              <div role="group" aria-label="Biểu đồ chi tiêu và giá trị chuyển đổi theo ngày">
                <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 10 }}>
                  Chi tiêu và giá trị chuyển đổi
                </Typography.Title>
                <GroupedBarChart
                  title="Chi tiêu và giá trị chuyển đổi theo ngày"
                  ariaLabel="So sánh chi tiêu và giá trị chuyển đổi theo từng ngày"
                  buckets={dailyBuckets}
                  series={dailySpendSeries}
                  formatValue={formatVnd}
                  formatAxis={formatCompactNumber}
                  height={250}
                  emptyTitle="Chưa có dữ liệu chuỗi ngày"
                  emptyHint="Chuỗi 14 ngày sẽ được lấp đầy 0 khi chưa phát sinh sự kiện."
                />
              </div>
              <div role="group" aria-label="Biểu đồ số chuyển đổi theo ngày">
                <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 10 }}>
                  Chuyển đổi theo ngày
                </Typography.Title>
                <TrendLineChart
                  title="Chuyển đổi theo ngày"
                  ariaLabel="Số lượng chuyển đổi theo từng ngày trong chuỗi 14 ngày"
                  buckets={dailyBuckets}
                  series={[
                    {
                      label: "Chuyển đổi",
                      color: CHART_COLORS.green,
                      values: dailyConversionValues,
                    },
                  ]}
                  formatValue={(value) => `${formatCount(value)} chuyển đổi`}
                  formatAxis={(value) => formatCount(value)}
                  height={250}
                  area
                  emptyTitle="Chưa có chuyển đổi trong chuỗi ngày"
                  emptyHint="Số chuyển đổi theo ngày sẽ hiển thị khi chiến dịch phát sinh chuyển đổi."
                />
              </div>
            </div>
            <Table<PacingDailyPoint>
              className="mt-3"
              size="small"
              rowKey="date"
              dataSource={dailySeries}
              columns={dailyColumns}
              pagination={false}
              scroll={{ x: 560 }}
              locale={{
                emptyText: <TableEmpty title="Chưa có dữ liệu chuỗi ngày" hint="Chuỗi 14 ngày sẽ được lấp đầy 0." />,
              }}
            />
          </Card>

          {Object.keys(report.definitions).length > 0 ? (
            <Card title="Công thức & định nghĩa" size="small">
              <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {Object.entries(report.definitions).map(([key, text]) => (
                  <div key={key} className="rounded-lg border border-white/10 p-3">
                    <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#c0c7d4]">
                      {DEFINITION_LABELS[key] ?? key}
                    </dt>
                    <dd className="mt-1 text-[11px] leading-5 text-[#8a919e]">{text}</dd>
                  </div>
                ))}
              </dl>
            </Card>
          ) : null}
        </>
      ) : loaded && !error ? (
        <Card size="small">
          <TableEmpty title="Chưa có dữ liệu nhịp ngân sách" hint="Chọn mốc đánh giá và bấm Áp dụng." />
        </Card>
      ) : null}
    </div>
  );
}
