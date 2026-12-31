"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Card, Form, Input, Segmented, Skeleton, Space, Table, Typography } from "antd";
import type { TableProps } from "antd";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { AdminAiInsightPanel } from "@/components/admin/AdminAiInsightPanel";
import { CsvDownloadButton } from "@/components/finance/CsvDownloadButton";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";
import { CockpitKpiCard as KpiCard } from "@/components/admin/cockpit/CockpitKpiCard";
import { CockpitRatioChip as RatioChip } from "@/components/admin/cockpit/CockpitRatioChip";
import { compactVnd } from "@/components/admin/cockpit/DarkTrendChart";
import { StatusDotChip } from "@/components/admin/cockpit/StatusDotChip";
import {
  DonutChart,
  GroupedBarChart,
  KpiCard as StatKpiCard,
  RankingBar,
  TrendLineChart,
  WaterfallChart,
} from "@/components/admin/AdminStatCharts";
import { CHART_COLORS, CHART_PALETTE, toChartNumber, type StatWaterfallStep } from "@/components/admin/AdminStatChartCore";
import { formatCount, formatVnd as vnd, shortDateTimeVi, sumVndStrings } from "@/lib/admin-finance-insights";
import {
  computeOwnerScenario,
  formatOwnerBps,
  ownerAlertCopy,
  ownerChannelLabel,
  type OwnerFinanceCampaignRow,
  type OwnerFinanceSummary,
} from "@/lib/owner-finance";

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0d1c2d]";

const token = () => localStorage.getItem(STORAGE_KEYS.token);

const todayIso = () => new Date().toISOString().slice(0, 10);
const toEndOfDayIso = (dateStr: string) =>
  dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? `${dateStr}T23:59:59.999Z` : dateStr;
const validDateInput = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);
const isReportWindowValid = (from: string, to: string) => validDateInput(from) && validDateInput(to) && from <= to;
const windowDays = (from: string, to: string) =>
  isReportWindowValid(from, to) ? (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 : 0;

type PresetKey = "30d" | "3m" | "12m";
const PERIOD_PRESETS: Array<{ key: PresetKey; label: string }> = [
  { key: "30d", label: "30 ngày" },
  { key: "3m", label: "3 tháng" },
  { key: "12m", label: "12 tháng" },
];

function presetRange(key: PresetKey): { from: string; to: string } {
  const to = new Date();
  const from = new Date();
  if (key === "30d") from.setDate(from.getDate() - 30);
  else if (key === "3m") from.setMonth(from.getMonth() - 3);
  else from.setDate(from.getDate() - 364);
  return { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) };
}

type PnlRow = { key: string; label: string; current: string; previous?: string | null; emphasis?: boolean };
type FlowRow = { key: string; label: string; value: string; note?: string };
type DealerRow = OwnerFinanceSummary["concentration"]["topDealers"][number];
type ModelRow = OwnerFinanceSummary["concentration"]["topModels"][number];

function signedNegative(value: string | null | undefined): boolean {
  return typeof value === "string" && value.trim().startsWith("-");
}

