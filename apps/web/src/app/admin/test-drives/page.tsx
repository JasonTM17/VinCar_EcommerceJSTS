"use client";

import { useEffect, useState } from "react";
import { Alert, App, Button, Card, Popconfirm, Select, Space, Table, Typography } from "antd";
import { ReloadOutlined } from "@ant-design/icons";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { formatCount, formatVnd, shortDateTimeVi } from "@/lib/admin-finance-insights";
import { CsvDownloadButton } from "@/components/finance/CsvDownloadButton";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";
import { CockpitKpiCard as KpiCard } from "@/components/admin/cockpit/CockpitKpiCard";
import { StatusDotChip } from "@/components/admin/cockpit/StatusDotChip";
import { formatServiceDayVi } from "@/components/service/service-meta";

type TestDriveAlert = {
  code: string;
  severity: "INFO" | "WARNING" | "CRITICAL";
  count: number;
  valueBps: number;
  message: string;
};

type SlotCapacity = {
  capacity: number;
  booked: number;
  openCapacity: number;
  utilizationBps: number;
};

type Summary = {
  totalBookings: number;
  byStatus: Record<string, number>;
  byDeliveryMode: Record<string, number>;
  completionRateBps: number;
  cancellationRateBps: number;
  noShowCount: number;
  noShowRateBps: number;
  upcoming7dCount: number;
  todayCount: number;
  futureConfirmedCount: number;
  slotCapacity: SlotCapacity;
  completedBookings: number;
  convertedBookings: number;
  conversionRateBps: number;
  attributedOrders: number;
  attributedGmvVnd: string;
  attributedAvgOrderValueVnd: string;
};

type DealerRow = {
  dealerId: string;
  dealerName: string;
  province: string;
  total: number;
  confirmed: number;
  completed: number;
  cancelled: number;
  noShow: number;
  upcoming7d: number;
  completedBookings: number;
  convertedBookings: number;
  conversionRateBps: number;
  attributedGmvVnd: string;
  slotCapacity: SlotCapacity;
};

type ModelRow = {
  modelSlug: string;
  total: number;
  confirmed: number;
  completed: number;
  cancelled: number;
  noShow: number;
  completedBookings: number;
  convertedBookings: number;
  conversionRateBps: number;
  attributedGmvVnd: string;
};

type UpcomingItem = {
  id: string;
  dealerId: string;
  dealerName: string;
  customerName: string;
  modelSlug: string;
  status: string;
  deliveryMode: string;
  deliveryCity: string | null;
  slot: { date: string; startTime: string };
  createdAt: string;
};

type Overview = {
  generatedAt: string;
  days: number;
  conversionWindowDays: number;
  dealerId: string | null;
  window: { from: string; to: string; days: number; basis: string };
  capacityWindow: { from: string; toExclusive: string; days: number; basis: string };
  summary: Summary;
  byDealer: DealerRow[];
  byModel: ModelRow[];
  upcoming: UpcomingItem[];
  alerts: TestDriveAlert[];
  truncated: { completedBookings: boolean; orders: boolean; upcoming: boolean };
  limits: { completedBookings: number; orders: number; upcoming: number; upcomingWindowDays: number };
  definitions: Record<string, string>;
};

type BookingRow = {
  id: string;
  userId: string;
  customerName: string;
  dealerId: string;
  dealerName: string;
  modelSlug: string;
  status: string;
  deliveryMode: string;
  deliveryCity: string | null;
  slot: { date: string; startTime: string };
  createdAt: string;
  allowedActions?: Array<"complete" | "noShow">;
};

type BookingsResponse = {
  data: BookingRow[];
  meta: { page: number; limit: number; total: number; pages: number; hasNext: boolean };
};

type Dealer = { id: string; name: string };

const token = () => localStorage.getItem(STORAGE_KEYS.token);

const STATUS_OPTIONS = [
  { value: "", label: "Tất cả trạng thái" },
  { value: "CONFIRMED", label: "Đã xác nhận" },
  { value: "COMPLETED", label: "Hoàn thành" },
  { value: "CANCELLED", label: "Đã hủy" },
  { value: "NO_SHOW", label: "Khách vắng mặt" },
];

