"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Card, Form, Input, Select, Skeleton, Space, Table, Tooltip, Typography } from "antd";
import type { TableProps } from "antd";
import { ReloadOutlined, TrophyOutlined } from "@ant-design/icons";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { CsvDownloadButton } from "@/components/finance/CsvDownloadButton";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";
import { AdminAiInsightPanel } from "@/components/admin/AdminAiInsightPanel";
import { DonutChart, KpiCard, RankingBar, StackedBarChart } from "@/components/admin/AdminStatCharts";
import {
  CHART_COLORS,
  chartColor,
  formatPercentVi,
  toChartNumber,
  truncateLabel,
} from "@/components/admin/AdminStatChartCore";
import { StatusDotChip } from "@/components/admin/cockpit/StatusDotChip";
import { formatCount, formatVnd, shortDateTimeVi } from "@/lib/admin-finance-insights";
import { toBigIntOrZero } from "@/lib/formatters";

type Band = "A" | "B" | "C" | "D";

type DealerScorecardAlert = {
  code: string;
  severity: string;
  message: string;
};

type DealerScorecardDealer = {
  id: string;
  name: string;
  province: string;
  city: string;
  status: string;
  metrics: {
    sales: {
      orderCount: number;
      paidOrderCount: number;
      deliveredOrderCount: number;
      cancelledOrderCount: number;
      gmvVnd: string;
      deliveredGmvVnd: string;
      depositCollectedVnd: string;
      avgOrderValueVnd: string;
      cancelRateBps: number;
    };
    testDrives: {
      total: number;
      completed: number;
      cancelled: number;
      bookedActive: number;
      completionRateBps: number;
      cancelRateBps: number;
    };
    service: {
      total: number;
      completed: number;
      cancelled: number;
      inProgress: number;
      completionRateBps: number;
      overdueServiceCount: number;
    };
    inventory: {
      inStock: number;
      inTransit: number;
      preorder: number;
      reserved: number;
      allocated: number;
      staleCount: number;
      inStockValueVnd: string;
    };
  };
  scores: {
    salesScore: number;
    orderHealthScore: number;
    leadScore: number;
    serviceScore: number;
    inventoryScore: number;
    totalScore: number;
    band: Band;
    rank: number;
  };
  alerts: DealerScorecardAlert[];
};

type DealerScorecard = {
  generatedAt: string;
  window: { fromIso: string; toIso: string };
  staleDays: number;
  weights: { salesScore: number; orderHealthScore: number; leadScore: number; serviceScore: number; inventoryScore: number };
  definitions: Record<string, string>;
  summary: {
    dealerCount: number;
    avgScore: number;
    totalGmvVnd: string;
    totalOrders: number;
    bandCounts: Record<Band, number>;
    topDealerId: string | null;
    topDealerName: string | null;
  };
  truncated: boolean;
  dealers: DealerScorecardDealer[];
};

type DealerOption = { id: string; name: string };

type FilterValues = { from: string; to: string; dealerId: string; staleDays: string };

const DAY = 86_400_000;
const token = () => localStorage.getItem(STORAGE_KEYS.token);

const BAND_STYLE: Record<Band, { color: string; label: string }> = {
  A: { color: "#34d399", label: "Xuất sắc" },
  B: { color: "#3b9dff", label: "Tốt" },
  C: { color: "#fbbf24", label: "Trung bình" },
  D: { color: "#ffb4ab", label: "Cần cải thiện" },
};

const ALERT_META: Record<string, { label: string; tone: string }> = {
  HIGH_ORDER_CANCEL_RATE: { label: "Hủy đơn cao", tone: "EXPIRED" },
  OVERDUE_SERVICE: { label: "Bảo dưỡng quá hạn", tone: "REQUESTED" },
  STALE_INVENTORY: { label: "Tồn kho lâu", tone: "PREORDER" },
  NO_ACTIVITY: { label: "Không hoạt động", tone: "INACTIVE" },
};

const DEFINITION_LABELS: Record<string, string> = {
  window: "Khoảng thời gian",
  sales: "Doanh số",
  testDrives: "Lái thử",
  service: "Bảo dưỡng",
  inventory: "Tồn kho",
  scoring: "Công thức điểm",
  bands: "Xếp hạng A/B/C/D",
  ranking: "Thứ tự xếp hạng",
  alerts: "Cảnh báo",
};

type ComponentKey = "salesScore" | "orderHealthScore" | "leadScore" | "serviceScore" | "inventoryScore";

