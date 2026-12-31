"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Alert, Button, Card, Segmented, Select, Skeleton, Space, Table, Tag, Typography } from "antd";
import type { TableProps } from "antd";
import { ReloadOutlined } from "@ant-design/icons";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";
import { AdminAiInsightPanel } from "@/components/admin/AdminAiInsightPanel";
import {
  DonutChart,
  GroupedBarChart,
  KpiCard,
  RankingBar,
  StackedBarChart,
} from "@/components/admin/AdminStatCharts";
import {
  CHART_COLORS,
  chartColor,
  formatPercentVi,
  toChartNumber,
  truncateLabel,
} from "@/components/admin/AdminStatChartCore";
import { formatCount, formatVnd } from "@/lib/admin-finance-insights";

type DayWindow = 90 | 180 | 365;
type SortKey = "priority" | "rating" | "reviews" | "revenue";

type RatingDistribution = Record<string, number>;

type ReviewStats = {
  count: number;
  averageRating: number;
  distribution: RatingDistribution;
  positiveRate: number;
  neutralRate?: number;
  negativeRate: number;
  replyCoverageRate: number;
  recent90dCount: number;
  previous90dCount: number;
  trendPct: number | null;
};

type SummaryReviews = {
  total: number;
  averageRating: number;
  distribution: RatingDistribution;
  positiveRate: number;
  neutralRate: number;
  negativeRate: number;
  replyCoverageRate: number;
  recent90dCount: number;
  previous90dCount: number;
};

type SalesStats = {
  quotes: number;
  orders: number;
  deliveredOrders: number;
  revenueVnd: string;
  conversionRate: number;
  averageOrderValueVnd: string;
};

type InventoryStats = {
  inStockUnits: number;
  allocatedUnits: number;
};

type ModelAspect = {
  key: string;
  label: string;
  mentions: number;
  positiveMentions: number;
  negativeMentions: number;
};

type ModelRow = {
  modelId: string;
  slug: string;
  name: string;
  category: string | null;
  review: ReviewStats;
  aspects: ModelAspect[];
  sales: SalesStats;
  inventory: InventoryStats;
  priorityScore: number;
};

type TopicRow = {
  key: string;
  label: string;
  mentions: number;
  positiveMentions: number;
  negativeMentions: number;
  modelSlugs: string[];
};

type RecommendationAction = {
  label: string;
  href: string;
};

type Recommendation = {
  id: string;
  rank: number;
  title: string;
  theme: string;
  severity: "HIGH" | "MEDIUM" | "LOW";
  confidence: "high" | "medium" | "low";
  modelSlug: string | null;
  modelName: string | null;
  summary: string;
  evidence: string[];
  actions: RecommendationAction[];
  expectedImpact: string;
  metrics: Array<{ label: string; value: string }>;
};

type BriefPriority = {
  title: string;
  rationale: string;
  actions: string[];
};

type Brief = {
  source: "deterministic" | "llm";
  model: string | null;
  executiveSummary: string;
  priorities: BriefPriority[];
  risks: string[];
  next30Days: string[];
};

type SalesStrategyResponse = {
  generatedAt: string;
  window: { days: number };
  dataQuality: {
    reviewsAnalyzed: number;
    reviewCap: number;
    truncated: boolean;
    modelsWithReviews: number;
    modelsWithSales: number;
  };
  summary: {
    reviews: SummaryReviews;
    sales: SalesStats;
    inventory: InventoryStats;
  };
  models: ModelRow[];
  topics: TopicRow[];
  recommendations: Recommendation[];
  brief: Brief;
};

type AiBriefResponse = {
  generatedAt: string;
  window: { days: number };
  brief: Brief;
};

const token = () => localStorage.getItem(STORAGE_KEYS.token);

const CONTROL_CLASS = "min-h-11 focus-visible:ring-2 focus-visible:ring-[#0066CC]";
const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC]";

const DAY_OPTIONS: Array<{ label: string; value: DayWindow }> = [
  { value: 90, label: "90 ngày" },
  { value: 180, label: "180 ngày" },
  { value: 365, label: "365 ngày" },
];

const SORT_OPTIONS: Array<{ label: string; value: SortKey }> = [
  { value: "priority", label: "Ưu tiên cao nhất" },
  { value: "rating", label: "Điểm đánh giá" },
  { value: "reviews", label: "Số đánh giá" },
  { value: "revenue", label: "Doanh thu" },
];

const SEVERITY_LABEL: Record<string, string> = {
  HIGH: "Ưu tiên cao",
  MEDIUM: "Ưu tiên vừa",
  LOW: "Ưu tiên thấp",
};

const SEVERITY_COLOR: Record<string, string> = {
  HIGH: "red",
  MEDIUM: "gold",
  LOW: "default",
};

const CONFIDENCE_LABEL: Record<string, string> = {
  high: "Độ tin cậy cao",
  medium: "Độ tin cậy vừa",
  low: "Độ tin cậy thấp",
};

const CONFIDENCE_COLOR: Record<string, string> = {
  high: "green",
  medium: "gold",
  low: "default",
};