const DAY_OPTIONS = [
  { value: "7", label: "7 ngày qua" },
  { value: "30", label: "30 ngày qua" },
  { value: "90", label: "90 ngày qua" },
];

const CONVERSION_WINDOW_OPTIONS = [
  { value: "14", label: "Chuyển đổi 14 ngày" },
  { value: "30", label: "Chuyển đổi 30 ngày" },
  { value: "60", label: "Chuyển đổi 60 ngày" },
];

const STATUS_LABELS: Record<string, string> = {
  CONFIRMED: "Đã xác nhận",
  COMPLETED: "Hoàn thành",
  CANCELLED: "Đã hủy",
  NO_SHOW: "Khách vắng mặt",
};

const STATUS_ORDER = ["CONFIRMED", "COMPLETED", "CANCELLED", "NO_SHOW"];

const DELIVERY_LABELS: Record<string, string> = {
  AT_DEALER: "Tại đại lý",
  AT_HOME: "Tại nhà",
};

function bpsPct(bps: number | null | undefined): string {
  const value = Number(bps ?? 0);
  if (!Number.isFinite(value)) return "0%";
  return `${(value / 100).toLocaleString("vi-VN", { maximumFractionDigits: 1 })}%`;
}

function statusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status;
}

function deliveryLabel(mode: string): string {
  return DELIVERY_LABELS[mode] ?? mode;
}

function TestDriveStatusChip({ status }: { status: string }) {
  return <StatusDotChip status={status} label={statusLabel(status)} />;
}

function DeliveryModeCell({ mode, city }: { mode: string; city?: string | null }) {
  return (
    <div>
      <span>{deliveryLabel(mode)}</span>
      {mode === "AT_HOME" && city ? (
        <div className="text-[11px] text-slate-500">{city}</div>
      ) : null}
    </div>
  );
}

function CapacityCell({ capacity }: { capacity: SlotCapacity | null | undefined }) {
  if (!capacity || capacity.capacity <= 0) return <Typography.Text type="secondary">—</Typography.Text>;
  const width = Math.min(100, Math.max(0, capacity.utilizationBps / 100));
  const tone =
    capacity.utilizationBps > 10000
      ? "bg-red-500"
      : capacity.utilizationBps < 3000
        ? "bg-amber-500"
        : "bg-emerald-500";
  return (
    <div className="min-w-32">
      <div className="flex items-center justify-between text-xs">
        <span className="font-semibold tabular-nums">{bpsPct(capacity.utilizationBps)}</span>
        <span className="tabular-nums text-slate-500">
          {formatCount(capacity.booked)}/{formatCount(capacity.capacity)}
        </span>
      </div>
      <div
        className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100"
        role="progressbar"
        aria-label="Tỷ lệ lấp đầy khung giờ lái thử"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(width)}
      >
        <div className={`h-full rounded-full ${tone}`} style={{ width: `${width}%` }} />
      </div>
    </div>
  );
}

function ConversionCell({ rateBps, converted, completed }: { rateBps: number; converted: number; completed: number }) {
  if (completed <= 0) return <Typography.Text type="secondary">—</Typography.Text>;
  const width = Math.min(100, Math.max(0, rateBps / 100));
  const tone = rateBps < 1000 ? "bg-amber-500" : "bg-sky-500";
  return (
    <div className="min-w-28">
      <div className="flex items-center justify-between text-xs">
        <span className="font-semibold tabular-nums">{bpsPct(rateBps)}</span>
        <span className="tabular-nums text-slate-500">
          {formatCount(converted)}/{formatCount(completed)}
        </span>
      </div>
      <div
        className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100"
        role="progressbar"
        aria-label="Tỷ lệ chuyển đổi lái thử sang đơn hàng"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(width)}
      >
        <div className={`h-full rounded-full ${tone}`} style={{ width: `${width}%` }} />
      </div>
    </div>
  );
}