const COMPONENTS: Array<{ key: ComponentKey; max: number; label: string; formula: string; color: string }> = [
  { key: "salesScore", max: 40, label: "Doanh số (GMV)", formula: "round(40 × GMV / GMV lớn nhất)", color: CHART_COLORS.blue },
  { key: "orderHealthScore", max: 15, label: "Sức khỏe đơn", formula: "round(15 × đơn không hủy / tổng đơn)", color: CHART_COLORS.green },
  { key: "leadScore", max: 15, label: "Lái thử", formula: "round(15 × lái thử hoàn tất / tổng lái thử)", color: CHART_COLORS.cyan },
  { key: "serviceScore", max: 15, label: "Bảo dưỡng", formula: "round(15 × hoàn tất / tổng) − 2 × quá hạn (tối thiểu 0)", color: CHART_COLORS.amber },
  { key: "inventoryScore", max: 15, label: "Tồn kho", formula: "round(15 × (1 − tồn lâu / tồn kho))", color: CHART_COLORS.purple },
];

function defaultRange(): { from: string; to: string } {
  const now = Date.now();
  return {
    from: new Date(now - 29 * DAY).toISOString().slice(0, 10),
    to: new Date(now).toISOString().slice(0, 10),
  };
}

function initialFilters(): FilterValues {
  return { ...defaultRange(), dealerId: "", staleDays: "90" };
}

const validDateInput = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);
const isWindowValid = (from: string, to: string) => validDateInput(from) && validDateInput(to) && from <= to;

function formatBps(value: number): string {
  return `${(value / 100).toFixed(1)}%`;
}

function filterParams(values: FilterValues): URLSearchParams {
  const params = new URLSearchParams();
  if (values.from) params.set("from", values.from);
  if (values.to) params.set("to", values.to);
  if (values.dealerId) params.set("dealerId", values.dealerId);
  params.set("staleDays", values.staleDays);
  return params;
}

function BandChip({ band }: { band: Band }) {
  const style = BAND_STYLE[band];
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold leading-4"
      style={{ color: style.color, backgroundColor: `${style.color}1a`, borderColor: `${style.color}40` }}
    >
      <span aria-hidden className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: style.color }} />
      Hạng {band}
    </span>
  );
}

function ScoreBar({ value, max, color }: { value: number; max: number; color: string }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, Math.round((value / max) * 100))) : 0;
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
      <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: color }} />
    </div>
  );
}

function AlertChips({ alerts }: { alerts: DealerScorecardAlert[] }) {
  if (alerts.length === 0) return <span className="opacity-50">—</span>;
  return (
    <Space size={4} wrap>
      {alerts.slice(0, 2).map((alert) => {
        const meta = ALERT_META[alert.code] ?? { label: alert.code, tone: "INACTIVE" };
        return (
          <Tooltip key={alert.code} title={alert.message}>
            <span>
              <StatusDotChip status={meta.tone} label={meta.label} />
            </span>
          </Tooltip>
        );
      })}
      {alerts.length > 2 ? <span className="text-xs opacity-60">+{alerts.length - 2}</span> : null}
    </Space>
  );
}

