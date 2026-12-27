"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, App, Button, Card, Form, Input, Modal, Popconfirm, Segmented, Space, Table, Typography } from "antd";
import type { TableProps } from "antd";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";
import { StatusDotChip } from "@/components/admin/cockpit/StatusDotChip";
import { StarRating } from "@/components/reviews/StarRating";
import { reviewMutationErrorMessageVi } from "@/components/reviews/review-utils";

type AdminReviewRow = {
  id: string;
  rating: number;
  title: string | null;
  body: string;
  bodyExcerpt: string;
  status: string;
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
  models: PsychologyModel[];
};

const ratingText = (value: number) => `${value.toLocaleString("vi-VN", { maximumFractionDigits: 2 })}/5`;
const aspectText = (items: AspectInsight[]) =>
  items.length === 0 ? "—" : items.slice(0, 3).map((item) => item.label).join(" · ");

/**
 * Read-only psychology read-out over the same analysis the RAG assistant cites,
 * so an admin never has to curl the endpoint to talk about buyer sentiment.
 */
function ReviewPsychologyCard() {
  const [report, setReport] = useState<PsychologyReport | null>(null);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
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
  }, []);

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
        <Alert type="error" showIcon title={error} />
      ) : report ? (
        <Space orientation="vertical" size={12} style={{ width: "100%" }}>
          {report.truncated && (
            <Alert
              type="warning"
              showIcon
              title="Báo cáo chỉ tính trên một phần đánh giá"
              description={`Có hơn ${report.reviewCap.toLocaleString("vi-VN")} đánh giá đã xuất bản; phân tích giữ các đánh giá mới nhất, nên mẫu xe chỉ có đánh giá cũ có thể không xuất hiện.`}
            />
          )}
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
        </Space>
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
  const [busyId, setBusyId] = useState("");
  const [hideRow, setHideRow] = useState<AdminReviewRow | null>(null);
  const [hideReason, setHideReason] = useState("");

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
      width: 128,
      render: (_, row) =>
        row.status === "PUBLISHED" ? (
          <Button
            size="small"
            danger
            loading={busyId === row.id}
            disabled={busyId !== "" && busyId !== row.id}
            onClick={() => {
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
            <Button size="small" type="primary" loading={busyId === row.id} disabled={busyId !== "" && busyId !== row.id}>
              Hiện
            </Button>
          </Popconfirm>
        ),
    },
  ];

  return (
    <div className="space-y-6">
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
      <Table<AdminReviewRow>
        rowKey="id"
        loading={!loaded}
        dataSource={rows}
        columns={columns}
        scroll={{ x: 1020 }}
        pagination={{
          current: page,
          pageSize: PAGE_SIZE,
          total,
          showSizeChanger: false,
          hideOnSinglePage: true,
          onChange: (next) => setPage(next),
        }}
        expandable={{
          rowExpandable: (row) => row.bodyExcerpt !== row.body || Boolean(row.title),
          expandedRowRender: (row) => (
            <div className="space-y-1 py-1">
              {row.title ? <div className="text-sm font-semibold">{row.title}</div> : null}
              <Typography.Paragraph className="!mb-0 whitespace-pre-line text-sm text-[#c0c7d4]">{row.body}</Typography.Paragraph>
            </div>
          ),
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
        }}
      >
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
    </div>
  );
}
