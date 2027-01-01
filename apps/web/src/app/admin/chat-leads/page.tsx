"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Alert, App, Button, Card, Input, Modal, Select, Skeleton, Space, Table, Tag, Typography } from "antd";
import type { TableProps } from "antd";
import { ReloadOutlined, SearchOutlined } from "@ant-design/icons";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";
import { AdminAiInsightPanel } from "@/components/admin/AdminAiInsightPanel";
import { DonutChart, GroupedBarChart, KpiCard, RankingBar } from "@/components/admin/AdminStatCharts";
import { CHART_COLORS, chartColor, formatPercentVi, safePercent } from "@/components/admin/AdminStatChartCore";
import { formatCount } from "@/lib/admin-finance-insights";

type ChatLeadStatus = "NEW" | "CONTACTED" | "QUALIFIED" | "CLOSED";
type StatusFilter = "ALL" | ChatLeadStatus;

type ChatLeadRow = {
  id: string;
  name: string;
  phone: string;
  email?: string | null;
  message?: string | null;
  modelSlug?: string | null;
  modelName?: string | null;
  status: ChatLeadStatus;
  dealerId?: string | null;
  dealerName?: string | null;
  note?: string | null;
  contactedAt?: string | null;
  createdAt: string;
  updatedAt?: string | null;
  linkedAccount?: boolean | string | { id?: string; email?: string } | null;
  sessionId?: string | null;
};

type ChatLeadsSummary = {
  total: number;
  new: number;
  contacted: number;
  qualified: number;
  closed: number;
};

type ChatLeadsResponse = {
  data: ChatLeadRow[];
  meta: { page: number; limit: number; total: number; pages: number };
  summary: ChatLeadsSummary;
};

type DealerOption = { id: string; name: string };
type DealerListResponse = DealerOption[] | { data?: DealerOption[] };

type UpdateLeadBody = {
  status?: ChatLeadStatus;
  note?: string;
  dealerId?: string | null;
};

const PAGE_SIZE = 15;

const STATUS_LABELS_VI: Record<ChatLeadStatus, string> = {
  NEW: "Mới",
  CONTACTED: "Đã liên hệ",
  QUALIFIED: "Đủ điều kiện",
  CLOSED: "Đã đóng",
};

const STATUS_TAG_COLORS: Record<ChatLeadStatus, string> = {
  NEW: "gold",
  CONTACTED: "blue",
  QUALIFIED: "green",
  CLOSED: "default",
};

const STATUS_COLORS: Record<ChatLeadStatus, string> = {
  NEW: CHART_COLORS.amber,
  CONTACTED: CHART_COLORS.blue,
  QUALIFIED: CHART_COLORS.green,
  CLOSED: CHART_COLORS.slate,
};

const STATUS_OPTIONS: Array<{ value: ChatLeadStatus; label: string }> = [
  { value: "NEW", label: "Mới" },
  { value: "CONTACTED", label: "Đã liên hệ" },
  { value: "QUALIFIED", label: "Đủ điều kiện" },
  { value: "CLOSED", label: "Đã đóng" },
];

const STATUS_FILTER_OPTIONS: Array<{ value: StatusFilter; label: string }> = [
  { value: "ALL", label: "Tất cả" },
  { value: "NEW", label: "Mới" },
  { value: "CONTACTED", label: "Đã liên hệ" },
  { value: "QUALIFIED", label: "Đủ điều kiện" },
  { value: "CLOSED", label: "Đã đóng" },
];

const NEXT_STATUS: Partial<Record<ChatLeadStatus, ChatLeadStatus>> = {
  NEW: "CONTACTED",
  CONTACTED: "QUALIFIED",
  QUALIFIED: "CLOSED",
};

const EMPTY_SUMMARY: ChatLeadsSummary = { total: 0, new: 0, contacted: 0, qualified: 0, closed: 0 };

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2";
const CONTROL_CLASS = `min-h-11 ${FOCUS_RING}`;

