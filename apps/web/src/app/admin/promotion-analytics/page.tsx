"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, App, Button, Card, Input, Select, Skeleton, Space, Table, Typography } from "antd";
import type { TableProps } from "antd";
import { ReloadOutlined } from "@ant-design/icons";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { CsvDownloadButton } from "@/components/finance/CsvDownloadButton";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";
import { CockpitKpiCard as KpiCard } from "@/components/admin/cockpit/CockpitKpiCard";
import { StatusDotChip } from "@/components/admin/cockpit/StatusDotChip";
import { formatCount, formatVnd } from "@/lib/admin-finance-insights";

type PromotionRow = {
  code: string;
  name: string;
  status: string;
  quoteCount: number;
  convertedQuoteCount: number;
  orderCount: number;
  conversionRateBps: number;
  discountVnd: string;
  gmvVnd: string;
  avgDiscountPerQuoteVnd: string;
  quoteValueVnd: string;
  discountShareBps: number;
};

type CouponRow = {
  couponId: string;
  code: string;
  name: string;
  status: string;
  redemptions: number;
  cancelledRedemptions: number;
  nonCancelledRedemptions: number;
  discountVnd: string;
  orderGmvVnd: string;
  avgDiscountPerRedemptionVnd: string;
};

type PromotionAlert = {
  code: string;
  severity: "info" | "warning" | "critical";
  subject: string;
  promotionCode?: string;
  couponCode?: string;
  quoteCount?: number;
  valueBps?: number;
};

type PromotionReport = {
  window: { fromIso: string; toIso: string; semantics: string; maxDays: number };
  truncated: boolean;
  analyzedQuotes: number;
  quoteFunnel: {
    totalQuotes: number;
    analyzedQuotes: number;
    totalQuoteValueVnd: string;
    avgQuoteValueVnd: string;
    statusCounts: Record<string, number>;
    convertedQuotes: number;
    conversionRateBps: number;
    ordersFromQuotes: number;
    orderedGmvVnd: string;
    quotesWithPromotion: number;
    quotesWithoutPromotion: number;
    totalPromotionDiscountVnd: string;
  };
  promotions: PromotionRow[];
  coupons: CouponRow[];
  alerts: PromotionAlert[];
  definitions: Record<string, string>;
};

type FunnelRow = { key: string; label: string; value: string; note?: string };

const token = () => localStorage.getItem(STORAGE_KEYS.token);

function defaultRange(): { from: string; to: string } {
  const to = new Date();
  const from = new Date(to.getTime() - 30 * 86_400_000);
  // Ngày theo giờ địa phương: toISOString() là UTC nên ở UTC+7 trước 07:00 sẽ
  // lùi mất một ngày và bỏ sót số liệu hôm nay.
  return { from: formatDateInput(from), to: formatDateInput(to) };
}