export default function AdminOwnerFinance() {
  const initial = presetRange("30d");
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [granularity, setGranularity] = useState<"DAILY" | "MONTHLY">("DAILY");
  const [summary, setSummary] = useState<OwnerFinanceSummary | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [growthPct, setGrowthPct] = useState("10");
  const [takeRatePct, setTakeRatePct] = useState("");
  const [plannedMarketing, setPlannedMarketing] = useState("");
  const [plannedReferral, setPlannedReferral] = useState("");
  const [targetProfit, setTargetProfit] = useState("0");

  useEffect(() => {
    if (isReportWindowValid(from, to) && granularity === "DAILY" && windowDays(from, to) > 92) {
      setGranularity("MONTHLY");
    }
  }, [from, to, granularity]);

  const load = useCallback(async () => {
    if (!isReportWindowValid(from, to)) return;
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ from, to: toEndOfDayIso(to), granularity });
      const result = await apiFetch<OwnerFinanceSummary>(`/admin/finance/owner?${params.toString()}`, { token: token() });
      setSummary(result);
    } catch (e) {
      setSummary(null);
      setError(apiErrorMessageVi(e));
    } finally {
      setLoading(false);
      setLoaded(true);
    }
  }, [from, to, granularity]);

  useEffect(() => {
    void load();
  }, [load]);

  const periodKey = summary ? `${summary.from}|${summary.to}|${summary.granularity}` : "";
  useEffect(() => {
    if (!summary) return;
    setTakeRatePct(String(Number((summary.pnl.takeRateBps / 100).toFixed(2))));
    setPlannedMarketing(summary.pnl.marketingSpendVnd);
    setPlannedReferral(summary.pnl.referralRewardCostVnd);
    setGrowthPct("10");
    setTargetProfit("0");
    // Snapshot the scenario defaults once per loaded report period.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [periodKey]);

  const activePreset = PERIOD_PRESETS.find(({ key }) => {
    const range = presetRange(key);
    return from === range.from && to === range.to;
  })?.key;

  const pnl = summary?.pnl;
  const previous = summary?.previous;
  const deltas = summary?.deltas;
  const cashFlow = summary?.cashFlow;
  const obligations = summary?.obligations;
  const breakEven = summary?.breakEven;
  const concentration = summary?.concentration;
  const campaigns = Array.isArray(summary?.campaigns) ? summary.campaigns : [];
  const series = Array.isArray(summary?.series) ? summary.series : [];
  const alerts = Array.isArray(summary?.alerts) ? summary.alerts : [];

  const takeRateNumber = Number(takeRatePct);
  const scenario = summary
    ? computeOwnerScenario({
        currentGmvVnd: summary.pnl.gmvVnd,
        takeRateBps: Number.isFinite(takeRateNumber) ? Math.round(takeRateNumber * 100) : 0,
        marketingSpendVnd: plannedMarketing,
        referralCostVnd: plannedReferral,
        growthPct: Number(growthPct) || 0,
        targetProfitVnd: targetProfit,
        avgOrderValueVnd: summary.pnl.avgOrderValueVnd,
      })
    : null;

  const seriesBuckets = series.map((row) => row.bucket);
  const ownerSeries = {
    gmv: series.map((row) => toChartNumber(row.gmvVnd)),
    netRevenue: series.map((row) => toChartNumber(row.netRevenueVnd)),
    commission: series.map((row) => toChartNumber(row.commissionVnd)),
    marketing: series.map((row) => toChartNumber(row.marketingSpendVnd)),
    referral: series.map((row) => toChartNumber(row.referralRewardCostVnd)),
    profit: series.map((row) => toChartNumber(row.operatingProfitVnd)),
    deposits: series.map((row) => toChartNumber(row.depositsVnd)),
    refunds: series.map((row) => toChartNumber(row.refundsVnd)),
    payouts: series.map((row) => toChartNumber(row.payoutsVnd)),
    netCashFlow: series.map(
      (row) => toChartNumber(row.depositsVnd) - toChartNumber(row.refundsVnd) - toChartNumber(row.payoutsVnd),
    ),
  };
  const ownerTrendSeries = [
    { label: "Doanh thu hoa hồng", color: CHART_COLORS.blue, values: ownerSeries.commission },
    { label: "Chi phí tiếp thị", color: CHART_COLORS.amber, values: ownerSeries.marketing },
    { label: "Thưởng giới thiệu", color: CHART_COLORS.purple, values: ownerSeries.referral },
    { label: "Lợi nhuận vận hành", color: CHART_COLORS.green, values: ownerSeries.profit },
  ];
  const ownerCashFlowSeries = [
    { label: "Cọc thu", color: CHART_COLORS.cyan, values: ownerSeries.deposits },
    { label: "Hoàn tiền", color: CHART_COLORS.rose, values: ownerSeries.refunds },
    { label: "Payout", color: CHART_COLORS.amber, values: ownerSeries.payouts },
  ];
  const costLabel = (value: string | null | undefined) =>
    toChartNumber(value ?? 0) > 0 ? `−${vnd(value ?? "0")}` : vnd(value ?? "0");
  const pnlWaterfallSteps: StatWaterfallStep[] = pnl
    ? [
        {
          label: "Hoa hồng",
          value: toChartNumber(pnl.commissionRevenueVnd),
          formatted: vnd(pnl.commissionRevenueVnd),
          kind: "delta",
        },
        {
          label: "Tiếp thị",
          value: -toChartNumber(pnl.marketingSpendVnd),
          formatted: costLabel(pnl.marketingSpendVnd),
          kind: "delta",
        },
        {
          label: "Giới thiệu",
          value: -toChartNumber(pnl.referralRewardCostVnd),
          formatted: costLabel(pnl.referralRewardCostVnd),
          kind: "delta",
        },
        {
          label: "Lợi nhuận",
          value: toChartNumber(pnl.operatingProfitVnd),
          formatted: vnd(pnl.operatingProfitVnd),
          kind: "total",
        },
      ]
    : [];
  const pnlComparisonBuckets = [
    "GMV",
    "Doanh thu thuần",
    "Hoa hồng",
    "Chi phí tiếp thị",
    "Thưởng giới thiệu",
    "Lợi nhuận vận hành",
  ];
  const pnlComparisonSeries =
    pnl && previous
      ? [
          {
            label: "Kỳ này",
            color: CHART_COLORS.blue,
            values: [
              toChartNumber(pnl.gmvVnd),
              toChartNumber(pnl.netRevenueVnd),
              toChartNumber(pnl.commissionRevenueVnd),
              toChartNumber(pnl.marketingSpendVnd),
              toChartNumber(pnl.referralRewardCostVnd),
              toChartNumber(pnl.operatingProfitVnd),
            ],
          },
          {
            label: "Kỳ trước",
            color: CHART_COLORS.slate,
            values: [
              toChartNumber(previous.gmvVnd),
              toChartNumber(previous.netRevenueVnd),
              toChartNumber(previous.commissionRevenueVnd),
              toChartNumber(previous.marketingSpendVnd),
              toChartNumber(previous.referralRewardCostVnd),
              toChartNumber(previous.operatingProfitVnd),
            ],
          },
        ]
      : [];
  const expenseDonut = pnl
    ? [
        {
          label: "Chi phí tiếp thị",
          value: toChartNumber(pnl.marketingSpendVnd),
          formatted: vnd(pnl.marketingSpendVnd),
          color: CHART_COLORS.amber,
        },
        {
          label: "Thưởng giới thiệu",
          value: toChartNumber(pnl.referralRewardCostVnd),
          formatted: vnd(pnl.referralRewardCostVnd),
          color: CHART_COLORS.purple,
        },
      ].filter((item) => item.value > 0)
    : [];
  const cashFlowWaterfallSteps: StatWaterfallStep[] = cashFlow
    ? [
        {
          label: "Cọc thu",
          value: toChartNumber(cashFlow.depositsCollectedVnd),
          formatted: vnd(cashFlow.depositsCollectedVnd),
          kind: "delta",
        },
        {
          label: "Hoàn tiền",
          value: -toChartNumber(cashFlow.refundsPaidVnd),
          formatted: costLabel(cashFlow.refundsPaidVnd),
          kind: "delta",
        },
        {
          label: "Payout",
          value: -toChartNumber(cashFlow.payoutsPaidVnd),
          formatted: costLabel(cashFlow.payoutsPaidVnd),
          kind: "delta",
        },
        {
          label: "Thuần",
          value: toChartNumber(cashFlow.netCashFlowVnd),
          formatted: vnd(cashFlow.netCashFlowVnd),
          kind: "total",
        },
      ]
    : [];
  const alertSeverityDonut = [
    {
      label: "Nghiêm trọng",
      value: alerts.filter((alert) => alert.severity === "critical").length,
      color: CHART_COLORS.rose,
    },
    {
      label: "Cảnh báo",
      value: alerts.filter((alert) => alert.severity === "warning").length,
      color: CHART_COLORS.amber,
    },
    {
      label: "Thông tin",
      value: alerts.filter((alert) => alert.severity === "info").length,
      color: CHART_COLORS.blue,
    },
  ];
  const obligationsDonut = obligations
    ? [
        {
          label: "Công nợ đại lý",
          value: toChartNumber(obligations.dealerPayableVnd),
          formatted: vnd(obligations.dealerPayableVnd),
          color: CHART_COLORS.blue,
        },
        {
          label: "Hoàn tiền chờ",
          value: toChartNumber(obligations.refundsOutstandingVnd),
          formatted: vnd(obligations.refundsOutstandingVnd),
          color: CHART_COLORS.amber,
        },
      ]
    : [];
  const dealerConcentrationItems = concentration
    ? concentration.topDealers.map((row, index) => ({
        label: row.dealerName,
        value: toChartNumber(row.gmvVnd),
        formatted: vnd(row.gmvVnd),
        secondary: `${formatCount(row.orders)} đơn · ${formatOwnerBps(row.shareBps)} thị phần`,
        color: CHART_PALETTE[index % CHART_PALETTE.length] ?? CHART_COLORS.blue,
      }))
    : [];
  const modelConcentrationItems = concentration
    ? concentration.topModels.map((row, index) => ({
        label: row.modelName,
        value: toChartNumber(row.gmvVnd),
        formatted: vnd(row.gmvVnd),
        secondary: `${formatCount(row.orders)} đơn · ${formatOwnerBps(row.shareBps)} thị phần`,
        color: CHART_PALETTE[(index + 2) % CHART_PALETTE.length] ?? CHART_COLORS.cyan,
      }))
    : [];
  const dealerConcentrationRemainder = (() => {
    if (!concentration) return "0";
    try {
      const total = BigInt(concentration.totalDealerGmvVnd || "0");
      const top = BigInt(sumVndStrings(concentration.topDealers.map((row) => row.gmvVnd)) || "0");
      const remainder = total - top;
      return remainder > 0n ? remainder.toString() : "0";
    } catch {
      return "0";
    }
  })();
  const dealerConcentrationDonut = concentration
    ? [
        ...concentration.topDealers.map((row, index) => ({
          label: row.dealerName,
          value: toChartNumber(row.gmvVnd),
          formatted: vnd(row.gmvVnd),
          color: CHART_PALETTE[index % CHART_PALETTE.length] ?? CHART_COLORS.blue,
        })),
        ...(toChartNumber(dealerConcentrationRemainder) > 0
          ? [
              {
                label: "Đại lý khác",
                value: toChartNumber(dealerConcentrationRemainder),
                formatted: vnd(dealerConcentrationRemainder),
                color: CHART_COLORS.slate,
              },
            ]
          : []),
      ]
    : [];
  const campaignRanking = campaigns
    .map((campaign, index) => ({
      label: campaign.name || campaign.code,
      value: toChartNumber(campaign.spendVnd),
      formatted: vnd(campaign.spendVnd),
      secondary: `Ngân sách ${vnd(campaign.budgetVnd)} · ${campaign.utilizationBps === null ? "—" : formatOwnerBps(campaign.utilizationBps)} sử dụng · ROAS ${
        campaign.roas === null ? "—" : `${campaign.roas.toLocaleString("vi-VN", { maximumFractionDigits: 2 })}x`
      }${campaign.overBudget ? " · Vượt ngân sách" : ""}`,
      color: campaign.overBudget
        ? CHART_COLORS.rose
        : CHART_PALETTE[index % CHART_PALETTE.length] ?? CHART_COLORS.blue,
    }))
    .sort((left, right) => right.value - left.value);

  const pnlRows: PnlRow[] = pnl
    ? [
        { key: "gmv", label: "Tổng giá trị giao dịch (GMV)", current: pnl.gmvVnd, previous: previous?.gmvVnd },
        { key: "discount", label: "(−) Giảm giá mã ưu đãi", current: pnl.couponDiscountVnd },
        { key: "net", label: "Doanh thu thuần xe", current: pnl.netRevenueVnd, previous: previous?.netRevenueVnd },
        {
          key: "commission",
          label: "Doanh thu hoa hồng nền tảng",
          current: pnl.commissionRevenueVnd,
          previous: previous?.commissionRevenueVnd,
        },
        {
          key: "marketing",
          label: "(−) Chi phí tiếp thị",
          current: pnl.marketingSpendVnd,
          previous: previous?.marketingSpendVnd,
        },
        {
          key: "referral",
          label: "(−) Chi phí thưởng giới thiệu (2 phía)",
          current: pnl.referralRewardCostVnd,
          previous: previous?.referralRewardCostVnd,
        },
        {
          key: "operating",
          label: "Lợi nhuận vận hành ước tính",
          current: pnl.operatingProfitVnd,
          previous: previous?.operatingProfitVnd,
          emphasis: true,
        },
      ]
    : [];

  const cashFlowRows: FlowRow[] = cashFlow && obligations
    ? [
        { key: "deposits", label: "Tiền cọc thu được", value: cashFlow.depositsCollectedVnd },
        { key: "refunds", label: "(−) Tiền hoàn đã chi", value: cashFlow.refundsPaidVnd },
        { key: "payouts", label: "(−) Tiền chi trả đại lý", value: cashFlow.payoutsPaidVnd },
        { key: "net", label: "Dòng tiền thuần trong kỳ", value: cashFlow.netCashFlowVnd },
      ]
    : [];

  const obligationRows: FlowRow[] = obligations
    ? [
        { key: "dealer", label: "Công nợ đại lý (sổ cái)", value: obligations.dealerPayableVnd },
        {
          key: "refund",
          label: "Hoàn tiền đang chờ",
          value: obligations.refundsOutstandingVnd,
          note: `${formatCount(obligations.refundsOutstandingCount)} yêu cầu · cũ nhất ${shortDateTimeVi(obligations.oldestRefundRequestedAt)}`,
        },
        {
          key: "pending",
          label: "Payout chờ duyệt",
          value: obligations.payoutsPendingVnd,
          note: `${formatCount(obligations.payoutsPendingCount)} hồ sơ · cũ nhất ${shortDateTimeVi(obligations.oldestPayoutPendingAt)}`,
        },
        {
          key: "approved",
          label: "Payout đã duyệt chờ chi",
          value: obligations.payoutsApprovedVnd,
          note: `${formatCount(obligations.payoutsApprovedCount)} hồ sơ · cũ nhất ${shortDateTimeVi(obligations.oldestPayoutApprovedAt)}`,
        },
        { key: "total", label: "Tổng nghĩa vụ hiện tại", value: obligations.totalObligationsVnd, note: "Công nợ đại lý + hoàn tiền chờ" },
      ]
    : [];

  const pnlColumns: TableProps<PnlRow>["columns"] = [
    {
      title: "Chỉ tiêu",
      dataIndex: "label",
      render: (value: string, row) => <span className={row.emphasis ? "font-semibold" : ""}>{value}</span>,
    },
    {
      title: "Kỳ này",
      dataIndex: "current",
      align: "right",
      render: (value: string, row) => (
        <span className={`tabular-nums ${row.emphasis ? "font-semibold" : ""} ${signedNegative(value) ? "text-[#ffb4ab]" : ""}`}>
          {vnd(value)}
        </span>
      ),
    },
    {
      title: "Kỳ trước",
      dataIndex: "previous",
      align: "right",
      render: (value: string | null | undefined) =>
        value === null || value === undefined ? "—" : <span className="tabular-nums">{vnd(value)}</span>,
    },
  ];

  const flowColumns: TableProps<FlowRow>["columns"] = [
    { title: "Khoản mục", dataIndex: "label", render: (value: string, row) => <span className={row.key === "net" || row.key === "total" ? "font-semibold" : ""}>{value}</span> },
    {
      title: "Giá trị",
      dataIndex: "value",
      align: "right",
      render: (value: string, row) => (
        <span className={`tabular-nums ${row.key === "net" || row.key === "total" ? "font-semibold" : ""} ${signedNegative(value) ? "text-[#ffb4ab]" : ""}`}>
          {vnd(value)}
        </span>
      ),
    },
    { title: "Ghi chú", dataIndex: "note", render: (value: string | undefined) => <span className="text-xs opacity-75">{value ?? "—"}</span> },
  ];

  const campaignColumns: TableProps<OwnerFinanceCampaignRow>["columns"] = [
    { title: "Mã", dataIndex: "code", render: (value: string) => <span className="font-mono text-xs">{value}</span> },
    { title: "Tên", dataIndex: "name", render: (value: string) => <span className="font-semibold">{value}</span> },
    { title: "Kênh", dataIndex: "channel", render: (value: string) => ownerChannelLabel(value) },
    { title: "Trạng thái", dataIndex: "status", render: (value: string) => <StatusDotChip status={value} /> },
    { title: "Ngân sách", dataIndex: "budgetVnd", align: "right", render: (value: string) => <span className="tabular-nums">{vnd(value)}</span> },
    { title: "Đã chi", dataIndex: "spendVnd", align: "right", render: (value: string) => <span className="tabular-nums">{vnd(value)}</span> },
    {
      title: "Còn lại",
      dataIndex: "remainingVnd",
      align: "right",
      render: (value: string) => (
        <span className={`tabular-nums ${signedNegative(value) ? "text-[#ffb4ab]" : ""}`}>{vnd(value)}</span>
      ),
    },
    { title: "Sử dụng", dataIndex: "utilizationBps", align: "right", render: (value: number | null) => (value === null ? "—" : formatOwnerBps(value)) },
    { title: "Giá trị quy về", dataIndex: "attributedValueVnd", align: "right", render: (value: string) => <span className="tabular-nums">{vnd(value)}</span> },
    {
      title: "ROAS",
      dataIndex: "roas",
      align: "right",
      render: (value: number | null) => (value === null ? "—" : `${value.toLocaleString("vi-VN", { maximumFractionDigits: 2 })}x`),
    },
    {
      title: "Cảnh báo",
      dataIndex: "overBudget",
      render: (value: boolean) => (value ? <StatusDotChip status="EXPIRED" label="Vượt ngân sách" /> : "—"),
    },
  ];

  const dealerColumns: TableProps<DealerRow>["columns"] = [
    { title: "Đại lý", dataIndex: "dealerName", render: (value: string) => <span className="font-semibold">{value}</span> },
    { title: "Đơn", dataIndex: "orders", align: "right", render: (value: number) => formatCount(value) },
    { title: "GMV", dataIndex: "gmvVnd", align: "right", render: (value: string) => <span className="tabular-nums">{vnd(value)}</span> },
    {
      title: "Thị phần",
      dataIndex: "shareBps",
      render: (value: number) => (
        <div className="flex items-center gap-2">
          <span className="w-14 text-right tabular-nums">{formatOwnerBps(value)}</span>
          <div className="h-1.5 w-24 rounded bg-white/10">
            <div className="h-1.5 rounded bg-[#3b9dff]" style={{ width: `${Math.min(100, value / 100)}%` }} />
          </div>
        </div>
      ),
    },
  ];

  const modelColumns: TableProps<ModelRow>["columns"] = [
    { title: "Mẫu xe", dataIndex: "modelName", render: (value: string) => <span className="font-semibold">{value}</span> },
    { title: "Đơn", dataIndex: "orders", align: "right", render: (value: number) => formatCount(value) },
    { title: "GMV", dataIndex: "gmvVnd", align: "right", render: (value: string) => <span className="tabular-nums">{vnd(value)}</span> },
    {
      title: "Thị phần",
      dataIndex: "shareBps",
      render: (value: number) => (
        <div className="flex items-center gap-2">
          <span className="w-14 text-right tabular-nums">{formatOwnerBps(value)}</span>
          <div className="h-1.5 w-24 rounded bg-white/10">
            <div className="h-1.5 rounded bg-[#8c8fff]" style={{ width: `${Math.min(100, value / 100)}%` }} />
          </div>
        </div>
      ),
    },
  ];

  const aiContext = isReportWindowValid(from, to)
    ? `Kỳ báo cáo: ${from} → ${to} · ${granularity === "DAILY" ? "theo ngày" : "theo tháng"}`
    : `Kỳ báo cáo: ${from} → ${to} (chưa hợp lệ)`;
  const aiContextNote =
    "Tín hiệu AI tổng hợp theo cửa sổ 30 ngày gần nhất; kỳ báo cáo đang chọn chỉ là ngữ cảnh cho câu hỏi.";
  const aiPrompts = [
    `Lợi nhuận vận hành kỳ ${from} → ${to} thay đổi thế nào so với kỳ trước?`,
    "Dòng tiền thuần và nghĩa vụ hiện tại có rủi ro gì?",
    "Chiến dịch nào vượt ngân sách hoặc dùng ngân sách kém hiệu quả?",
    "Mức độ tập trung doanh thu theo đại lý và mẫu xe có đáng lo không?",
    "Cảnh báo điều hành nào cần xử lý trước?",
    "Kịch bản tăng trưởng và điểm hoà vốn gợi ý điều gì?",
  ];

  return (
    <div className="space-y-6">
      <Typography.Title level={2} style={{ marginTop: 0, marginBottom: 0 }}>
        Tài chính chủ doanh nghiệp
      </Typography.Title>

      <Card title="Kỳ báo cáo">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-3">
            <Segmented
              aria-label="Chu kỳ nhanh"
              value={activePreset}
              onChange={(value) => {
                const range = presetRange(value as PresetKey);
                setFrom(range.from);
                setTo(range.to);
                setGranularity(windowDays(range.from, range.to) > 92 ? "MONTHLY" : "DAILY");
              }}
              options={PERIOD_PRESETS.map(({ key, label }) => ({ label, value: key }))}
            />
            <Form layout="vertical" className="flex flex-wrap gap-3">
              <Form.Item label="Từ ngày" style={{ marginBottom: 0 }}>
                <Input aria-label="Từ ngày báo cáo chủ doanh nghiệp" type="date" value={from} onChange={(e) => setFrom(e.target.value)} style={{ width: 176 }} />
              </Form.Item>
              <Form.Item label="Đến ngày" style={{ marginBottom: 0 }}>
                <Input aria-label="Đến ngày báo cáo chủ doanh nghiệp" type="date" value={to} onChange={(e) => setTo(e.target.value)} style={{ width: 176 }} />
              </Form.Item>
              <Form.Item label="Độ chi tiết" style={{ marginBottom: 0 }}>
                <Segmented
                  aria-label="Độ chi tiết chuỗi"
                  value={granularity}
                  onChange={(value) => setGranularity(value as "DAILY" | "MONTHLY")}
                  options={[
                    { label: "THEO NGÀY", value: "DAILY" },
                    { label: "THEO THÁNG", value: "MONTHLY" },
                  ]}
                />
              </Form.Item>
            </Form>
          </div>
          <CsvDownloadButton
            path={`/admin/reports/owner-finance.csv?from=${encodeURIComponent(from)}&to=${encodeURIComponent(toEndOfDayIso(to))}&granularity=${granularity}`}
            label="Tải CSV chủ DN"
          />
        </div>
        {!isReportWindowValid(from, to) && (
          <Typography.Paragraph type="danger" style={{ marginTop: 10, marginBottom: 0, fontSize: 12 }}>
            Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.
          </Typography.Paragraph>
        )}
        {granularity === "DAILY" && (
          <Typography.Paragraph type="secondary" style={{ marginTop: 10, marginBottom: 0, fontSize: 12 }}>
            Chế độ theo ngày áp dụng cho khoảng tối đa 92 ngày; khoảng dài hơn tự chuyển sang theo tháng.
          </Typography.Paragraph>
        )}
      </Card>

      {error && (
        <Alert
          type="error"
          showIcon
          title={error}
          action={
            <Button size="small" className={`min-h-11 ${FOCUS}`} onClick={() => void load()}>
              Thử lại
            </Button>
          }
        />
      )}

      <AdminAiInsightPanel
        role="ADMIN"
        title="Phân tích bằng AI · Tài chính chủ doanh nghiệp"
        context={aiContext}
        contextNote={aiContextNote}
        prompts={aiPrompts}
        placeholder="Hỏi về P&L, dòng tiền, ngân sách chiến dịch, tập trung doanh thu, cảnh báo hoặc kịch bản…"
      />

      {!loaded || (loading && !summary) ? (
        <div className="space-y-4" aria-hidden="true">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 8 }, (_, i) => (
              <Card key={i} size="small" styles={{ body: { padding: 16 } }}>
                <Skeleton active title={false} paragraph={{ rows: 2 }} />
              </Card>
            ))}
          </div>
          <Skeleton active title={false} paragraph={{ rows: 10 }} />
        </div>
      ) : summary && pnl && cashFlow && obligations && deltas && concentration && breakEven ? (
        <>
          {alerts.length > 0 && (
            <Card title="Cảnh báo điều hành">
              <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_260px]">
                <div className="space-y-3">
                  {alerts.map((alert) => {
                    const copy = ownerAlertCopy(alert);
                    const type = alert.severity === "critical" ? "error" : alert.severity === "warning" ? "warning" : "info";
                    return <Alert key={alert.code} type={type} showIcon title={copy.title} description={copy.detail} />;
                  })}
                </div>
                <div role="group" aria-label="Phân bố cảnh báo theo mức độ">
                  <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 8 }}>
                    Mức độ cảnh báo
                  </Typography.Title>
                  <DonutChart
                    title="Phân bố cảnh báo theo mức độ"
                    data={alertSeverityDonut}
                    centerLabel="Cảnh báo"
                    formatValue={(value) => `${value.toLocaleString("vi-VN")} cảnh báo`}
                    emptyTitle="Không có cảnh báo"
                  />
                </div>
              </div>
            </Card>
          )}

          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatKpiCard
              title="Doanh thu hoa hồng"
              value={vnd(pnl.commissionRevenueVnd)}
              deltaPct={deltas.commissionRevenuePct}
              deltaHint="(kỳ trước)"
              sparklineValues={ownerSeries.commission}
              sparkColor={CHART_COLORS.blue}
            />
            <StatKpiCard
              title="Lợi nhuận vận hành"
              value={vnd(pnl.operatingProfitVnd)}
              deltaPct={deltas.operatingProfitPct}
              deltaHint="(kỳ trước)"
              sparklineValues={ownerSeries.profit}
              sparkColor={CHART_COLORS.green}
            />
            <StatKpiCard
              title="Doanh thu thuần xe"
              value={vnd(pnl.netRevenueVnd)}
              deltaPct={deltas.netRevenuePct}
              deltaHint="(kỳ trước)"
              sparklineValues={ownerSeries.netRevenue}
              sparkColor={CHART_COLORS.cyan}
            />
            <StatKpiCard
              title="Tổng giá trị giao dịch"
              value={vnd(pnl.gmvVnd)}
              deltaPct={deltas.gmvPct}
              deltaHint="(kỳ trước)"
              sparklineValues={ownerSeries.gmv}
              sparkColor={CHART_COLORS.purple}
            />
            <StatKpiCard
              title="Chi phí tiếp thị"
              value={vnd(pnl.marketingSpendVnd)}
              deltaPct={deltas.marketingSpendPct}
              deltaHint="(kỳ trước)"
              sparklineValues={ownerSeries.marketing}
              sparkColor={CHART_COLORS.amber}
            />
            <StatKpiCard
              title="Dòng tiền thuần kỳ"
              value={vnd(cashFlow.netCashFlowVnd)}
              meta="Cọc thu − hoàn − payout"
              sparklineValues={ownerSeries.netCashFlow}
              sparkColor={CHART_COLORS.teal}
            />
            <StatKpiCard
              title="Tổng nghĩa vụ hiện tại"
              value={vnd(obligations.totalObligationsVnd)}
              meta="Công nợ đại lý + hoàn chờ"
            />
            <StatKpiCard
              title="Giá trị đơn TB"
              value={vnd(pnl.avgOrderValueVnd)}
              meta={`${formatCount(pnl.orders)} đơn trong kỳ`}
            />
          </section>

          <div className="flex flex-wrap items-center gap-2">
            <RatioChip label="Tỷ lệ hoa hồng" bps={pnl.takeRateBps} />
            <RatioChip label="Biên lợi nhuận vận hành" bps={pnl.operatingMarginBps} />
            <RatioChip label="Gánh nặng mã giảm giá" bps={pnl.discountBurdenBps} />
            <RatioChip label="Tiếp thị / hoa hồng" bps={pnl.marketingRatioBps} />
            <RatioChip label="Giới thiệu / hoa hồng" bps={pnl.referralRatioBps} />
            <RatioChip label="Tỉ lệ hoàn cọc" bps={pnl.refundRateBps} />
            <RatioChip label="Tỉ lệ huỷ" bps={pnl.cancelRateBps} />
          </div>

          <Card title="Báo cáo lãi lỗ (P&L) ước tính">
            <Table<PnlRow>
              size="middle"
              rowKey="key"
              pagination={false}
              columns={pnlColumns}
              dataSource={pnlRows}
              scroll={{ x: 620 }}
            />
            <div className="mt-5 grid gap-6 lg:grid-cols-2">
              <div role="group" aria-label="Từ doanh thu hoa hồng đến lợi nhuận vận hành">
                <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 8 }}>
                  Từ doanh thu hoa hồng đến lợi nhuận vận hành
                </Typography.Title>
                <WaterfallChart
                  title="Từ doanh thu hoa hồng đến lợi nhuận vận hành"
                  steps={pnlWaterfallSteps}
                  height={230}
                  formatValue={vnd}
                  formatAxis={compactVnd}
                  emptyTitle="Chưa có dữ liệu lãi lỗ trong kỳ"
                  emptyHint="Doanh thu hoa hồng và chi phí phát sinh sẽ hiển thị tại đây."
                />
              </div>
              <div role="group" aria-label="So sánh chỉ tiêu lãi lỗ kỳ này và kỳ trước">
                <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 8 }}>
                  So sánh kỳ này và kỳ trước
                </Typography.Title>
                <GroupedBarChart
                  title="So sánh chỉ tiêu lãi lỗ kỳ này và kỳ trước"
                  buckets={pnlComparisonBuckets}
                  series={pnlComparisonSeries}
                  height={230}
                  formatValue={vnd}
                  formatAxis={compactVnd}
                  formatBucket={(bucket) => bucket}
                  emptyTitle="Chưa có dữ liệu so sánh kỳ trước"
                  emptyHint="Kỳ liền trước chưa có chỉ tiêu để so sánh."
                />
              </div>
            </div>
            <div className="mt-6 grid gap-6 lg:grid-cols-3">
              <div role="group" aria-label="Xu hướng hoa hồng, chi phí và lợi nhuận vận hành" className="lg:col-span-2">
                <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 8 }}>
                  Xu hướng hoa hồng, chi phí và lợi nhuận vận hành
                </Typography.Title>
                <TrendLineChart
                  title="Xu hướng hoa hồng, chi phí và lợi nhuận vận hành"
                  buckets={seriesBuckets}
                  series={ownerTrendSeries}
                  height={270}
                  formatValue={vnd}
                  formatAxis={compactVnd}
                  emptyTitle="Chưa có dữ liệu xu hướng trong kỳ"
                  emptyHint="Hoạt động hoa hồng, chi phí và lợi nhuận sẽ hiển thị theo kỳ."
                />
              </div>
              <div role="group" aria-label="Cơ cấu chi phí biến động">
                <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 8 }}>
                  Cơ cấu chi phí biến động
                </Typography.Title>
                <DonutChart
                  title="Cơ cấu chi phí biến động"
                  ariaLabel="Tỷ trọng chi phí tiếp thị và thưởng giới thiệu"
                  data={expenseDonut}
                  centerLabel="Chi phí"
                  formatValue={vnd}
                  totalFormatted={vnd(breakEven.totalCostsVnd)}
                  emptyTitle="Chưa có chi phí biến động trong kỳ"
                  emptyHint="Chi phí tiếp thị và thưởng giới thiệu phát sinh sẽ hiển thị tại đây."
                />
              </div>
            </div>
            <div className="mt-5 grid gap-4 sm:grid-cols-3">
              <KpiCard
                title="GMV hoà vốn"
                value={breakEven.breakEvenGmvVnd === null ? "—" : vnd(breakEven.breakEvenGmvVnd)}
                meta={
                  breakEven.breakEvenGmvVnd === null
                    ? "Chưa có doanh thu hoa hồng trong kỳ"
                    : `Tổng chi phí biến động ${vnd(breakEven.totalCostsVnd)}`
                }
                sparkline="none"
              />
              <KpiCard
                title="Độ phủ hoà vốn"
                value={breakEven.coverageBps === null ? "—" : formatOwnerBps(breakEven.coverageBps)}
                meta="GMV thực tế / GMV hoà vốn"
                sparkline="none"
              />
              <KpiCard
                title="Tổng chi phí biến động"
                value={vnd(breakEven.totalCostsVnd)}
                meta="Tiếp thị + thưởng giới thiệu"
                sparkline="none"
              />
            </div>
          </Card>

          <div className="grid gap-4 xl:grid-cols-2">
            <Card title="Dòng tiền trong kỳ">
              <Table<FlowRow>
                size="small"
                rowKey="key"
                pagination={false}
                columns={flowColumns}
                dataSource={cashFlowRows}
              />
              <div role="group" aria-label="Từ tiền cọc thu đến dòng tiền thuần" className="mt-4 border-t border-white/5 pt-4">
                <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 8 }}>
                  Từ tiền cọc thu đến dòng tiền thuần
                </Typography.Title>
                <WaterfallChart
                  title="Từ tiền cọc thu đến dòng tiền thuần"
                  steps={cashFlowWaterfallSteps}
                  height={220}
                  formatValue={vnd}
                  formatAxis={compactVnd}
                  emptyTitle="Chưa có dòng tiền trong kỳ"
                  emptyHint="Tiền cọc, hoàn tiền và chi trả đại lý phát sinh sẽ hiển thị tại đây."
                />
              </div>
            </Card>
            <Card
              title="Công nợ & nghĩa vụ hiện tại"
              extra={<Typography.Text type="secondary">Tính đến {shortDateTimeVi(obligations.asOf)}</Typography.Text>}
            >
              <Table<FlowRow>
                size="small"
                rowKey="key"
                pagination={false}
                columns={flowColumns}
                dataSource={obligationRows}
              />
              <div role="group" aria-label="Cơ cấu nghĩa vụ hiện tại" className="mt-4 border-t border-white/5 pt-4">
                <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 8 }}>
                  Cơ cấu nghĩa vụ hiện tại
                </Typography.Title>
                <DonutChart
                  title="Cơ cấu nghĩa vụ hiện tại"
                  ariaLabel="Tỷ trọng công nợ đại lý và hoàn tiền đang chờ"
                  data={obligationsDonut}
                  centerLabel="Nghĩa vụ"
                  formatValue={vnd}
                  totalFormatted={vnd(obligations.totalObligationsVnd)}
                  emptyTitle="Không có nghĩa vụ hiện tại"
                  emptyHint="Tổng nghĩa vụ gồm công nợ đại lý và hoàn tiền đang chờ."
                />
              </div>
            </Card>
          </div>

          <Card title="Dòng tiền theo kỳ">
            <div className="grid gap-6 lg:grid-cols-2">
              <div role="group" aria-label="Dòng tiền thuần theo kỳ">
                <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 8 }}>
                  Dòng tiền thuần theo kỳ
                </Typography.Title>
                <TrendLineChart
                  title="Dòng tiền thuần theo kỳ"
                  buckets={seriesBuckets}
                  series={[{ label: "Dòng tiền thuần", color: CHART_COLORS.teal, values: ownerSeries.netCashFlow }]}
                  height={250}
                  formatValue={vnd}
                  formatAxis={compactVnd}
                  emptyTitle="Chưa có dòng tiền trong kỳ"
                  emptyHint="Dòng tiền thuần từng kỳ sẽ hiển thị khi phát sinh giao dịch."
                />
              </div>
              <div role="group" aria-label="Cọc thu, hoàn tiền và payout theo kỳ">
                <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 8 }}>
                  Cọc thu, hoàn tiền và payout theo kỳ
                </Typography.Title>
                <GroupedBarChart
                  title="Cọc thu, hoàn tiền và payout theo kỳ"
                  buckets={seriesBuckets}
                  series={ownerCashFlowSeries}
                  height={250}
                  formatValue={vnd}
                  formatAxis={compactVnd}
                  emptyTitle="Chưa có dòng tiền trong kỳ"
                  emptyHint="Các dòng tiền cọc, hoàn tiền và chi trả sẽ hiển thị theo kỳ."
                />
              </div>
            </div>
          </Card>

          <Card
            title="Ngân sách & hiệu quả chiến dịch"
            extra={<Typography.Text type="secondary">{formatCount(campaigns.length)} chiến dịch trong kỳ</Typography.Text>}
          >
            <div role="group" aria-label="Chiến dịch theo chi tiêu" className="mb-5">
              <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 8 }}>
                Chiến dịch theo chi tiêu
              </Typography.Title>
              <RankingBar
                title="Chiến dịch theo chi tiêu"
                ariaLabel="Xếp hạng chiến dịch theo số tiền đã chi"
                items={campaignRanking}
                formatValue={vnd}
                maxItems={8}
                emptyTitle="Chưa có chiến dịch trong kỳ"
                emptyHint="Chiến dịch có thời gian chạy giao với kỳ báo cáo sẽ xuất hiện tại đây."
              />
            </div>
            <Table<OwnerFinanceCampaignRow>
              size="middle"
              rowKey="id"
              loading={loading}
              pagination={{ pageSize: 10, hideOnSinglePage: true }}
              scroll={{ x: 1180 }}
              columns={campaignColumns}
              dataSource={campaigns}
              locale={{
                emptyText: (
                  <TableEmpty
                    title="Chưa có chiến dịch trong kỳ"
                    hint="Chiến dịch có thời gian chạy giao với kỳ báo cáo sẽ xuất hiện tại đây."
                  />
                ),
              }}
            />
          </Card>

          <Card title="Tập trung doanh thu & rủi ro">
            <div className="flex flex-wrap items-center gap-2">
              <RatioChip label="Đại lý lớn nhất" bps={concentration.topDealerShareBps} />
              <RatioChip label="Top 3 đại lý" bps={concentration.top3DealerShareBps} />
              <RatioChip label="Mẫu xe lớn nhất" bps={concentration.topModelShareBps} />
              <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 backdrop-blur-sm">
                <span className="text-[11px] font-medium uppercase leading-[14px] tracking-[0.04em] text-[#8a919e]">
                  HHI đại lý
                </span>
                <strong className="text-[13px] font-semibold leading-[18px] text-[#d4e4fa]">
                  {formatCount(concentration.hhiDealer)}
                </strong>
              </span>
            </div>
            <div className="mt-4 grid gap-6 lg:grid-cols-2">
              <div role="group" aria-label="Thị phần giá trị giao dịch theo đại lý">
                <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 8 }}>
                  Thị phần theo đại lý
                </Typography.Title>
                <DonutChart
                  title="Thị phần giá trị giao dịch theo đại lý"
                  ariaLabel="Tỷ trọng giá trị giao dịch theo đại lý"
                  data={dealerConcentrationDonut}
                  centerLabel="GMV"
                  formatValue={vnd}
                  totalFormatted={vnd(concentration.totalDealerGmvVnd)}
                  emptyTitle="Chưa có dữ liệu đại lý"
                  emptyHint="Top đại lý và phần còn lại được tính từ tổng giá trị giao dịch trong kỳ."
                />
              </div>
              <div role="group" aria-label="Top đại lý theo giá trị giao dịch">
                <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 8 }}>
                  Top đại lý theo GMV
                </Typography.Title>
                <RankingBar
                  title="Top đại lý theo giá trị giao dịch"
                  ariaLabel="Xếp hạng đại lý theo giá trị giao dịch"
                  items={dealerConcentrationItems}
                  formatValue={vnd}
                  emptyTitle="Chưa có dữ liệu đại lý"
                  emptyHint="Đại lý phát sinh đơn trong kỳ sẽ xuất hiện tại đây."
                />
              </div>
            </div>
            <div role="group" aria-label="Top mẫu xe theo giá trị giao dịch" className="mt-4">
              <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 8 }}>
                Top mẫu xe theo GMV
              </Typography.Title>
              <RankingBar
                title="Top mẫu xe theo giá trị giao dịch"
                ariaLabel="Xếp hạng mẫu xe theo giá trị giao dịch"
                items={modelConcentrationItems}
                formatValue={vnd}
                emptyTitle="Chưa có dữ liệu mẫu xe"
                emptyHint="Mẫu xe phát sinh đơn trong kỳ sẽ xuất hiện tại đây."
              />
            </div>
            <div className="mt-4 grid gap-4 xl:grid-cols-2">
              <div>
                <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 8 }}>
                  Theo đại lý
                </Typography.Title>
                <Table<DealerRow>
                  size="small"
                  rowKey="dealerId"
                  pagination={false}
                  scroll={{ x: 520 }}
                  columns={dealerColumns}
                  dataSource={concentration.topDealers}
                  locale={{ emptyText: <TableEmpty title="Chưa có dữ liệu đại lý" /> }}
                />
              </div>
              <div>
                <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 8 }}>
                  Theo mẫu xe
                </Typography.Title>
                <Table<ModelRow>
                  size="small"
                  rowKey="modelName"
                  pagination={false}
                  scroll={{ x: 520 }}
                  columns={modelColumns}
                  dataSource={concentration.topModels}
                  locale={{ emptyText: <TableEmpty title="Chưa có dữ liệu mẫu xe" /> }}
                />
              </div>
            </div>
          </Card>

          <Card title="Kịch bản lợi nhuận & điểm hoà vốn">
            <Typography.Paragraph type="secondary" style={{ marginTop: 0, fontSize: 12 }}>
              Điều chỉnh giả định để xem lợi nhuận dự phóng và quy mô GMV/số đơn cần thiết cho mục tiêu lợi nhuận.
            </Typography.Paragraph>
            <Form layout="vertical" className="grid gap-x-4 sm:grid-cols-2 xl:grid-cols-5">
              <Form.Item label="Tăng trưởng GMV kỳ tới (%)">
                <Input
                  aria-label="Tăng trưởng GMV kỳ tới"
                  type="number"
                  step="1"
                  value={growthPct}
                  onChange={(e) => setGrowthPct(e.target.value)}
                />
              </Form.Item>
              <Form.Item label="Tỷ lệ hoa hồng kỳ vọng (%)">
                <Input
                  aria-label="Tỷ lệ hoa hồng kỳ vọng"
                  type="number"
                  step="0.01"
                  min={0}
                  max={100}
                  value={takeRatePct}
                  onChange={(e) => setTakeRatePct(e.target.value)}
                />
              </Form.Item>
              <Form.Item label="Chi phí tiếp thị kỳ tới (₫)">
                <Input
                  aria-label="Chi phí tiếp thị kỳ tới"
                  type="number"
                  min={0}
                  value={plannedMarketing}
                  onChange={(e) => setPlannedMarketing(e.target.value)}
                />
              </Form.Item>
              <Form.Item label="Chi phí thưởng giới thiệu (₫)">
                <Input
                  aria-label="Chi phí thưởng giới thiệu kỳ tới"
                  type="number"
                  min={0}
                  value={plannedReferral}
                  onChange={(e) => setPlannedReferral(e.target.value)}
                />
              </Form.Item>
              <Form.Item label="Lợi nhuận mục tiêu (₫)">
                <Input
                  aria-label="Lợi nhuận vận hành mục tiêu"
                  type="number"
                  min={0}
                  value={targetProfit}
                  onChange={(e) => setTargetProfit(e.target.value)}
                />
              </Form.Item>
            </Form>
            {scenario && (
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
                <KpiCard title="GMV dự phóng" value={vnd(scenario.projectedGmvVnd)} sparkline="none" />
                <KpiCard
                  title="Hoa hồng dự phóng"
                  value={vnd(scenario.projectedCommissionVnd)}
                  meta={`Tổng chi phí ${vnd(scenario.totalCostsVnd)}`}
                  sparkline="none"
                />
                <KpiCard
                  title="Lợi nhuận dự phóng"
                  value={vnd(scenario.projectedProfitVnd)}
                  meta={
                    signedNegative(scenario.projectedProfitVnd)
                      ? "Đang lỗ ở kịch bản này"
                      : `Biên vận hành ${formatOwnerBps(scenario.projectedMarginBps)}`
                  }
                  sparkline="none"
                />
                <KpiCard
                  title="GMV hoà vốn"
                  value={scenario.breakEvenGmvVnd === null ? "—" : vnd(scenario.breakEvenGmvVnd)}
                  meta={scenario.breakEvenGmvVnd === null ? "Cần tỷ lệ hoa hồng > 0" : "Tại chi phí và tỷ lệ kỳ vọng"}
                  sparkline="none"
                />
                <KpiCard
                  title="GMV cần cho mục tiêu"
                  value={scenario.requiredGmvForTargetVnd === null ? "—" : vnd(scenario.requiredGmvForTargetVnd)}
                  meta={
                    scenario.requiredOrdersForTarget === null
                      ? "Cần tỷ lệ hoa hồng > 0"
                      : `≈ ${formatCount(scenario.requiredOrdersForTarget)} đơn theo AOV hiện tại`
                  }
                  sparkline="none"
                />
              </div>
            )}
            <Typography.Paragraph type="secondary" style={{ marginTop: 12, marginBottom: 0, fontSize: 12 }}>
              Công thức: lợi nhuận vận hành = hoa hồng − chi phí tiếp thị − chi phí thưởng giới thiệu (2 phía).
            </Typography.Paragraph>
          </Card>
        </>
      ) : (
        <Card>
          <TableEmpty
            title="Không tải được báo cáo chủ doanh nghiệp"
            hint="Kiểm tra kết nối API hoặc chọn lại khoảng thời gian rồi thử lại."
          />
        </Card>
      )}
    </div>
  );
}
