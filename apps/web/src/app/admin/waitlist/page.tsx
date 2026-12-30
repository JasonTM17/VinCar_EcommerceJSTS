"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, App, Button, Card, Popconfirm, Segmented, Space, Table, Tag, Typography } from "antd";
import type { TableProps } from "antd";
import { ReloadOutlined } from "@ant-design/icons";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";
import { CockpitKpiCard as KpiCard } from "@/components/admin/cockpit/CockpitKpiCard";

type WaitlistRow = {
  id: string;
  email: string;
  name: string | null;
  modelId: string;
  modelName: string;
  modelSlug: string;
  trimId: string | null;
  trimName: string | null;
  status: string;
  notifiedAt: string | null;
  createdAt: string;
};

type WaitlistSummary = {
  waiting: number;
  notified: number;
  fulfilled: number;
  cancelled: number;
};

type WaitlistResponse = {
  data: WaitlistRow[];
  meta: { page: number; limit: number; total: number; pages: number };
  summary: WaitlistSummary;
};

type WaitlistNotifyResponse = {
  id: string;
  status: string;
  notifiedAt: string | null;
  notificationId?: string;
  already?: boolean;
};

type WaitlistAction = "notify" | "fulfill" | "cancel";

const token = () => localStorage.getItem(STORAGE_KEYS.token);
const PAGE_SIZE = 10;

const STATUS_FILTER_OPTIONS = [
  { value: "ALL", label: "Tất cả" },
  { value: "WAITING", label: "Đang chờ" },
  { value: "NOTIFIED", label: "Đã thông báo" },
  { value: "FULFILLED", label: "Đã xử lý" },
  { value: "CANCELLED", label: "Đã hủy" },
];

const STATUS_LABELS_VI: Record<string, string> = {
  WAITING: "Đang chờ",
  NOTIFIED: "Đã thông báo",
  FULFILLED: "Đã xử lý",
  CANCELLED: "Đã hủy",
};

const STATUS_TAG_COLORS: Record<string, string> = {
  WAITING: "gold",
  NOTIFIED: "blue",
  FULFILLED: "green",
  CANCELLED: "red",
};

const EMPTY_SUMMARY: WaitlistSummary = { waiting: 0, notified: 0, fulfilled: 0, cancelled: 0 };

