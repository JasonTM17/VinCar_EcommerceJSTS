"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, Card, Form, Input, Segmented, Skeleton, Space, Table, Typography } from "antd";
import type { TableProps } from "antd";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { CsvDownloadButton } from "@/components/finance/CsvDownloadButton";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";
import { CockpitKpiCard as KpiCard } from "@/components/admin/cockpit/CockpitKpiCard";
import { CockpitRatioChip as RatioChip } from "@/components/admin/cockpit/CockpitRatioChip";
import { DarkTrendChart as TrendChart } from "@/components/admin/cockpit/DarkTrendChart";
import { StatusDotChip } from "@/components/admin/cockpit/StatusDotChip";
import { formatCount, formatVnd as vnd, shortDateTimeVi } from "@/lib/admin-finance-insights";
import {
  computeOwnerScenario,
  formatOwnerBps,
  ownerAlertCopy,
  ownerChannelLabel,
  type OwnerFinanceCampaignRow,
  type OwnerFinanceSummary,
} from "@/lib/owner-finance";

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

  const trendData = series.map((row) => ({
    bucket: row.bucket,
    values: [
      { label: "Doanh thu hoa hồng", value: Number(row.commissionVnd ?? 0), color: "#3b9dff" },
      { label: "Chi phí tiếp thị", value: Number(row.marketingSpendVnd ?? 0), color: "#fbbf24" },
      { label: "Lợi nhuận vận hành", value: Number(row.operatingProfitVnd ?? 0), color: "#34d399" },
    ],
  }));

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

  return (
    <div className="space-y-6">
      <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 0 }}>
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

      {error && <Alert type="error" showIcon title={error} />}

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
              <div className="space-y-3">
                {alerts.map((alert) => {
                  const copy = ownerAlertCopy(alert);
                  const type = alert.severity === "critical" ? "error" : alert.severity === "warning" ? "warning" : "info";
                  return <Alert key={alert.code} type={type} showIcon title={copy.title} description={copy.detail} />;
                })}
              </div>
            </Card>
          )}

          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard
              title="Doanh thu hoa hồng"
              value={vnd(pnl.commissionRevenueVnd)}
              deltaPct={deltas.commissionRevenuePct}
              deltaHint="(kỳ trước)"
              sparkline="none"
            />
            <KpiCard
              title="Lợi nhuận vận hành"
              value={vnd(pnl.operatingProfitVnd)}
              deltaPct={deltas.operatingProfitPct}
              deltaHint="(kỳ trước)"
              sparkline="none"
            />
            <KpiCard
              title="Doanh thu thuần xe"
              value={vnd(pnl.netRevenueVnd)}
              deltaPct={deltas.netRevenuePct}
              deltaHint="(kỳ trước)"
              sparkline="none"
            />
            <KpiCard
              title="Tổng giá trị giao dịch"
              value={vnd(pnl.gmvVnd)}
              deltaPct={deltas.gmvPct}
              deltaHint="(kỳ trước)"
              sparkline="none"
            />
            <KpiCard
              title="Chi phí tiếp thị"
              value={vnd(pnl.marketingSpendVnd)}
              deltaPct={deltas.marketingSpendPct}
              deltaHint="(kỳ trước)"
              sparkline="none"
            />
            <KpiCard
              title="Dòng tiền thuần kỳ"
              value={vnd(cashFlow.netCashFlowVnd)}
              meta="Cọc thu − hoàn − payout"
              sparkline="none"
            />
            <KpiCard
              title="Tổng nghĩa vụ hiện tại"
              value={vnd(obligations.totalObligationsVnd)}
              meta="Công nợ đại lý + hoàn chờ"
              sparkline="none"
            />
            <KpiCard
              title="Giá trị đơn TB"
              value={vnd(pnl.avgOrderValueVnd)}
              meta={`${formatCount(pnl.orders)} đơn trong kỳ`}
              sparkline="none"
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
            <div className="mt-5">
              <Typography.Title level={5} style={{ marginTop: 0, marginBottom: 8 }}>
                Xu hướng hoa hồng, chi phí tiếp thị và lợi nhuận vận hành
              </Typography.Title>
              <TrendChart data={trendData} height={280} />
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
            </Card>
          </div>

          <Card
            title="Ngân sách & hiệu quả chiến dịch"
            extra={<Typography.Text type="secondary">{formatCount(campaigns.length)} chiến dịch trong kỳ</Typography.Text>}
          >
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
            <div className="mt-4 grid gap-4 xl:grid-cols-2">
              <div>
                <Typography.Title level={5} style={{ marginTop: 0, marginBottom: 8 }}>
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
                <Typography.Title level={5} style={{ marginTop: 0, marginBottom: 8 }}>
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
