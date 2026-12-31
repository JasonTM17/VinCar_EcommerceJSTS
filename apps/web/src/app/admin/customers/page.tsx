"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Card, Form, Select, Skeleton, Space, Table, Tooltip, Typography } from "antd";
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
  Heatmap,
  KpiCard,
  RankingBar,
  TrendLineChart,
} from "@/components/admin/AdminStatCharts";
import { CHART_COLORS, formatPercentVi, toChartNumber } from "@/components/admin/AdminStatChartCore";
import { StatusDotChip } from "@/components/admin/cockpit/StatusDotChip";
import { formatCount, formatVnd, shortDateTimeVi } from "@/lib/admin-finance-insights";

type CustomerSegment = "CHAMPIONS" | "LOYAL" | "NEW" | "AT_RISK" | "HIBERNATING" | "PROMISING" | "NO_ORDERS";

type RfmScores = { r: number; f: number; m: number };

type SegmentRow = {
  segment: CustomerSegment;
  count: number;
  customerShareBps: number;
  revenueVnd: string;
  revenueShareBps: number;
};

type CohortCell = { monthOffset: number; month: string; retained: number; rateBps: number };
type CohortRow = { cohort: string; size: number; retention: CohortCell[] };

type TopCustomer = {
  customerId: string;
  name: string;
  maskedEmail: string;
  orderCount: number;
  totalSpendVnd: string;
  lastOrderAt: string | null;
  daysSinceLastOrder: number | null;
  segment: CustomerSegment;
  rfm: RfmScores;
};

type CustomerInsightsAlert = {
  code: string;
  severity: "INFO" | "WARNING" | "CRITICAL";
  count: number;
  valueBps?: number;
  message: string;
};

type CustomerInsightsReport = {
  generatedAt: string;
  window: { days: number; months: number; fromIso: string; toIso: string; semantics: string };
  summary: {
    totalCustomers: number;
    customersWithOrders: number;
    newCustomersInWindow: number;
    activeCustomers: number;
    repeatCustomers: number;
    repeatRateBps: number;
    totalRevenueVnd: string;
    windowRevenueVnd: string;
    avgLifetimeValueVnd: string;
    avgOrdersPerCustomer: number;
    atRiskCount: number;
    churnedCount: number;
    winBackCustomers: number;
  };
  segmentCounts: Record<CustomerSegment, number>;
  segments: SegmentRow[];
  monthLabels: string[];
  cohorts: CohortRow[];
  topCustomers: TopCustomer[];
  alerts: CustomerInsightsAlert[];
  truncated: boolean;
  cohortTruncated: boolean;
  definitions: Record<string, string>;
};

type CustomerListItem = {
  customerId: string;
  name: string;
  maskedEmail: string;
  memberSince: string;
  orderCount: number;
  totalSpendVnd: string;
  avgOrderValueVnd: string;
  lastOrderAt: string | null;
  daysSinceLastOrder: number | null;
  rfm: RfmScores;
  segment: CustomerSegment;
  testDriveCount: number;
  serviceCount: number;
  reviewCount: number;
  riskFlags: string[];
};

type CustomerListResponse = {
  data: CustomerListItem[];
  meta: { page: number; limit: number; total: number; pages: number; hasNext: boolean; truncated: boolean };
  segments: CustomerSegment[];
};

type FilterValues = { days: string; months: string };

const token = () => localStorage.getItem(STORAGE_KEYS.token);

const DEFAULT_FILTERS: FilterValues = { days: "180", months: "6" };

const DAY_OPTIONS = [
  { value: "90", label: "90 ngày" },
  { value: "180", label: "180 ngày" },
  { value: "365", label: "365 ngày" },
];

const MONTH_OPTIONS = [
  { value: "3", label: "3 tháng" },
  { value: "6", label: "6 tháng" },
  { value: "12", label: "12 tháng" },
];

const SEGMENT_ORDER: CustomerSegment[] = [
  "CHAMPIONS",
  "LOYAL",
  "NEW",
  "AT_RISK",
  "HIBERNATING",
  "PROMISING",
  "NO_ORDERS",
];

const SEGMENT_LABELS: Record<CustomerSegment, string> = {
  CHAMPIONS: "Khách hàng vàng",
  LOYAL: "Trung thành",
  NEW: "Mới mua",
  AT_RISK: "Có nguy cơ rời bỏ",
  HIBERNATING: "Tạm ngưng",
  PROMISING: "Tiềm năng",
  NO_ORDERS: "Chưa mua hàng",
};