function formatDateInput(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

const isDateInput = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);
const windowDays = (from: string, to: string) => (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000;
// Date-only `to` includes the whole named day, so an inclusive span of 366 days means a 365-day date difference.
const isValidRange = (from: string, to: string) =>
  isDateInput(from) && isDateInput(to) && from <= to && windowDays(from, to) <= 365;

const formatBps = (bps: number | null | undefined) =>
  `${(Number(bps ?? 0) / 100).toLocaleString("vi-VN", { maximumFractionDigits: 2 })}%`;

function sumVnd(values: string[]): string {
  return values.reduce((sum, value) => sum + (/^-?\d+$/.test(value) ? BigInt(value) : 0n), 0n).toString();
}

const PROMOTION_STATUS_LABEL: Record<string, string> = {
  ACTIVE: "Đang bật",
  DISABLED: "Đã tắt",
  UNKNOWN: "Không rõ",
};

const COUPON_STATUS_LABEL: Record<string, string> = {
  ACTIVE: "Đang bật",
  DISABLED: "Đã tắt",
  UNKNOWN: "Không rõ",
};

const QUOTE_STATUS_LABEL: Record<string, string> = {
  ACTIVE: "Đang hiệu lực",
  EXPIRED: "Hết hạn",
  CONVERTED: "Đã chuyển đổi",
};

const DEFINITION_LABEL: Record<string, string> = {
  window: "Khoảng thời gian",
  quoteFunnel: "Phễu báo giá",
  conversion: "Chuyển đổi",
  promotionAttribution: "Quy kết khuyến mãi",
  couponAttribution: "Mã giảm giá",
  money: "Tiền tệ",
  rates: "Tỷ lệ",
};

function alertCopy(alert: PromotionAlert): { type: "info" | "warning" | "error"; title: string; detail: string } {
  switch (alert.code) {
    case "PROMOTION_NO_CONVERSION":
      return {
        type: "warning",
        title: "Mã khuyến mãi chưa có chuyển đổi",
        detail: `Mã ${alert.promotionCode ?? alert.subject} có ${formatCount(alert.quoteCount)} báo giá nhưng chưa phát sinh đơn hàng không huỷ.`,
      };
    case "PROMOTION_HIGH_DISCOUNT_SHARE":
      return {
        type: "warning",
        title: "Tỷ lệ giảm giá cao so với giá trị báo giá",
        detail: `Mã ${alert.promotionCode ?? alert.subject}: giảm giá chiếm ${formatBps(alert.valueBps)} giá trị báo giá (ngưỡng 10%).`,
      };
    case "COUPON_ZERO_REDEMPTIONS":
      return {
        type: "info",
        title: "Mã giảm giá chưa được sử dụng",
        detail: `Mã ${alert.couponCode ?? alert.subject} đang bật nhưng chưa có lượt đổi trong kỳ.`,
      };
    default:
      return { type: "info", title: alert.code, detail: alert.subject };
  }
}

export default function AdminPromotionAnalyticsPage() {
  const { message } = App.useApp();
  const [draft, setDraft] = useState(() => defaultRange());
  const [applied, setApplied] = useState(() => defaultRange());
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [report, setReport] = useState<PromotionReport | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (): Promise<boolean> => {
    if (!isValidRange(applied.from, applied.to)) return false;
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ from: applied.from, to: applied.to });
      const result = await apiFetch<PromotionReport>(`/admin/promotion-performance?${params.toString()}`, { token: token() });
      setReport(result);
      return true;
    } catch (e) {
      setReport(null);
      setError(apiErrorMessageVi(e));
      return false;
    } finally {
      setLoading(false);
      setLoaded(true);
    }
  }, [applied.from, applied.to]);

  useEffect(() => {
    void load();
  }, [load]);

  async function refresh() {
    const ok = await load();
    if (ok) void message.success("Đã làm mới dữ liệu.");
  }

  function applyFilters() {
    if (!isValidRange(draft.from, draft.to)) return;
    if (draft.from === applied.from && draft.to === applied.to) {
      void refresh();
      return;
    }
    setApplied({ ...draft });
  }

  function resetFilters() {
    const next = defaultRange();
    setDraft(next);
    setApplied(next);
    setStatusFilter("ALL");
  }

  const funnel = report?.quoteFunnel;
  const promotions = useMemo(() => {
    const rows = Array.isArray(report?.promotions) ? report!.promotions : [];
    return statusFilter === "ALL" ? rows : rows.filter((row) => row.status === statusFilter);
  }, [report, statusFilter]);
  const coupons = useMemo(() => (Array.isArray(report?.coupons) ? report!.coupons : []), [report]);
  const alerts = useMemo(() => (Array.isArray(report?.alerts) ? report!.alerts : []), [report]);
  // Cảnh báo "mã chưa được dùng" lặp lại một lần cho mỗi mã; gộp thành một khối
  // để 18 mã không đẩy toàn bộ phân tích xuống dưới màn hình.
  const unusedCouponAlerts = useMemo(
    () => alerts.filter((alert) => alert.code === "COUPON_ZERO_REDEMPTIONS"),
    [alerts],
  );
  const otherAlerts = useMemo(
    () => alerts.filter((alert) => alert.code !== "COUPON_ZERO_REDEMPTIONS"),
    [alerts],
  );
  const definitions = report?.definitions ?? {};

  const couponRedemptions = coupons.reduce((sum, row) => sum + Number(row.redemptions ?? 0), 0);
  const couponDiscount = sumVnd(coupons.map((row) => row.discountVnd));

  const funnelRows: FunnelRow[] = useMemo(() => {
    if (!funnel) return [];
    const rows: FunnelRow[] = [
      { key: "total", label: "Tổng báo giá", value: formatCount(funnel.totalQuotes) },
      { key: "total_value", label: "Tổng giá trị báo giá", value: formatVnd(funnel.totalQuoteValueVnd) },
      { key: "avg_value", label: "Giá trị báo giá trung bình", value: formatVnd(funnel.avgQuoteValueVnd) },
      {
        key: "converted",
        label: "Báo giá đã chuyển đổi",
        value: formatCount(funnel.convertedQuotes),
        note: `Tỷ lệ ${formatBps(funnel.conversionRateBps)}`,
      },
      { key: "orders", label: "Đơn hàng từ báo giá", value: formatCount(funnel.ordersFromQuotes) },
      { key: "gmv", label: "GMV đã đặt", value: formatVnd(funnel.orderedGmvVnd) },
      { key: "with_promotion", label: "Báo giá có khuyến mãi", value: formatCount(funnel.quotesWithPromotion) },
      { key: "without_promotion", label: "Báo giá không khuyến mãi", value: formatCount(funnel.quotesWithoutPromotion) },
      { key: "promotion_discount", label: "Tổng giảm giá khuyến mãi", value: formatVnd(funnel.totalPromotionDiscountVnd) },
    ];
    for (const [status, count] of Object.entries(funnel.statusCounts ?? {})) {
      rows.push({
        key: `status_${status}`,
        label: `Trạng thái: ${QUOTE_STATUS_LABEL[status] ?? status}`,
        value: formatCount(count),
      });
    }
    return rows;
  }, [funnel]);

  const funnelColumns: TableProps<FunnelRow>["columns"] = [
    { title: "Chỉ tiêu", dataIndex: "label", render: (value: string) => <span className="font-semibold">{value}</span> },
    {
      title: "Giá trị",
      dataIndex: "value",
      align: "right",
      render: (value: string, row) => (
        <span className="tabular-nums">
          {value}
          {row.note ? <span className="ml-2 text-xs opacity-70">{row.note}</span> : null}
        </span>
      ),
    },
  ];

  const promotionColumns: TableProps<PromotionRow>["columns"] = [
    { title: "Mã", dataIndex: "code", render: (value: string) => <span className="font-mono text-xs">{value}</span> },
    { title: "Tên", dataIndex: "name", render: (value: string) => <span className="font-semibold">{value}</span> },
    {
      title: "Trạng thái",
      dataIndex: "status",
      render: (value: string) => (
        <StatusDotChip status={value} label={PROMOTION_STATUS_LABEL[value] ?? value} />
      ),
    },
    { title: "Báo giá", dataIndex: "quoteCount", align: "right", render: (value: number) => formatCount(value) },
    {
      title: "Đã chuyển đổi",
      dataIndex: "convertedQuoteCount",
      align: "right",
      render: (value: number) => formatCount(value),
    },
    {
      title: "Tỷ lệ chuyển đổi",
      dataIndex: "conversionRateBps",
      align: "right",
      render: (value: number) => <span className="tabular-nums">{formatBps(value)}</span>,
    },
    {
      title: "Giảm giá",
      dataIndex: "discountVnd",
      align: "right",
      render: (value: string) => <span className="tabular-nums">{formatVnd(value)}</span>,
    },
    {
      title: "GMV",
      dataIndex: "gmvVnd",
      align: "right",
      render: (value: string) => <span className="tabular-nums font-semibold">{formatVnd(value)}</span>,
    },
    {
      title: "Giảm giá TB/báo giá",
      dataIndex: "avgDiscountPerQuoteVnd",
      align: "right",
      render: (value: string) => <span className="tabular-nums">{formatVnd(value)}</span>,
    },
  ];

  const couponColumns: TableProps<CouponRow>["columns"] = [
    { title: "Mã", dataIndex: "code", render: (value: string) => <span className="font-mono text-xs">{value}</span> },
    { title: "Tên", dataIndex: "name", render: (value: string) => <span className="font-semibold">{value}</span> },
    {
      title: "Trạng thái",
      dataIndex: "status",
      render: (value: string) => <StatusDotChip status={value} label={COUPON_STATUS_LABEL[value] ?? value} />,
    },
    { title: "Lượt đổi", dataIndex: "redemptions", align: "right", render: (value: number) => formatCount(value) },
    {
      title: "Giảm giá",
      dataIndex: "discountVnd",
      align: "right",
      render: (value: string) => <span className="tabular-nums">{formatVnd(value)}</span>,
    },
    {
      title: "GMV đơn",
      dataIndex: "orderGmvVnd",
      align: "right",
      render: (value: string) => <span className="tabular-nums font-semibold">{formatVnd(value)}</span>,
    },
  ];

  const csvPath = `/admin/reports/promotion-performance.csv?from=${encodeURIComponent(applied.from)}&to=${encodeURIComponent(applied.to)}`;
  const rangeOk = isValidRange(draft.from, draft.to);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Typography.Title level={2} style={{ marginTop: 0, marginBottom: 0 }}>
          Hiệu quả khuyến mãi &amp; phễu báo giá
        </Typography.Title>
        <Space wrap>
          <Button icon={<ReloadOutlined />} onClick={() => void refresh()} loading={loading}>
            Làm mới
          </Button>
          <CsvDownloadButton path={csvPath} label="Tải CSV" />
        </Space>
      </div>

      <Card title="Kỳ báo cáo">
        <div className="flex flex-wrap items-end gap-4">
          <div className="flex flex-col gap-1">
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              Từ ngày
            </Typography.Text>
            <Input
              aria-label="Từ ngày báo cáo khuyến mãi"
              type="date"
              value={draft.from}
              onChange={(e) => setDraft((prev) => ({ ...prev, from: e.target.value }))}
              style={{ width: 176 }}
            />
          </div>
          <div className="flex flex-col gap-1">
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              Đến ngày
            </Typography.Text>
            <Input
              aria-label="Đến ngày báo cáo khuyến mãi"
              type="date"
              value={draft.to}
              onChange={(e) => setDraft((prev) => ({ ...prev, to: e.target.value }))}
              style={{ width: 176 }}
            />
          </div>
          <Space wrap>
            <Button type="primary" onClick={applyFilters} disabled={!rangeOk} loading={loading}>
              Áp dụng
            </Button>
            <Button onClick={resetFilters}>Đặt lại</Button>
          </Space>
        </div>
        {!rangeOk && (
          <Typography.Paragraph type="danger" style={{ marginTop: 10, marginBottom: 0, fontSize: 12 }}>
            Khoảng ngày không hợp lệ: từ ngày phải trước hoặc bằng đến ngày và tối đa 366 ngày.
          </Typography.Paragraph>
        )}
        {report?.window && (
          <Typography.Paragraph type="secondary" style={{ marginTop: 10, marginBottom: 0, fontSize: 12 }}>
            Cửa sổ dữ liệu: {report.window.fromIso} → {report.window.toIso} ({report.window.semantics}).
          </Typography.Paragraph>
        )}
      </Card>

      {error && (
        <Alert
          type="error"
          showIcon
          title={error}
          closable
          onClose={() => setError("")}
          action={
            <Button size="small" onClick={() => void load()}>
              Thử lại
            </Button>
          }
        />
      )}

      {!loaded || (loading && !report) ? (
        <div className="space-y-4" aria-hidden="true">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 6 }, (_, index) => (
              <Card key={index} size="small" styles={{ body: { padding: 16 } }}>
                <Skeleton active title={false} paragraph={{ rows: 2 }} />
              </Card>
            ))}
          </div>
          <Skeleton active paragraph={{ rows: 8 }} />
        </div>
      ) : report && funnel ? (
        <>
          {alerts.length > 0 && (
            <Card title="Cảnh báo & lưu ý">
              <div className="space-y-3">
                {unusedCouponAlerts.length > 0 && (
                  <Alert
                    type="info"
                    showIcon
                    title="Mã giảm giá chưa được sử dụng"
                    description={`${formatCount(unusedCouponAlerts.length)} mã đang bật nhưng chưa có lượt đổi trong kỳ: ${unusedCouponAlerts
                      .slice(0, 12)
                      .map((alert) => alert.couponCode ?? alert.subject)
                      .join(", ")}${unusedCouponAlerts.length > 12 ? ` và ${formatCount(unusedCouponAlerts.length - 12)} mã khác` : ""}.`}
                  />
                )}
                {otherAlerts.map((alert, index) => {
                  const copy = alertCopy(alert);
                  return <Alert key={`${alert.code}-${alert.subject}-${index}`} type={copy.type} showIcon title={copy.title} description={copy.detail} />;
                })}
              </div>
            </Card>
          )}

          {report.truncated && (
            <Alert
              type="warning"
              showIcon
              title="Phân tích báo giá theo từng bản ghi đã được giới hạn"
              description={`Kỳ báo cáo có ${formatCount(funnel.totalQuotes)} báo giá; các chỉ tiêu theo từng báo giá chỉ tính trên ${formatCount(report.analyzedQuotes)} báo giá mới nhất.`}
            />
          )}

          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <KpiCard
              title="Tổng báo giá"
              value={formatCount(funnel.totalQuotes)}
              meta={`Giá trị ${formatVnd(funnel.totalQuoteValueVnd)}`}
              sparkline="none"
            />
            <KpiCard
              title="Tỷ lệ chuyển đổi"
              value={formatBps(funnel.conversionRateBps)}
              meta={`${formatCount(funnel.convertedQuotes)} báo giá đã chuyển đổi`}
              sparkline="none"
            />
            <KpiCard
              title="GMV đã đặt"
              value={formatVnd(funnel.orderedGmvVnd)}
              meta={`${formatCount(funnel.ordersFromQuotes)} đơn từ báo giá`}
              sparkline="none"
            />
            <KpiCard
              title="Giảm giá khuyến mãi"
              value={formatVnd(funnel.totalPromotionDiscountVnd)}
              meta={`${formatCount(funnel.quotesWithPromotion)} báo giá có khuyến mãi`}
              sparkline="none"
            />
            <KpiCard
              title="Giá trị báo giá TB"
              value={formatVnd(funnel.avgQuoteValueVnd)}
              meta="Trên toàn bộ báo giá trong kỳ"
              sparkline="none"
            />
            <KpiCard
              title="Lượt đổi mã giảm giá"
              value={formatCount(couponRedemptions)}
              meta={`Giảm ${formatVnd(couponDiscount)}`}
              sparkline="none"
            />
          </section>

          <Card title="Phễu báo giá">
            <Table<FunnelRow>
              size="small"
              rowKey="key"
              pagination={false}
              columns={funnelColumns}
              dataSource={funnelRows}
              scroll={{ x: 560 }}
              locale={{ emptyText: <TableEmpty title="Chưa có dữ liệu báo giá" hint="Thử mở rộng khoảng thời gian báo cáo." /> }}
            />
          </Card>

          <Card
            title="Hiệu quả mã khuyến mãi"
            extra={
              <Space wrap>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  Có khuyến mãi {formatCount(funnel.quotesWithPromotion)} · Không khuyến mãi {formatCount(funnel.quotesWithoutPromotion)}
                </Typography.Text>
                <Select
                  aria-label="Lọc trạng thái khuyến mãi"
                  value={statusFilter}
                  onChange={(value) => setStatusFilter(value)}
                  style={{ width: 150 }}
                  options={[
                    { value: "ALL", label: "Tất cả trạng thái" },
                    { value: "ACTIVE", label: "Đang bật" },
                    { value: "DISABLED", label: "Đã tắt" },
                    { value: "UNKNOWN", label: "Không rõ" },
                  ]}
                />
              </Space>
            }
          >
            <Table<PromotionRow>
              size="middle"
              rowKey="code"
              loading={loading}
              pagination={{ pageSize: 10, hideOnSinglePage: true }}
              scroll={{ x: 1120 }}
              columns={promotionColumns}
              dataSource={promotions}
              locale={{
                emptyText: (
                  <TableEmpty
                    title="Chưa có mã khuyến mãi"
                    hint="Mã khuyến mãi trong hệ thống và mã xuất hiện trong báo giá sẽ hiển thị tại đây."
                  />
                ),
              }}
            />
          </Card>

          <Card title="Hiệu quả mã giảm giá">
            <Table<CouponRow>
              size="middle"
              rowKey="couponId"
              loading={loading}
              pagination={{ pageSize: 10, hideOnSinglePage: true }}
              scroll={{ x: 920 }}
              columns={couponColumns}
              dataSource={coupons}
              locale={{
                emptyText: (
                  <TableEmpty
                    title="Chưa có mã giảm giá"
                    hint="Mã giảm giá và lượt đổi trong kỳ báo cáo sẽ hiển thị tại đây."
                  />
                ),
              }}
            />
          </Card>

          <Card title="Định nghĩa & quy tắc tính toán">
            <div className="space-y-2">
              {Object.entries(definitions).map(([key, value]) => (
                <Typography.Paragraph key={key} style={{ marginBottom: 8, fontSize: 12 }}>
                  <Typography.Text strong>{DEFINITION_LABEL[key] ?? key}: </Typography.Text>
                  <Typography.Text type="secondary">{value}</Typography.Text>
                </Typography.Paragraph>
              ))}
              {Object.keys(definitions).length === 0 && (
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  Chưa có định nghĩa tính toán.
                </Typography.Text>
              )}
            </div>
          </Card>
        </>
      ) : (
        <Card>
          <TableEmpty
            title="Không tải được báo cáo khuyến mãi"
            hint="Kiểm tra kết nối API hoặc chọn lại khoảng thời gian rồi thử lại."
          />
        </Card>
      )}
    </div>
  );
}
