"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, App, Button, Card, Input, Popconfirm, Segmented, Select, Space, Table, Typography } from "antd";
import type { TableProps } from "antd";
import { EyeOutlined, ReloadOutlined, SendOutlined } from "@ant-design/icons";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";
import { CockpitKpiCard as KpiCard } from "@/components/admin/cockpit/CockpitKpiCard";
import { StatusDotChip } from "@/components/admin/cockpit/StatusDotChip";

type TemplateList = { types: string[]; trackedTypes: string[] };
type Preview = { type: string; subject: string; html: string; text: string };
type OutboxEvent = {
  id: string;
  type: string;
  status: string;
  attempts: number;
  createdAt: string;
  processedAt: string | null;
};
type OutboxMeta = { page: number; limit: number; total: number; pages: number; hasNext: boolean };
type OutboxResponse = { data: OutboxEvent[]; meta: OutboxMeta; summary: Record<string, number> };
type AnalyticsTypeRow = {
  type: string;
  sent: number;
  openedUnique: number;
  openedTotal: number;
  clickedUnique: number;
  clickedTotal: number;
  openRateBps: number;
  clickRateBps: number;
};
type Analytics = {
  windowDays: number;
  from: string;
  to: string;
  sent: number;
  openedUnique: number;
  clickedUnique: number;
  openRateBps: number;
  clickRateBps: number;
  byType: AnalyticsTypeRow[];
  topLinks: Array<{ url: string; clicks: number }>;
  truncated: boolean;
};