const SEGMENT_TONE: Record<CustomerSegment, string> = {
  CHAMPIONS: "ACTIVE",
  LOYAL: "CONVERTED",
  NEW: "CONFIRMED",
  PROMISING: "PUBLISHED",
  AT_RISK: "PENDING_DEPOSIT",
  HIBERNATING: "PAUSED",
  NO_ORDERS: "INACTIVE",
};

const SEGMENT_COLOR: Record<CustomerSegment, string> = {
  CHAMPIONS: "#34d399",
  LOYAL: "#22d3ee",
  NEW: "#3b9dff",
  PROMISING: "#8c8fff",
  AT_RISK: "#fbbf24",
  HIBERNATING: "#c0c7d4",
  NO_ORDERS: "#8a919e",
};

const SORT_OPTIONS = [
  { value: "monetary", label: "Chi tiêu cao nhất" },
  { value: "recency", label: "Mới mua gần đây" },
  { value: "orders", label: "Nhiều đơn nhất" },
  { value: "name", label: "Tên A → Z" },
];

const RISK_META: Record<string, { label: string; tone: string }> = {
  AT_RISK: { label: "Nguy cơ rời bỏ", tone: "PENDING_DEPOSIT" },
  HIBERNATING: { label: "Tạm ngưng", tone: "PAUSED" },
  CHURNED: { label: "Đã rời bỏ", tone: "CANCELLED" },
  NO_ORDERS: { label: "Chưa mua", tone: "INACTIVE" },
};

const DEFINITION_LABELS: Record<string, string> = {
  window: "Khung thời gian",
  universe: "Phạm vi khách hàng",
  rfm: "RFM",
  recencyScore: "Điểm R (Recency)",
  frequencyScore: "Điểm F (Frequency)",
  monetaryScore: "Điểm M (Monetary)",
  segments: "Phân khúc",
  cohort: "Cohort & giữ chân",
  revenue: "Doanh thu & LTV",
  rates: "Tỷ lệ",
  privacy: "Quyền riêng tư",
  topCustomers: "Top khách hàng",
  alerts: "Cảnh báo",
  customersList: "Danh sách khách hàng",
};

function formatBps(value: number | null | undefined): string {
  const bps = Number(value ?? 0);
  if (!Number.isFinite(bps)) return "0%";
  return `${(bps / 100).toLocaleString("vi-VN", { maximumFractionDigits: 2 })}%`;
}

function monthLabelVi(value: string): string {
  return /^\d{4}-\d{2}$/.test(value) ? `Tháng ${value.slice(5, 7)}/${value.slice(0, 4)}` : value;
}

function vndBigInt(value: string): bigint {
  return /^-?\d+$/.test(value) ? BigInt(value) : 0n;
}

function compareVndDesc(a: string, b: string): number {
  const left = vndBigInt(a);
  const right = vndBigInt(b);
  return left === right ? 0 : left > right ? -1 : 1;
}

function RfmBadges({ rfm }: { rfm: RfmScores }) {
  const items: Array<[string, number]> = [
    ["R", rfm.r],
    ["F", rfm.f],
    ["M", rfm.m],
  ];
  return (
    <span className="inline-flex flex-wrap gap-1">
      {items.map(([label, value]) => (
        <span
          key={label}
          className="rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#c0c7d4]"
        >
          {label}
          <span className="ml-1 text-[#eef2f7]">{value}</span>
        </span>
      ))}
    </span>
  );
}

function SegmentChip({ segment }: { segment: CustomerSegment }) {
  return (
    <StatusDotChip
      status={SEGMENT_TONE[segment] ?? "INACTIVE"}
      label={SEGMENT_LABELS[segment] ?? segment}
    />
  );
}

function AlertList({ alerts }: { alerts: CustomerInsightsAlert[] }) {
  if (alerts.length === 0) return null;
  return (
    <div className="space-y-2">
      {alerts.map((alert) => (
        <Alert
          key={alert.code}
          showIcon
          type={alert.severity === "CRITICAL" ? "error" : alert.severity === "WARNING" ? "warning" : "info"}
          title={alert.message}
        />
      ))}
    </div>
  );
}

