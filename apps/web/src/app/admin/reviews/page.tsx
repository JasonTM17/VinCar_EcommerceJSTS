"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, App, Button, Card, Form, Input, Modal, Popconfirm, Segmented, Skeleton, Space, Table, Typography } from "antd";
import type { TableProps } from "antd";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";
import { ModalFormError } from "@/components/admin/antd/ModalFormError";
import { AdminAiInsightPanel } from "@/components/admin/AdminAiInsightPanel";
import {
  ChartError,
  DonutChart,
  GroupedBarChart,
  KpiCard,
  RankingBar,
  StackedBarChart,
  TrendLineChart,
} from "@/components/admin/AdminStatCharts";
import {
  CHART_COLORS,
  formatPercentVi,
  safePercent,
} from "@/components/admin/AdminStatChartCore";
import { StatusDotChip } from "@/components/admin/cockpit/StatusDotChip";
import { StarRating } from "@/components/reviews/StarRating";
import { REVIEW_REPLY_LABEL, REVIEW_REPLY_MAX_LENGTH } from "@/components/reviews/review-types";
import {
  normalizeAdminReply,
  reviewMutationErrorMessageVi,
  validateAdminReplyInput,
} from "@/components/reviews/review-utils";
import { formatCount } from "@/lib/admin-finance-insights";

type AdminReviewRow = {
  id: string;
  rating: number;
  title: string | null;
  body: string;
  bodyExcerpt: string;
  status: string;
  adminReply: string | null;
  adminRepliedAt: string | null;
  createdAt: string;
  updatedAt: string;
  reviewer: { id: string; name: string; email: string };
  vehicleModel: { id: string; name: string };
};

type AdminReviewsResponse = {
  data: AdminReviewRow[];
  meta: { page: number; limit: number; total: number; pages: number };
};

const token = () => localStorage.getItem(STORAGE_KEYS.token);
const PAGE_SIZE = 10;

const STATUS_FILTER_OPTIONS = [
  { value: "", label: "Tất cả" },
  { value: "PUBLISHED", label: "Đã xuất bản" },
  { value: "HIDDEN", label: "Đang ẩn" },
];