const token = () => localStorage.getItem(STORAGE_KEYS.token);
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3b9dff] focus-visible:ring-offset-2 focus-visible:ring-offset-[#051424]";

const EVENT_LABELS: Record<string, string> = {
  ORDER_CREATED: "Tạo đơn đặt cọc",
  PAYMENT_SUCCEEDED: "Nhận đặt cọc",
  TEST_DRIVE_BOOKED: "Đăng ký lái thử",
  TEST_DRIVE_REMINDER: "Nhắc lái thử 24h",
  SERVICE_BOOKING_BOOKED: "Đặt lịch bảo dưỡng",
  PRICE_DROP_ALERT: "Cảnh báo giảm giá",
  ORDER_CANCELLED: "Hủy đơn",
  REFUND_REQUESTED: "Yêu cầu hoàn tiền",
  REFUND_PROCESSED: "Đã hoàn tiền",
  REFUND_REJECTED: "Từ chối hoàn tiền",
  PASSWORD_RESET: "Đặt lại mật khẩu",
  USER_REGISTERED: "Chào mừng thành viên",
  PROMOTION_OCCASION: "Khuyến mãi dịp đặc biệt",
  CART_DISCOUNT_ALERT: "Ưu đãi giỏ hàng",
};

const TEMPLATE_LABELS: Record<string, string> = {
  ...EVENT_LABELS,
  USER_REGISTERED: "Chào mừng + quà tặng",
  PROMOTION_OCCASION: "Khuyến mãi dịp đặc biệt / sinh nhật",
};

const eventLabel = (type: string) => EVENT_LABELS[type] ?? type;
const templateLabel = (type: string) => TEMPLATE_LABELS[type] ?? type;
const formatDate = (value: string | null) => (value ? new Date(value).toLocaleString("vi-VN") : "—");
const formatRate = (bps: number) => `${(bps / 100).toLocaleString("vi-VN", { maximumFractionDigits: 2 })}%`;

export default function AdminEmailsPage() {
  const { message } = App.useApp();
  const [section, setSection] = useState<"overview" | "outbox" | "templates">("overview");

  const [analyticsDays, setAnalyticsDays] = useState(30);
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(true);
  const [analyticsError, setAnalyticsError] = useState("");

  const [templates, setTemplates] = useState<TemplateList>({ types: [], trackedTypes: [] });
  const [templatesError, setTemplatesError] = useState("");
  const [templateType, setTemplateType] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState("");
  const [testTo, setTestTo] = useState("");
  const [testBusy, setTestBusy] = useState(false);
  const [testError, setTestError] = useState("");
  const [testMessage, setTestMessage] = useState("");

  const [outbox, setOutbox] = useState<OutboxEvent[]>([]);
  const [outboxMeta, setOutboxMeta] = useState<OutboxMeta>({ page: 1, limit: 25, total: 0, pages: 0, hasNext: false });
  const [outboxSummary, setOutboxSummary] = useState<Record<string, number>>({});
  const [outboxPage, setOutboxPage] = useState(1);
  const [outboxStatus, setOutboxStatus] = useState("");
  const [outboxType, setOutboxType] = useState("");
  const [outboxLoading, setOutboxLoading] = useState(true);
  const [outboxError, setOutboxError] = useState("");
  const [retryBusyId, setRetryBusyId] = useState<string | null>(null);
  const [bulkRetryBusy, setBulkRetryBusy] = useState(false);

  const loadAnalytics = useCallback(async () => {
    setAnalyticsLoading(true);
    setAnalyticsError("");
    try {
      const res = await apiFetch<Analytics>(`/admin/emails/analytics?days=${analyticsDays}`, { token: token() });
      setAnalytics(res);
    } catch (error) {
      setAnalyticsError(apiErrorMessageVi(error));
    } finally {
      setAnalyticsLoading(false);
    }
  }, [analyticsDays]);

  const loadTemplates = useCallback(async () => {
    setTemplatesError("");
    try {
      const res = await apiFetch<TemplateList>("/admin/emails/templates", { token: token() });
      const types = Array.isArray(res.types) ? res.types : [];
      setTemplates({ types, trackedTypes: Array.isArray(res.trackedTypes) ? res.trackedTypes : [] });
      setTemplateType((current) => (current && types.includes(current) ? current : (types[0] ?? "")));
    } catch (error) {
      setTemplatesError(apiErrorMessageVi(error));
    }
  }, []);

  const loadOutbox = useCallback(async () => {
    setOutboxLoading(true);
    setOutboxError("");
    try {
      const params = new URLSearchParams({ page: String(outboxPage), limit: "25" });
      if (outboxStatus) params.set("status", outboxStatus);
      if (outboxType) params.set("type", outboxType);
      const res = await apiFetch<OutboxResponse>(`/admin/emails/outbox?${params.toString()}`, { token: token() });
      setOutbox(Array.isArray(res.data) ? res.data : []);
      setOutboxMeta(res.meta ?? { page: outboxPage, limit: 25, total: 0, pages: 0, hasNext: false });
      setOutboxSummary(res.summary ?? {});
    } catch (error) {
      setOutboxError(apiErrorMessageVi(error));
    } finally {
      setOutboxLoading(false);
    }
  }, [outboxPage, outboxStatus, outboxType]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  useEffect(() => {
    void loadTemplates();
  }, [loadTemplates]);

  useEffect(() => {
    void loadOutbox();
  }, [loadOutbox]);

  async function renderPreview() {
    if (!templateType) return;
    setPreviewLoading(true);
    setPreviewError("");
    try {
      const res = await apiFetch<Preview>("/admin/emails/preview", {
        method: "POST",
        token: token(),
        body: JSON.stringify({ type: templateType }),
      });
      setPreview(res);
    } catch (error) {
      setPreviewError(apiErrorMessageVi(error));
      setPreview(null);
    } finally {
      setPreviewLoading(false);
    }
  }

  async function sendTest() {
    const recipient = testTo.trim();
    if (!templateType) {
      setTestError("Vui lòng chọn mẫu email.");
      return;
    }
    if (!EMAIL_PATTERN.test(recipient)) {
      setTestError("Vui lòng nhập địa chỉ email nhận thử hợp lệ.");
      return;
    }
    setTestBusy(true);
    setTestError("");
    setTestMessage("");
    try {
      const res = await apiFetch<{ ok: boolean; skipped?: boolean; provider?: string }>("/admin/emails/test-send", {
        method: "POST",
        token: token(),
        body: JSON.stringify({ type: templateType, to: recipient }),
      });
      const text = res.skipped
        ? "Email chưa bật gửi thật trong môi trường này; yêu cầu đã được ghi nhận."
        : "Đã gửi email thử thành công.";
      setTestMessage(text);
      message.success(text);
    } catch (error) {
      setTestError(apiErrorMessageVi(error));
    } finally {
      setTestBusy(false);
    }
  }

  async function retryEvent(id: string) {
    setRetryBusyId(id);
    setOutboxError("");
    try {
      await apiFetch(`/admin/emails/outbox/${encodeURIComponent(id)}/retry`, { method: "POST", token: token() });
      message.success("Đã đưa sự kiện trở lại hàng đợi.");
      await Promise.all([loadOutbox(), loadAnalytics()]);
    } catch (error) {
      setOutboxError(apiErrorMessageVi(error));
    } finally {
      setRetryBusyId(null);
    }
  }

  async function retryAllFailed() {
    setBulkRetryBusy(true);
    setOutboxError("");
    try {
      const res = await apiFetch<{ retried: number }>("/admin/emails/outbox/retry-failed", {
        method: "POST",
        token: token(),
      });
      message.success(`Đã đưa ${res.retried} sự kiện lỗi trở lại hàng đợi.`);
      await Promise.all([loadOutbox(), loadAnalytics()]);
    } catch (error) {
      setOutboxError(apiErrorMessageVi(error));
    } finally {
      setBulkRetryBusy(false);
    }
  }

  const outboxColumns: TableProps<OutboxEvent>["columns"] = [
    {
      title: "Loại email",
      dataIndex: "type",
      key: "type",
      render: (value: string) => (
        <Space orientation="vertical" size={0}>
          <Typography.Text strong>{eventLabel(value)}</Typography.Text>
          <Typography.Text type="secondary" style={{ fontSize: 11 }}>
            {value}
          </Typography.Text>
        </Space>
      ),
    },
    {
      title: "Trạng thái",
      dataIndex: "status",
      key: "status",
      width: 150,
      render: (value: string) => <StatusDotChip status={value} />,
    },
    { title: "Số lần thử", dataIndex: "attempts", key: "attempts", width: 100 },
    { title: "Tạo lúc", dataIndex: "createdAt", key: "createdAt", render: (value: string) => formatDate(value) },
    {
      title: "Xử lý lúc",
      dataIndex: "processedAt",
      key: "processedAt",
      render: (value: string | null) => formatDate(value),
    },
    {
      title: "",
      key: "actions",
      width: 120,
      render: (_: unknown, row: OutboxEvent) =>
        row.status === "FAILED" ? (
          <Button
            size="small"
            loading={retryBusyId === row.id}
            onClick={() => void retryEvent(row.id)}
            className={`min-h-11 ${FOCUS_RING}`}
          >
            Gửi lại
          </Button>
        ) : null,
    },
  ];

  const analyticsColumns: TableProps<AnalyticsTypeRow>["columns"] = [
    { title: "Loại email", dataIndex: "type", key: "type", render: (value: string) => templateLabel(value) },
    { title: "Đã gửi", dataIndex: "sent", key: "sent" },
    { title: "Mở (duy nhất)", dataIndex: "openedUnique", key: "openedUnique" },
    { title: "Mở (tổng)", dataIndex: "openedTotal", key: "openedTotal" },
    { title: "Tỷ lệ mở", dataIndex: "openRateBps", key: "openRateBps", render: (value: number) => formatRate(value) },
    { title: "Click (duy nhất)", dataIndex: "clickedUnique", key: "clickedUnique" },
    { title: "Click (tổng)", dataIndex: "clickedTotal", key: "clickedTotal" },
    { title: "Tỷ lệ click", dataIndex: "clickRateBps", key: "clickRateBps", render: (value: number) => formatRate(value) },
  ];

  const topLinkColumns: TableProps<Analytics["topLinks"][number]>["columns"] = [
    { title: "Liên kết", dataIndex: "url", key: "url", ellipsis: true },
    { title: "Lượt click", dataIndex: "clicks", key: "clicks", width: 120 },
  ];

  return (
    <div className="space-y-5">
      <Space orientation="vertical" size={2}>
        <Typography.Title level={3} style={{ margin: 0 }}>
          Email & khuyến mãi
        </Typography.Title>
        <Typography.Text type="secondary">
          Hàng đợi gửi, mẫu email và hiệu quả mở/click của email khuyến mãi.
        </Typography.Text>
      </Space>

      <Segmented
        value={section}
        onChange={(value) => setSection(value as typeof section)}
        options={[
          { value: "overview", label: "Tổng quan" },
          { value: "outbox", label: "Hàng đợi" },
          { value: "templates", label: "Mẫu & gửi thử" },
        ]}
      />

      {section === "overview" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Typography.Text strong>Hiệu quả email khuyến mãi</Typography.Text>
            <Space>
              <Segmented
                value={analyticsDays}
                onChange={(value) => setAnalyticsDays(Number(value))}
                options={[
                  { value: 7, label: "7 ngày" },
                  { value: 30, label: "30 ngày" },
                  { value: 90, label: "90 ngày" },
                ]}
              />
              <Button
                icon={<ReloadOutlined />}
                loading={analyticsLoading}
                onClick={() => void loadAnalytics()}
                className={`min-h-11 ${FOCUS_RING}`}
              >
                Làm mới
              </Button>
            </Space>
          </div>

          {analyticsError && (
            <Alert
              type="error"
              showIcon
              title={analyticsError}
              action={
                <Button size="small" onClick={() => void loadAnalytics()}>
                  Thử lại
                </Button>
              }
            />
          )}

          {analytics?.truncated && (
            <Alert
              type="warning"
              showIcon
              title="Dữ liệu tương tác vượt 50.000 bản ghi trong kỳ; số liệu chỉ tính trên các bản ghi mới nhất."
            />
          )}

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5" aria-hidden={analyticsLoading}>
            <KpiCard title="Email đã gửi" value={analytics?.sent ?? 0} loading={analyticsLoading} sparkline="none" />
            <KpiCard
              title="Người mở (duy nhất)"
              value={analytics?.openedUnique ?? 0}
              loading={analyticsLoading}
              sparkline="none"
            />
            <KpiCard
              title="Tỷ lệ mở"
              value={formatRate(analytics?.openRateBps ?? 0)}
              loading={analyticsLoading}
              sparkline="none"
            />
            <KpiCard
              title="Người click (duy nhất)"
              value={analytics?.clickedUnique ?? 0}
              loading={analyticsLoading}
              sparkline="none"
            />
            <KpiCard
              title="Tỷ lệ click"
              value={formatRate(analytics?.clickRateBps ?? 0)}
              loading={analyticsLoading}
              sparkline="none"
            />
          </div>

          <Card title="Theo loại email">
            <Table<AnalyticsTypeRow>
              size="middle"
              rowKey="type"
              loading={analyticsLoading}
              dataSource={analytics?.byType ?? []}
              columns={analyticsColumns}
              pagination={false}
              scroll={{ x: 760 }}
              locale={{ emptyText: <TableEmpty title="Chưa có dữ liệu email khuyến mãi" /> }}
            />
          </Card>

          <Card title="Liên kết được click nhiều nhất">
            <Table<Analytics["topLinks"][number]>
              size="middle"
              rowKey="url"
              loading={analyticsLoading}
              dataSource={analytics?.topLinks ?? []}
              columns={topLinkColumns}
              pagination={false}
              locale={{ emptyText: <TableEmpty title="Chưa có lượt click nào" /> }}
            />
          </Card>
        </div>
      )}

      {section === "outbox" && (
        <div className="space-y-4">
          <Card
            title="Hàng đợi email"
            extra={
              <Space wrap>
                <Select
                  value={outboxStatus}
                  onChange={(value) => {
                    setOutboxStatus(value);
                    setOutboxPage(1);
                  }}
                  style={{ minWidth: 150 }}
                  aria-label="Lọc theo trạng thái"
                  options={[
                    { value: "", label: "Mọi trạng thái" },
                    { value: "PENDING", label: "Chờ gửi" },
                    { value: "PROCESSING", label: "Đang gửi" },
                    { value: "PROCESSED", label: "Đã gửi" },
                    { value: "FAILED", label: "Lỗi" },
                  ]}
                />
                <Select
                  value={outboxType}
                  onChange={(value) => {
                    setOutboxType(value);
                    setOutboxPage(1);
                  }}
                  style={{ minWidth: 210 }}
                  aria-label="Lọc theo loại email"
                  options={[
                    { value: "", label: "Mọi loại email" },
                    ...templates.types.map((type) => ({ value: type, label: templateLabel(type) })),
                  ]}
                />
                <Button
                  icon={<ReloadOutlined />}
                  loading={outboxLoading}
                  onClick={() => void loadOutbox()}
                  className={`min-h-11 ${FOCUS_RING}`}
                >
                  Làm mới
                </Button>
                <Popconfirm
                  title="Gửi lại tất cả sự kiện email đang lỗi?"
                  okText="Gửi lại"
                  cancelText="Hủy"
                  onConfirm={() => void retryAllFailed()}
                  disabled={(outboxSummary.FAILED ?? 0) === 0 || bulkRetryBusy}
                >
                  <Button
                    danger
                    loading={bulkRetryBusy}
                    disabled={(outboxSummary.FAILED ?? 0) === 0}
                    className={`min-h-11 ${FOCUS_RING}`}
                  >
                    Gửi lại lỗi ({(outboxSummary.FAILED ?? 0).toLocaleString("vi-VN")})
                  </Button>
                </Popconfirm>
              </Space>
            }
          >
            <Space wrap style={{ marginBottom: 12 }}>
              <Typography.Text type="secondary">
                Chờ gửi: {(outboxSummary.PENDING ?? 0).toLocaleString("vi-VN")} · Đã gửi:{" "}
                {(outboxSummary.PROCESSED ?? 0).toLocaleString("vi-VN")} · Lỗi:{" "}
                {(outboxSummary.FAILED ?? 0).toLocaleString("vi-VN")}
              </Typography.Text>
            </Space>
            {outboxError && (
              <Alert
                type="error"
                showIcon
                title={outboxError}
                style={{ marginBottom: 12 }}
                action={
                  <Button size="small" onClick={() => void loadOutbox()}>
                    Thử lại
                  </Button>
                }
              />
            )}
            <Table<OutboxEvent>
              size="middle"
              rowKey="id"
              loading={outboxLoading}
              dataSource={outbox}
              columns={outboxColumns}
              scroll={{ x: 820 }}
              pagination={{
                current: outboxMeta.page,
                pageSize: outboxMeta.limit,
                total: outboxMeta.total,
                showSizeChanger: false,
                onChange: (page) => setOutboxPage(page),
              }}
              locale={{ emptyText: <TableEmpty title="Không có sự kiện email phù hợp" hint="Thử đổi bộ lọc trạng thái hoặc loại email." /> }}
            />
          </Card>
        </div>
      )}

      {section === "templates" && (
        <div className="space-y-4">
          {templatesError && (
            <Alert
              type="error"
              showIcon
              title={templatesError}
              action={
                <Button size="small" onClick={() => void loadTemplates()}>
                  Thử lại
                </Button>
              }
            />
          )}
          <Card title="Mẫu email & gửi thử">
            <Space orientation="vertical" size="middle" style={{ width: "100%" }}>
              <Space wrap>
                <Select
                  value={templateType}
                  onChange={(value) => {
                    setTemplateType(value);
                    setPreview(null);
                    setPreviewError("");
                    setTestError("");
                    setTestMessage("");
                  }}
                  style={{ minWidth: 260 }}
                  aria-label="Chọn mẫu email"
                  options={templates.types.map((type) => ({ value: type, label: templateLabel(type) }))}
                />
                <Button
                  type="primary"
                  icon={<EyeOutlined />}
                  loading={previewLoading}
                  disabled={!templateType}
                  onClick={() => void renderPreview()}
                  className={`min-h-11 ${FOCUS_RING}`}
                >
                  Xem trước
                </Button>
              </Space>

              {previewError && <Alert type="error" showIcon title={previewError} />}

              <Space wrap align="start">
                <Input
                  type="email"
                  value={testTo}
                  onChange={(event) => setTestTo(event.target.value)}
                  placeholder="Email nhận thử"
                  aria-label="Email nhận thử"
                  style={{ width: 280 }}
                  className="min-h-11"
                />
                <Button
                  icon={<SendOutlined />}
                  loading={testBusy}
                  disabled={!templateType}
                  onClick={() => void sendTest()}
                  className={`min-h-11 ${FOCUS_RING}`}
                >
                  Gửi thử
                </Button>
              </Space>
              {testError && <Alert type="error" showIcon title={testError} />}
              {testMessage && <Alert type="success" showIcon title={testMessage} />}

              {preview && (
                <Space orientation="vertical" size="small" style={{ width: "100%" }}>
                  <Typography.Text strong>Tiêu đề: {preview.subject}</Typography.Text>
                  <iframe
                    title="Xem trước email"
                    sandbox=""
                    srcDoc={preview.html}
                    style={{ width: "100%", height: 560, border: "1px solid #334155", borderRadius: 12, background: "#fff" }}
                  />
                  <details>
                    <summary style={{ cursor: "pointer", fontSize: 13 }}>Bản văn bản thuần</summary>
                    <pre style={{ whiteSpace: "pre-wrap", fontSize: 12, marginTop: 8 }}>{preview.text}</pre>
                  </details>
                </Space>
              )}
            </Space>
          </Card>
        </div>
      )}
    </div>
  );
}