const DATE_TIME_FORMATTER = new Intl.DateTimeFormat("vi-VN", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3b9dff] focus-visible:ring-offset-2 focus-visible:ring-offset-[#051424]";

function formatDateTimeVi(iso: string | null | undefined) {
  if (!iso) return "—";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "—" : DATE_TIME_FORMATTER.format(date);
}

function statusLabelVi(status: string) {
  return STATUS_LABELS_VI[status] ?? status;
}

export default function AdminWaitlistPage() {
  const { message } = App.useApp();
  const [rows, setRows] = useState<WaitlistRow[]>([]);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState<WaitlistSummary | null>(null);
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [busyKey, setBusyKey] = useState("");
  const seqRef = useRef(0);

  const load = useCallback(async (targetPage: number, status: string) => {
    const seq = ++seqRef.current;
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({
        page: String(targetPage),
        limit: String(PAGE_SIZE),
      });
      if (status && status !== "ALL") params.set("status", status);
      const result = await apiFetch<WaitlistResponse>(`/admin/waitlist?${params.toString()}`, { token: token() });
      if (seq !== seqRef.current) return;
      const data = Array.isArray(result?.data) ? result.data : [];
      const meta = result?.meta ?? { page: targetPage, limit: PAGE_SIZE, total: 0, pages: 1 };
      // A row leaving the filtered list (e.g. WAITING -> NOTIFIED) can empty the
      // last page; step back instead of showing a false empty state.
      if (data.length === 0 && targetPage > 1 && meta.total > 0) {
        setPage(targetPage - 1);
        return;
      }
      setRows(data);
      setTotal(meta.total);
      setSummary(result?.summary ?? EMPTY_SUMMARY);
    } catch (e) {
      if (seq !== seqRef.current) return;
      setError(apiErrorMessageVi(e));
    } finally {
      if (seq === seqRef.current) {
        setLoading(false);
        setLoaded(true);
      }
    }
  }, []);

  useEffect(() => {
    void load(page, statusFilter);
  }, [load, page, statusFilter]);

  function reload() {
    void load(page, statusFilter);
  }

  async function runAction(row: WaitlistRow, action: WaitlistAction) {
    if (busyKey) return;
    setBusyKey(`${row.id}:${action}`);
    setActionError("");
    try {
      if (action === "notify") {
        const result = await apiFetch<WaitlistNotifyResponse>(`/admin/waitlist/${row.id}/notify`, {
          method: "POST",
          token: token(),
        });
        void message.success(
          result?.already
            ? "Người đăng ký đã được thông báo trước đó."
            : "Đã gửi thông báo vào hộp thư Lạc Việt ID.",
        );
      } else {
        const status = action === "fulfill" ? "FULFILLED" : "CANCELLED";
        await apiFetch<WaitlistRow>(`/admin/waitlist/${row.id}`, {
          method: "PATCH",
          token: token(),
          body: JSON.stringify({ status }),
        });
        void message.success(
          status === "FULFILLED" ? "Đã đánh dấu đăng ký là đã xử lý." : "Đã hủy đăng ký nhận thông báo.",
        );
      }
      await load(page, statusFilter);
    } catch (e) {
      const msg =
        action === "notify"
          ? apiErrorMessageVi(e, {
              409: "Không thể gửi thông báo trong Lạc Việt ID cho người đăng ký này (có thể khách chưa có tài khoản). Bạn vẫn có thể đánh dấu Đã xử lý.",
            })
          : apiErrorMessageVi(e);
      setActionError(msg);
    } finally {
      setBusyKey("");
    }
  }

  const columns: TableProps<WaitlistRow>["columns"] = [
    {
      title: "Khách hàng",
      key: "customer",
      width: 220,
      render: (_, row) => (
        <div className="min-w-0">
          {row.name ? <div className="truncate text-sm font-medium">{row.name}</div> : null}
          <div className={`truncate ${row.name ? "text-xs text-[#8a919e]" : "text-sm font-medium"}`}>{row.email}</div>
        </div>
      ),
    },
    {
      title: "Mẫu xe / phiên bản",
      key: "vehicle",
      width: 200,
      render: (_, row) => (
        <div className="min-w-0">
          <div className="truncate text-sm font-medium">{row.modelName || row.modelSlug || "—"}</div>
          <div className="truncate text-xs text-[#8a919e]">{row.trimName || "Bất kỳ phiên bản"}</div>
        </div>
      ),
    },
    {
      title: "Trạng thái",
      dataIndex: "status",
      width: 136,
      render: (value: string) => (
        <Tag color={STATUS_TAG_COLORS[value] ?? "default"} className="!m-0">
          {statusLabelVi(value)}
        </Tag>
      ),
    },
    {
      title: "Ngày tạo",
      dataIndex: "createdAt",
      width: 148,
      render: (value: string) => <span className="text-xs text-[#c0c7d4]">{formatDateTimeVi(value)}</span>,
    },
    {
      title: "Đã thông báo",
      dataIndex: "notifiedAt",
      width: 148,
      render: (value: string | null) => <span className="text-xs text-[#c0c7d4]">{formatDateTimeVi(value)}</span>,
    },
    {
      title: "Thao tác",
      key: "actions",
      width: 300,
      render: (_, row) => {
        const anyBusy = busyKey !== "";
        const canNotify = row.status === "WAITING";
        const canResolve = row.status === "WAITING" || row.status === "NOTIFIED";
        if (!canNotify && !canResolve) {
          return <Typography.Text type="secondary">—</Typography.Text>;
        }
        return (
          <Space wrap size={8}>
            {canNotify ? (
              <Button
                size="small"
                type="primary"
                className={`min-h-11 ${FOCUS_RING}`}
                loading={busyKey === `${row.id}:notify`}
                disabled={anyBusy}
                aria-label={`Gửi thông báo cho ${row.email}`}
                onClick={() => void runAction(row, "notify")}
              >
                Thông báo
              </Button>
            ) : null}
            {canResolve ? (
              <>
                <Button
                  size="small"
                  className={`min-h-11 ${FOCUS_RING}`}
                  loading={busyKey === `${row.id}:fulfill`}
                  disabled={anyBusy}
                  aria-label={`Đánh dấu đã xử lý cho ${row.email}`}
                  onClick={() => void runAction(row, "fulfill")}
                >
                  Đã xử lý
                </Button>
                <Popconfirm
                  title="Hủy đăng ký nhận thông báo này?"
                  description="Đăng ký sẽ chuyển sang trạng thái Đã hủy."
                  okText="Hủy đăng ký"
                  cancelText="Giữ lại"
                  okButtonProps={{ danger: true }}
                  onConfirm={() => void runAction(row, "cancel")}
                >
                  <Button
                    size="small"
                    danger
                    className={`min-h-11 ${FOCUS_RING}`}
                    loading={busyKey === `${row.id}:cancel`}
                    disabled={anyBusy}
                    aria-label={`Hủy đăng ký nhận thông báo của ${row.email}`}
                  >
                    Hủy
                  </Button>
                </Popconfirm>
              </>
            ) : null}
          </Space>
        );
      },
    },
  ];

  const kpi = summary ?? EMPTY_SUMMARY;
  const summaryLoading = loading && !summary;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Typography.Title level={2} style={{ margin: 0 }}>
            Đăng ký nhận thông báo
          </Typography.Title>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            Theo dõi nhu cầu theo mẫu xe và gửi thông báo trong Lạc Việt ID.
          </Typography.Text>
        </div>
        <Button
          className={`min-h-11 ${FOCUS_RING}`}
          icon={<ReloadOutlined />}
          loading={loading}
          onClick={reload}
        >
          Làm mới
        </Button>
      </div>

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Tổng hợp đăng ký nhận thông báo">
        <KpiCard title="Đang chờ" value={summary ? kpi.waiting.toLocaleString("vi-VN") : "—"} sparkline="none" loading={summaryLoading} />
        <KpiCard title="Đã thông báo" value={summary ? kpi.notified.toLocaleString("vi-VN") : "—"} sparkline="none" loading={summaryLoading} />
        <KpiCard title="Đã xử lý" value={summary ? kpi.fulfilled.toLocaleString("vi-VN") : "—"} sparkline="none" loading={summaryLoading} />
        <KpiCard title="Đã hủy" value={summary ? kpi.cancelled.toLocaleString("vi-VN") : "—"} sparkline="none" loading={summaryLoading} />
      </section>

      {error ? (
        <Alert
          type="error"
          showIcon
          title={error}
          action={
            <Button className={`min-h-11 ${FOCUS_RING}`} onClick={reload}>
              Thử lại
            </Button>
          }
        />
      ) : null}

      {actionError ? (
        <Alert
          type="error"
          showIcon
          title="Không thực hiện được thao tác"
          description={actionError}
          closable
          onClose={() => setActionError("")}
        />
      ) : null}

      <Card title="Danh sách đăng ký" styles={{ body: { paddingTop: 12 } }}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="max-w-full overflow-x-auto">
            <Segmented
              aria-label="Lọc theo trạng thái đăng ký"
              className="[&_.ant-segmented-item-label]:flex [&_.ant-segmented-item-label]:min-h-11 [&_.ant-segmented-item-label]:items-center [&_.ant-segmented-item-label]:px-3"
              value={statusFilter}
              onChange={(value) => {
                setPage(1);
                setStatusFilter(String(value));
              }}
              options={STATUS_FILTER_OPTIONS}
            />
          </div>
          <Typography.Text type="secondary">
            {loaded ? `${total.toLocaleString("vi-VN")} đăng ký` : "Đang tải dữ liệu…"}
          </Typography.Text>
        </div>

        <Table<WaitlistRow>
          rowKey="id"
          loading={loading}
          dataSource={rows}
          columns={columns}
          scroll={{ x: 1160 }}
          pagination={{
            current: page,
            pageSize: PAGE_SIZE,
            total,
            showSizeChanger: false,
            hideOnSinglePage: true,
            onChange: (next) => setPage(next),
          }}
          locale={{
            emptyText: error ? (
              <TableEmpty title="Không có dữ liệu để hiển thị" hint="Nhấn “Thử lại” ở thông báo lỗi phía trên." />
            ) : statusFilter !== "ALL" ? (
              <TableEmpty title="Không có đăng ký nào ở trạng thái này" hint="Thử chọn trạng thái khác hoặc xem tất cả." />
            ) : (
              <TableEmpty title="Chưa có đăng ký nhận thông báo" hint="Đăng ký từ trang chi tiết xe sẽ xuất hiện tại đây." />
            ),
          }}
        />
      </Card>
    </div>
  );
}