const DATE_TIME_FORMATTER = new Intl.DateTimeFormat("vi-VN", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

function formatDateTimeVi(iso: string) {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "—" : DATE_TIME_FORMATTER.format(date);
}

type AspectInsight = {
  key: string;
  label: string;
  mentions: number;
  share: number;
  positive: number;
  neutral: number;
  negative: number;
  averageRating: number;
  tone: "strength" | "friction" | "mixed";
  psychology: string;
};

type PsychologyModel = {
  id: string;
  name: string;
  slug: string;
  category: string | null;
  count: number;
  averageRating: number;
  distribution: Record<string, number>;
  aspects: AspectInsight[];
  strengths: AspectInsight[];
  frictions: AspectInsight[];
  quotes: Array<{ rating: number; text: string }>;
  digestParagraphs: string[];
};

type PsychologyReport = {
  generatedAt: string;
  reviewCap: number;
  truncated: boolean;
  totals: { models: number; reviews: number; averageRating: number; distribution: Record<string, number> };
  aspects?: AspectInsight[];
  strengths?: AspectInsight[];
  frictions?: AspectInsight[];
  models: PsychologyModel[];
};

const ratingText = (value: number) => `${value.toLocaleString("vi-VN", { maximumFractionDigits: 2 })}/5`;
const aspectText = (items: AspectInsight[]) =>
  items.length === 0 ? "—" : items.slice(0, 3).map((item) => item.label).join(" · ");

const RATING_ORDER = ["1", "2", "3", "4", "5"] as const;
const RATING_COLORS: Record<string, string> = {
  "5": CHART_COLORS.green,
  "4": CHART_COLORS.cyan,
  "3": CHART_COLORS.amber,
  "2": CHART_COLORS.purple,
  "1": CHART_COLORS.rose,
};

/**
 * Read-only psychology read-out over the same analysis the RAG assistant cites,
 * so an admin never has to curl the endpoint to talk about buyer sentiment.
 */
function ReviewPsychologyCard() {
  const [report, setReport] = useState<PsychologyReport | null>(null);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setError("");
    setLoaded(false);
    apiFetch<PsychologyReport>("/admin/reviews/psychology", { token: token() })
      .then((result) => {
        if (!cancelled) setReport(result);
      })
      .catch((e) => {
        if (!cancelled) setError(apiErrorMessageVi(e));
      })
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const columns: TableProps<PsychologyModel>["columns"] = [
    {
      title: "Mẫu xe",
      dataIndex: "name",
      render: (value: string) => <span className="font-semibold">{value}</span>,
    },
    { title: "Đánh giá", dataIndex: "count", align: "right", width: 96, render: (value: number) => value.toLocaleString("vi-VN") },
    { title: "Điểm TB", dataIndex: "averageRating", align: "right", width: 96, render: (value: number) => ratingText(value) },
    { title: "Điểm mạnh", render: (_, row) => <span className="text-xs">{aspectText(row.strengths)}</span> },
    { title: "Điểm cần cải thiện", render: (_, row) => <span className="text-xs">{aspectText(row.frictions)}</span> },
  ];

  const distribution = report?.totals?.distribution ?? {};
  const ratingValues = RATING_ORDER.map((rating) => Number(distribution?.[rating] ?? 0));
  const ratingBarBuckets = RATING_ORDER.map((rating) => `${rating} sao`);
  const ratingBarSeries = [
    {
      label: "Số đánh giá",
      color: CHART_COLORS.amber,
      values: ratingValues,
    },
  ];
  const ratingDonut = RATING_ORDER.map((rating, index) => ({
    label: `${rating} sao`,
    value: ratingValues[index] ?? 0,
    formatted: `${formatCount(ratingValues[index] ?? 0)} đánh giá`,
    color: RATING_COLORS[rating] ?? CHART_COLORS.slate,
  })).filter((entry) => entry.value > 0);
  const aspects = Array.isArray(report?.aspects) ? report.aspects : [];
  const aspectBuckets = aspects.map((aspect) => aspect.label);
  const aspectSentimentSeries = [
    {
      label: "Tích cực",
      color: CHART_COLORS.green,
      values: aspects.map((aspect) => Number(aspect.positive ?? 0)),
    },
    {
      label: "Trung lập",
      color: CHART_COLORS.amber,
      values: aspects.map((aspect) => Number(aspect.neutral ?? 0)),
    },
    {
      label: "Tiêu cực",
      color: CHART_COLORS.rose,
      values: aspects.map((aspect) => Number(aspect.negative ?? 0)),
    },
  ];
  const aspectRankingItems = [...aspects]
    .sort((a, b) => Number(b.mentions ?? 0) - Number(a.mentions ?? 0))
    .slice(0, 10)
    .map((aspect) => ({
      label: aspect.label,
      value: Number(aspect.mentions ?? 0),
      formatted: `${formatCount(aspect.mentions)} đề cập`,
      color:
        aspect.tone === "strength"
          ? CHART_COLORS.green
          : aspect.tone === "friction"
            ? CHART_COLORS.rose
            : CHART_COLORS.amber,
      secondary: `${formatPercentVi(Number(aspect.share ?? 0) * 100, 1)} đánh giá · ${formatCount(
        aspect.positive,
      )} tích cực / ${formatCount(aspect.negative)} tiêu cực · TB ${ratingText(Number(aspect.averageRating ?? 0))}`,
    }));
  const totalPublished = Number(report?.totals?.reviews ?? 0);
  const positiveCount = (ratingValues[3] ?? 0) + (ratingValues[4] ?? 0);
  const negativeCount = (ratingValues[0] ?? 0) + (ratingValues[1] ?? 0);
  const positiveShare = safePercent(positiveCount, totalPublished, 1);

  return (
    <Card
      title="Tâm lý khách hàng"
      styles={{ body: { paddingTop: 12 } }}
      extra={
        <Typography.Text type="secondary">
          {report
            ? `${report.totals.reviews.toLocaleString("vi-VN")} đánh giá · ${ratingText(report.totals.averageRating)}`
            : loaded
              ? "—"
              : "Đang tải dữ liệu…"}
        </Typography.Text>
      }
    >
      {error ? (
        <Alert
          type="error"
          showIcon
          title={error}
          action={
            <Button
              size="small"
              className="min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC]"
              onClick={() => setReloadKey((key) => key + 1)}
            >
              Thử lại
            </Button>
          }
        />
      ) : report ? (
        <div className="space-y-4">
          {report.truncated && (
            <Alert
              type="warning"
              showIcon
              title="Báo cáo chỉ tính trên một phần đánh giá"
              description={`Có hơn ${report.reviewCap.toLocaleString("vi-VN")} đánh giá đã xuất bản; phân tích giữ các đánh giá mới nhất, nên mẫu xe chỉ có đánh giá cũ có thể không xuất hiện.`}
            />
          )}
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Chỉ số tâm lý khách hàng">
            <KpiCard
              title="Đánh giá đã xuất bản"
              value={formatCount(totalPublished)}
              meta={`${formatCount(report.totals.models)} mẫu xe được phân tích`}
            />
            <KpiCard
              title="Điểm trung bình"
              value={ratingText(Number(report.totals.averageRating ?? 0))}
              meta={positiveShare === null ? "Chưa có đánh giá" : `${formatPercentVi(positiveShare, 1)} đạt 4–5 sao`}
            />
            <KpiCard
              title="Tỷ lệ tích cực (4–5 sao)"
              value={positiveShare === null ? "—" : formatPercentVi(positiveShare, 1)}
              meta={`${formatCount(positiveCount)} đánh giá tích cực`}
            />
            <KpiCard
              title="Tiêu cực (1–2 sao)"
              value={formatCount(negativeCount)}
              meta={`${formatCount(aspects.length)} khía cạnh được phân tích`}
            />
          </section>
          <div className="grid gap-6 lg:grid-cols-2">
            <div role="group" aria-label="Phân bố điểm đánh giá theo số sao">
              <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 10 }}>
                Phân bố điểm đánh giá
              </Typography.Title>
              <GroupedBarChart
                title="Phân bố điểm đánh giá"
                ariaLabel="Số đánh giá theo từng mức sao 1 đến 5"
                buckets={ratingBarBuckets}
                series={ratingBarSeries}
                formatValue={(value) => `${formatCount(value)} đánh giá`}
                formatAxis={(value) => formatCount(value)}
                height={240}
                emptyTitle="Chưa có đánh giá đã xuất bản"
                emptyHint="Đánh giá đã xuất bản sẽ được phân bổ theo số sao."
              />
            </div>
            <div role="group" aria-label="Cơ cấu điểm đánh giá">
              <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 10 }}>
                Cơ cấu điểm đánh giá
              </Typography.Title>
              <DonutChart
                title="Cơ cấu điểm đánh giá"
                ariaLabel="Tỷ trọng đánh giá theo mức sao"
                data={ratingDonut}
                centerLabel="Đánh giá"
                totalFormatted={`${formatCount(totalPublished)} đánh giá`}
                formatValue={(value) => `${formatCount(value)} đánh giá`}
                emptyTitle="Chưa có đánh giá đã xuất bản"
                emptyHint="Phân bổ theo mức sao sẽ hiển thị khi có đánh giá đã xuất bản."
              />
            </div>
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <div role="group" aria-label="Cảm xúc theo khía cạnh được nhắc">
              <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 10 }}>
                Sắc thái theo khía cạnh
              </Typography.Title>
              <StackedBarChart
                title="Cảm xúc theo khía cạnh"
                ariaLabel="Số đề cập tích cực, trung lập và tiêu cực theo từng khía cạnh"
                buckets={aspectBuckets}
                series={aspectSentimentSeries}
                formatValue={(value) => `${formatCount(value)} đề cập`}
                formatAxis={(value) => formatCount(value)}
                formatBucket={(bucket) => (bucket.length > 16 ? `${bucket.slice(0, 15)}…` : bucket)}
                height={260}
                emptyTitle="Chưa có khía cạnh nào được nhắc"
                emptyHint="Phân tích khía cạnh dựa trên nội dung đánh giá đã xuất bản."
              />
            </div>
            <div role="group" aria-label="Xếp hạng khía cạnh theo lượt nhắc">
              <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 10 }}>
                Khía cạnh được nhắc nhiều
              </Typography.Title>
              <RankingBar
                title="Khía cạnh được nhắc nhiều"
                ariaLabel="Xếp hạng khía cạnh theo số lượt nhắc và sắc thái"
                items={aspectRankingItems}
                formatValue={(value) => `${formatCount(value)} đề cập`}
                maxItems={10}
                emptyTitle="Chưa có khía cạnh nào được nhắc"
                emptyHint="Khía cạnh xuất hiện trong đánh giá đã xuất bản sẽ được xếp hạng tại đây."
              />
            </div>
          </div>
          <Table<PsychologyModel>
            rowKey="id"
            size="small"
            loading={!loaded}
            dataSource={report.models}
            columns={columns}
            pagination={{ pageSize: 8, hideOnSinglePage: true }}
            scroll={{ x: 860 }}
            locale={{ emptyText: <TableEmpty title="Chưa có đánh giá đã xuất bản" hint="Duyệt đánh giá ở bảng bên dưới để phân tích tâm lý khách hàng." /> }}
            expandable={{
              expandedRowRender: (row) => (
                <div className="space-y-3 text-sm">
                  {row.digestParagraphs.slice(0, 3).map((paragraph, index) => (
                    <p key={index} className="text-xs leading-5 text-[#c0c7d4]">
                      {paragraph}
                    </p>
                  ))}
                  {row.quotes.length > 0 && (
                    <div className="space-y-2">
                      {row.quotes.slice(0, 3).map((quote, index) => (
                        <blockquote key={index} className="border-l-2 border-[#3b9dff]/40 pl-3 text-xs italic leading-5 text-[#c0c7d4]">
                          “{quote.text}” — {quote.rating}/5
                        </blockquote>
                      ))}
                    </div>
                  )}
                </div>
              ),
            }}
          />
        </div>
      ) : !loaded ? (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-hidden="true">
            {Array.from({ length: 4 }, (_, index) => (
              <KpiCard key={index} title="" value="" loading />
            ))}
          </div>
          <Skeleton active title={false} paragraph={{ rows: 6 }} />
        </div>
      ) : null}
    </Card>
  );
}