const DATE_TIME_FORMATTER = new Intl.DateTimeFormat("vi-VN", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

function formatDateTimeVi(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "—" : DATE_TIME_FORMATTER.format(date);
}

function formatRating(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return value.toLocaleString("vi-VN", { minimumFractionDigits: 1, maximumFractionDigits: 2 });
}

function formatScore(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return value.toLocaleString("vi-VN", { maximumFractionDigits: 1 });
}

/** Accepts either a 0..1 fraction or an already-multiplied 0..100 percentage. */
function formatPercent(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  const percent = Math.abs(value) <= 1 ? value * 100 : value;
  return `${percent.toLocaleString("vi-VN", { maximumFractionDigits: 1 })}%`;
}

function toPercentPoints(value: number | null | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.abs(value) <= 1 ? value * 100 : value;
}

function reviewTrendPct(recent: number | null | undefined, previous: number | null | undefined): number | null {
  const prev = Number(previous ?? 0);
  const curr = Number(recent ?? 0);
  if (!Number.isFinite(prev) || !Number.isFinite(curr) || prev <= 0) return null;
  return Math.round(((curr - prev) / prev) * 1000) / 10;
}

function formatSignedPercent(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toLocaleString("vi-VN", { maximumFractionDigits: 1 })}%`;
}

function distCount(distribution: RatingDistribution | null | undefined, star: number): number {
  const raw = distribution?.[String(star)];
  const value = Number(raw ?? 0);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function percentWidth(part: number, total: number): string {
  if (!Number.isFinite(part) || !Number.isFinite(total) || total <= 0) return "0%";
  return `${Math.max(0, Math.min(100, (part / total) * 100))}%`;
}

function RatingDistribution({ distribution }: { distribution: RatingDistribution | null | undefined }) {
  const rows = [5, 4, 3, 2, 1].map((star) => ({ star, count: distCount(distribution, star) }));
  const max = Math.max(1, ...rows.map((row) => row.count));
  const readable = rows
    .slice()
    .reverse()
    .map((row) => `${row.star} sao: ${formatCount(row.count)} đánh giá`)
    .join(", ");
  return (
    <div className="min-w-[128px] space-y-1" role="img" aria-label={`Phân bố đánh giá 1-5 sao: ${readable}`}>
      {rows.map((row) => (
        <div key={row.star} className="flex items-center gap-1.5 text-[10px] leading-3" aria-hidden="true">
          <span className="w-6 shrink-0 text-right tabular-nums opacity-70">{row.star}★</span>
          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
            <span
              className="block h-full rounded-full bg-[#3b9dff]"
              style={{ width: percentWidth(row.count, max) }}
            />
          </span>
          <span className="w-6 shrink-0 tabular-nums opacity-80">{row.count}</span>
        </div>
      ))}
    </div>
  );
}

function PriorityBadge({ score }: { score: number }) {
  const value = typeof score === "number" && Number.isFinite(score) ? score : 0;
  const color = value >= 70 ? "#34d399" : value >= 40 ? "#fbbf24" : "#c0c7d4";
  return (
    <span
      className="inline-flex min-h-7 items-center rounded-full border px-2.5 text-xs font-semibold tabular-nums"
      style={{ color, backgroundColor: `${color}1a`, borderColor: `${color}40` }}
      aria-label={`Điểm ưu tiên ${formatScore(value)}`}
    >
      {formatScore(value)}
    </span>
  );
}

/** Only internal admin/storefront paths are rendered from API-provided actions. */
function safeInternalHref(href: string | null | undefined): string | null {
  if (typeof href !== "string") return null;
  const trimmed = href.trim();
  if (!trimmed) return null;
  if (!(trimmed.startsWith("/admin") || trimmed.startsWith("/vehicles"))) return null;
  if (trimmed.startsWith("//") || trimmed.includes("\\") || /[\u0000-\u001f\s]/.test(trimmed)) return null;
  return trimmed;
}

function topAspects(aspects: ModelAspect[] | null | undefined): ModelAspect[] {
  return [...(aspects ?? [])].sort((a, b) => (b.mentions ?? 0) - (a.mentions ?? 0)).slice(0, 3);
}

function parseBigIntSafe(value: string | null | undefined): bigint {
  if (!value || !/^-?\d+$/.test(value.trim())) return 0n;
  try {
    return BigInt(value.trim());
  } catch {
    return 0n;
  }
}

function sortModels(models: ModelRow[], sortBy: SortKey): ModelRow[] {
  return [...models].sort((a, b) => {
    let diff = 0;
    if (sortBy === "rating") {
      diff = (b.review?.averageRating ?? 0) - (a.review?.averageRating ?? 0);
    } else if (sortBy === "reviews") {
      diff = (b.review?.count ?? 0) - (a.review?.count ?? 0);
    } else if (sortBy === "revenue") {
      const aRevenue = parseBigIntSafe(a.sales?.revenueVnd);
      const bRevenue = parseBigIntSafe(b.sales?.revenueVnd);
      diff = aRevenue === bRevenue ? 0 : bRevenue > aRevenue ? 1 : -1;
    } else {
      diff = (b.priorityScore ?? 0) - (a.priorityScore ?? 0);
    }
    if (diff !== 0) return diff;
    return (a.name || a.slug || "").localeCompare(b.name || b.slug || "", "vi");
  });
}

function hasReportData(report: SalesStrategyResponse): boolean {
  const reviews = report.summary?.reviews;
  const sales = report.summary?.sales;
  return (
    (reviews?.total ?? 0) > 0 ||
    (sales?.quotes ?? 0) > 0 ||
    (sales?.orders ?? 0) > 0 ||
    (report.models?.length ?? 0) > 0
  );
}

export default function AdminSalesStrategyPage() {
  const [days, setDays] = useState<DayWindow>(180);
  const [report, setReport] = useState<SalesStrategyResponse | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [sortBy, setSortBy] = useState<SortKey>("priority");
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState("");

  const loadSeqRef = useRef(0);
  const aiSeqRef = useRef(0);
  const daysRef = useRef<DayWindow>(days);
  daysRef.current = days;

  const loadReport = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setError("");
    try {
      const result = await apiFetch<SalesStrategyResponse>(`/admin/sales-strategy?days=${days}`, {
        token: token(),
      });
      if (seq !== loadSeqRef.current) return;
      setReport(result);
    } catch (e) {
      if (seq !== loadSeqRef.current) return;
      setReport(null);
      setError(apiErrorMessageVi(e));
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false);
        setLoaded(true);
      }
    }
  }, [days]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  useEffect(() => {
    aiSeqRef.current += 1;
    setAiLoading(false);
    setAiError("");
  }, [days]);

  const runAiBrief = useCallback(async () => {
    if (aiLoading || !report) return;
    const requestedDays = days;
    const seq = ++aiSeqRef.current;
    setAiLoading(true);
    setAiError("");
    try {
      const result = await apiFetch<AiBriefResponse>("/admin/sales-strategy/ai-brief", {
        method: "POST",
        token: token(),
        body: JSON.stringify({ days: requestedDays }),
      });
      if (seq !== aiSeqRef.current || requestedDays !== daysRef.current) return;
      setReport((current) =>
        current
          ? {
              ...current,
              generatedAt: result.generatedAt ?? current.generatedAt,
              window: result.window ?? current.window,
              brief: result.brief,
            }
          : current,
      );
    } catch (e) {
      if (seq !== aiSeqRef.current || requestedDays !== daysRef.current) return;
      setAiError(apiErrorMessageVi(e));
    } finally {
      if (seq === aiSeqRef.current && requestedDays === daysRef.current) {
        setAiLoading(false);
      }
    }
  }, [aiLoading, days, report]);

  const columns: TableProps<ModelRow>["columns"] = [
    {
      title: "Mẫu xe",
      key: "model",
      width: 210,
      render: (_value, row) => (
        <div className="min-w-[180px]">
          {row.slug ? (
            <Link
              href={`/vehicles/${encodeURIComponent(row.slug)}`}
              className={`inline-flex min-h-11 items-center font-semibold text-[#a2c9ff] hover:text-[#d4e4fa] ${FOCUS_RING}`}
            >
              {row.name || row.slug}
            </Link>
          ) : (
            <span className="font-semibold">{row.name || "—"}</span>
          )}
          <div className="break-all text-xs opacity-70">
            {row.slug || "—"}
            {row.category ? ` · ${row.category}` : ""}
          </div>
        </div>
      ),
    },
    {
      title: "Đánh giá",
      key: "reviewCount",
      align: "right",
      width: 90,
      render: (_value, row) => <span className="tabular-nums">{formatCount(row.review?.count)}</span>,
    },
    {
      title: "Điểm TB",
      key: "averageRating",
      align: "right",
      width: 96,
      render: (_value, row) => (
        <span className="whitespace-nowrap tabular-nums">★ {formatRating(row.review?.averageRating)}/5</span>
      ),
    },
    {
      title: "Phân bố sao",
      key: "distribution",
      width: 176,
      render: (_value, row) => <RatingDistribution distribution={row.review?.distribution} />,
    },
    {
      title: "Tích cực / tiêu cực",
      key: "sentiment",
      width: 140,
      render: (_value, row) => (
        <div className="min-w-[116px] text-xs leading-5">
          <div>Tích cực: {formatPercent(row.review?.positiveRate)}</div>
          <div>Tiêu cực: {formatPercent(row.review?.negativeRate)}</div>
        </div>
      ),
    },
    {
      title: "Chủ đề nổi bật",
      key: "aspects",
      width: 240,
      render: (_value, row) => {
        const aspects = topAspects(row.aspects);
        if (aspects.length === 0) return <span className="text-xs opacity-70">—</span>;
        return (
          <ul className="min-w-[200px] space-y-1 text-xs">
            {aspects.map((aspect) => (
              <li key={aspect.key || aspect.label} className="flex flex-wrap items-baseline gap-x-1.5">
                <span className="break-words">{aspect.label}</span>
                <span className="whitespace-nowrap opacity-80">
                  +{formatCount(aspect.positiveMentions)} / -{formatCount(aspect.negativeMentions)}
                </span>
              </li>
            ))}
          </ul>
        );
      },
    },
    {
      title: "Xu hướng 90 ngày",
      key: "trend",
      width: 126,
      render: (_value, row) => {
        const trend = row.review?.trendPct;
        const tone =
          typeof trend === "number" && Number.isFinite(trend)
            ? trend > 0
              ? "text-[#34d399]"
              : trend < 0
                ? "text-[#ffb4ab]"
                : "opacity-70"
            : "opacity-70";
        return (
          <div className="text-xs" title="So với 90 ngày trước">
            <span className={`font-semibold tabular-nums ${tone}`}>{formatSignedPercent(trend)}</span>
            <span className="block text-[10px] opacity-60">so với kỳ trước</span>
          </div>
        );
      },
    },
    {
      title: "Phản hồi",
      key: "replyCoverage",
      align: "right",
      width: 92,
      render: (_value, row) => (
        <span className="tabular-nums">{formatPercent(row.review?.replyCoverageRate)}</span>
      ),
    },
    {
      title: "Báo giá",
      key: "quotes",
      align: "right",
      width: 84,
      render: (_value, row) => <span className="tabular-nums">{formatCount(row.sales?.quotes)}</span>,
    },
    {
      title: "Đơn hàng",
      key: "orders",
      align: "right",
      width: 104,
      render: (_value, row) => (
        <div className="tabular-nums">
          <div>{formatCount(row.sales?.orders)}</div>
          <div className="text-[10px] opacity-60">{formatCount(row.sales?.deliveredOrders)} đã giao</div>
        </div>
      ),
    },
    {
      title: "Doanh thu",
      key: "revenue",
      align: "right",
      width: 148,
      render: (_value, row) => (
        <span className="whitespace-nowrap tabular-nums font-semibold">{formatVnd(row.sales?.revenueVnd)}</span>
      ),
    },
    {
      title: "Chuyển đổi",
      key: "conversion",
      align: "right",
      width: 92,
      render: (_value, row) => (
        <span className="tabular-nums">{formatPercent(row.sales?.conversionRate)}</span>
      ),
    },
    {
      title: "Tồn kho / phân bổ",
      key: "inventory",
      width: 132,
      render: (_value, row) => (
        <div className="min-w-[108px] text-xs leading-5">
          <div>Tồn kho: {formatCount(row.inventory?.inStockUnits)}</div>
          <div className="opacity-70">Đã phân bổ: {formatCount(row.inventory?.allocatedUnits)}</div>
        </div>
      ),
    },
    {
      title: "Điểm ưu tiên",
      key: "priority",
      align: "right",
      width: 118,
      render: (_value, row) => <PriorityBadge score={row.priorityScore} />,
    },
  ];

  const brief = report?.brief;
  const isLlmBrief = brief?.source === "llm";
  const priorities = brief?.priorities ?? [];
  const risks = brief?.risks ?? [];
  const next30Days = brief?.next30Days ?? [];
  const models = report ? sortModels(report.models ?? [], sortBy) : [];
  const topics = report?.topics ?? [];
  const recommendations = [...(report?.recommendations ?? [])].sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0));

  const aiContext = `Cửa sổ phân tích: ${report?.window?.days ?? days} ngày · ${report?.dataQuality?.modelsWithReviews ?? 0} mẫu có đánh giá`;
  const aiContextNote =
    "Tín hiệu AI tổng hợp theo cửa sổ 30 ngày gần nhất; cửa sổ phân tích chỉ là ngữ cảnh cho câu hỏi.";
  const aiPrompts = [
    "Cảm xúc khách hàng theo chủ đề nào cần ưu tiên cải thiện?",
    "Mẫu xe nào có điểm đánh giá thấp và xu hướng 90 ngày giảm?",
    "Tồn kho và doanh số theo mẫu đang lệch ở đâu?",
    "Nên xử lý tồn kho hay đẩy bán mẫu nào trước?",
    "Khuyến nghị chiến lược nào nên thực hiện trong 30 ngày tới?",
    "Tỷ lệ phản hồi đánh giá đang ảnh hưởng thế nào đến niềm tin khách hàng?",
  ];

  const reviewSummary = report?.summary?.reviews;
  const reviewTotal = reviewSummary?.total ?? 0;
  const rawModels = report?.models ?? [];
  const ratingRanking = [5, 4, 3, 2, 1].map((star) => {
    const count = distCount(reviewSummary?.distribution, star);
    const color =
      star === 5
        ? CHART_COLORS.green
        : star === 4
          ? CHART_COLORS.cyan
          : star === 3
            ? CHART_COLORS.amber
            : CHART_COLORS.rose;
    return {
      label: `${star} sao`,
      value: count,
      formatted: `${formatCount(count)} đánh giá`,
      color,
    };
  });
  const sentimentDonut = [
    {
      label: "Tích cực",
      value: toPercentPoints(reviewSummary?.positiveRate),
      formatted: formatPercent(reviewSummary?.positiveRate),
      color: CHART_COLORS.green,
    },
    {
      label: "Trung lập",
      value: toPercentPoints(reviewSummary?.neutralRate),
      formatted: formatPercent(reviewSummary?.neutralRate),
      color: CHART_COLORS.slate,
    },
    {
      label: "Tiêu cực",
      value: toPercentPoints(reviewSummary?.negativeRate),
      formatted: formatPercent(reviewSummary?.negativeRate),
      color: CHART_COLORS.rose,
    },
  ].filter((item) => item.value > 0);
  const topicSentimentSeries = [
    {
      label: "Tích cực",
      color: CHART_COLORS.green,
      values: topics.map((topic) => Math.max(topic.positiveMentions ?? 0, 0)),
    },
    {
      label: "Trung lập",
      color: CHART_COLORS.slate,
      values: topics.map((topic) =>
        Math.max((topic.mentions ?? 0) - (topic.positiveMentions ?? 0) - (topic.negativeMentions ?? 0), 0),
      ),
    },
    {
      label: "Tiêu cực",
      color: CHART_COLORS.rose,
      values: topics.map((topic) => Math.max(topic.negativeMentions ?? 0, 0)),
    },
  ];
  const trendModels = [...rawModels]
    .sort((a, b) => (b.review?.recent90dCount ?? 0) - (a.review?.recent90dCount ?? 0))
    .slice(0, 10);
  const trendSeries = [
    {
      label: "90 ngày trước",
      color: CHART_COLORS.slate,
      values: trendModels.map((model) => Math.max(model.review?.previous90dCount ?? 0, 0)),
    },
    {
      label: "90 ngày gần nhất",
      color: CHART_COLORS.blue,
      values: trendModels.map((model) => Math.max(model.review?.recent90dCount ?? 0, 0)),
    },
  ];
  const stockModels = [...rawModels]
    .sort(
      (a, b) =>
        (b.inventory?.inStockUnits ?? 0) +
        (b.inventory?.allocatedUnits ?? 0) -
        ((a.inventory?.inStockUnits ?? 0) + (a.inventory?.allocatedUnits ?? 0)),
    )
    .slice(0, 10);
  const stockSeries = [
    {
      label: "Tồn kho",
      color: CHART_COLORS.blue,
      values: stockModels.map((model) => Math.max(model.inventory?.inStockUnits ?? 0, 0)),
    },
    {
      label: "Đã phân bổ",
      color: CHART_COLORS.purple,
      values: stockModels.map((model) => Math.max(model.inventory?.allocatedUnits ?? 0, 0)),
    },
  ];
  const revenueRanking = [...rawModels]
    .sort((a, b) => {
      const left = parseBigIntSafe(a.sales?.revenueVnd);
      const right = parseBigIntSafe(b.sales?.revenueVnd);
      return left === right ? 0 : right > left ? 1 : -1;
    })
    .slice(0, 10)
    .map((model, index) => ({
      label: model.name || model.slug || "—",
      value: Math.max(0, toChartNumber(model.sales?.revenueVnd)),
      formatted: formatVnd(model.sales?.revenueVnd),
      secondary: `${formatCount(model.sales?.orders)} đơn · ${formatCount(model.sales?.quotes)} báo giá · chuyển đổi ${formatPercent(model.sales?.conversionRate)}`,
      color: chartColor(index),
    }));
  const stockTotal = rawModels.reduce((sum, model) => sum + Math.max(model.inventory?.inStockUnits ?? 0, 0), 0);
  const stockRanking = [...rawModels]
    .sort((a, b) => (b.inventory?.inStockUnits ?? 0) - (a.inventory?.inStockUnits ?? 0))
    .slice(0, 10)
    .map((model, index) => ({
      label: model.name || model.slug || "—",
      value: Math.max(model.inventory?.inStockUnits ?? 0, 0),
      formatted: `${formatCount(model.inventory?.inStockUnits)} xe`,
      secondary: `Đã phân bổ ${formatCount(model.inventory?.allocatedUnits)} · ưu tiên ${formatScore(model.priorityScore)} · ★ ${formatRating(model.review?.averageRating)}`,
      color: chartColor(index),
    }));
  const summaryTrendPct = reviewTrendPct(reviewSummary?.recent90dCount, reviewSummary?.previous90dCount);

  return (
    <div className="min-w-0 space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <Typography.Title level={2} style={{ marginTop: 0, marginBottom: 4 }}>
            Chiến lược doanh số
          </Typography.Title>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            Tổng hợp đánh giá, bán hàng và tồn kho để gợi ý ưu tiên hành động.
          </Typography.Text>
        </div>
        <Space wrap>
          <Segmented
            aria-label="Khoảng thời gian phân tích"
            value={days}
            onChange={(value) => setDays(Number(value) as DayWindow)}
            options={DAY_OPTIONS}
            className={CONTROL_CLASS}
          />
          <Button
            className={CONTROL_CLASS}
            style={{ minHeight: 44 }}
            icon={<ReloadOutlined />}
            loading={loading}
            onClick={() => void loadReport()}
            aria-label="Tải lại chiến lược doanh số"
          >
            Tải lại
          </Button>
        </Space>
      </div>

      {error ? (
        <Alert
          type="error"
          showIcon
          title={error}
          action={
            <Button className={CONTROL_CLASS} style={{ minHeight: 44 }} onClick={() => void loadReport()}>
              Thử lại
            </Button>
          }
        />
      ) : null}

      <AdminAiInsightPanel
        role="ADMIN"
        title="Phân tích bằng AI · Chiến lược doanh số"
        context={aiContext}
        contextNote={aiContextNote}
        prompts={aiPrompts}
        placeholder="Hỏi về cảm xúc đánh giá, chủ đề khách hàng, tồn kho, doanh số hoặc khuyến nghị…"
      />

      {!loaded ? (
        <div className="space-y-4">
          <span className="sr-only" role="status">
            Đang tải phân tích doanh số…
          </span>
          <div className="space-y-4" aria-hidden="true">
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {Array.from({ length: 8 }, (_, index) => (
                <Card key={index} size="small" styles={{ body: { padding: 16 } }}>
                  <Skeleton active title={false} paragraph={{ rows: 2 }} />
                </Card>
              ))}
            </div>
            <Skeleton active title={false} paragraph={{ rows: 8 }} />
          </div>
        </div>
      ) : report ? (
        <>
          {report.dataQuality?.truncated ? (
            <Alert
              type="warning"
              showIcon
              title="Phân tích chỉ tính trên một phần đánh giá"
              description={`Hệ thống phân tích tối đa ${formatCount(report.dataQuality?.reviewCap)} đánh giá gần nhất (đã phân tích ${formatCount(report.dataQuality?.reviewsAnalyzed)}).`}
            />
          ) : null}

          {!hasReportData(report) ? (
            <Alert
              type="info"
              showIcon
              title="Chưa có dữ liệu trong khoảng thời gian này"
              description="Chưa có đánh giá hoặc báo giá/đơn hàng trong cửa sổ đã chọn. Đổi khoảng thời gian để xem dữ liệu khác."
            />
          ) : null}

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#c0c7d4]">
            {report.generatedAt ? <span>Cập nhật {formatDateTimeVi(report.generatedAt)}</span> : null}
            <span>
              {formatCount(report.summary?.reviews?.total)} đánh giá ·{" "}
              {formatCount(report.dataQuality?.modelsWithReviews)} mẫu có đánh giá ·{" "}
              {formatCount(report.dataQuality?.modelsWithSales)} mẫu có doanh số
            </span>
          </div>

          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Chỉ số tổng quan">
            <KpiCard
              title="Điểm trung bình"
              value={`★ ${formatRating(report.summary?.reviews?.averageRating)}/5`}
              meta="Thang điểm 5 sao"
              deltaHint={`Tổng ${formatCount(report.summary?.reviews?.total)} đánh giá`}
            />
            <KpiCard
              title="Tổng đánh giá"
              value={formatCount(report.summary?.reviews?.total)}
              meta={`${formatCount(report.summary?.reviews?.recent90dCount)} trong 90 ngày gần nhất`}
              deltaHint={`Phản hồi ${formatPercent(report.summary?.reviews?.replyCoverageRate)} đánh giá`}
            />
            <KpiCard
              title="Cảm xúc tích cực"
              value={formatPercent(report.summary?.reviews?.positiveRate)}
              meta={`Tiêu cực ${formatPercent(report.summary?.reviews?.negativeRate)}`}
              deltaHint={`Trung lập ${formatPercent(report.summary?.reviews?.neutralRate)}`}
            />
            <KpiCard
              title="Doanh thu"
              value={formatVnd(report.summary?.sales?.revenueVnd)}
              meta={`${formatCount(report.summary?.sales?.deliveredOrders)} đơn đã giao`}
              deltaHint={`TB đơn ${formatVnd(report.summary?.sales?.averageOrderValueVnd)}`}
            />
            <KpiCard
              title="Đơn hàng / báo giá"
              value={`${formatCount(report.summary?.sales?.orders)} / ${formatCount(report.summary?.sales?.quotes)}`}
              meta={`Chuyển đổi ${formatPercent(report.summary?.sales?.conversionRate)}`}
              deltaHint={`${formatCount(report.summary?.sales?.deliveredOrders)} đơn đã giao`}
            />
            <KpiCard
              title="Phản hồi đánh giá"
              value={formatPercent(report.summary?.reviews?.replyCoverageRate)}
              meta="Tỷ lệ đánh giá có phản hồi"
              deltaHint={`${formatCount(report.summary?.reviews?.total)} đánh giá được phân tích`}
            />
            <KpiCard
              title="Đánh giá 90 ngày"
              value={formatCount(report.summary?.reviews?.recent90dCount)}
              deltaPct={summaryTrendPct}
              meta={`Kỳ trước ${formatCount(report.summary?.reviews?.previous90dCount)}`}
              deltaHint={`Kỳ trước ${formatCount(report.summary?.reviews?.previous90dCount)}`}
              sparklineValues={
                (report.summary?.reviews?.recent90dCount ?? 0) + (report.summary?.reviews?.previous90dCount ?? 0) > 0
                  ? [report.summary?.reviews?.previous90dCount ?? 0, report.summary?.reviews?.recent90dCount ?? 0]
                  : undefined
              }
              sparkColor={CHART_COLORS.blue}
            />
            <KpiCard
              title="Tồn kho"
              value={formatCount(report.summary?.inventory?.inStockUnits)}
              meta={`Đã phân bổ ${formatCount(report.summary?.inventory?.allocatedUnits)}`}
              deltaHint={`${formatCount(rawModels.length)} mẫu xe đang theo dõi`}
            />
          </section>

          {brief ? (
            <Card
              title="Phân tích AI"
              styles={{ body: { paddingTop: 12 } }}
              extra={
                <Space wrap size="small">
                  <Tag color={isLlmBrief ? "blue" : "default"}>{isLlmBrief ? "AI" : "Phân tích quy tắc"}</Tag>
                  {isLlmBrief && brief.model ? (
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      {brief.model}
                    </Typography.Text>
                  ) : null}
                </Space>
              }
            >
              <div className="min-w-0 space-y-4">
                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    type="primary"
                    className={CONTROL_CLASS}
                    style={{ minHeight: 44 }}
                    loading={aiLoading}
                    disabled={aiLoading || loading || !report}
                    onClick={() => void runAiBrief()}
                    aria-label="Phân tích sâu bằng AI"
                  >
                    {aiLoading ? "Đang phân tích…" : "Phân tích sâu bằng AI"}
                  </Button>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    {isLlmBrief
                      ? `Tạo bởi AI${brief.model ? ` · ${brief.model}` : ""}`
                      : "Kết quả từ quy tắc dữ liệu; chưa gọi mô hình AI."}
                  </Typography.Text>
                </div>

                {aiError ? (
                  <Alert
                    type="error"
                    showIcon
                    title={aiError}
                    action={
                      <Button
                        className={CONTROL_CLASS}
                        style={{ minHeight: 44 }}
                        disabled={aiLoading}
                        onClick={() => void runAiBrief()}
                      >
                        Thử lại
                      </Button>
                    }
                  />
                ) : null}

                <Typography.Paragraph style={{ marginBottom: 0, whiteSpace: "pre-line" }}>
                  {brief.executiveSummary}
                </Typography.Paragraph>

                {priorities.length > 0 ? (
                  <section aria-label="Ưu tiên hành động" className="min-w-0">
                    <Typography.Title level={5} style={{ marginTop: 0, marginBottom: 8 }}>
                      Ưu tiên
                    </Typography.Title>
                    <ol className="space-y-3">
                      {priorities.map((priority, index) => (
                        <li key={`${priority.title}-${index}`} className="min-w-0 rounded-lg border border-white/10 p-3">
                          <div className="break-words text-sm font-semibold">{priority.title}</div>
                          <p className="mt-1 break-words text-xs leading-5 opacity-80">{priority.rationale}</p>
                          {priority.actions?.length ? (
                            <ul className="mt-2 list-disc space-y-1 pl-5 text-xs leading-5">
                              {priority.actions.map((action, actionIndex) => (
                                <li key={actionIndex} className="break-words">
                                  {action}
                                </li>
                              ))}
                            </ul>
                          ) : null}
                        </li>
                      ))}
                    </ol>
                  </section>
                ) : null}

                <div className="grid gap-4 md:grid-cols-2">
                  {risks.length > 0 ? (
                    <section aria-label="Rủi ro cần lưu ý" className="min-w-0">
                      <Typography.Title level={5} style={{ marginTop: 0, marginBottom: 8 }}>
                        Rủi ro
                      </Typography.Title>
                      <ul className="list-disc space-y-1 pl-5 text-xs leading-5">
                        {risks.map((risk, index) => (
                          <li key={index} className="break-words">
                            {risk}
                          </li>
                        ))}
                      </ul>
                    </section>
                  ) : null}
                  {next30Days.length > 0 ? (
                    <section aria-label="Kế hoạch 30 ngày tới" className="min-w-0">
                      <Typography.Title level={5} style={{ marginTop: 0, marginBottom: 8 }}>
                        30 ngày tới
                      </Typography.Title>
                      <ol className="list-decimal space-y-1 pl-5 text-xs leading-5">
                        {next30Days.map((item, index) => (
                          <li key={index} className="break-words">
                            {item}
                          </li>
                        ))}
                      </ol>
                    </section>
                  ) : null}
                </div>
              </div>
            </Card>
          ) : null}

          <section className="grid gap-4 xl:grid-cols-2" aria-label="Biểu đồ đánh giá và cảm xúc khách hàng">
            <Card title="Phân bố đánh giá & cảm xúc" size="small">
              <div className="grid gap-5 md:grid-cols-2">
                <div>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    Phân bố số sao
                  </Typography.Text>
                  <div className="mt-2">
                    <RankingBar
                      title="Phân bố đánh giá theo số sao"
                      ariaLabel="Phân bố đánh giá 1 đến 5 sao"
                      items={ratingRanking}
                      formatValue={(value) => `${formatCount(value)} đánh giá`}
                      showShare
                      shareTotal={reviewTotal}
                      emptyTitle="Chưa có đánh giá để phân bố số sao"
                    />
                  </div>
                </div>
                <div>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    Cơ cấu cảm xúc
                  </Typography.Text>
                  <div className="mt-2">
                    <DonutChart
                      title="Cơ cấu cảm xúc đánh giá khách hàng"
                      ariaLabel="Tỷ trọng đánh giá tích cực, trung lập và tiêu cực"
                      data={sentimentDonut}
                      centerLabel="Cảm xúc"
                      totalFormatted={`${formatCount(reviewTotal)} đánh giá`}
                      formatValue={(value) => formatPercentVi(value, 1)}
                      emptyTitle="Chưa có dữ liệu cảm xúc đánh giá"
                    />
                  </div>
                </div>
              </div>
            </Card>

            <Card title="Cảm xúc theo chủ đề khách hàng nhắc tới" size="small">
              <StackedBarChart
                title="Cảm xúc theo chủ đề khách hàng"
                ariaLabel="Số lượt nhắc tích cực, trung lập và tiêu cực theo chủ đề"
                buckets={topics.map((topic) => topic.label)}
                series={topicSentimentSeries}
                height={280}
                formatValue={(value) => `${formatCount(value)} lượt`}
                formatBucket={(bucket) => truncateLabel(bucket, 16)}
                emptyTitle="Chưa có chủ đề nào được nhắc tới"
                emptyHint="Chủ đề sẽ xuất hiện khi có đánh giá được phân tích."
              />
            </Card>
          </section>

          <section className="grid gap-4 xl:grid-cols-3" aria-label="Biểu đồ xu hướng và doanh số theo mẫu xe">
            <Card title="Xu hướng đánh giá 90 ngày theo mẫu xe" size="small" className="xl:col-span-2">
              <GroupedBarChart
                title="So sánh đánh giá 90 ngày gần nhất và 90 ngày trước"
                ariaLabel="Số đánh giá 90 ngày gần nhất so với 90 ngày trước theo mẫu xe"
                buckets={trendModels.map((model) => model.name || model.slug || "—")}
                series={trendSeries}
                height={280}
                formatValue={(value) => `${formatCount(value)} đánh giá`}
                formatBucket={(bucket) => truncateLabel(bucket, 14)}
                emptyTitle="Chưa có đánh giá trong 180 ngày gần đây"
                emptyHint="Xu hướng so sánh số đánh giá trong 90 ngày gần nhất với 90 ngày trước đó."
              />
            </Card>

            <Card title="Xếp hạng doanh thu theo mẫu xe" size="small">
              <RankingBar
                title="Doanh thu theo mẫu xe"
                ariaLabel="Xếp hạng mẫu xe theo doanh thu"
                items={revenueRanking}
                formatValue={(value) => formatVnd(value)}
                maxItems={8}
                emptyTitle="Chưa có doanh thu theo mẫu xe"
              />
            </Card>
          </section>

          <section className="grid gap-4 xl:grid-cols-2" aria-label="Biểu đồ tồn kho và phân bổ theo mẫu xe">
            <Card title="Tồn kho & phân bổ theo mẫu xe" size="small">
              <GroupedBarChart
                title="Tồn kho và đã phân bổ theo mẫu xe"
                ariaLabel="Số xe tồn kho và đã phân bổ theo mẫu"
                buckets={stockModels.map((model) => model.name || model.slug || "—")}
                series={stockSeries}
                height={260}
                formatValue={(value) => `${formatCount(value)} xe`}
                formatBucket={(bucket) => truncateLabel(bucket, 14)}
                emptyTitle="Chưa có dữ liệu tồn kho theo mẫu xe"
              />
            </Card>

            <Card title="Xếp hạng tồn kho theo mẫu xe" size="small">
              <RankingBar
                title="Tồn kho hiện tại theo mẫu xe"
                ariaLabel="Xếp hạng mẫu xe theo số lượng tồn kho"
                items={stockRanking}
                formatValue={(value) => `${formatCount(value)} xe`}
                showShare
                shareTotal={stockTotal}
                maxItems={8}
                emptyTitle="Chưa có tồn kho theo mẫu xe"
              />
            </Card>
          </section>

          <Card
            title="Thống kê theo mẫu xe"
            styles={{ body: { paddingTop: 12 } }}
            extra={
              <Select<SortKey>
                aria-label="Sắp xếp mẫu xe"
                value={sortBy}
                onChange={(value) => setSortBy(value)}
                options={SORT_OPTIONS}
                className={CONTROL_CLASS}
                style={{ minWidth: 160, minHeight: 44 }}
              />
            }
          >
            <Table<ModelRow>
              rowKey={(row) => row.modelId || row.slug}
              size="middle"
              columns={columns}
              dataSource={models}
              pagination={false}
              scroll={{ x: 1700 }}
              locale={{
                emptyText: (
                  <TableEmpty
                    title="Chưa có mẫu xe nào có dữ liệu"
                    hint="Đánh giá và bán hàng theo mẫu sẽ xuất hiện khi có dữ liệu trong khoảng thời gian đã chọn."
                  />
                ),
              }}
            />
          </Card>

          <Card title="Chủ đề khách hàng nhắc tới" styles={{ body: { paddingTop: 12 } }}>
            {topics.length === 0 ? (
              <TableEmpty
                title="Chưa có chủ đề nào được nhắc tới"
                hint="Chủ đề sẽ xuất hiện khi có đánh giá được phân tích."
              />
            ) : (
              <ul className="space-y-3">
                {topics.map((topic) => {
                  const mentions = Math.max(topic.mentions ?? 0, 0);
                  const positive = Math.max(topic.positiveMentions ?? 0, 0);
                  const negative = Math.max(topic.negativeMentions ?? 0, 0);
                  const neutral = Math.max(mentions - positive - negative, 0);
                  return (
                    <li key={topic.key || topic.label} className="min-w-0 rounded-lg border border-white/10 p-3">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="min-w-0 break-words text-sm font-semibold">{topic.label}</span>
                        <span className="text-xs opacity-70">{formatCount(topic.mentions)} lượt nhắc</span>
                      </div>
                      <div
                        className="mt-2 flex h-2 w-full overflow-hidden rounded-full bg-white/10"
                        role="img"
                        aria-label={`${topic.label}: ${formatCount(mentions)} lượt nhắc, ${formatCount(positive)} tích cực, ${formatCount(negative)} tiêu cực, ${formatCount(neutral)} trung lập`}
                      >
                        <span
                          className="block h-full bg-[#34d399]"
                          style={{ width: percentWidth(positive, mentions) }}
                        />
                        <span
                          className="block h-full bg-[#8a919e]"
                          style={{ width: percentWidth(neutral, mentions) }}
                        />
                        <span
                          className="block h-full bg-[#ffb4ab]"
                          style={{ width: percentWidth(negative, mentions) }}
                        />
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                        <span>Tích cực: {formatCount(positive)}</span>
                        <span>Tiêu cực: {formatCount(negative)}</span>
                        {neutral > 0 ? <span className="opacity-70">Trung lập: {formatCount(neutral)}</span> : null}
                      </div>
                      {topic.modelSlugs?.length ? (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {topic.modelSlugs.map((slug, index) => (
                            <Link
                              key={`${slug}-${index}`}
                              href={`/vehicles/${encodeURIComponent(slug)}`}
                              className={`inline-flex min-h-11 items-center rounded-full border border-white/15 px-2.5 text-[11px] hover:border-white/30 ${FOCUS_RING}`}
                            >
                              {slug}
                            </Link>
                          ))}
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <Card title="Khuyến nghị chiến lược" styles={{ body: { paddingTop: 12 } }}>
            {recommendations.length === 0 ? (
              <TableEmpty
                title="Chưa có khuyến nghị chiến lược"
                hint="Khuyến nghị được tạo từ dữ liệu đánh giá và bán hàng trong khoảng thời gian đã chọn."
              />
            ) : (
              <ol className="space-y-4">
                {recommendations.map((recommendation) => {
                  const safeActions = (recommendation.actions ?? [])
                    .map((action) => ({ label: action.label, safeHref: safeInternalHref(action.href) }))
                    .filter((action): action is { label: string; safeHref: string } => Boolean(action.safeHref));
                  const modelHref = recommendation.modelSlug
                    ? `/vehicles/${encodeURIComponent(recommendation.modelSlug)}`
                    : null;
                  return (
                    <li
                      key={recommendation.id || recommendation.rank}
                      className="min-w-0 rounded-xl border border-white/10 p-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-semibold opacity-60">#{recommendation.rank}</span>
                            <Typography.Title level={5} style={{ margin: 0 }}>
                              {recommendation.title}
                            </Typography.Title>
                          </div>
                          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                            <Tag color={SEVERITY_COLOR[recommendation.severity] ?? "default"}>
                              {SEVERITY_LABEL[recommendation.severity] ?? recommendation.severity}
                            </Tag>
                            <Tag color={CONFIDENCE_COLOR[recommendation.confidence] ?? "default"}>
                              {CONFIDENCE_LABEL[recommendation.confidence] ?? recommendation.confidence}
                            </Tag>
                            {recommendation.theme ? (
                              <span className="opacity-70">{recommendation.theme}</span>
                            ) : null}
                            {recommendation.modelName || recommendation.modelSlug ? (
                              modelHref ? (
                                <Link
                                  href={modelHref}
                                  className={`inline-flex min-h-11 items-center font-medium text-[#a2c9ff] hover:text-[#d4e4fa] ${FOCUS_RING}`}
                                >
                                  {recommendation.modelName || recommendation.modelSlug}
                                </Link>
                              ) : (
                                <span>{recommendation.modelName || recommendation.modelSlug}</span>
                              )
                            ) : null}
                          </div>
                        </div>
                      </div>

                      <p className="mt-3 break-words text-sm leading-6">{recommendation.summary}</p>

                      {recommendation.metrics?.length ? (
                        <div className="mt-3 flex flex-wrap gap-2">
                          {recommendation.metrics.map((metric, index) => (
                            <span
                              key={`${metric.label}-${index}`}
                              className="inline-flex max-w-full items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-xs"
                            >
                              <span className="opacity-70">{metric.label}:</span>
                              <span className="break-words font-semibold tabular-nums">{metric.value}</span>
                            </span>
                          ))}
                        </div>
                      ) : null}

                      {recommendation.evidence?.length ? (
                        <div className="mt-3 min-w-0">
                          <div className="text-xs font-semibold uppercase tracking-wide opacity-60">Bằng chứng</div>
                          <ul className="mt-1 list-disc space-y-1 pl-5 text-xs leading-5">
                            {recommendation.evidence.map((item, index) => (
                              <li key={index} className="break-words">
                                {item}
                              </li>
                            ))}
                          </ul>
                        </div>
                      ) : null}

                      {recommendation.expectedImpact ? (
                        <p className="mt-3 break-words text-xs leading-5 text-[#c0c7d4]">
                          <span className="font-semibold">Tác động kỳ vọng: </span>
                          {recommendation.expectedImpact}
                        </p>
                      ) : null}

                      {safeActions.length > 0 ? (
                        <div className="mt-3 flex flex-wrap gap-2">
                          {safeActions.map((action, index) => (
                            <Link
                              key={`${action.safeHref}-${index}`}
                              href={action.safeHref}
                              className={`inline-flex min-h-11 items-center justify-center rounded-lg border border-[#3b9dff]/50 px-3 text-xs font-semibold text-[#a2c9ff] hover:bg-[#1c2b3c]/60 ${FOCUS_RING}`}
                            >
                              {action.label}
                            </Link>
                          ))}
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ol>
            )}
          </Card>
        </>
      ) : (
        <Card>
          <TableEmpty
            title="Không tải được chiến lược doanh số"
            hint="Nhấn “Thử lại” ở thông báo lỗi phía trên."
          />
        </Card>
      )}
    </div>
  );
}