function MetricGroup({ title, rows }: { title: string; rows: Array<[string, string]> }) {
  return (
    <div className="rounded-lg border border-white/10 p-3">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-[#8a919e]">{title}</div>
      <dl className="mt-2 space-y-1.5">
        {rows.map(([label, value]) => (
          <div key={label} className="flex items-baseline justify-between gap-3 text-xs">
            <dt className="text-[#8a919e]">{label}</dt>
            <dd className="tabular-nums text-[#e2e8f0]">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function DealerDetail({ row, definitions }: { row: DealerScorecardDealer; definitions: Record<string, string> }) {
  const { sales, testDrives, service, inventory } = row.metrics;
  const bandColor = BAND_STYLE[row.scores.band].color;
  return (
    <div className="space-y-4 py-1">
      <div className="grid gap-4 xl:grid-cols-2">
        <div>
          <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#8a919e]">Phân rã điểm thành phần</div>
          <div className="space-y-3">
            {COMPONENTS.map((component) => (
              <div key={component.key}>
                <div className="flex items-baseline justify-between gap-3 text-xs">
                  <span className="font-medium text-[#e2e8f0]">
                    {component.label}
                    <span className="ml-2 text-[11px] font-normal text-[#8a919e]">{component.formula}</span>
                  </span>
                  <span className="shrink-0 tabular-nums font-semibold">
                    {row.scores[component.key]}/{component.max}
                  </span>
                </div>
                <div className="mt-1.5">
                  <ScoreBar value={row.scores[component.key]} max={component.max} color={bandColor} />
                </div>
              </div>
            ))}
            <div className="flex items-baseline justify-between border-t border-white/10 pt-2 text-sm">
              <span className="font-semibold">Tổng điểm</span>
              <span className="tabular-nums font-bold">
                {row.scores.totalScore}/100
              </span>
            </div>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <MetricGroup
            title="Doanh số"
            rows={[
              ["Tổng đơn", formatCount(sales.orderCount)],
              ["Đã cọc/phân bổ/giao", formatCount(sales.paidOrderCount)],
              ["Đã giao", formatCount(sales.deliveredOrderCount)],
              ["Đã hủy", formatCount(sales.cancelledOrderCount)],
              ["Tỷ lệ hủy", formatBps(sales.cancelRateBps)],
              ["GMV", formatVnd(sales.gmvVnd)],
              ["GMV đã giao", formatVnd(sales.deliveredGmvVnd)],
              ["Cọc đã thu", formatVnd(sales.depositCollectedVnd)],
              ["Giá trị đơn TB", formatVnd(sales.avgOrderValueVnd)],
            ]}
          />
          <MetricGroup
            title="Lái thử"
            rows={[
              ["Tổng", formatCount(testDrives.total)],
              ["Hoàn tất", formatCount(testDrives.completed)],
              ["Đã hủy", formatCount(testDrives.cancelled)],
              ["Đang chờ", formatCount(testDrives.bookedActive)],
              ["Tỷ lệ hoàn tất", formatBps(testDrives.completionRateBps)],
              ["Tỷ lệ hủy", formatBps(testDrives.cancelRateBps)],
            ]}
          />
          <MetricGroup
            title="Bảo dưỡng"
            rows={[
              ["Tổng", formatCount(service.total)],
              ["Hoàn tất", formatCount(service.completed)],
              ["Đã hủy", formatCount(service.cancelled)],
              ["Đang thực hiện", formatCount(service.inProgress)],
              ["Tỷ lệ hoàn tất", formatBps(service.completionRateBps)],
              ["Quá hạn (hiện tại)", formatCount(service.overdueServiceCount)],
            ]}
          />
          <MetricGroup
            title="Tồn kho hiện tại"
            rows={[
              ["Trong kho", formatCount(inventory.inStock)],
              ["Vận chuyển", formatCount(inventory.inTransit)],
              ["Đặt trước", formatCount(inventory.preorder)],
              ["Đang giữ", formatCount(inventory.reserved)],
              ["Đã phân bổ", formatCount(inventory.allocated)],
              ["Tồn lâu", formatCount(inventory.staleCount)],
              ["Giá trị tồn kho", formatVnd(inventory.inStockValueVnd)],
            ]}
          />
        </div>
      </div>

      {row.alerts.length > 0 ? (
        <div>
          <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#8a919e]">Cảnh báo</div>
          <div className="space-y-1.5">
            {row.alerts.map((alert) => {
              const meta = ALERT_META[alert.code] ?? { label: alert.code, tone: "INACTIVE" };
              return (
                <div key={alert.code} className="flex flex-wrap items-center gap-2 text-xs">
                  <StatusDotChip status={meta.tone} label={meta.label} />
                  <span className="text-[#c0c7d4]">{alert.message}</span>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      <div>
        <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#8a919e]">Công thức & định nghĩa</div>
        <dl className="grid gap-2 sm:grid-cols-2">
          {Object.entries(definitions).map(([key, text]) => (
            <div key={key} className="rounded-lg border border-white/10 p-2.5">
              <dt className="text-[11px] font-semibold text-[#c0c7d4]">{DEFINITION_LABELS[key] ?? key}</dt>
              <dd className="mt-1 text-[11px] leading-5 text-[#8a919e]">{text}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}

export default function AdminDealerScorecardPage() {
  const [filters, setFilters] = useState<FilterValues>(() => initialFilters());
  const [applied, setApplied] = useState<FilterValues>(() => initialFilters());
  const [scorecard, setScorecard] = useState<DealerScorecard | null>(null);
  const [dealers, setDealers] = useState<DealerOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");

  const fetchScorecard = useCallback(async (values: FilterValues) => {
    if (!isWindowValid(values.from, values.to)) {
      setError("Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const data = await apiFetch<DealerScorecard>(`/admin/dealer-scorecard?${filterParams(values).toString()}`, { token: token() });
      setScorecard(data);
    } catch (e) {
      setScorecard(null);
      setError(apiErrorMessageVi(e));
    } finally {
      setLoading(false);
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void fetchScorecard(applied);
  }, [fetchScorecard, applied]);

  useEffect(() => {
    apiFetch<DealerOption[]>("/dealers")
      .then((list) => setDealers(Array.isArray(list) ? list : []))
      .catch(() => {});
  }, []);

  function applyFilters() {
    if (!isWindowValid(filters.from, filters.to)) {
      setError("Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.");
      return;
    }
    setError("");
    setApplied({ ...filters });
  }

  function resetFilters() {
    const next = initialFilters();
    setFilters(next);
    setApplied(next);
  }

  const summary = scorecard?.summary;
  const dealersList = scorecard?.dealers ?? [];
  const topDealer = dealersList.find((dealer) => dealer.id === summary?.topDealerId) ?? dealersList[0] ?? null;
  const csvPath = `/admin/reports/dealer-scorecard.csv?${filterParams(applied).toString()}`;
  const windowValid = isWindowValid(filters.from, filters.to);

  const selectedDealerName = dealers.find((dealer) => dealer.id === applied.dealerId)?.name;
  const aiContext = `Kỳ ${applied.from} → ${applied.to} · tồn lâu ≥ ${applied.staleDays} ngày · ${selectedDealerName ?? "Tất cả đại lý"}`;
  const aiContextNote =
    "Tín hiệu AI tổng hợp theo cửa sổ 30 ngày gần nhất; kỳ bảng điểm đang chọn chỉ là ngữ cảnh cho câu hỏi.";
  const aiPrompts = [
    `Đại lý nào có điểm thành phần yếu nhất trong kỳ ${applied.from} → ${applied.to}?`,
    "Vì sao tỷ lệ hủy đơn hoặc bảo dưỡng quá hạn của một đại lý tăng?",
    "Đại lý hạng C/D cần ưu tiên cải thiện chỉ số nào trước?",
    "Cảnh báo tồn kho lâu ảnh hưởng thế nào đến điểm đại lý?",
    "Đại lý dẫn đầu đang giữ lợi thế ở chỉ số nào?",
    "Nên điều chỉnh chính sách vận hành đại lý ra sao?",
  ];

  const rankedDealers = [...dealersList].sort((a, b) => a.scores.rank - b.scores.rank);
  const componentSeries = COMPONENTS.map((component) => ({
    label: component.label,
    color: component.color,
    values: rankedDealers.map((dealer) => dealer.scores[component.key]),
  }));
  const scoreRanking = [...dealersList]
    .sort((a, b) => b.scores.totalScore - a.scores.totalScore)
    .slice(0, 10)
    .map((dealer) => ({
      label: dealer.name,
      value: dealer.scores.totalScore,
      formatted: `${dealer.scores.totalScore}/100`,
      secondary: `Hạng ${dealer.scores.band} · ${BAND_STYLE[dealer.scores.band].label} · GMV ${formatVnd(dealer.metrics.sales.gmvVnd)}`,
      color: BAND_STYLE[dealer.scores.band].color,
    }));
  const gmvTotal = dealersList.reduce((sum, dealer) => sum + Math.max(0, toChartNumber(dealer.metrics.sales.gmvVnd)), 0);
  const gmvRanking = [...dealersList]
    .sort((a, b) => toChartNumber(b.metrics.sales.gmvVnd) - toChartNumber(a.metrics.sales.gmvVnd))
    .slice(0, 10)
    .map((dealer) => ({
      label: dealer.name,
      value: Math.max(0, toChartNumber(dealer.metrics.sales.gmvVnd)),
      formatted: formatVnd(dealer.metrics.sales.gmvVnd),
      secondary: `${formatCount(dealer.metrics.sales.orderCount)} đơn · hủy ${formatBps(dealer.metrics.sales.cancelRateBps)} · ${dealer.province}`,
      color: BAND_STYLE[dealer.scores.band].color,
    }));
  const bandDonut = (["A", "B", "C", "D"] as const)
    .map((band) => ({
      label: `Hạng ${band} · ${BAND_STYLE[band].label}`,
      value: summary?.bandCounts?.[band] ?? 0,
      color: BAND_STYLE[band].color,
      formatted: `${formatCount(summary?.bandCounts?.[band] ?? 0)} đại lý`,
    }))
    .filter((item) => item.value > 0);
  const alertCounts = new Map<string, number>();
  for (const dealer of dealersList) {
    for (const alert of dealer.alerts) {
      alertCounts.set(alert.code, (alertCounts.get(alert.code) ?? 0) + 1);
    }
  }
  const alertRanking = [...alertCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([code, count], index) => ({
      label: ALERT_META[code]?.label ?? code,
      value: count,
      formatted: `${formatCount(count)} lượt`,
      secondary: `${formatPercentVi(dealersList.length > 0 ? (count / dealersList.length) * 100 : 0, 1)} đại lý trong kỳ`,
      color: ALERT_META[code]?.tone === "EXPIRED" ? CHART_COLORS.rose : chartColor(index),
    }));

  const columns: TableProps<DealerScorecardDealer>["columns"] = [
    {
      title: "#",
      dataIndex: ["scores", "rank"],
      key: "rank",
      width: 56,
      align: "center",
      render: (rank: number) =>
        rank === 1 ? (
          <span className="inline-flex items-center gap-1 font-bold text-[#fbbf24]">
            <TrophyOutlined aria-label="Hạng nhất" />1
          </span>
        ) : (
          <span className="tabular-nums font-semibold">{rank}</span>
        ),
    },
    {
      title: "Đại lý",
      key: "dealer",
      width: 230,
      render: (_, row) => (
        <div className="min-w-[180px]">
          <div className="flex flex-wrap items-center gap-1.5 font-semibold">
            <span>{row.name}</span>
            {row.scores.rank === 1 ? <StatusDotChip status="ACTIVE" label="Dẫn đầu" /> : null}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[#8a919e]">
            <span>
              {row.province} · {row.city}
            </span>
            <StatusDotChip status={row.status} label={row.status === "ACTIVE" ? "Hoạt động" : "Tạm dừng"} />
          </div>
        </div>
      ),
    },
    {
      title: "Điểm tổng",
      key: "score",
      width: 190,
      sorter: (a, b) => a.scores.totalScore - b.scores.totalScore,
      render: (_, row) => {
        const color = BAND_STYLE[row.scores.band].color;
        return (
          <div className="min-w-[140px]">
            <div className="flex items-baseline justify-between gap-2">
              <span className="tabular-nums text-lg font-bold">{row.scores.totalScore}</span>
              <span className="text-[11px] text-[#8a919e]">/100</span>
              <BandChip band={row.scores.band} />
            </div>
            <div className="mt-1.5">
              <ScoreBar value={row.scores.totalScore} max={100} color={color} />
            </div>
            <div className="mt-1 text-[11px] text-[#8a919e]">{BAND_STYLE[row.scores.band].label}</div>
          </div>
        );
      },
    },
    {
      title: "GMV",
      key: "gmv",
      width: 150,
      align: "right",
      sorter: (a, b) => {
        const left = toBigIntOrZero(a.metrics.sales.gmvVnd);
        const right = toBigIntOrZero(b.metrics.sales.gmvVnd);
        return left === right ? 0 : left > right ? 1 : -1;
      },
      render: (_, row) => (
        <div>
          <div className="tabular-nums font-semibold">{formatVnd(row.metrics.sales.gmvVnd)}</div>
          <div className="text-[11px] text-[#8a919e]">Đã giao {formatVnd(row.metrics.sales.deliveredGmvVnd)}</div>
        </div>
      ),
    },
    {
      title: "Đơn hàng",
      key: "orders",
      width: 130,
      align: "right",
      render: (_, row) => (
        <div>
          <div className="tabular-nums font-semibold">{formatCount(row.metrics.sales.orderCount)}</div>
          <div
            className={`text-[11px] ${row.metrics.sales.cancelledOrderCount > 0 ? "text-[#ffb4ab]" : "text-[#8a919e]"}`}
          >
            Hủy {formatCount(row.metrics.sales.cancelledOrderCount)} · {formatBps(row.metrics.sales.cancelRateBps)}
          </div>
        </div>
      ),
    },
    {
      title: "Lái thử",
      key: "testDrives",
      width: 140,
      align: "right",
      render: (_, row) => {
        const { total, completed, completionRateBps } = row.metrics.testDrives;
        return (
          <div>
            <div className="tabular-nums font-semibold">{formatCount(total)}</div>
            <div className="text-[11px] text-[#8a919e]">
              {total > 0 ? `${completed}/${total} hoàn tất · ${formatBps(completionRateBps)}` : "Chưa có"}
            </div>
          </div>
        );
      },
    },
    {
      title: "Bảo dưỡng",
      key: "service",
      width: 150,
      align: "right",
      render: (_, row) => {
        const { total, completed, completionRateBps, overdueServiceCount } = row.metrics.service;
        return (
          <div>
            <div className="tabular-nums font-semibold">{total > 0 ? formatBps(completionRateBps) : "—"}</div>
            <div className="text-[11px] text-[#8a919e]">
              {completed}/{total} hoàn tất
              {overdueServiceCount > 0 ? (
                <span className="text-[#ffb4ab]"> · {formatCount(overdueServiceCount)} quá hạn</span>
              ) : null}
            </div>
          </div>
        );
      },
    },
    {
      title: "Tồn kho",
      key: "inventory",
      width: 130,
      align: "right",
      render: (_, row) => {
        const { inStock, staleCount, inStockValueVnd } = row.metrics.inventory;
        return (
          <div>
            <div className="tabular-nums font-semibold">{formatCount(inStock)}</div>
            <div className={`text-[11px] ${staleCount > 0 ? "text-[#fbbf24]" : "text-[#8a919e]"}`}>
              {staleCount > 0 ? `${formatCount(staleCount)} tồn lâu` : "Không tồn lâu"}
            </div>
            <div className="text-[11px] text-[#8a919e]">{formatVnd(inStockValueVnd)}</div>
          </div>
        );
      },
    },
    {
      title: "Cảnh báo",
      key: "alerts",
      width: 190,
      render: (_, row) => <AlertChips alerts={row.alerts} />,
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Typography.Title level={2} style={{ margin: 0 }}>
            Bảng điểm hiệu suất đại lý
          </Typography.Title>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            Xếp hạng minh bạch theo doanh số, sức khỏe đơn, lái thử, bảo dưỡng và tồn kho.
          </Typography.Text>
        </div>
        <Space wrap>
          <CsvDownloadButton path={csvPath} label="Tải CSV" />
        </Space>
      </div>

      <Card size="small">
        <Form layout="vertical" className="flex flex-wrap gap-3" onFinish={applyFilters}>
          <Form.Item label="Từ ngày" style={{ marginBottom: 0 }}>
            <Input
              aria-label="Từ ngày bảng điểm đại lý"
              type="date"
              value={filters.from}
              onChange={(event) => setFilters({ ...filters, from: event.target.value })}
              style={{ width: 168 }}
            />
          </Form.Item>
          <Form.Item label="Đến ngày" style={{ marginBottom: 0 }}>
            <Input
              aria-label="Đến ngày bảng điểm đại lý"
              type="date"
              value={filters.to}
              onChange={(event) => setFilters({ ...filters, to: event.target.value })}
              style={{ width: 168 }}
            />
          </Form.Item>
          <Form.Item label="Đại lý" style={{ marginBottom: 0 }}>
            <Select
              aria-label="Lọc theo đại lý"
              allowClear
              showSearch
              optionFilterProp="label"
              placeholder="Tất cả đại lý"
              value={filters.dealerId || undefined}
              onChange={(value) => setFilters({ ...filters, dealerId: value ?? "" })}
              options={dealers.map((dealer) => ({ value: dealer.id, label: dealer.name }))}
              style={{ width: 220 }}
            />
          </Form.Item>
          <Form.Item label="Ngưỡng tồn lâu" style={{ marginBottom: 0 }}>
            <Select
              aria-label="Ngưỡng tồn lâu (ngày)"
              value={filters.staleDays}
              onChange={(value) => setFilters({ ...filters, staleDays: value })}
              options={[
                { value: "60", label: "Tồn lâu ≥ 60 ngày" },
                { value: "90", label: "Tồn lâu ≥ 90 ngày" },
                { value: "120", label: "Tồn lâu ≥ 120 ngày" },
              ]}
              style={{ width: 176 }}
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
                onClick={() => void fetchScorecard(applied)}
              >
                Làm mới
              </Button>
            </Space>
          </Form.Item>
        </Form>
        {!windowValid ? (
          <Typography.Paragraph type="danger" style={{ marginTop: 10, marginBottom: 0, fontSize: 12 }}>
            Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.
          </Typography.Paragraph>
        ) : null}
        <Typography.Paragraph type="secondary" style={{ marginTop: 8, marginBottom: 0, fontSize: 12 }}>
          Cửa sổ tối đa 366 ngày; mặc định 30 ngày gần nhất. Ngưỡng tồn lâu ảnh hưởng điểm tồn kho và cảnh báo tồn kho.
        </Typography.Paragraph>
      </Card>

      {error ? <Alert type="error" showIcon title={error} closable onClose={() => setError("")} /> : null}

      {scorecard?.truncated ? (
        <Alert
          type="warning"
          showIcon
          title="Dữ liệu đã được giới hạn"
          description="Một số truy vấn danh sách đại lý hoặc tồn kho đã chạm giới hạn; số liệu hiển thị có thể chưa bao phủ toàn bộ."
        />
      ) : null}

      <AdminAiInsightPanel
        role="ADMIN"
        title="Phân tích bằng AI · Hiệu suất đại lý"
        context={aiContext}
        contextNote={aiContextNote}
        prompts={aiPrompts}
        placeholder="Hỏi về điểm thành phần, hạng đại lý, hủy đơn, bảo dưỡng quá hạn hoặc tồn kho…"
      />

      {!scorecard && loading ? (
        <>
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5" aria-hidden="true">
            {Array.from({ length: 5 }, (_, index) => (
              <KpiCard key={index} title="" value="" loading />
            ))}
          </section>
          <Skeleton active title={false} paragraph={{ rows: 8 }} />
        </>
      ) : summary ? (
        <>
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5" aria-label="Chỉ số bảng điểm đại lý">
            <KpiCard
              title="Số đại lý"
              value={formatCount(summary.dealerCount)}
              meta="Đang được chấm điểm"
              deltaHint={`${formatCount(dealersList.length)} đại lý trong bảng`}
            />
            <KpiCard
              title="Điểm trung bình"
              value={`${summary.avgScore.toLocaleString("vi-VN", { maximumFractionDigits: 1 })}/100`}
              meta={`${formatCount(summary.bandCounts.A + summary.bandCounts.B)} đại lý đạt hạng A/B`}
              deltaHint={`${formatCount(summary.bandCounts.C)} hạng C · ${formatCount(summary.bandCounts.D)} hạng D`}
            />
            <KpiCard
              title="Tổng GMV trong kỳ"
              value={formatVnd(summary.totalGmvVnd)}
              meta={`${formatCount(summary.totalOrders)} đơn hàng`}
              deltaHint={topDealer ? `Dẫn đầu ${topDealer.name}` : "Chưa có đại lý"}
            />
            <KpiCard
              title="Đại lý dẫn đầu"
              value={summary.topDealerName ?? "—"}
              meta={topDealer ? `${topDealer.scores.totalScore}/100 · Hạng ${topDealer.scores.band}` : "Chưa có đại lý"}
              deltaHint={topDealer ? `${formatVnd(topDealer.metrics.sales.gmvVnd)} GMV` : undefined}
            />
            <KpiCard
              title="Phân bố hạng A/B/C/D"
              value={`${summary.bandCounts.A} / ${summary.bandCounts.B} / ${summary.bandCounts.C} / ${summary.bandCounts.D}`}
              meta={
                <span className="inline-flex flex-wrap gap-2">
                  {(["A", "B", "C", "D"] as const).map((band) => (
                    <span key={band} style={{ color: BAND_STYLE[band].color }}>
                      {band}: {summary.bandCounts[band]}
                    </span>
                  ))}
                </span>
              }
              deltaHint={`${formatCount(summary.bandCounts.D)} đại lý cần cải thiện`}
            />
          </section>

          {topDealer ? (
            <section
              className="admin-glass-card flex flex-wrap items-center justify-between gap-4 rounded-xl p-4"
              aria-label="Đại lý dẫn đầu"
            >
              <div className="flex items-center gap-3">
                <span
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border"
                  style={{ color: "#fbbf24", backgroundColor: "#fbbf241a", borderColor: "#fbbf2440" }}
                >
                  <TrophyOutlined aria-hidden />
                </span>
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-[#8a919e]">Đại lý dẫn đầu kỳ này</div>
                  <div className="flex flex-wrap items-center gap-2 text-base font-semibold">
                    <span>{topDealer.name}</span>
                    <BandChip band={topDealer.scores.band} />
                  </div>
                  <div className="text-[11px] text-[#8a919e]">
                    {topDealer.province} · {topDealer.city} · GMV {formatVnd(topDealer.metrics.sales.gmvVnd)}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-4">
                <div className="text-right">
                  <div className="text-[11px] uppercase tracking-wide text-[#8a919e]">Điểm tổng</div>
                  <div className="text-2xl font-bold tabular-nums" style={{ color: BAND_STYLE[topDealer.scores.band].color }}>
                    {topDealer.scores.totalScore}
                    <span className="text-sm font-normal text-[#8a919e]">/100</span>
                  </div>
                </div>
                <AlertChips alerts={topDealer.alerts} />
              </div>
            </section>
          ) : null}

          <section className="grid gap-4 xl:grid-cols-3" aria-label="Biểu đồ hiệu suất đại lý">
            <Card title="Cấu trúc điểm thành phần theo đại lý" size="small" className="xl:col-span-2">
              <StackedBarChart
                title="Cấu trúc điểm thành phần theo đại lý"
                ariaLabel="Điểm thành phần xếp chồng theo từng đại lý"
                buckets={rankedDealers.map((dealer) => dealer.name)}
                series={componentSeries}
                height={300}
                formatValue={(value) => `${value.toLocaleString("vi-VN", { maximumFractionDigits: 1 })} điểm`}
                formatBucket={(bucket) => truncateLabel(bucket, 16)}
                emptyTitle="Chưa có đại lý để phân tích điểm thành phần"
                emptyHint="Áp dụng bộ lọc để chọn kỳ báo cáo có đại lý hoạt động."
              />
            </Card>
            <Card title="Phân bố hạng A/B/C/D" size="small">
              <DonutChart
                title="Phân bố hạng đại lý A/B/C/D"
                ariaLabel="Phân bố đại lý theo hạng A, B, C, D"
                data={bandDonut}
                centerLabel="Đại lý"
                totalFormatted={`${formatCount(summary.dealerCount)} đại lý`}
                formatValue={(value) => `${formatCount(value)} đại lý`}
                emptyTitle="Chưa có đại lý để phân bố hạng"
              />
            </Card>
          </section>

          <section className="grid gap-4 xl:grid-cols-3" aria-label="Xếp hạng và cảnh báo đại lý">
            <Card title="Xếp hạng điểm tổng" size="small">
              <RankingBar
                title="Xếp hạng điểm tổng đại lý"
                ariaLabel="Xếp hạng đại lý theo điểm tổng"
                items={scoreRanking}
                formatValue={(value) => `${value.toLocaleString("vi-VN", { maximumFractionDigits: 1 })} / 100 điểm`}
                emptyTitle="Chưa có đại lý để xếp hạng điểm"
              />
            </Card>
            <Card title="Xếp hạng GMV" size="small">
              <RankingBar
                title="Xếp hạng GMV đại lý"
                ariaLabel="Xếp hạng đại lý theo GMV trong kỳ"
                items={gmvRanking}
                formatValue={(value) => formatVnd(value)}
                showShare
                shareTotal={gmvTotal}
                emptyTitle="Chưa có GMV đại lý trong kỳ"
              />
            </Card>
            <Card title="Cảnh báo theo loại" size="small">
              <RankingBar
                title="Cảnh báo đại lý theo loại"
                ariaLabel="Số đại lý theo từng loại cảnh báo"
                items={alertRanking}
                formatValue={(value) => `${formatCount(value)} lượt`}
                emptyTitle="Không có cảnh báo đại lý trong kỳ"
                emptyHint="Mọi đại lý trong kỳ đang không phát sinh cảnh báo."
              />
            </Card>
          </section>

          <Card
            title="Bảng xếp hạng đại lý"
            size="small"
            extra={
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                {scorecard
                  ? `Cửa sổ ${scorecard.window.fromIso.slice(0, 10)} → ${scorecard.window.toIso.slice(0, 10)} · tồn lâu ≥ ${scorecard.staleDays} ngày · cập nhật ${shortDateTimeVi(scorecard.generatedAt)}`
                  : ""}
              </Typography.Text>
            }
          >
            <Table<DealerScorecardDealer>
              size="small"
              rowKey="id"
              loading={loading}
              dataSource={dealersList}
              columns={columns}
              pagination={{ pageSize: 20, hideOnSinglePage: true }}
              scroll={{ x: 1180 }}
              onRow={(row) => (row.scores.rank === 1 ? { style: { background: "rgba(52, 211, 153, 0.06)" } } : {})}
              locale={{
                emptyText: (
                  <TableEmpty
                    title="Chưa có đại lý nào"
                    hint="Không có đại lý ACTIVE phù hợp bộ lọc trong kỳ báo cáo."
                  />
                ),
              }}
              expandable={{
                columnWidth: 44,
                expandedRowRender: (row) => <DealerDetail row={row} definitions={scorecard?.definitions ?? {}} />,
              }}
            />
          </Card>

          {Object.keys(scorecard?.definitions ?? {}).length > 0 ? (
            <Card title="Công thức & định nghĩa" size="small">
              <div className="mb-3 flex flex-wrap gap-2">
                {COMPONENTS.map((component) => (
                  <span
                    key={component.key}
                    className="rounded-full border border-white/10 px-2.5 py-1 text-[11px] text-[#c0c7d4]"
                  >
                    {component.label}: tối đa {component.max} điểm
                  </span>
                ))}
              </div>
              <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {Object.entries(scorecard?.definitions ?? {}).map(([key, text]) => (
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
          <TableEmpty title="Chưa có dữ liệu bảng điểm" hint="Chọn khoảng thời gian và bấm Áp dụng." />
        </Card>
      ) : null}
    </div>
  );
}