export default function AdminReviewsPage() {
  const { message } = App.useApp();
  const [rows, setRows] = useState<AdminReviewRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [replyActionError, setReplyActionError] = useState("");
  const [busyId, setBusyId] = useState("");
  const [hideRow, setHideRow] = useState<AdminReviewRow | null>(null);
  const [hideReason, setHideReason] = useState("");
  const [replyRow, setReplyRow] = useState<AdminReviewRow | null>(null);
  const [replyText, setReplyText] = useState("");
  const [replyModalError, setReplyModalError] = useState("");
  const [replySaving, setReplySaving] = useState(false);

  const load = useCallback(
    async (targetPage: number, status: string) => {
      setError("");
      try {
        const params = new URLSearchParams({ page: String(targetPage), limit: String(PAGE_SIZE) });
        if (status) params.set("status", status);
        const result = await apiFetch<AdminReviewsResponse>(`/admin/reviews?${params.toString()}`, { token: token() });
        const data = Array.isArray(result.data) ? result.data : [];
        // Khi trang hiện tại vơi đi sau thao tác kiểm duyệt (ví dụ ẩn bài cuối
        // của trang cuối), lùi về trang có dữ liệu thay vì hiển thị bảng trống.
        if (data.length === 0 && targetPage > 1 && result.meta.total > 0) {
          setPage(targetPage - 1);
          return;
        }
        setRows(data);
        setTotal(result.meta.total);
      } catch (e) {
        setError(apiErrorMessageVi(e));
      } finally {
        setLoaded(true);
      }
    },
    [],
  );

  useEffect(() => {
    void load(page, statusFilter);
  }, [load, page, statusFilter]);

  async function moderate(row: AdminReviewRow, action: "hide" | "publish", reason?: string) {
    if (busyId) return;
    setBusyId(row.id);
    setActionError("");
    try {
      await apiFetch(`/admin/reviews/${row.id}/${action}`, {
        method: "PATCH",
        token: token(),
        // Hiding is only accepted with an operator reason: the author is told why.
        body: JSON.stringify(action === "hide" ? { reason: (reason ?? "").trim() } : {}),
      });
      void message.success(action === "hide" ? "Đã ẩn đánh giá." : "Đã xuất bản lại đánh giá.");
      if (action === "hide") {
        setHideRow(null);
        setHideReason("");
      }
      await load(page, statusFilter);
    } catch (e) {
      setActionError(reviewMutationErrorMessageVi(e));
    } finally {
      setBusyId("");
    }
  }

  const replyValidation = validateAdminReplyInput(replyText);
  const replyModalHasExisting = replyRow ? normalizeAdminReply(replyRow.adminReply) !== null : false;

  function openReplyModal(row: AdminReviewRow) {
    setReplyActionError("");
    setReplyModalError("");
    setReplyText(row.adminReply ?? "");
    setReplyRow(row);
  }

  function closeReplyModal() {
    if (replySaving) return;
    setReplyRow(null);
    setReplyText("");
    setReplyModalError("");
  }

  async function saveReply() {
    if (!replyRow || replySaving) return;
    const validation = validateAdminReplyInput(replyText);
    if (validation.error) {
      setReplyModalError(validation.error);
      return;
    }
    setReplySaving(true);
    setReplyModalError("");
    try {
      await apiFetch<AdminReviewRow>(`/admin/reviews/${encodeURIComponent(replyRow.id)}/reply`, {
        method: "PATCH",
        token: token(),
        body: JSON.stringify({ reply: validation.value }),
      });
      void message.success(replyModalHasExisting ? "Đã sửa phản hồi." : "Đã gửi phản hồi.");
      setReplyRow(null);
      setReplyText("");
      await load(page, statusFilter);
    } catch (e) {
      setReplyModalError(reviewMutationErrorMessageVi(e));
    } finally {
      setReplySaving(false);
    }
  }

  async function removeReply(row: AdminReviewRow) {
    if (busyId) return;
    setBusyId(row.id);
    setReplyActionError("");
    try {
      await apiFetch(`/admin/reviews/${encodeURIComponent(row.id)}/reply`, {
        method: "DELETE",
        token: token(),
      });
      void message.success("Đã xóa phản hồi.");
      await load(page, statusFilter);
    } catch (e) {
      setReplyActionError(reviewMutationErrorMessageVi(e));
    } finally {
      setBusyId("");
    }
  }

  const columns: TableProps<AdminReviewRow>["columns"] = [
    {
      title: "Đánh giá",
      width: 108,
      render: (_, row) => (
        <span title={`${row.rating}/5`}>
          <StarRating rating={row.rating} starClassName="h-3.5 w-3.5" label={`${row.rating} trên 5 sao`} />
        </span>
      ),
    },
    {
      title: "Nội dung",
      ellipsis: true,
      render: (_, row) => (
        <div className="min-w-0">
          {row.title ? <div className="truncate font-semibold">{row.title}</div> : null}
          <div className="truncate text-xs text-[#c0c7d4]">{row.bodyExcerpt}</div>
        </div>
      ),
    },
    {
      title: "Mẫu xe",
      width: 150,
      render: (_, row) => <span className="text-sm">{row.vehicleModel.name}</span>,
    },
    {
      title: "Khách hàng",
      width: 210,
      render: (_, row) => (
        <div className="min-w-0">
          <div className="truncate text-sm font-medium">{row.reviewer.name}</div>
          <div className="truncate text-xs text-[#8a919e]">{row.reviewer.email}</div>
        </div>
      ),
    },
    {
      title: "Phản hồi",
      width: 240,
      render: (_, row) => {
        const reply = normalizeAdminReply(row.adminReply);
        if (!reply) {
          return <span className="text-xs text-[#8a919e]">Chưa có phản hồi</span>;
        }
        return (
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-[#3b9dff]">{REVIEW_REPLY_LABEL}</div>
            <div className="line-clamp-2 whitespace-pre-line break-words text-xs text-[#c0c7d4]">{reply}</div>
            {row.adminRepliedAt ? (
              <div className="mt-0.5 text-[11px] tabular-nums text-[#8a919e]">{formatDateTimeVi(row.adminRepliedAt)}</div>
            ) : null}
          </div>
        );
      },
    },
    {
      title: "Trạng thái",
      width: 132,
      render: (_, row) => <StatusDotChip status={row.status} />,
    },
    {
      title: "Ngày tạo",
      width: 148,
      render: (_, row) => <span className="text-xs text-[#c0c7d4]">{formatDateTimeVi(row.createdAt)}</span>,
    },
    {
      title: "Thao tác",
      width: 196,
      render: (_, row) => {
        const hasReply = normalizeAdminReply(row.adminReply) !== null;
        const rowBusy = busyId === row.id;
        const anotherBusy = busyId !== "" && busyId !== row.id;
        return (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="small"
              className="min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC]"
              onClick={() => openReplyModal(row)}
            >
              {hasReply ? "Sửa phản hồi" : "Trả lời"}
            </Button>
            {row.status === "PUBLISHED" ? (
              <Button
                size="small"
                danger
                loading={rowBusy}
                disabled={anotherBusy}
                onClick={() => {
                  setActionError("");
                  setHideRow(row);
                  setHideReason("");
                }}
              >
                Ẩn
              </Button>
            ) : (
              <Popconfirm
                title="Xuất bản lại đánh giá này?"
                description="Đánh giá sẽ hiển thị trở lại trên cửa hàng."
                okText="Xuất bản"
                cancelText="Hủy"
                onConfirm={() => void moderate(row, "publish")}
              >
                <Button size="small" type="primary" loading={rowBusy} disabled={anotherBusy}>
                  Hiện
                </Button>
              </Popconfirm>
            )}
            {hasReply ? (
              <Popconfirm
                title="Xóa phản hồi này?"
                description="Phản hồi sẽ không còn hiển thị dưới đánh giá trên cửa hàng."
                okText="Xóa phản hồi"
                cancelText="Hủy"
                okButtonProps={{
                  danger: true,
                  className: "min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC]",
                }}
                cancelButtonProps={{
                  className: "min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC]",
                }}
                onConfirm={() => void removeReply(row)}
              >
                <Button
                  size="small"
                  danger
                  className="min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC]"
                  loading={rowBusy}
                  disabled={anotherBusy}
                >
                  Xóa phản hồi
                </Button>
              </Popconfirm>
            ) : null}
          </div>
        );
      },
    },
  ];

  const statusLabel = STATUS_FILTER_OPTIONS.find((option) => option.value === statusFilter)?.label ?? "Tất cả";
  const repliedVisible = rows.filter((row) => normalizeAdminReply(row.adminReply) !== null).length;
  const replyCoverage = rows.length > 0 ? safePercent(repliedVisible, rows.length, 1) : null;
  const visibleReplyDonut = [
    {
      label: "Đã phản hồi",
      value: repliedVisible,
      formatted: `${formatCount(repliedVisible)} đánh giá`,
      color: CHART_COLORS.green,
    },
    {
      label: "Chưa phản hồi",
      value: rows.length - repliedVisible,
      formatted: `${formatCount(rows.length - repliedVisible)} đánh giá`,
      color: CHART_COLORS.slate,
    },
  ].filter((entry) => entry.value > 0);
  const visibleStatusDonut = [
    {
      label: "Đã xuất bản",
      value: rows.filter((row) => row.status === "PUBLISHED").length,
      formatted: `${formatCount(rows.filter((row) => row.status === "PUBLISHED").length)} đánh giá`,
      color: CHART_COLORS.green,
    },
    {
      label: "Đang ẩn",
      value: rows.filter((row) => row.status === "HIDDEN").length,
      formatted: `${formatCount(rows.filter((row) => row.status === "HIDDEN").length)} đánh giá`,
      color: CHART_COLORS.amber,
    },
  ].filter((entry) => entry.value > 0);
  const trendMap = new Map<string, number>();
  for (const row of rows) {
    const dateKey = typeof row.createdAt === "string" ? row.createdAt.slice(0, 10) : "";
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
      trendMap.set(dateKey, (trendMap.get(dateKey) ?? 0) + 1);
    }
  }
  const trendBuckets = [...trendMap.keys()].sort();
  const trendCounts = trendBuckets.map((dateKey) => trendMap.get(dateKey) ?? 0);
  const aiContext = `Bộ lọc: ${statusLabel}${loaded ? ` · ${formatCount(total)} đánh giá` : ""}`;
  const aiContextNote =
    "Tín hiệu AI tổng hợp theo cửa sổ 30 ngày gần nhất; bộ lọc/trang hiện tại chỉ là ngữ cảnh cho câu hỏi.";
  const aiPrompts = [
    "Khách hàng đang hài lòng và thất vọng điều gì nhất?",
    "Khía cạnh nào được nhắc nhiều nhưng có nhiều phản hồi tiêu cực?",
    "Điểm mạnh nào nên đưa vào nội dung bán hàng?",
    "Mẫu xe nào có rủi ro trải nghiệm cần xử lý trước?",
    "Tâm lý khách hàng thay đổi thế nào theo mức sao?",
    "Đánh giá chưa được phản hồi nên ưu tiên thế nào?",
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Typography.Title level={2} style={{ margin: 0 }}>
            Đánh giá &amp; tâm lý khách hàng
          </Typography.Title>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            Phân tích cảm xúc, khía cạnh nổi bật và kiểm duyệt đánh giá đã xuất bản.
          </Typography.Text>
        </div>
      </div>

      <AdminAiInsightPanel
        role="ADMIN"
        title="Phân tích bằng AI · Đánh giá &amp; tâm lý khách hàng"
        context={aiContext}
        contextNote={aiContextNote}
        prompts={aiPrompts}
        placeholder="Hỏi về cảm xúc khách hàng, khía cạnh nổi bật hoặc rủi ro đánh giá…"
      />

      <Card title="Tổng quan kiểm duyệt" size="small">
        {!loaded ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-hidden="true">
            {Array.from({ length: 4 }, (_, index) => (
              <KpiCard key={index} title="" value="" loading />
            ))}
          </div>
        ) : error && rows.length === 0 ? (
          <ChartError
            title="Không tải được tổng quan kiểm duyệt"
            message={error}
            onRetry={() => void load(page, statusFilter)}
          />
        ) : (
          <div className="space-y-5">
            <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Chỉ số kiểm duyệt trên trang hiện tại">
              <KpiCard
                title="Đánh giá theo bộ lọc"
                value={formatCount(total)}
                meta={`${statusLabel} · ${formatCount(rows.length)} đánh giá trên trang`}
              />
              <KpiCard
                title="Trạng thái đang lọc"
                value={statusLabel}
                meta={`Trang ${formatCount(page)} · ${formatCount(total)} đánh giá`}
              />
              <KpiCard
                title="Tỷ lệ phản hồi (trang hiện tại)"
                value={replyCoverage === null ? "—" : formatPercentVi(replyCoverage, 1)}
                meta={`${formatCount(repliedVisible)}/${formatCount(rows.length)} đánh giá đã phản hồi`}
              />
              <KpiCard
                title="Chưa phản hồi (trang hiện tại)"
                value={formatCount(rows.length - repliedVisible)}
                meta="Chỉ tính các đánh giá đang hiển thị"
              />
            </section>
            <div className="grid gap-6 lg:grid-cols-2">
              <div role="group" aria-label="Độ phủ phản hồi trên trang hiện tại">
                <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 10 }}>
                  Độ phủ phản hồi
                </Typography.Title>
                <DonutChart
                  title="Độ phủ phản hồi trên trang hiện tại"
                  ariaLabel="Tỷ lệ đánh giá đã phản hồi trên trang hiện tại"
                  data={visibleReplyDonut}
                  centerLabel="Trang này"
                  totalFormatted={`${formatCount(rows.length)} đánh giá`}
                  formatValue={(value) => `${formatCount(value)} đánh giá`}
                  emptyTitle="Chưa có đánh giá trên trang này"
                  emptyHint="API chưa trả về tổng số phản hồi toàn hệ thống; biểu đồ chỉ tính trên đánh giá của trang hiện tại."
                />
              </div>
              <div role="group" aria-label="Trạng thái đánh giá trên trang hiện tại">
                <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 10 }}>
                  Trạng thái trên trang
                </Typography.Title>
                <DonutChart
                  title="Trạng thái đánh giá trên trang hiện tại"
                  ariaLabel="Tỷ lệ đánh giá đã xuất bản và đang ẩn trên trang hiện tại"
                  data={visibleStatusDonut}
                  centerLabel="Trang này"
                  totalFormatted={`${formatCount(rows.length)} đánh giá`}
                  formatValue={(value) => `${formatCount(value)} đánh giá`}
                  emptyTitle="Chưa có đánh giá trên trang này"
                  emptyHint="Đánh giá của trang hiện tại sẽ được phân bổ theo trạng thái kiểm duyệt."
                />
              </div>
            </div>
            <div role="group" aria-label="Xu hướng số đánh giá theo ngày tạo trên trang hiện tại">
              <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 10 }}>
                Xu hướng đánh giá theo ngày tạo
              </Typography.Title>
              <TrendLineChart
                title="Xu hướng đánh giá theo ngày tạo (trang hiện tại)"
                ariaLabel="Số đánh giá theo ngày tạo trong trang hiện tại"
                buckets={trendBuckets}
                series={[{ label: "Số đánh giá", color: CHART_COLORS.blue, values: trendCounts }]}
                formatValue={(value) => `${formatCount(value)} đánh giá`}
                formatAxis={(value) => formatCount(value)}
                height={230}
                area
                emptyTitle="Chưa có đánh giá trong trang này"
                emptyHint="Đánh giá của trang/bộ lọc hiện tại chưa có ngày tạo hợp lệ."
              />
              <Typography.Paragraph type="secondary" style={{ marginTop: 8, marginBottom: 0, fontSize: 12 }}>
                Chỉ tính trên {formatCount(rows.length)} đánh giá đang hiển thị ở trang này; API chưa cung cấp chuỗi thời gian toàn hệ thống.
              </Typography.Paragraph>
            </div>
          </div>
        )}
      </Card>

      <ReviewPsychologyCard />
      <Card
      title="Kiểm duyệt đánh giá"
      styles={{ body: { paddingTop: 12 } }}
      extra={
        <Space wrap size={12}>
          <Segmented
            aria-label="Lọc theo trạng thái đánh giá"
            value={statusFilter}
            onChange={(value) => {
              setPage(1);
              setStatusFilter(String(value));
            }}
            options={STATUS_FILTER_OPTIONS}
          />
          <Typography.Text type="secondary">{loaded ? `${total.toLocaleString("vi-VN")} đánh giá` : "Đang tải dữ liệu…"}</Typography.Text>
        </Space>
      }
    >
      {error ? (
        <Alert
          type="error"
          title={error}
          showIcon
          style={{ marginBottom: 16 }}
          action={
            <Button size="small" onClick={() => void load(page, statusFilter)}>
              Thử lại
            </Button>
          }
        />
      ) : null}
      {actionError ? (
        <Alert
          type="error"
          title="Không cập nhật được trạng thái đánh giá"
          description={actionError}
          showIcon
          closable
          onClose={() => setActionError("")}
          style={{ marginBottom: 16 }}
        />
      ) : null}
      {replyActionError ? (
        <Alert
          type="error"
          title="Không xóa được phản hồi"
          description={replyActionError}
          showIcon
          closable
          onClose={() => setReplyActionError("")}
          style={{ marginBottom: 16 }}
        />
      ) : null}
      <Table<AdminReviewRow>
        rowKey="id"
        loading={!loaded}
        dataSource={rows}
        columns={columns}
        scroll={{ x: 1240 }}
        pagination={{
          current: page,
          pageSize: PAGE_SIZE,
          total,
          showSizeChanger: false,
          hideOnSinglePage: true,
          onChange: (next) => setPage(next),
        }}
        expandable={{
          rowExpandable: (row) =>
            row.bodyExcerpt !== row.body || Boolean(row.title) || Boolean(normalizeAdminReply(row.adminReply)),
          expandedRowRender: (row) => {
            const reply = normalizeAdminReply(row.adminReply);
            return (
              <div className="space-y-3 py-1">
                <div className="space-y-1">
                  {row.title ? <div className="text-sm font-semibold">{row.title}</div> : null}
                  <Typography.Paragraph className="!mb-0 whitespace-pre-line text-sm text-[#c0c7d4]">{row.body}</Typography.Paragraph>
                </div>
                {reply ? (
                  <div className="rounded-xl border border-[#3b9dff]/30 bg-[#3b9dff]/5 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-[#3b9dff]">{REVIEW_REPLY_LABEL}</p>
                      {row.adminRepliedAt ? (
                        <span className="text-[11px] tabular-nums text-[#8a919e]">{formatDateTimeVi(row.adminRepliedAt)}</span>
                      ) : null}
                    </div>
                    <Typography.Paragraph className="!mb-0 mt-1 whitespace-pre-line break-words text-sm text-[#c0c7d4]">
                      {reply}
                    </Typography.Paragraph>
                  </div>
                ) : null}
              </div>
            );
          },
        }}
        locale={{
          emptyText: error ? (
            <TableEmpty title="Không có dữ liệu để hiển thị" hint="Nhấn “Thử lại” ở thông báo lỗi phía trên." />
          ) : (
            <TableEmpty
              title={statusFilter ? "Không có đánh giá nào ở trạng thái này" : "Chưa có đánh giá nào"}
              hint="Đánh giá của khách hàng về các mẫu xe sẽ xuất hiện tại đây."
            />
          ),
        }}
      />
    </Card>

      <Modal
        open={!!hideRow}
        title="Ẩn đánh giá"
        okText="Ẩn đánh giá"
        cancelText="Giữ nguyên"
        okButtonProps={{ danger: true, disabled: hideReason.trim().length < 3 }}
        confirmLoading={!!busyId}
        onOk={() => hideRow && void moderate(hideRow, "hide", hideReason)}
        onCancel={() => {
          setHideRow(null);
          setHideReason("");
          setActionError("");
        }}
      >
        <ModalFormError message={actionError} />
        <Form layout="vertical">
          <Form.Item label="Lý do ẩn" style={{ marginBottom: 0 }} extra="Lý do này được lưu vào nhật ký và gửi tới người viết đánh giá.">
            <Input.TextArea
              aria-label="Lý do ẩn đánh giá"
              rows={3}
              maxLength={200}
              value={hideReason}
              placeholder="Vd: Chứa nội dung quảng cáo"
              onChange={(event) => setHideReason(event.target.value)}
            />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        open={!!replyRow}
        title={replyModalHasExisting ? "Sửa phản hồi" : "Trả lời đánh giá"}
        okText={replySaving ? "Đang lưu…" : "Lưu phản hồi"}
        cancelText="Hủy"
        okButtonProps={{
          disabled: replyValidation.error !== "" || replySaving,
          className: "min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC]",
        }}
        cancelButtonProps={{
          disabled: replySaving,
          className: "min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC]",
        }}
        confirmLoading={replySaving}
        maskClosable={!replySaving}
        onOk={() => void saveReply()}
        onCancel={closeReplyModal}
      >
        <ModalFormError message={replyModalError} />
        <div className="space-y-2">
          <div className="flex items-baseline justify-between gap-3">
            <label htmlFor="admin-review-reply-text" className="text-xs font-bold text-[#c0c7d4]">
              Nội dung phản hồi
            </label>
            <span id="admin-review-reply-count" aria-live="polite" className="text-[11px] tabular-nums text-[#8a919e]">
              {replyText.length}/{REVIEW_REPLY_MAX_LENGTH}
            </span>
          </div>
          <Input.TextArea
            id="admin-review-reply-text"
            aria-describedby="admin-review-reply-count admin-review-reply-hint"
            aria-invalid={replyText.length > 0 && replyValidation.error !== "" ? true : undefined}
            autoFocus
            rows={5}
            maxLength={REVIEW_REPLY_MAX_LENGTH}
            value={replyText}
            placeholder="Vd: Cảm ơn anh đã tin chọn Lạc Việt EV…"
            onChange={(event) => {
              setReplyText(event.target.value);
              if (replyModalError) setReplyModalError("");
            }}
            className="!min-h-28 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC]"
          />
          <p id="admin-review-reply-hint" className="text-xs leading-relaxed text-[#8a919e]">
            Hiển thị công khai dưới đánh giá với tên {REVIEW_REPLY_LABEL}.
          </p>
          {replyText.length > 0 && replyValidation.error !== "" ? (
            <p role="alert" className="text-xs font-semibold text-red-400">
              {replyValidation.error}
            </p>
          ) : null}
        </div>
      </Modal>
    </div>
  );
}