export default function AdminCustomersPage() {
  const [filters, setFilters] = useState<FilterValues>(() => ({ ...DEFAULT_FILTERS }));
  const [applied, setApplied] = useState<FilterValues>(() => ({ ...DEFAULT_FILTERS }));
  const [report, setReport] = useState<CustomerInsightsReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");

  const [segmentFilter, setSegmentFilter] = useState("ALL");
  const [sort, setSort] = useState("monetary");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [customers, setCustomers] = useState<CustomerListResponse | null>(null);
  const [customersLoading, setCustomersLoading] = useState(true);
  const [customersError, setCustomersError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  const loadInsights = useCallback(async (values: FilterValues) => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ days: values.days, months: values.months });
      const data = await apiFetch<CustomerInsightsReport>(`/admin/customer-insights?${params.toString()}`, {
        token: token(),
      });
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
    void loadInsights(applied);
  }, [loadInsights, applied]);

  useEffect(() => {
    let cancelled = false;
    async function loadCustomers() {
      setCustomersLoading(true);
      setCustomersError("");
      try {
        const params = new URLSearchParams({
          page: String(page),
          limit: String(pageSize),
          sort,
        });
        if (segmentFilter !== "ALL") params.set("segment", segmentFilter);
        const data = await apiFetch<CustomerListResponse>(
          `/admin/customer-insights/customers?${params.toString()}`,
          { token: token() },
        );
        if (!cancelled) setCustomers(data);
      } catch (e) {
        if (!cancelled) {
          setCustomers(null);
          setCustomersError(apiErrorMessageVi(e));
        }
      } finally {
        if (!cancelled) setCustomersLoading(false);
      }
    }
    void loadCustomers();
    return () => {
      cancelled = true;
    };
  }, [segmentFilter, sort, page, pageSize, refreshKey]);

  function applyFilters() {
    setApplied({ ...filters });
    setPage(1);
    setRefreshKey((key) => key + 1);
  }

  function resetFilters() {
    const next = { ...DEFAULT_FILTERS };
    setFilters(next);
    setApplied(next);
    setSegmentFilter("ALL");
    setSort("monetary");
    setPage(1);
    setPageSize(25);
    setRefreshKey((key) => key + 1);
  }

  function refresh() {
    void loadInsights(applied);
    setRefreshKey((key) => key + 1);
  }

  function handlePageChange(nextPage: number, nextPageSize: number) {
    if (nextPageSize !== pageSize) {
      setPageSize(nextPageSize);
      setPage(1);
    } else {
      setPage(nextPage);
    }
  }

  const summary = report?.summary;
  const csvPath = `/admin/reports/customer-insights.csv?days=${encodeURIComponent(applied.days)}&months=${encodeURIComponent(applied.months)}`;
  const maxOffset = Math.max(0, (report?.monthLabels.length ?? 1) - 1);

  const segmentOptions = [
    { value: "ALL", label: "Tất cả phân khúc" },
    ...SEGMENT_ORDER.map((segment) => ({
      value: segment,
      label:
        report?.segmentCounts?.[segment] !== undefined
          ? `${SEGMENT_LABELS[segment]} (${formatCount(report.segmentCounts[segment])})`
          : SEGMENT_LABELS[segment],
    })),
  ];

  const topColumns: TableProps<TopCustomer>["columns"] = [
    {
      title: "#",
      key: "rank",
      width: 44,
      align: "center",
      render: (_value, _row, index) => <span className="tabular-nums font-semibold">{index + 1}</span>,
    },
    {
      title: "Khách hàng",
      key: "customer",
      width: 230,
      render: (_, row) => (
        <div className="min-w-[160px]">
          <div className="font-semibold text-[#eef2f7]">{row.name}</div>
          <div className="text-[11px] text-[#8a919e]">{row.maskedEmail}</div>
        </div>
      ),
    },
    {
      title: "Phân khúc",
      key: "segment",
      width: 160,
      render: (_, row) => <SegmentChip segment={row.segment} />,
    },
    {
      title: "RFM",
      key: "rfm",
      width: 150,
      render: (_, row) => <RfmBadges rfm={row.rfm} />,
    },
    {
      title: "Đơn",
      dataIndex: "orderCount",
      key: "orderCount",
      width: 72,
      align: "right",
      render: (value: number) => <span className="tabular-nums">{formatCount(value)}</span>,
    },
    {
      title: "Tổng chi tiêu",
      dataIndex: "totalSpendVnd",
      key: "totalSpendVnd",
      width: 150,
      align: "right",
      render: (value: string) => <span className="tabular-nums font-semibold">{formatVnd(value)}</span>,
    },
    {
      title: "Đơn cuối",
      key: "lastOrder",
      width: 170,
      render: (_, row) =>
        row.lastOrderAt ? (
          <div>
            <div className="text-xs text-[#e2e8f0]">{shortDateTimeVi(row.lastOrderAt)}</div>
            <div className="text-[11px] text-[#8a919e]">
              {row.daysSinceLastOrder === null ? "—" : `${formatCount(row.daysSinceLastOrder)} ngày trước`}
            </div>
          </div>
        ) : (
          <span className="opacity-50">—</span>
        ),
    },
  ];

  const customerColumns: TableProps<CustomerListItem>["columns"] = [
    {
      title: "Khách hàng",
      key: "customer",
      width: 220,
      render: (_, row) => (
        <div className="min-w-[160px]">
          <div className="font-semibold text-[#eef2f7]">{row.name}</div>
          <div className="text-[11px] text-[#8a919e]">
            {row.maskedEmail} · từ {shortDateTimeVi(row.memberSince)}
          </div>
        </div>
      ),
    },
    {
      title: "Phân khúc",
      key: "segment",
      width: 160,
      render: (_, row) => <SegmentChip segment={row.segment} />,
    },
    {
      title: "RFM",
      key: "rfm",
      width: 150,
      render: (_, row) => <RfmBadges rfm={row.rfm} />,
    },
    {
      title: "Đơn hàng",
      key: "orders",
      width: 120,
      align: "right",
      render: (_, row) => (
        <div>
          <div className="tabular-nums font-semibold">{formatCount(row.orderCount)}</div>
          <div className="text-[11px] text-[#8a919e]">TB {formatVnd(row.avgOrderValueVnd)}</div>
        </div>
      ),
    },
    {
      title: "Tổng chi tiêu",
      dataIndex: "totalSpendVnd",
      key: "totalSpendVnd",
      width: 140,
      align: "right",
      render: (value: string) => <span className="tabular-nums font-semibold">{formatVnd(value)}</span>,
    },
    {
      title: "Tương tác",
      key: "activity",
      width: 160,
      render: (_, row) => (
        <div className="text-[11px] text-[#8a919e]">
          Lái thử {formatCount(row.testDriveCount)} · Bảo dưỡng {formatCount(row.serviceCount)} · Đánh giá{" "}
          {formatCount(row.reviewCount)}
        </div>
      ),
    },
    {
      title: "Đơn cuối",
      key: "lastOrder",
      width: 160,
      render: (_, row) =>
        row.lastOrderAt ? (
          <div>
            <div className="text-xs text-[#e2e8f0]">{shortDateTimeVi(row.lastOrderAt)}</div>
            <div className="text-[11px] text-[#8a919e]">
              {row.daysSinceLastOrder === null ? "—" : `${formatCount(row.daysSinceLastOrder)} ngày trước`}
            </div>
          </div>
        ) : (
          <span className="opacity-50">Chưa mua</span>
        ),
    },
    {
      title: "Cảnh báo",
      key: "risk",
      width: 170,
      render: (_, row) =>
        row.riskFlags.length === 0 ? (
          <span className="opacity-50">—</span>
        ) : (
          <Space size={4} wrap>
            {row.riskFlags.map((flag) => {
              const meta = RISK_META[flag] ?? { label: flag, tone: "INACTIVE" };
              return <StatusDotChip key={flag} status={meta.tone} label={meta.label} />;
            })}
          </Space>
        ),
    },
  ];

  const cohortColumns: TableProps<CohortRow>["columns"] = [
    {
      title: "Nhóm khách",
      dataIndex: "cohort",
      key: "cohort",
      fixed: "left",
      width: 140,
      render: (value: string) => <span className="font-semibold text-[#eef2f7]">{monthLabelVi(value)}</span>,
    },
    {
      title: "Quy mô",
      dataIndex: "size",
      key: "size",
      width: 84,
      align: "right",
      render: (value: number) => <span className="tabular-nums">{formatCount(value)}</span>,
    },
    ...Array.from({ length: maxOffset + 1 }, (_, offset) => ({
      title: offset === 0 ? "+0" : `+${offset}`,
      key: `offset_${offset}`,
      width: 108,
      align: "center" as const,
      render: (_value: unknown, row: CohortRow) => {
        const cell = row.retention.find((item) => item.monthOffset === offset);
        if (!cell || row.size === 0) return <span className="text-[#8a919e]">—</span>;
        const alpha = Math.max(0.08, Math.min(0.6, (cell.rateBps / 10000) * 0.55));
        const background =
          cell.rateBps >= 6000
            ? `rgba(52, 211, 153, ${alpha})`
            : cell.rateBps >= 3000
              ? `rgba(251, 191, 36, ${alpha})`
              : cell.rateBps > 0
                ? `rgba(255, 180, 171, ${alpha})`
                : "rgba(255, 255, 255, 0.04)";
        return (
          <Tooltip title={`${formatCount(cell.retained)}/${formatCount(row.size)} khách · ${formatBps(cell.rateBps)}`}>
            <div
              className="rounded-md px-2 py-1 text-center text-xs font-semibold tabular-nums"
              style={{
                backgroundColor: background,
                color: cell.rateBps === 0 ? "#8a919e" : "#eef2f7",
              }}
            >
              {formatBps(cell.rateBps)}
            </div>
          </Tooltip>
        );
      },
    })),
  ];

  const segments = report?.segments ?? [];
  const alertSeverityDonut = [
    { key: "CRITICAL", label: "Nghiêm trọng", color: CHART_COLORS.rose },
    { key: "WARNING", label: "Cảnh báo", color: CHART_COLORS.amber },
    { key: "INFO", label: "Thông tin", color: CHART_COLORS.cyan },
  ]
    .map((meta) => ({
      label: meta.label,
      color: meta.color,
      value: (report?.alerts ?? []).filter((alert) => alert.severity === meta.key).length,
    }))
    .filter((entry) => entry.value > 0);
  const segmentDonut = segments
    .filter((segment) => segment.count > 0)
    .map((segment) => ({
      label: SEGMENT_LABELS[segment.segment] ?? segment.segment,
      value: segment.count,
      formatted: `${formatCount(segment.count)} khách`,
      color: SEGMENT_COLOR[segment.segment] ?? CHART_COLORS.slate,
    }));
  const segmentRevenueItems = [...segments]
    .sort((a, b) => compareVndDesc(a.revenueVnd, b.revenueVnd))
    .map((segment) => ({
      label: SEGMENT_LABELS[segment.segment] ?? segment.segment,
      value: toChartNumber(segment.revenueVnd),
      formatted: formatVnd(segment.revenueVnd),
      color: SEGMENT_COLOR[segment.segment] ?? CHART_COLORS.slate,
      secondary: `${formatCount(segment.count)} khách · ${formatBps(segment.revenueShareBps)} doanh thu`,
    }));
  const maxCohortOffset = Math.max(
    0,
    (report?.monthLabels?.length ?? 1) - 1,
    ...(report?.cohorts ?? []).flatMap((row) => row.retention.map((cell) => cell.monthOffset)),
  );
  const cohortColumnsLabels = Array.from({ length: maxCohortOffset + 1 }, (_, offset) =>
    offset === 0 ? "+0" : `+${offset}`,
  );
  const cohortHeatRows = (report?.cohorts ?? []).map((row) => monthLabelVi(row.cohort));
  const cohortHeatValues = (report?.cohorts ?? []).map((row) =>
    cohortColumnsLabels.map((_, offset) => {
      if (row.size <= 0) return null;
      const cell = row.retention.find((item) => item.monthOffset === offset);
      return cell ? cell.rateBps / 100 : null;
    }),
  );
  const cohortAverageRetention = cohortColumnsLabels.map((_, offset) => {
    let retained = 0;
    let size = 0;
    for (const row of report?.cohorts ?? []) {
      if (row.size <= 0) continue;
      const cell = row.retention.find((item) => item.monthOffset === offset);
      if (!cell) continue;
      retained += cell.retained;
      size += row.size;
    }
    return size > 0 ? (retained / size) * 100 : 0;
  });
  const topSpendItems = (report?.topCustomers ?? []).slice(0, 10).map((customer, index) => ({
    label: `#${index + 1} ${customer.name}`,
    value: toChartNumber(customer.totalSpendVnd),
    formatted: formatVnd(customer.totalSpendVnd),
    color: SEGMENT_COLOR[customer.segment] ?? CHART_COLORS.blue,
    secondary: `${customer.maskedEmail} · ${formatCount(customer.orderCount)} đơn · ${
      SEGMENT_LABELS[customer.segment] ?? customer.segment
    }`,
  }));
  const aiContext = `Cửa sổ: ${applied.days} ngày · cohort ${applied.months} tháng`;
  const aiContextNote =
    "Tín hiệu AI tổng hợp theo cửa sổ 30 ngày gần nhất; bộ lọc cửa sổ/cohort chỉ là ngữ cảnh cho câu hỏi.";
  const aiPrompts = [
    "Phân khúc RFM nào đang chiếm tỷ trọng doanh thu cao nhất?",
    "Cohort nào giữ chân tốt hoặc suy giảm nhanh nhất?",
    "Nhóm khách hàng nào có nguy cơ rời bỏ cao cần win-back?",
    "Khách hàng trung thành nên được chăm sóc thế nào?",
    "Vì sao tỷ lệ quay lại thay đổi và nên cải thiện ra sao?",
    "Top khách hàng chi tiêu đang tập trung vào phân khúc nào?",
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Typography.Title level={2} style={{ margin: 0 }}>
            Khách hàng &amp; giữ chân
          </Typography.Title>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            Phân khúc RFM, tỷ lệ giữ chân theo cohort và danh sách khách cần chăm sóc.
          </Typography.Text>
        </div>
        <Space wrap>
          <Button icon={<ReloadOutlined />} loading={loading} onClick={refresh}>
            Làm mới
          </Button>
          <CsvDownloadButton path={csvPath} label="Tải CSV" />
        </Space>
      </div>

      <Card size="small">
        <Form layout="vertical" className="flex flex-wrap gap-3" onFinish={applyFilters}>
          <Form.Item label="Cửa sổ hoạt động" style={{ marginBottom: 0 }}>
            <Select
              aria-label="Cửa sổ hoạt động (ngày)"
              value={filters.days}
              onChange={(value) => setFilters({ ...filters, days: value })}
              options={DAY_OPTIONS}
              style={{ width: 156 }}
            />
          </Form.Item>
          <Form.Item label="Cohort" style={{ marginBottom: 0 }}>
            <Select
              aria-label="Số tháng cohort"
              value={filters.months}
              onChange={(value) => setFilters({ ...filters, months: value })}
              options={MONTH_OPTIONS}
              style={{ width: 156 }}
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
            </Space>
          </Form.Item>
        </Form>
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
              onClick={refresh}
            >
              Thử lại
            </Button>
          }
        />
      ) : null}

      {report?.truncated || report?.cohortTruncated ? (
        <Alert
          type="warning"
          showIcon
          title="Dữ liệu đã được giới hạn"
          description={
            report?.cohortTruncated
              ? "Danh sách đơn dùng cho cohort đã chạm giới hạn 20.000 đơn mới nhất; tỷ lệ giữ chân có thể thấp hơn thực tế."
              : "Phạm vi khách hàng đã chạm giới hạn 5.000 khách đầu tiên; số liệu có thể chưa bao phủ toàn bộ."
          }
        />
      ) : null}

      <AdminAiInsightPanel
        role="ADMIN"
        title="Phân tích bằng AI · Khách hàng &amp; giữ chân"
        context={aiContext}
        contextNote={aiContextNote}
        prompts={aiPrompts}
        placeholder="Hỏi về phân khúc RFM, cohort, giữ chân hoặc rủi ro rời bỏ…"
      />

      {!report && loading ? (
        <>
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-6" aria-hidden="true">
            {Array.from({ length: 6 }, (_, index) => (
              <KpiCard key={index} title="" value="" loading />
            ))}
          </section>
          <Skeleton active title={false} paragraph={{ rows: 8 }} />
        </>
      ) : summary && report ? (
        <>
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
            <KpiCard
              title="Tổng khách hàng"
              value={formatCount(summary.totalCustomers)}
              meta={`${formatCount(summary.customersWithOrders)} đã mua · ${formatCount(summary.newCustomersInWindow)} mới trong kỳ`}
            />
            <KpiCard
              title="Khách hoạt động"
              value={formatCount(summary.activeCustomers)}
              meta={`Trong ${formatCount(report.window.days)} ngày gần nhất`}
            />
            <KpiCard
              title="Tỷ lệ quay lại"
              value={formatBps(summary.repeatRateBps)}
              meta={`${formatCount(summary.repeatCustomers)} khách mua từ 2 lần`}
            />
            <KpiCard
              title="Tổng doanh thu"
              value={formatVnd(summary.totalRevenueVnd)}
              meta={`Trong kỳ ${formatVnd(summary.windowRevenueVnd)}`}
            />
            <KpiCard
              title="LTV trung bình"
              value={formatVnd(summary.avgLifetimeValueVnd)}
              meta={`${summary.avgOrdersPerCustomer.toLocaleString("vi-VN")} đơn/khách`}
            />
            <KpiCard
              title="Khách rủi ro / win-back"
              value={formatCount(summary.winBackCustomers)}
              meta={`Nguy cơ rời bỏ ${formatCount(summary.atRiskCount)} · Đã rời bỏ ${formatCount(summary.churnedCount)}`}
            />
          </section>

          {report.alerts.length > 0 ? (
            <Card title={`Cảnh báo &amp; lưu ý (${formatCount(report.alerts.length)})`} size="small">
              <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_260px]">
                <AlertList alerts={report.alerts} />
                <div role="group" aria-label="Phân bố cảnh báo theo mức độ">
                  <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 8 }}>
                    Mức độ cảnh báo
                  </Typography.Title>
                  <DonutChart
                    title="Phân bố cảnh báo theo mức độ"
                    ariaLabel="Số cảnh báo theo mức độ nghiêm trọng"
                    data={alertSeverityDonut}
                    centerLabel="Cảnh báo"
                    formatValue={(value) => `${formatCount(value)} cảnh báo`}
                    emptyTitle="Không có cảnh báo"
                    emptyHint="Hiện không có cảnh báo khách hàng trong cửa sổ đã chọn."
                  />
                </div>
              </div>
            </Card>
          ) : null}

          <Card
            title="Phân bố phân khúc RFM"
            size="small"
            extra={
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                {report.window.days} ngày · {report.window.months} tháng · cập nhật {shortDateTimeVi(report.generatedAt)}
              </Typography.Text>
            }
          >
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {report.segments.map((segment) => {
                const color = SEGMENT_COLOR[segment.segment] ?? "#c0c7d4";
                return (
                  <div key={segment.segment} className="rounded-xl border border-white/10 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-xs font-semibold text-[#c0c7d4]">
                        <span aria-hidden className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
                        {SEGMENT_LABELS[segment.segment] ?? segment.segment}
                      </span>
                      <span className="text-xs tabular-nums text-[#8a919e]">
                        {formatBps(segment.customerShareBps)}
                      </span>
                    </div>
                    <div className="mt-2 flex items-baseline gap-2">
                      <span className="text-2xl font-bold tabular-nums text-[#eef2f7]">
                        {formatCount(segment.count)}
                      </span>
                      <span className="text-xs text-[#8a919e]">khách</span>
                    </div>
                    <div className="mt-1 text-xs text-[#8a919e]">
                      {formatVnd(segment.revenueVnd)} · {formatBps(segment.revenueShareBps)} doanh thu
                    </div>
                    <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.min(100, segment.customerShareBps / 100)}%`,
                          backgroundColor: color,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>

          <Card title="Phân khúc theo quy mô &amp; doanh thu" size="small">
            <div className="grid gap-6 lg:grid-cols-2">
              <div role="group" aria-label="Cơ cấu khách hàng theo phân khúc">
                <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 10 }}>
                  Cơ cấu khách hàng
                </Typography.Title>
                <DonutChart
                  title="Cơ cấu khách hàng theo phân khúc"
                  ariaLabel="Tỷ trọng số khách hàng theo phân khúc RFM"
                  data={segmentDonut}
                  centerLabel="Khách hàng"
                  totalFormatted={`${formatCount(summary.totalCustomers)} khách`}
                  formatValue={(value) => `${formatCount(value)} khách`}
                  emptyTitle="Chưa có khách hàng theo phân khúc"
                  emptyHint="Phân khúc RFM sẽ hiển thị khi cửa sổ có dữ liệu khách hàng."
                />
              </div>
              <div role="group" aria-label="Xếp hạng phân khúc theo doanh thu">
                <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 10 }}>
                  Đóng góp doanh thu theo phân khúc
                </Typography.Title>
                <RankingBar
                  title="Doanh thu theo phân khúc RFM"
                  ariaLabel="Xếp hạng phân khúc theo doanh thu và tỷ trọng"
                  items={segmentRevenueItems}
                  formatValue={formatVnd}
                  showShare
                  shareTotal={toChartNumber(summary.totalRevenueVnd)}
                  emptyTitle="Chưa có doanh thu theo phân khúc"
                  emptyHint="Doanh thu phân khúc chỉ tính đơn không hủy trong phạm vi khách hàng hiện tại."
                />
              </div>
            </div>
          </Card>

          <Card
            title="Giữ chân theo cohort"
            size="small"
            extra={
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                +k = tháng thứ k kể từ tháng mua đầu tiên
              </Typography.Text>
            }
          >
            <div className="mb-5 grid gap-6 lg:grid-cols-2">
              <div role="group" aria-label="Bản đồ nhiệt giữ chân theo cohort">
                <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 10 }}>
                  Bản đồ nhiệt giữ chân
                </Typography.Title>
                <Heatmap
                  title="Tỷ lệ giữ chân theo cohort"
                  ariaLabel="Bảng nhiệt tỷ lệ giữ chân khách hàng theo cohort và tháng tuổi"
                  rows={cohortHeatRows}
                  columns={cohortColumnsLabels}
                  values={cohortHeatValues}
                  formatValue={(value) => formatPercentVi(value, 1)}
                  color={CHART_COLORS.green}
                  emptyTitle="Chưa có dữ liệu giữ chân cohort"
                  emptyHint="Chọn số tháng cohort và bấm Áp dụng để xem tỷ lệ giữ chân."
                />
              </div>
              <div role="group" aria-label="Xu hướng giữ chân trung bình theo tháng tuổi">
                <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 10 }}>
                  Giữ chân trung bình theo tháng tuổi
                </Typography.Title>
                <TrendLineChart
                  title="Tỷ lệ giữ chân trung bình theo tháng tuổi"
                  ariaLabel="Tỷ lệ giữ chân trung bình có trọng số theo tháng tuổi cohort"
                  buckets={cohortColumnsLabels}
                  series={[
                    {
                      label: "Tỷ lệ giữ chân TB",
                      color: CHART_COLORS.green,
                      values: cohortAverageRetention,
                    },
                  ]}
                  formatValue={(value) => formatPercentVi(value, 1)}
                  formatAxis={(value) => `${value.toLocaleString("vi-VN", { maximumFractionDigits: 1 })}%`}
                  height={230}
                  area
                  emptyTitle="Chưa có dữ liệu giữ chân trung bình"
                  emptyHint="Tỷ lệ trung bình chỉ tính các cohort có phát sinh khách trong tháng tuổi tương ứng."
                />
              </div>
            </div>
            <Table<CohortRow>
              size="small"
              rowKey="cohort"
              loading={loading}
              dataSource={report.cohorts}
              columns={cohortColumns}
              pagination={false}
              scroll={{ x: 224 + (maxOffset + 1) * 108 }}
              locale={{
                emptyText: <TableEmpty title="Chưa có cohort" hint="Chọn số tháng cohort và bấm Áp dụng." />,
              }}
            />
          </Card>

          <Card title="Top khách hàng theo chi tiêu" size="small">
            <div role="group" aria-label="Xếp hạng khách hàng theo tổng chi tiêu" className="mb-5">
              <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 10 }}>
                Khách hàng chi tiêu cao nhất
              </Typography.Title>
              <RankingBar
                title="Top khách hàng theo tổng chi tiêu"
                ariaLabel="Xếp hạng khách hàng theo tổng chi tiêu và tỷ trọng doanh thu"
                items={topSpendItems}
                formatValue={formatVnd}
                maxItems={10}
                showShare
                shareTotal={toChartNumber(summary.totalRevenueVnd)}
                emptyTitle="Chưa có khách mua hàng để xếp hạng"
                emptyHint="Khách hàng có đơn không hủy trong phạm vi hiện tại sẽ xuất hiện tại đây."
              />
            </div>
            <Table<TopCustomer>
              size="small"
              rowKey="customerId"
              loading={loading}
              dataSource={report.topCustomers}
              columns={topColumns}
              pagination={false}
              scroll={{ x: 980 }}
              locale={{
                emptyText: (
                  <TableEmpty
                    title="Chưa có khách mua hàng"
                    hint="Không có đơn hàng không hủy nào trong phạm vi khách hàng hiện tại."
                  />
                ),
              }}
            />
          </Card>

          <Card
            title="Danh sách khách hàng"
            size="small"
            extra={
              <Space wrap>
                <Select
                  aria-label="Lọc theo phân khúc"
                  value={segmentFilter}
                  onChange={(value) => {
                    setSegmentFilter(value);
                    setPage(1);
                  }}
                  options={segmentOptions}
                  style={{ width: 220 }}
                />
                <Select
                  aria-label="Sắp xếp danh sách khách hàng"
                  value={sort}
                  onChange={(value) => {
                    setSort(value);
                    setPage(1);
                  }}
                  options={SORT_OPTIONS}
                  style={{ width: 190 }}
                />
              </Space>
            }
          >
            {customersError ? (
              <Alert
                type="error"
                showIcon
                title={customersError}
                closable
                onClose={() => setCustomersError("")}
                style={{ marginBottom: 12 }}
              />
            ) : null}
            <Table<CustomerListItem>
              size="small"
              rowKey="customerId"
              loading={customersLoading}
              dataSource={customers?.data ?? []}
              columns={customerColumns}
              scroll={{ x: 1280 }}
              pagination={{
                current: page,
                pageSize,
                total: customers?.meta.total ?? 0,
                showSizeChanger: true,
                pageSizeOptions: [10, 25, 50, 100],
                showTotal: (total) => `${formatCount(total)} khách`,
                onChange: handlePageChange,
              }}
              locale={{
                emptyText: (
                  <TableEmpty
                    title="Không có khách hàng phù hợp"
                    hint="Thử bỏ lọc phân khúc hoặc chọn phân khúc khác."
                  />
                ),
              }}
            />
          </Card>

          {Object.keys(report.definitions ?? {}).length > 0 ? (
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
          <TableEmpty title="Chưa có dữ liệu khách hàng" hint="Chọn khoảng thời gian và bấm Áp dụng." />
        </Card>
      ) : null}
    </div>
  );
}