const token = () => localStorage.getItem(STORAGE_KEYS.token);

const DATE_TIME_FORMATTER = new Intl.DateTimeFormat("vi-VN", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

function formatDateTimeVi(iso: string | null | undefined) {
  if (!iso) return "—";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "—" : DATE_TIME_FORMATTER.format(date);
}

function statusLabelVi(status: string) {
  return STATUS_LABELS_VI[status as ChatLeadStatus] ?? status;
}

function hasLinkedAccount(value: ChatLeadRow["linkedAccount"]) {
  if (!value) return false;
  if (typeof value === "string") return value.trim().length > 0;
  return true;
}

function telHref(phone: string) {
  return `tel:${phone.replace(/[^0-9+]/g, "")}`;
}

export default function AdminChatLeadsPage() {
  const { message } = App.useApp();
  const [rows, setRows] = useState<ChatLeadRow[]>([]);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState<ChatLeadsSummary | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [page, setPage] = useState(1);
  const [draftQ, setDraftQ] = useState("");
  const [draftStatus, setDraftStatus] = useState<StatusFilter>("ALL");
  const [appliedQ, setAppliedQ] = useState("");
  const [appliedStatus, setAppliedStatus] = useState<StatusFilter>("ALL");
  const [reloadKey, setReloadKey] = useState(0);
  const seqRef = useRef(0);

  const [busyRowId, setBusyRowId] = useState("");
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});

  const [editRow, setEditRow] = useState<ChatLeadRow | null>(null);
  const [editStatus, setEditStatus] = useState<ChatLeadStatus>("NEW");
  const [editNote, setEditNote] = useState("");
  const [editDealerId, setEditDealerId] = useState("");
  const [editError, setEditError] = useState("");
  const [saving, setSaving] = useState(false);

  const [dealers, setDealers] = useState<DealerOption[]>([]);
  const [dealersLoaded, setDealersLoaded] = useState(false);
  const [dealersError, setDealersError] = useState("");

  const load = useCallback(async () => {
    const seq = ++seqRef.current;
    const targetPage = page;
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({
        page: String(targetPage),
        limit: String(PAGE_SIZE),
      });
      if (appliedStatus && appliedStatus !== "ALL") params.set("status", appliedStatus);
      if (appliedQ) params.set("q", appliedQ);
      const result = await apiFetch<ChatLeadsResponse>(`/admin/chat-leads?${params.toString()}`, { token: token() });
      if (seq !== seqRef.current) return;
      const list = Array.isArray(result?.data) ? result.data : [];
      const meta = result?.meta ?? { page: targetPage, limit: PAGE_SIZE, total: 0, pages: 1 };
      // A row that changed status can empty the last page of a filtered view;
      // step back instead of showing a false empty state.
      if (list.length === 0 && targetPage > 1 && meta.total > 0) {
        setPage(targetPage - 1);
        return;
      }
      setRows(list);
      setTotal(meta.total ?? 0);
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
  }, [page, appliedQ, appliedStatus, reloadKey]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    let active = true;
    apiFetch<DealerListResponse>("/dealers")
      .then((result) => {
        if (!active) return;
        const list: DealerOption[] = Array.isArray(result)
          ? result
          : ((result as { data?: DealerOption[] } | null)?.data ?? []);
        const mapped = list
          .map((item) => ({
            id: String(item?.id ?? ""),
            name: String(item?.name ?? "").trim() || String(item?.id ?? ""),
          }))
          .filter((item) => item.id.length > 0);
        setDealers(mapped);
      })
      .catch(() => {
        if (active) setDealersError("Không tải được danh sách showroom.");
      })
      .finally(() => {
        if (active) setDealersLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  function reload() {
    setError("");
    setReloadKey((key) => key + 1);
  }

  function applyFilters(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    setError("");
    setSuccess("");
    setPage(1);
    setAppliedQ(draftQ.trim());
    setAppliedStatus(draftStatus);
    setReloadKey((key) => key + 1);
  }

  function resetFilters() {
    setError("");
    setSuccess("");
    setDraftQ("");
    setDraftStatus("ALL");
    setAppliedQ("");
    setAppliedStatus("ALL");
    setPage(1);
    setReloadKey((key) => key + 1);
  }

  function openEdit(row: ChatLeadRow) {
    setEditRow(row);
    setEditStatus(row.status);
    setEditNote(row.note ?? "");
    setEditDealerId(row.dealerId ?? "");
    setEditError("");
  }

  function closeEdit() {
    if (saving) return;
    setEditRow(null);
    setEditError("");
  }

  async function quickUpdate(row: ChatLeadRow, next: ChatLeadStatus) {
    if (busyRowId || saving) return;
    setBusyRowId(row.id);
    setSuccess("");
    setRowErrors((current) => {
      if (!(row.id in current)) return current;
      const nextErrors = { ...current };
      delete nextErrors[row.id];
      return nextErrors;
    });
    try {
      await apiFetch<ChatLeadRow>(`/admin/chat-leads/${encodeURIComponent(row.id)}`, {
        method: "PATCH",
        token: token(),
        body: JSON.stringify({ status: next }),
      });
      const notice = `Đã chuyển yêu cầu của ${row.name} sang trạng thái ${STATUS_LABELS_VI[next]}.`;
      setSuccess(notice);
      void message.success(notice);
      // Re-run the effect with the latest page/filters; never reuse the
      // click-time load closure while a filter change may be in flight.
      setReloadKey((key) => key + 1);
    } catch (e) {
      const msg = apiErrorMessageVi(e);
      setRowErrors((current) => ({ ...current, [row.id]: msg }));
      void message.error(msg);
    } finally {
      setBusyRowId("");
    }
  }

  async function saveEdit() {
    if (!editRow || saving) return;
    setEditError("");
    if (editNote.length > 1000) {
      setEditError("Ghi chú tối đa 1000 ký tự.");
      return;
    }

    const originalNote = (editRow.note ?? "").trim();
    const normalizedNote = editNote.trim();
    const originalDealerId = editRow.dealerId ?? "";
    const body: UpdateLeadBody = {};
    if (editStatus !== editRow.status) body.status = editStatus;
    if (normalizedNote !== originalNote) body.note = normalizedNote;
    if (editDealerId !== originalDealerId) body.dealerId = editDealerId || null;
    if (Object.keys(body).length === 0) {
      setEditError("Chưa có thay đổi nào để lưu.");
      return;
    }

    setSaving(true);
    try {
      await apiFetch<ChatLeadRow>(`/admin/chat-leads/${encodeURIComponent(editRow.id)}`, {
        method: "PATCH",
        token: token(),
        body: JSON.stringify(body),
      });
      const notice = "Đã cập nhật yêu cầu tư vấn.";
      setSuccess(notice);
      void message.success(notice);
      setEditRow(null);
      // Trigger the effect so the reload uses current page/filter state, not
      // the closure captured when the modal opened.
      setReloadKey((key) => key + 1);
    } catch (e) {
      setEditError(apiErrorMessageVi(e));
    } finally {
      setSaving(false);
    }
  }

  const dealerOptions = (() => {
    const options = dealers.map((dealer) => ({ value: dealer.id, label: dealer.name }));
    if (editRow?.dealerId && !options.some((option) => option.value === editRow.dealerId)) {
      options.unshift({ value: editRow.dealerId, label: editRow.dealerName || editRow.dealerId });
    }
    return options;
  })();

  const columns: TableProps<ChatLeadRow>["columns"] = [
    {
      title: "Khách hàng",
      key: "customer",
      width: 250,
      render: (_, row) => {
        const linked = hasLinkedAccount(row.linkedAccount);
        return (
          <div className="min-w-[210px] space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-sm font-semibold">{row.name || "—"}</span>
              <Tag color={linked ? "blue" : "default"} className="!m-0">
                {linked ? "Tài khoản" : "Khách"}
              </Tag>
            </div>
            <a
              href={telHref(row.phone)}
              aria-label={`Gọi ${row.name || row.phone}: ${row.phone}`}
              className={`inline-flex min-h-11 items-center text-sm font-medium text-[#7cc0ff] hover:underline ${FOCUS_RING}`}
            >
              {row.phone}
            </a>
            <div className="text-xs text-[#8a919e]">{row.email || "—"}</div>
          </div>
        );
      },
    },
    {
      title: "Mẫu xe",
      key: "model",
      width: 170,
      render: (_, row) => (
        <div className="min-w-[140px]">
          <div className="text-sm font-medium">{row.modelName || row.modelSlug || "—"}</div>
          {row.modelName && row.modelSlug ? <div className="text-xs text-[#8a919e]">{row.modelSlug}</div> : null}
        </div>
      ),
    },
    {
      title: "Nội dung",
      key: "message",
      width: 280,
      render: (_, row) => (
        <div className="min-w-[220px] max-w-[360px] whitespace-pre-wrap break-words text-sm text-[#c0c7d4]">
          {row.message || "—"}
        </div>
      ),
    },
    {
      title: "Trạng thái",
      dataIndex: "status",
      width: 136,
      render: (value: ChatLeadStatus) => (
        <Tag color={STATUS_TAG_COLORS[value] ?? "default"} className="!m-0">
          {statusLabelVi(value)}
        </Tag>
      ),
    },
    {
      title: "Showroom",
      key: "dealer",
      width: 170,
      render: (_, row) => <div className="min-w-[140px] text-sm text-[#c0c7d4]">{row.dealerName || "—"}</div>,
    },
    {
      title: "Ghi chú",
      key: "note",
      width: 220,
      render: (_, row) => (
        <div className="min-w-[160px] max-w-[300px] whitespace-pre-wrap break-words text-xs text-[#c0c7d4]">
          {row.note || "—"}
        </div>
      ),
    },
    {
      title: "Ngày tạo",
      dataIndex: "createdAt",
      width: 148,
      render: (value: string) => <span className="whitespace-nowrap text-xs text-[#c0c7d4]">{formatDateTimeVi(value)}</span>,
    },
    {
      title: "Đã liên hệ lúc",
      dataIndex: "contactedAt",
      width: 148,
      render: (value?: string | null) => (
        <span className="whitespace-nowrap text-xs text-[#c0c7d4]">{formatDateTimeVi(value)}</span>
      ),
    },
    {
      title: "Thao tác",
      key: "actions",
      width: 230,
      render: (_, row) => {
        const next = NEXT_STATUS[row.status];
        const anyBusy = busyRowId !== "" || saving;
        return (
          <div className="min-w-[200px]">
            <Space wrap size={8}>
              {next ? (
                <Button
                  size="small"
                  type="primary"
                  className={CONTROL_CLASS}
                  loading={busyRowId === row.id}
                  disabled={anyBusy}
                  aria-label={`Chuyển ${row.name} sang ${STATUS_LABELS_VI[next]}`}
                  onClick={() => void quickUpdate(row, next)}
                >
                  {STATUS_LABELS_VI[next]}
                </Button>
              ) : null}
              <Button
                size="small"
                className={CONTROL_CLASS}
                disabled={anyBusy}
                aria-label={`Cập nhật yêu cầu tư vấn của ${row.name}`}
                onClick={() => openEdit(row)}
              >
                Cập nhật
              </Button>
            </Space>
            {rowErrors[row.id] ? (
              <p role="alert" className="mt-1 text-xs font-semibold text-red-400">
                {rowErrors[row.id]}
              </p>
            ) : null}
          </div>
        );
      },
    },
  ];

  const summaryData = summary ?? EMPTY_SUMMARY;
  const statusBreakdown = [
    { status: "NEW" as ChatLeadStatus, label: "Mới", count: summaryData.new },
    { status: "CONTACTED" as ChatLeadStatus, label: "Đã liên hệ", count: summaryData.contacted },
    { status: "QUALIFIED" as ChatLeadStatus, label: "Đủ điều kiện", count: summaryData.qualified },
    { status: "CLOSED" as ChatLeadStatus, label: "Đã đóng", count: summaryData.closed },
  ];
  const statusDonut = statusBreakdown
    .map((entry) => ({
      label: entry.label,
      value: entry.count,
      color: STATUS_COLORS[entry.status],
      formatted: `${formatCount(entry.count)} yêu cầu`,
    }))
    .filter((entry) => entry.value > 0);
  const funnelBuckets = statusBreakdown.map((entry) => entry.label);
  const funnelSeries = [
    {
      label: "Số yêu cầu",
      color: CHART_COLORS.blue,
      values: statusBreakdown.map((entry) => entry.count),
    },
  ];

  const modelCounts = new Map<string, number>();
  const dealerCounts = new Map<string, number>();
  for (const row of rows) {
    const modelLabel = row.modelName || row.modelSlug || "Chưa chọn mẫu";
    modelCounts.set(modelLabel, (modelCounts.get(modelLabel) ?? 0) + 1);
    const dealerLabel = row.dealerName || "Chưa phân công";
    dealerCounts.set(dealerLabel, (dealerCounts.get(dealerLabel) ?? 0) + 1);
  }
  const modelRanking = [...modelCounts.entries()]
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .slice(0, 8)
    .map(([label, count], index) => ({
      label,
      value: count,
      formatted: `${formatCount(count)} yêu cầu`,
      color: chartColor(index),
    }));
  const dealerRanking = [...dealerCounts.entries()]
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .slice(0, 8)
    .map(([label, count], index) => ({
      label,
      value: count,
      formatted: `${formatCount(count)} yêu cầu`,
      color: chartColor(index),
    }));

  const statusFilterLabel = STATUS_FILTER_OPTIONS.find((option) => option.value === appliedStatus)?.label ?? "Tất cả";
  const aiContext = `Bộ lọc: ${statusFilterLabel}${appliedQ ? ` · Từ khóa: "${appliedQ}"` : ""}${
    loaded ? ` · ${formatCount(total)} yêu cầu` : ""
  }`;
  const aiContextNote =
    "Tín hiệu AI tổng hợp theo cửa sổ 30 ngày gần nhất; bộ lọc/trang hiện tại chỉ là ngữ cảnh cho câu hỏi.";
  const aiPrompts = [
    "Lead tư vấn mới nào nên gọi lại trước?",
    "Tỷ lệ chuyển đổi từng trạng thái lead đang thế nào?",
    "Showroom nào đang xử lý lead chậm nhất?",
    "Mẫu xe nào được khách để lại thông tin nhiều nhất?",
    "Nên ưu tiên liên hệ nhóm lead nào trong hôm nay?",
    "Quy trình theo dõi lead tư vấn còn điểm nghẽn nào?",
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Typography.Title level={2} style={{ margin: 0 }}>
            Lead tư vấn
          </Typography.Title>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            Yêu cầu khách để lại trong cửa sổ chat.
          </Typography.Text>
        </div>
        <Button className={CONTROL_CLASS} icon={<ReloadOutlined />} loading={loading} onClick={reload}>
          Làm mới
        </Button>
      </div>

      <AdminAiInsightPanel
        role="ADMIN"
        title="Phân tích bằng AI · Lead tư vấn"
        context={aiContext}
        contextNote={aiContextNote}
        prompts={aiPrompts}
        placeholder="Hỏi về ưu tiên gọi lại, chuyển đổi trạng thái hoặc phân bổ showroom…"
      />

      {success ? <Alert type="success" showIcon title={success} closable onClose={() => setSuccess("")} /> : null}

      {!loaded ? (
        <div className="space-y-4" aria-hidden="true">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
            {Array.from({ length: 5 }, (_, index) => (
              <Card key={index} size="small" styles={{ body: { padding: 16 } }}>
                <Skeleton active title={false} paragraph={{ rows: 2 }} />
              </Card>
            ))}
          </div>
          <Skeleton active title={false} paragraph={{ rows: 8 }} />
        </div>
      ) : (
        <>
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5" aria-label="Tổng hợp yêu cầu tư vấn">
            <KpiCard
              title="Tổng yêu cầu"
              value={summary ? formatCount(summary.total) : "—"}
              meta={summary ? "Toàn bộ hàng đợi" : undefined}
            />
            <KpiCard
              title="Mới"
              value={summary ? formatCount(summary.new) : "—"}
              meta={
                summary
                  ? summary.total > 0
                    ? `${formatPercentVi(safePercent(summary.new, summary.total, 1))} tổng`
                    : "Chưa có yêu cầu"
                  : undefined
              }
            />
            <KpiCard
              title="Đã liên hệ"
              value={summary ? formatCount(summary.contacted) : "—"}
              meta={
                summary
                  ? summary.total > 0
                    ? `${formatPercentVi(safePercent(summary.contacted, summary.total, 1))} tổng`
                    : "Chưa có yêu cầu"
                  : undefined
              }
            />
            <KpiCard
              title="Đủ điều kiện"
              value={summary ? formatCount(summary.qualified) : "—"}
              meta={
                summary
                  ? summary.total > 0
                    ? `${formatPercentVi(safePercent(summary.qualified, summary.total, 1))} tổng`
                    : "Chưa có yêu cầu"
                  : undefined
              }
            />
            <KpiCard
              title="Đã đóng"
              value={summary ? formatCount(summary.closed) : "—"}
              meta={
                summary
                  ? summary.total > 0
                    ? `${formatPercentVi(safePercent(summary.closed, summary.total, 1))} tổng`
                    : "Chưa có yêu cầu"
                  : undefined
              }
            />
          </section>

          {error ? (
            <Alert
              type="error"
              showIcon
              title={error}
              action={
                <Button className={CONTROL_CLASS} onClick={reload}>
                  Thử lại
                </Button>
              }
            />
          ) : null}

          <section className="grid gap-4 lg:grid-cols-2" aria-label="Phân tích yêu cầu tư vấn">
            <Card title="Phễu trạng thái lead tư vấn" size="small">
              <GroupedBarChart
                title="Phễu trạng thái lead tư vấn"
                ariaLabel="Số yêu cầu tư vấn theo từng trạng thái xử lý"
                buckets={funnelBuckets}
                series={funnelSeries}
                formatValue={(value) => `${formatCount(value)} yêu cầu`}
                formatAxis={(value) => formatCount(value)}
                height={230}
                emptyTitle="Chưa có yêu cầu tư vấn"
                emptyHint="Yêu cầu khách để lại trong cửa sổ chat sẽ được phân bổ theo trạng thái xử lý."
              />
            </Card>
            <Card title="Cơ cấu trạng thái lead tư vấn" size="small">
              <DonutChart
                title="Cơ cấu trạng thái lead tư vấn"
                ariaLabel="Phân bố yêu cầu tư vấn theo trạng thái xử lý"
                data={statusDonut}
                centerLabel="Tổng"
                totalFormatted={`${formatCount(summaryData.total)} yêu cầu`}
                formatValue={(value) => `${formatCount(value)} yêu cầu`}
                emptyTitle="Chưa có yêu cầu tư vấn"
                emptyHint="Yêu cầu khách để lại trong cửa sổ chat sẽ được phân bổ theo trạng thái xử lý."
              />
            </Card>
            <Card title="Mẫu xe khách quan tâm (trang hiện tại)" size="small">
              <RankingBar
                title="Mẫu xe khách quan tâm trên trang hiện tại"
                ariaLabel="Xếp hạng mẫu xe khách để lại thông tin tư vấn trên trang hiện tại"
                items={modelRanking}
                formatValue={(value) => `${formatCount(value)} yêu cầu`}
                maxItems={8}
                showShare
                shareTotal={rows.length}
                emptyTitle="Chưa có dữ liệu mẫu xe"
                emptyHint="Mẫu xe của các yêu cầu đang hiển thị ở trang này sẽ được xếp hạng tại đây."
              />
              <p className="mt-2 text-[11px] text-[#8a919e]">
                Chỉ tính trên {formatCount(rows.length)} yêu cầu đang hiển thị ở trang này; API chưa trả về thống kê mẫu
                xe theo toàn bộ hàng đợi.
              </p>
            </Card>
            <Card title="Showroom phụ trách (trang hiện tại)" size="small">
              <RankingBar
                title="Showroom phụ trách trên trang hiện tại"
                ariaLabel="Xếp hạng showroom phụ trách yêu cầu tư vấn trên trang hiện tại"
                items={dealerRanking}
                formatValue={(value) => `${formatCount(value)} yêu cầu`}
                maxItems={8}
                showShare
                shareTotal={rows.length}
                emptyTitle="Chưa có dữ liệu showroom"
                emptyHint="Showroom của các yêu cầu đang hiển thị ở trang này sẽ được xếp hạng tại đây."
              />
              <p className="mt-2 text-[11px] text-[#8a919e]">
                Chỉ tính trên {formatCount(rows.length)} yêu cầu đang hiển thị ở trang này; yêu cầu chưa phân công được
                gom vào “Chưa phân công”.
              </p>
            </Card>
          </section>

          <Card title="Danh sách yêu cầu tư vấn" styles={{ body: { paddingTop: 14 } }}>
            <form
              className="mb-3 flex flex-wrap items-center gap-2"
              onSubmit={applyFilters}
              aria-label="Tìm và lọc yêu cầu tư vấn"
            >
              <Input
                aria-label="Tìm theo tên, số điện thoại hoặc email"
                placeholder="Tên, số điện thoại hoặc email..."
                allowClear
                maxLength={80}
                prefix={<SearchOutlined />}
                value={draftQ}
                onChange={(event) => setDraftQ(event.target.value)}
                className={`min-h-11 ${FOCUS_RING}`}
                style={{ width: 280, maxWidth: "100%" }}
              />
              <Select<StatusFilter>
                aria-label="Lọc theo trạng thái yêu cầu tư vấn"
                value={draftStatus}
                onChange={(value) => setDraftStatus(value)}
                options={STATUS_FILTER_OPTIONS}
                className={`min-h-11 ${FOCUS_RING}`}
                style={{ width: 170, minHeight: 44 }}
              />
              <Button
                type="primary"
                htmlType="submit"
                icon={<SearchOutlined />}
                loading={loading && loaded}
                className={CONTROL_CLASS}
              >
                Lọc
              </Button>
              <Button icon={<ReloadOutlined />} onClick={resetFilters} className={CONTROL_CLASS}>
                Đặt lại
              </Button>
              <Typography.Text type="secondary" className="text-xs sm:ml-auto">
                {total.toLocaleString("vi-VN")} yêu cầu
              </Typography.Text>
            </form>

            <Table<ChatLeadRow>
              rowKey="id"
              size="middle"
              loading={loading && loaded}
              dataSource={rows}
              columns={columns}
              scroll={{ x: 1700 }}
              pagination={{
                current: page,
                pageSize: PAGE_SIZE,
                total,
                showSizeChanger: false,
                hideOnSinglePage: true,
                showTotal: (count) => `${count.toLocaleString("vi-VN")} yêu cầu`,
                onChange: (next) => setPage(next),
              }}
              locale={{
                emptyText: error ? (
                  <TableEmpty title="Không có dữ liệu để hiển thị" hint="Nhấn “Thử lại” ở thông báo lỗi phía trên." />
                ) : appliedQ || appliedStatus !== "ALL" ? (
                  <TableEmpty
                    title="Không có yêu cầu tư vấn phù hợp"
                    hint="Thử nới lỏng bộ lọc hoặc đặt lại để xem tất cả."
                  />
                ) : (
                  <TableEmpty
                    title="Chưa có yêu cầu tư vấn"
                    hint="Khách để lại thông tin trong cửa sổ chat sẽ xuất hiện tại đây."
                  />
                ),
              }}
            />
          </Card>
        </>
      )}

      <Modal
        open={!!editRow}
        title={editRow ? `Cập nhật yêu cầu của ${editRow.name}` : "Cập nhật yêu cầu tư vấn"}
        okText="Lưu"
        cancelText="Hủy"
        confirmLoading={saving}
        okButtonProps={{ className: CONTROL_CLASS, style: { minHeight: 44 } }}
        cancelButtonProps={{ className: CONTROL_CLASS, style: { minHeight: 44 }, disabled: saving }}
        onOk={() => void saveEdit()}
        onCancel={closeEdit}
      >
        {editRow ? (
          <div className="space-y-4">
            <Typography.Paragraph type="secondary" style={{ marginBottom: 0, fontSize: 12 }}>
              {editRow.name} · {editRow.phone}
              {editRow.email ? ` · ${editRow.email}` : ""}
            </Typography.Paragraph>

            {editError ? <Alert type="error" showIcon title={editError} /> : null}

            <div>
              <label htmlFor="chat-lead-edit-status" className="mb-1 block text-sm font-medium">
                Trạng thái
              </label>
              <Select<ChatLeadStatus>
                id="chat-lead-edit-status"
                aria-label="Trạng thái yêu cầu tư vấn"
                value={editStatus}
                onChange={(value) => {
                  setEditStatus(value);
                  if (editError) setEditError("");
                }}
                options={STATUS_OPTIONS}
                className={`w-full min-h-11 ${FOCUS_RING}`}
                style={{ width: "100%", minHeight: 44 }}
                disabled={saving}
              />
            </div>

            <div>
              <label htmlFor="chat-lead-edit-note" className="mb-1 block text-sm font-medium">
                Ghi chú nội bộ (không bắt buộc)
              </label>
              <Input.TextArea
                id="chat-lead-edit-note"
                aria-label="Ghi chú nội bộ"
                aria-describedby="chat-lead-edit-note-count"
                value={editNote}
                maxLength={1000}
                autoSize={{ minRows: 3, maxRows: 6 }}
                disabled={saving}
                onChange={(event) => {
                  setEditNote(event.target.value);
                  if (editError) setEditError("");
                }}
                placeholder="Ghi chú kết quả liên hệ..."
                className={`min-h-11 ${FOCUS_RING}`}
              />
              <div id="chat-lead-edit-note-count" aria-live="polite" className="mt-1 text-xs opacity-70">
                {editNote.length}/1000 ký tự
              </div>
            </div>

            <div>
              <label htmlFor="chat-lead-edit-dealer" className="mb-1 block text-sm font-medium">
                Showroom phụ trách
              </label>
              <Select<string>
                id="chat-lead-edit-dealer"
                aria-label="Showroom phụ trách"
                value={editDealerId}
                onChange={(value) => {
                  setEditDealerId(value ?? "");
                  if (editError) setEditError("");
                }}
                options={[{ value: "", label: "Chưa phân công" }, ...dealerOptions]}
                loading={!dealersLoaded && !dealersError}
                allowClear
                disabled={saving}
                className={`w-full min-h-11 ${FOCUS_RING}`}
                style={{ width: "100%", minHeight: 44 }}
                placeholder="Chưa phân công"
              />
              {dealersError ? (
                <Alert
                  className="mt-2"
                  type="warning"
                  showIcon
                  title={dealersError}
                  description="Bạn vẫn có thể lưu trạng thái và ghi chú."
                />
              ) : null}
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