export default function AdminTestDriveOpsPage() {
  const { message } = App.useApp();
  const [dealers, setDealers] = useState<Dealer[]>([]);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [bookings, setBookings] = useState<BookingsResponse | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [bookingsLoading, setBookingsLoading] = useState(true);
  const [overviewError, setOverviewError] = useState("");
  const [bookingsError, setBookingsError] = useState("");
  const [busyAction, setBusyAction] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  const [days, setDays] = useState("30");
  const [conversionWindowDays, setConversionWindowDays] = useState("30");
  const [dealerId, setDealerId] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);

  useEffect(() => {
    apiFetch<Dealer[]>("/dealers")
      .then((list) => setDealers(Array.isArray(list) ? list : []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    let active = true;
    setOverviewLoading(true);
    setOverviewError("");
    const params = new URLSearchParams();
    params.set("days", days);
    params.set("conversionWindowDays", conversionWindowDays);
    if (dealerId) params.set("dealerId", dealerId);
    apiFetch<Overview>(`/admin/test-drives/overview?${params.toString()}`, { token: token() })
      .then((data) => {
        if (active) setOverview(data);
      })
      .catch((e) => {
        if (active) setOverviewError(apiErrorMessageVi(e));
      })
      .finally(() => {
        if (active) setOverviewLoading(false);
      });
    return () => {
      active = false;
    };
  }, [days, conversionWindowDays, dealerId, refreshKey]);

  useEffect(() => {
    let active = true;
    setBookingsLoading(true);
    setBookingsError("");
    const params = new URLSearchParams();
    params.set("page", String(page));
    params.set("limit", String(limit));
    if (status) params.set("status", status);
    if (dealerId) params.set("dealerId", dealerId);
    apiFetch<BookingsResponse>(`/admin/test-drives/bookings?${params.toString()}`, { token: token() })
      .then((data) => {
        if (active) setBookings(data);
      })
      .catch((e) => {
        if (active) setBookingsError(apiErrorMessageVi(e));
      })
      .finally(() => {
        if (active) setBookingsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [page, limit, status, dealerId, refreshKey]);

  function reload() {
    setRefreshKey((key) => key + 1);
  }

  async function transitionBooking(row: BookingRow, action: "complete" | "noShow") {
    const key = `${row.id}:${action}`;
    setBusyAction(key);
    setBookingsError("");
    try {
      await apiFetch(`/admin/test-drives/bookings/${row.id}/${action === "complete" ? "complete" : "no-show"}`, {
        method: "PATCH",
        token: token(),
      });
      void message.success(
        action === "complete" ? "Đã ghi nhận lịch lái thử hoàn tất." : "Đã ghi nhận khách vắng mặt.",
      );
      reload();
    } catch (e) {
      const msg = apiErrorMessageVi(e);
      setBookingsError(msg);
      void message.error(msg);
    } finally {
      setBusyAction("");
    }
  }

  const csvParams = new URLSearchParams();
  csvParams.set("days", days);
  csvParams.set("conversionWindowDays", conversionWindowDays);
  if (dealerId) csvParams.set("dealerId", dealerId);
  const csvPath = `/admin/reports/test-drive-performance.csv?${csvParams.toString()}`;

  const summary = overview?.summary;
  const totalInWindow = summary?.totalBookings ?? 0;
  const totalByDeliveryMode = Object.values(summary?.byDeliveryMode ?? {}).reduce(
    (sum, count) => sum + count,
    0,
  );
  const combinedError = overviewError || bookingsError;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Typography.Title level={3} style={{ margin: 0 }}>
            Vận hành lái thử
          </Typography.Title>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            Cửa sổ {overview?.days ?? days} ngày · Công suất {overview?.days ?? days} ngày tới
          </Typography.Text>
        </div>
        <Space wrap>
          <Select
            aria-label="Lọc theo đại lý"
            allowClear
            placeholder="Tất cả đại lý"
            value={dealerId || undefined}
            onChange={(value) => {
              setDealerId(value ?? "");
              setPage(1);
            }}
            options={dealers.map((dealer) => ({ value: dealer.id, label: dealer.name }))}
            style={{ width: 200 }}
          />
          <Select
            aria-label="Khoảng thời gian"
            value={days}
            onChange={setDays}
            options={DAY_OPTIONS}
            style={{ width: 140 }}
          />
          <Select
            aria-label="Cửa sổ quy đổi đơn hàng"
            value={conversionWindowDays}
            onChange={setConversionWindowDays}
            options={CONVERSION_WINDOW_OPTIONS}
            style={{ width: 180 }}
          />
          <Button icon={<ReloadOutlined />} loading={overviewLoading || bookingsLoading} onClick={reload}>
            Làm mới
          </Button>
          <CsvDownloadButton path={csvPath} label="Xuất CSV" />
        </Space>
      </div>

      {combinedError ? (
        <Alert
          type="error"
          showIcon
          message={combinedError}
          action={
            <Button size="small" onClick={reload}>
              Thử lại
            </Button>
          }
        />
      ) : null}

      {overview && overview.alerts.length > 0 ? (
        <div className="space-y-2">
          {overview.alerts.map((alert) => (
            <Alert
              key={alert.code}
              showIcon
              type={alert.severity === "CRITICAL" ? "error" : alert.severity === "WARNING" ? "warning" : "info"}
              message={alert.message}
            />
          ))}
        </div>
      ) : null}

      {!overview && overviewLoading ? (
        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 2xl:grid-cols-7" aria-hidden="true">
          {Array.from({ length: 7 }, (_, index) => (
            <KpiCard key={index} title="" value="" loading />
          ))}
        </section>
      ) : overview && summary ? (
        <>
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 2xl:grid-cols-7">
            <KpiCard
              title="Lịch lái thử"
              value={formatCount(summary.totalBookings)}
              meta={`${overview.days} ngày qua`}
              sparkline="none"
            />
            <KpiCard
              title="Hoàn tất"
              value={formatCount(summary.byStatus.COMPLETED ?? 0)}
              meta={`${formatCount(summary.byStatus.CONFIRMED ?? 0)} xác nhận · ${formatCount(summary.byStatus.CANCELLED ?? 0)} hủy · ${formatCount(summary.noShowCount ?? 0)} vắng mặt`}
              sparkline="none"
            />
            <KpiCard
              title="Tỷ lệ hủy"
              value={bpsPct(summary.cancellationRateBps)}
              meta={`Hoàn tất ${bpsPct(summary.completionRateBps)}`}
              sparkline="none"
            />
            <KpiCard
              title="Sắp tới 7 ngày"
              value={formatCount(summary.upcoming7dCount)}
              meta={`Hôm nay ${formatCount(summary.todayCount)} · xác nhận ${formatCount(summary.futureConfirmedCount)}`}
              sparkline="none"
            />
            <KpiCard
              title="Công suất slot"
              value={bpsPct(summary.slotCapacity.utilizationBps)}
              meta={
                summary.slotCapacity.capacity > 0
                  ? `${formatCount(summary.slotCapacity.booked)}/${formatCount(summary.slotCapacity.capacity)} lượt · ${overview.days} ngày tới`
                  : `${overview.days} ngày tới · chưa có khung giờ`
              }
              sparkline="none"
            />
            <KpiCard
              title="Tỷ lệ chuyển đổi"
              value={bpsPct(summary.conversionRateBps)}
              meta={`${formatCount(summary.convertedBookings)}/${formatCount(summary.completedBookings)} lịch hoàn tất${
                overview.truncated.completedBookings ? " · rút gọn" : ""
              }`}
              sparkline="none"
            />
            <KpiCard
              title="GMV gắn attribution"
              value={formatVnd(summary.attributedGmvVnd)}
              meta={`${formatCount(summary.attributedOrders)} đơn · TB ${formatVnd(summary.attributedAvgOrderValueVnd)}`}
              sparkline="none"
            />
          </section>

          <Card title="Phễu lái thử & chuyển đổi" size="small">
            <div className="grid gap-5 md:grid-cols-3">
              <div>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  Theo trạng thái
                </Typography.Text>
                <div className="mt-2 space-y-3">
                  {STATUS_ORDER.map((key) => {
                    const count = summary.byStatus[key] ?? 0;
                    const share = totalInWindow > 0 ? Math.round((count / totalInWindow) * 100) : 0;
                    return (
                      <div key={key}>
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <TestDriveStatusChip status={key} />
                          <span className="font-semibold tabular-nums text-slate-900">
                            {formatCount(count)} <span className="font-normal text-slate-500">· {share}%</span>
                          </span>
                        </div>
                        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
                          <div className="h-full rounded-full bg-sky-500" style={{ width: `${share}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
              <div>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  Hình thức nhận xe
                </Typography.Text>
                <div className="mt-2 space-y-3">
                  {["AT_DEALER", "AT_HOME"].map((key) => {
                    const count = summary.byDeliveryMode[key] ?? 0;
                    const share = totalByDeliveryMode > 0 ? Math.round((count / totalByDeliveryMode) * 100) : 0;
                    return (
                      <div key={key}>
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-medium text-slate-800">{deliveryLabel(key)}</span>
                          <span className="font-semibold tabular-nums text-slate-900">
                            {formatCount(count)} <span className="font-normal text-slate-500">· {share}%</span>
                          </span>
                        </div>
                        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
                          <div className="h-full rounded-full bg-indigo-500" style={{ width: `${share}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
              <div>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  Chuyển đổi sang đơn hàng ({overview.conversionWindowDays} ngày)
                </Typography.Text>
                <div className="mt-2 space-y-3">
                  {[
                    { label: "Lịch hoàn tất phân tích", value: formatCount(summary.completedBookings) },
                    { label: "Lịch có đơn hàng", value: formatCount(summary.convertedBookings) },
                    { label: "Đơn hàng gắn attribution", value: formatCount(summary.attributedOrders) },
                    { label: "GMV gắn attribution", value: formatVnd(summary.attributedGmvVnd) },
                  ].map((item) => (
                    <div key={item.label} className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-slate-800">{item.label}</span>
                      <span className="font-semibold tabular-nums text-slate-900">{item.value}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </Card>

          <Card
            title="Theo đại lý"
            size="small"
            extra={<Typography.Text type="secondary">{formatCount(overview.byDealer.length)} đại lý</Typography.Text>}
          >
            <Table<DealerRow>
              size="small"
              rowKey="dealerId"
              loading={overviewLoading}
              dataSource={overview.byDealer}
              pagination={{ pageSize: 8, hideOnSinglePage: true }}
              scroll={{ x: 1180 }}
              locale={{
                emptyText: (
                  <TableEmpty
                    title="Chưa có dữ liệu lái thử trong cửa sổ này"
                    hint="Thử đổi khoảng thời gian hoặc bộ lọc đại lý."
                  />
                ),
              }}
              columns={[
                {
                  title: "Đại lý",
                  dataIndex: "dealerName",
                  render: (value: string, row) => (
                    <div>
                      <div className="font-semibold">{value}</div>
                      <div className="text-[11px] text-slate-500">{row.province || "—"}</div>
                    </div>
                  ),
                },
                {
                  title: "Tổng",
                  dataIndex: "total",
                  align: "right",
                  width: 70,
                  render: (value: number) => formatCount(value),
                },
                {
                  title: "Xác nhận",
                  dataIndex: "confirmed",
                  align: "right",
                  width: 85,
                  render: (value: number) => formatCount(value),
                },
                {
                  title: "Hoàn tất",
                  dataIndex: "completed",
                  align: "right",
                  width: 85,
                  render: (value: number) => formatCount(value),
                },
                {
                  title: "Hủy",
                  dataIndex: "cancelled",
                  align: "right",
                  width: 65,
                  render: (value: number) => (
                    <span className={value > 0 ? "font-semibold text-red-600" : ""}>{formatCount(value)}</span>
                  ),
                },
                {
                  title: "Vắng",
                  dataIndex: "noShow",
                  align: "right",
                  width: 65,
                  render: (value: number) => (
                    <span className={value > 0 ? "font-semibold text-amber-600" : ""}>{formatCount(value ?? 0)}</span>
                  ),
                },
                {
                  title: "Sắp tới 7d",
                  dataIndex: "upcoming7d",
                  align: "right",
                  width: 90,
                  render: (value: number) => formatCount(value),
                },
                {
                  title: "Chuyển đổi",
                  key: "conversion",
                  width: 160,
                  render: (_value, row) => (
                    <ConversionCell
                      rateBps={row.conversionRateBps}
                      converted={row.convertedBookings}
                      completed={row.completedBookings}
                    />
                  ),
                },
                {
                  title: "GMV gắn attribution",
                  dataIndex: "attributedGmvVnd",
                  align: "right",
                  width: 140,
                  render: (value: string) => <span className="tabular-nums">{formatVnd(value)}</span>,
                },
                {
                  title: "Công suất slot",
                  key: "slotCapacity",
                  width: 180,
                  render: (_value, row) => <CapacityCell capacity={row.slotCapacity} />,
                },
              ]}
            />
          </Card>

          <div className="grid gap-4 xl:grid-cols-2">
            <Card
              title="Theo dòng xe"
              size="small"
              extra={<Typography.Text type="secondary">{formatCount(overview.byModel.length)} dòng xe</Typography.Text>}
            >
              <Table<ModelRow>
                size="small"
                rowKey="modelSlug"
                loading={overviewLoading}
                dataSource={overview.byModel}
                pagination={{ pageSize: 6, hideOnSinglePage: true }}
                scroll={{ x: 700 }}
                locale={{
                  emptyText: (
                    <TableEmpty
                      title="Chưa có lịch lái thử theo dòng xe"
                      hint="Lịch lái thử trong cửa sổ này sẽ được tổng hợp theo modelSlug."
                    />
                  ),
                }}
                columns={[
                  {
                    title: "Dòng xe",
                    dataIndex: "modelSlug",
                    render: (value: string) => <span className="font-semibold">{value}</span>,
                  },
                  {
                    title: "Tổng",
                    dataIndex: "total",
                    align: "right",
                    width: 70,
                    render: (value: number) => formatCount(value),
                  },
                  {
                    title: "Hoàn tất",
                    dataIndex: "completed",
                    align: "right",
                    width: 85,
                    render: (value: number) => formatCount(value),
                  },
                  {
                    title: "Hủy",
                    dataIndex: "cancelled",
                    align: "right",
                    width: 65,
                    render: (value: number) => formatCount(value),
                  },
                  {
                    title: "Vắng",
                    dataIndex: "noShow",
                    align: "right",
                    width: 65,
                    render: (value: number) => formatCount(value ?? 0),
                  },
                  {
                    title: "Chuyển đổi",
                    key: "conversion",
                    width: 160,
                    render: (_value, row) => (
                      <ConversionCell
                        rateBps={row.conversionRateBps}
                        converted={row.convertedBookings}
                        completed={row.completedBookings}
                      />
                    ),
                  },
                  {
                    title: "GMV gắn attribution",
                    dataIndex: "attributedGmvVnd",
                    align: "right",
                    width: 140,
                    render: (value: string) => <span className="tabular-nums">{formatVnd(value)}</span>,
                  },
                ]}
              />
            </Card>

            <Card
              title="Sắp tới 7 ngày"
              size="small"
              extra={
                <Typography.Text type="secondary">
                  {overview.truncated.upcoming
                    ? `Hiển thị ${overview.limits.upcoming} lịch gần nhất`
                    : `${formatCount(overview.upcoming.length)} lịch`}
                </Typography.Text>
              }
            >
              <Table<UpcomingItem>
                size="small"
                rowKey="id"
                loading={overviewLoading}
                dataSource={overview.upcoming}
                pagination={{ pageSize: 6, hideOnSinglePage: true }}
                scroll={{ x: 820 }}
                locale={{
                  emptyText: (
                    <TableEmpty
                      title="Không có lịch trong 7 ngày tới"
                      hint="Lịch lái thử đã xác nhận sẽ xuất hiện khi khách đặt."
                    />
                  ),
                }}
                columns={[
                  {
                    title: "Khách hàng",
                    dataIndex: "customerName",
                    render: (value: string) => <span className="font-semibold">{value}</span>,
                  },
                  { title: "Dòng xe", dataIndex: "modelSlug", width: 110 },
                  {
                    title: "Hình thức",
                    key: "deliveryMode",
                    width: 130,
                    render: (_value, row) => <DeliveryModeCell mode={row.deliveryMode} city={row.deliveryCity} />,
                  },
                  { title: "Đại lý", dataIndex: "dealerName", width: 160 },
                  {
                    title: "Khung giờ",
                    key: "slot",
                    width: 150,
                    render: (_value, row) => `${formatServiceDayVi(row.slot.date)} · ${row.slot.startTime}`,
                  },
                  {
                    title: "Trạng thái",
                    dataIndex: "status",
                    width: 130,
                    render: (value: string) => <TestDriveStatusChip status={value} />,
                  },
                ]}
              />
            </Card>
          </div>
        </>
      ) : null}

      <Card
        title="Lịch lái thử"
        size="small"
        extra={
          <Space wrap>
            <Select
              aria-label="Lọc theo trạng thái"
              value={status}
              onChange={(value) => {
                setStatus(typeof value === "string" ? value : "");
                setPage(1);
              }}
              options={STATUS_OPTIONS}
              style={{ width: 180 }}
            />
            <Typography.Text type="secondary">{formatCount(bookings?.meta.total ?? 0)} lịch</Typography.Text>
          </Space>
        }
      >
        <Table<BookingRow>
          size="small"
          rowKey="id"
          loading={bookingsLoading}
          dataSource={bookings?.data ?? []}
          scroll={{ x: 1240 }}
          locale={{
            emptyText: (
              <TableEmpty
                title="Chưa có lịch lái thử"
                hint="Thử xóa bộ lọc trạng thái hoặc chọn đại lý khác."
              />
            ),
          }}
          pagination={{
            current: bookings?.meta.page ?? page,
            pageSize: bookings?.meta.limit ?? limit,
            total: bookings?.meta.total ?? 0,
            showSizeChanger: true,
            pageSizeOptions: [10, 25, 50, 100],
            showTotal: (total) => `${formatCount(total)} lịch`,
            onChange: (nextPage, nextSize) => {
              if (nextSize !== limit) {
                setLimit(nextSize);
                setPage(1);
              } else {
                setPage(nextPage);
              }
            },
          }}
          columns={[
            {
              title: "Mã lịch",
              dataIndex: "id",
              width: 110,
              render: (value: string) => <Typography.Text code>{value.slice(0, 8)}</Typography.Text>,
            },
            {
              title: "Khách hàng",
              dataIndex: "customerName",
              render: (value: string) => <span className="font-semibold">{value}</span>,
            },
            { title: "Dòng xe", dataIndex: "modelSlug", width: 110 },
            {
              title: "Hình thức",
              key: "deliveryMode",
              width: 130,
              render: (_value, row) => <DeliveryModeCell mode={row.deliveryMode} city={row.deliveryCity} />,
            },
            { title: "Đại lý", dataIndex: "dealerName", width: 160 },
            {
              title: "Khung giờ",
              key: "slot",
              width: 150,
              render: (_value, row) => `${formatServiceDayVi(row.slot.date)} · ${row.slot.startTime}`,
            },
            {
              title: "Tạo lúc",
              dataIndex: "createdAt",
              width: 150,
              render: (value: string) => shortDateTimeVi(value),
            },
            {
              title: "Trạng thái",
              dataIndex: "status",
              width: 130,
              render: (value: string) => <TestDriveStatusChip status={value} />,
            },
            {
              title: "Thao tác",
              key: "actions",
              width: 200,
              render: (_value, row) => {
                const actions =
                  row.allowedActions ?? (row.status === "CONFIRMED" ? (["complete", "noShow"] as const) : []);
                if (actions.length === 0) return <Typography.Text type="secondary">—</Typography.Text>;
                return (
                  <Space size="small" wrap>
                    <Popconfirm
                      title="Đánh dấu lịch này đã hoàn tất?"
                      okText="Hoàn tất"
                      cancelText="Hủy"
                      onConfirm={() => void transitionBooking(row, "complete")}
                    >
                      <Button
                        size="small"
                        type="primary"
                        loading={busyAction === `${row.id}:complete`}
                        disabled={Boolean(busyAction) && busyAction !== `${row.id}:complete`}
                      >
                        Hoàn tất
                      </Button>
                    </Popconfirm>
                    <Popconfirm
                      title="Đánh dấu khách vắng mặt?"
                      okText="Vắng mặt"
                      cancelText="Hủy"
                      onConfirm={() => void transitionBooking(row, "noShow")}
                    >
                      <Button
                        size="small"
                        danger
                        loading={busyAction === `${row.id}:noShow`}
                        disabled={Boolean(busyAction) && busyAction !== `${row.id}:noShow`}
                      >
                        Vắng mặt
                      </Button>
                    </Popconfirm>
                  </Space>
                );
              },
            },
          ]}
        />
      </Card>
    </div>
  );
}
