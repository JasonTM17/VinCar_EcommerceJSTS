"use client";

import { useEffect, useState } from "react";
import { Alert, App, Button, Card, Form, Input, Modal, Popconfirm, Select, Space, Table, Typography } from "antd";
import { ReloadOutlined } from "@ant-design/icons";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { formatCount, shortDateTimeVi } from "@/lib/admin-finance-insights";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";
import { CockpitKpiCard as KpiCard } from "@/components/admin/cockpit/CockpitKpiCard";
import { StatusDotChip } from "@/components/admin/cockpit/StatusDotChip";
import { formatServiceDayVi, serviceStatusMeta, serviceTypeLabelVi } from "@/components/service/service-meta";

type ServiceOpsAlert = {
  code: string;
  severity: "INFO" | "WARNING" | "CRITICAL";
  count: number;
  message: string;
};

type SlotCapacity = {
  capacity: number;
  booked: number;
  openCapacity: number;
  utilizationBps: number;
};

type AgendaBase = {
  id: string;
  dealerId: string;
  dealerName: string;
  customerName: string;
  vehiclePlate: string;
  modelSlug: string;
  serviceType: string;
  status: string;
  scheduledAt: string;
  slot: { date: string; startTime: string };
};

type OverdueItem = AgendaBase & { minutesOverdue: number };
type UpcomingItem = AgendaBase;

type DealerBreakdownRow = {
  dealerId: string;
  dealerName: string;
  province: string;
  total: number;
  completed: number;
  cancelled: number;
  inProgress: number;
  byStatus: Record<string, number>;
  overdueCount: number;
  completionRateBps: number;
  slotCapacity: SlotCapacity;
};

type ModelBreakdownRow = {
  modelSlug: string;
  total: number;
  byStatus: Record<string, number>;
};

type ServiceOpsOverview = {
  generatedAt: string;
  days: number;
  dealerId: string | null;
  window: { from: string; to: string; days: number; basis: string };
  capacityWindow: { from: string; toExclusive: string; days: number; basis: string };
  summary: {
    totalAppointments: number;
    byStatus: Record<string, number>;
    byServiceType: Record<string, number>;
    completionRateBps: number;
    cancellationRateBps: number;
    overdueCount: number;
    upcoming7dCount: number;
    todayCount: number;
    slotCapacity: SlotCapacity;
  };
  byDealer: DealerBreakdownRow[];
  byModel: ModelBreakdownRow[];
  overdue: OverdueItem[];
  upcoming: UpcomingItem[];
  alerts: ServiceOpsAlert[];
  truncated: { overdue: boolean; upcoming: boolean };
  limits: { overdue: number; upcoming: number; upcomingWindowDays: number };
};

type ServiceOpsAllowedAction = "confirm" | "start" | "complete" | "cancel";

type ServiceBookingRow = {
  id: string;
  dealerId: string;
  dealerName: string;
  userId: string;
  customerName: string;
  vehiclePlate: string;
  modelSlug: string;
  serviceType: string;
  scheduledAt: string;
  status: string;
  note: string | null;
  slot: { date: string; startTime: string };
  createdAt: string;
  updatedAt: string;
  allowedActions: ServiceOpsAllowedAction[];
};

type BookingsResponse = {
  data: ServiceBookingRow[];
  meta: { page: number; limit: number; total: number; pages: number; hasNext: boolean };
};

type Dealer = { id: string; name: string };

const token = () => localStorage.getItem(STORAGE_KEYS.token);

const STATUS_OPTIONS = [
  { value: "", label: "Tất cả trạng thái" },
  { value: "BOOKED", label: "Đã đặt lịch" },
  { value: "CONFIRMED", label: "Đã xác nhận" },
  { value: "IN_SERVICE", label: "Đang bảo dưỡng" },
  { value: "COMPLETED", label: "Hoàn thành" },
  { value: "CANCELLED", label: "Đã hủy" },
];

const DAY_OPTIONS = [
  { value: "7", label: "7 ngày qua" },
  { value: "30", label: "30 ngày qua" },
  { value: "90", label: "90 ngày qua" },
];

const STATUS_TONE: Record<string, string> = {
  BOOKED: "BOOKED",
  CONFIRMED: "CONFIRMED",
  IN_SERVICE: "IN_TRANSIT",
  COMPLETED: "COMPLETED",
  CANCELLED: "CANCELLED",
};

const ACTION_META: Record<ServiceOpsAllowedAction, { label: string; confirmTitle: string; success: string }> = {
  confirm: {
    label: "Xác nhận",
    confirmTitle: "Xác nhận lịch bảo dưỡng này?",
    success: "Đã xác nhận lịch bảo dưỡng.",
  },
  start: {
    label: "Bắt đầu",
    confirmTitle: "Xe đã vào xưởng — bắt đầu bảo dưỡng?",
    success: "Đã bắt đầu bảo dưỡng.",
  },
  complete: {
    label: "Hoàn tất",
    confirmTitle: "Xác nhận đã hoàn tất bảo dưỡng xe này?",
    success: "Đã hoàn tất bảo dưỡng.",
  },
  // Cancellation asks for a reason in its own dialog, so it has no one-click copy.
  cancel: {
    label: "Huỷ lịch",
    confirmTitle: "Huỷ lịch bảo dưỡng này?",
    success: "Đã huỷ lịch bảo dưỡng.",
  },
};

function bpsPct(bps: number | null | undefined): string {
  const value = Number(bps ?? 0);
  if (!Number.isFinite(value)) return "0%";
  return `${(value / 100).toLocaleString("vi-VN", { maximumFractionDigits: 1 })}%`;
}

function overdueLabel(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return "Vừa quá giờ";
  if (minutes < 60) return `${minutes} phút`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours < 24) return rest ? `${hours} giờ ${rest} phút` : `${hours} giờ`;
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours ? `${days} ngày ${remHours} giờ` : `${days} ngày`;
}

function statusTone(status: string): string {
  return STATUS_TONE[status] ?? status;
}

function ServiceStatusChip({ status }: { status: string }) {
  return <StatusDotChip status={statusTone(status)} label={serviceStatusMeta(status).label} />;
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
        aria-label="Tỷ lệ lấp đầy khung giờ"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(width)}
      >
        <div className={`h-full rounded-full ${tone}`} style={{ width: `${width}%` }} />
      </div>
    </div>
  );
}

export default function AdminServiceOpsPage() {
  const { message } = App.useApp();
  const [dealers, setDealers] = useState<Dealer[]>([]);
  const [overview, setOverview] = useState<ServiceOpsOverview | null>(null);
  const [bookings, setBookings] = useState<BookingsResponse | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [bookingsLoading, setBookingsLoading] = useState(true);
  const [overviewError, setOverviewError] = useState("");
  const [bookingsError, setBookingsError] = useState("");
  const [actionError, setActionError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [cancelRow, setCancelRow] = useState<ServiceBookingRow | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  const [days, setDays] = useState("30");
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
    if (dealerId) params.set("dealerId", dealerId);
    apiFetch<ServiceOpsOverview>(`/admin/service/overview?${params.toString()}`, { token: token() })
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
  }, [days, dealerId, refreshKey]);

  useEffect(() => {
    let active = true;
    setBookingsLoading(true);
    setBookingsError("");
    const params = new URLSearchParams();
    params.set("page", String(page));
    params.set("limit", String(limit));
    if (status) params.set("status", status);
    if (dealerId) params.set("dealerId", dealerId);
    apiFetch<BookingsResponse>(`/admin/service/bookings?${params.toString()}`, { token: token() })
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

  async function act(row: ServiceBookingRow, action: Exclude<ServiceOpsAllowedAction, "cancel">) {
    const meta = ACTION_META[action];
    if (!meta) return;
    setBusyId(row.id);
    setActionError("");
    try {
      await apiFetch(`/admin/service-bookings/${row.id}/${action}`, { method: "PATCH", token: token() });
      void message.success(meta.success);
      reload();
    } catch (e) {
      const text = apiErrorMessageVi(e);
      setActionError(text);
      void message.error(text);
      reload();
    } finally {
      setBusyId(null);
    }
  }

  async function cancelBooking(row: ServiceBookingRow, reason: string) {
    setBusyId(row.id);
    setActionError("");
    try {
      await apiFetch(`/admin/service-bookings/${row.id}/cancel`, {
        method: "PATCH",
        token: token(),
        body: JSON.stringify({ reason: reason.trim() }),
      });
      void message.success("Đã huỷ lịch bảo dưỡng.");
      setCancelRow(null);
      setCancelReason("");
      reload();
    } catch (e) {
      const text = apiErrorMessageVi(e);
      setActionError(text);
      void message.error(text);
      reload();
    } finally {
      setBusyId(null);
    }
  }

  const summary = overview?.summary;
  const totalInWindow = summary?.totalAppointments ?? 0;
  const completedCount = summary?.byStatus.COMPLETED ?? 0;
  const cancelledCount = summary?.byStatus.CANCELLED ?? 0;
  const inServiceCount = summary?.byStatus.IN_SERVICE ?? 0;
  const totalByType = Object.values(summary?.byServiceType ?? {}).reduce((sum, count) => sum + count, 0);
  const combinedError = overviewError || bookingsError;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Typography.Title level={2} style={{ margin: 0 }}>
            Vận hành hậu mãi
          </Typography.Title>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            Cửa sổ {overview?.days ?? days} ngày qua theo giờ hẹn · Công suất slot {overview?.days ?? days} ngày tới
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
          <Button icon={<ReloadOutlined />} loading={overviewLoading || bookingsLoading} onClick={reload}>
            Làm mới
          </Button>
        </Space>
      </div>

      {combinedError ? (
        <Alert
          type="error"
          showIcon
          title={combinedError}
          action={
            <Button size="small" onClick={reload}>
              Thử lại
            </Button>
          }
        />
      ) : null}

      {actionError ? (
        <Alert type="error" showIcon closable title={actionError} onClose={() => setActionError("")} />
      ) : null}

      {overview && overview.alerts.length > 0 ? (
        <div className="space-y-2">
          {overview.alerts.map((alert) => (
            <Alert
              key={alert.code}
              showIcon
              type={alert.severity === "CRITICAL" ? "error" : alert.severity === "WARNING" ? "warning" : "info"}
              title={alert.message}
            />
          ))}
        </div>
      ) : null}

      {!overview && overviewLoading ? (
        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6" aria-hidden="true">
          {Array.from({ length: 6 }, (_, index) => (
            <KpiCard key={index} title="" value="" loading />
          ))}
        </section>
      ) : overview && summary ? (
        <>
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
            <KpiCard
              title="Tổng lịch"
              value={formatCount(totalInWindow)}
              meta={`${overview.days} ngày qua`}
              sparkline="none"
            />
            <KpiCard
              title="Hoàn tất"
              value={formatCount(completedCount)}
              meta={`${formatCount(cancelledCount)} đã hủy · ${formatCount(inServiceCount)} đang làm`}
              sparkline="none"
            />
            <KpiCard
              title="Tỷ lệ hoàn tất"
              value={bpsPct(summary.completionRateBps)}
              meta={`Tỷ lệ hủy ${bpsPct(summary.cancellationRateBps)}`}
              sparkline="none"
            />
            <KpiCard
              title="Quá hạn"
              value={formatCount(summary.overdueCount)}
              meta={
                <span className={summary.overdueCount > 0 ? "text-red-400" : undefined}>
                  {summary.overdueCount > 0 ? "Cần xử lý ngay" : "Không có lịch quá hạn"}
                </span>
              }
              sparkline="none"
            />
            <KpiCard
              title="Sắp tới 7 ngày"
              value={formatCount(summary.upcoming7dCount)}
              meta={`Hôm nay ${formatCount(summary.todayCount)} lịch`}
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
          </section>

          <div className="grid gap-4 xl:grid-cols-2">
            <Card title="Phân bố trạng thái & loại dịch vụ" size="small">
              <div className="grid gap-5 md:grid-cols-2">
                <div>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    Theo trạng thái
                  </Typography.Text>
                  <div className="mt-2 space-y-3">
                    {Object.entries(summary.byStatus).map(([key, count]) => {
                      const share = totalInWindow > 0 ? Math.round((count / totalInWindow) * 100) : 0;
                      return (
                        <div key={key}>
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <ServiceStatusChip status={key} />
                            <span className="font-semibold tabular-nums text-white">
                              {formatCount(count)} <span className="font-normal text-slate-400">· {share}%</span>
                            </span>
                          </div>
                          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/10">
                            <div className="h-full rounded-full bg-sky-500" style={{ width: `${share}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
                <div>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    Theo loại dịch vụ
                  </Typography.Text>
                  <div className="mt-2 space-y-3">
                    {Object.entries(summary.byServiceType).map(([key, count]) => {
                      const share = totalByType > 0 ? Math.round((count / totalByType) * 100) : 0;
                      return (
                        <div key={key}>
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-medium text-slate-200">{serviceTypeLabelVi(key)}</span>
                            <span className="font-semibold tabular-nums text-white">
                              {formatCount(count)} <span className="font-normal text-slate-400">· {share}%</span>
                            </span>
                          </div>
                          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/10">
                            <div className="h-full rounded-full bg-indigo-500" style={{ width: `${share}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </Card>

            <Card
              title="Theo dòng xe"
              size="small"
              extra={<Typography.Text type="secondary">{formatCount(overview.byModel.length)} dòng xe</Typography.Text>}
            >
              <Table<ModelBreakdownRow>
                size="small"
                rowKey="modelSlug"
                loading={overviewLoading}
                dataSource={overview.byModel}
                pagination={{ pageSize: 6, hideOnSinglePage: true }}
                scroll={{ x: 560 }}
                locale={{
                  emptyText: (
                    <TableEmpty title="Chưa có lịch hẹn theo dòng xe" hint="Lịch hẹn trong cửa sổ này sẽ được tổng hợp theo modelSlug." />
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
                    key: "completed",
                    align: "right",
                    width: 85,
                    render: (_value, row) => formatCount(row.byStatus.COMPLETED ?? 0),
                  },
                  {
                    title: "Đang làm",
                    key: "inService",
                    align: "right",
                    width: 85,
                    render: (_value, row) => formatCount(row.byStatus.IN_SERVICE ?? 0),
                  },
                  {
                    title: "Hủy",
                    key: "cancelled",
                    align: "right",
                    width: 65,
                    render: (_value, row) => formatCount(row.byStatus.CANCELLED ?? 0),
                  },
                ]}
              />
            </Card>
          </div>

          <Card
            title="Theo đại lý"
            size="small"
            extra={<Typography.Text type="secondary">{formatCount(overview.byDealer.length)} đại lý</Typography.Text>}
          >
            <Table<DealerBreakdownRow>
              size="small"
              rowKey="dealerId"
              loading={overviewLoading}
              dataSource={overview.byDealer}
              pagination={{ pageSize: 8, hideOnSinglePage: true }}
              scroll={{ x: 960 }}
              locale={{
                emptyText: (
                  <TableEmpty title="Chưa có lịch hẹn trong cửa sổ này" hint="Thử đổi khoảng thời gian hoặc bộ lọc đại lý." />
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
                  title: "Hoàn tất",
                  dataIndex: "completed",
                  align: "right",
                  width: 85,
                  render: (value: number) => formatCount(value),
                },
                {
                  title: "Đang làm",
                  dataIndex: "inProgress",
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
                  title: "Quá hạn",
                  dataIndex: "overdueCount",
                  align: "right",
                  width: 85,
                  render: (value: number) => (
                    <span className={value > 0 ? "font-semibold text-red-600" : ""}>{formatCount(value)}</span>
                  ),
                },
                {
                  title: "Tỷ lệ hoàn tất",
                  dataIndex: "completionRateBps",
                  align: "right",
                  width: 115,
                  render: (value: number) => <span className="tabular-nums">{bpsPct(value)}</span>,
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

          <Card
            title="Lịch quá hạn"
            size="small"
            extra={
              <Typography.Text type="secondary">
                {overview.truncated.overdue
                  ? `Hiển thị ${overview.limits.overdue} lịch lâu nhất`
                  : `${formatCount(overview.overdue.length)} lịch`}
              </Typography.Text>
            }
          >
            <Table<OverdueItem>
              size="small"
              rowKey="id"
              loading={overviewLoading}
              dataSource={overview.overdue}
              pagination={{ pageSize: 10, hideOnSinglePage: true }}
              scroll={{ x: 900 }}
              locale={{
                emptyText: (
                  <TableEmpty title="Không có lịch quá hạn" hint="Mọi lịch hẹn đang chờ đều chưa quá giờ." />
                ),
              }}
              columns={[
                {
                  title: "Khách hàng",
                  dataIndex: "customerName",
                  render: (value: string) => <span className="font-semibold">{value}</span>,
                },
                {
                  title: "Xe",
                  key: "vehicle",
                  render: (_value, row) => (
                    <div>
                      <div className="font-mono font-semibold">{row.vehiclePlate}</div>
                      <div className="text-[11px] text-slate-500">{row.modelSlug}</div>
                    </div>
                  ),
                },
                {
                  title: "Dịch vụ",
                  dataIndex: "serviceType",
                  render: (value: string) => serviceTypeLabelVi(value),
                },
                { title: "Đại lý", dataIndex: "dealerName" },
                {
                  title: "Giờ hẹn",
                  dataIndex: "scheduledAt",
                  width: 150,
                  render: (value: string) => shortDateTimeVi(value),
                },
                {
                  title: "Khung giờ",
                  key: "slot",
                  width: 150,
                  render: (_value, row) => `${formatServiceDayVi(row.slot.date)} · ${row.slot.startTime}`,
                },
                {
                  title: "Quá hạn",
                  dataIndex: "minutesOverdue",
                  align: "right",
                  width: 120,
                  render: (value: number) => <span className="font-semibold text-red-600">{overdueLabel(value)}</span>,
                },
                {
                  title: "Trạng thái",
                  dataIndex: "status",
                  width: 140,
                  render: (value: string) => <ServiceStatusChip status={value} />,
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
              pagination={{ pageSize: 10, hideOnSinglePage: true }}
              scroll={{ x: 900 }}
              locale={{
                emptyText: (
                  <TableEmpty title="Không có lịch trong 7 ngày tới" hint="Lịch hẹn mới sẽ xuất hiện khi khách đặt." />
                ),
              }}
              columns={[
                {
                  title: "Khách hàng",
                  dataIndex: "customerName",
                  render: (value: string) => <span className="font-semibold">{value}</span>,
                },
                {
                  title: "Xe",
                  key: "vehicle",
                  render: (_value, row) => (
                    <div>
                      <div className="font-mono font-semibold">{row.vehiclePlate}</div>
                      <div className="text-[11px] text-slate-500">{row.modelSlug}</div>
                    </div>
                  ),
                },
                {
                  title: "Dịch vụ",
                  dataIndex: "serviceType",
                  render: (value: string) => serviceTypeLabelVi(value),
                },
                { title: "Đại lý", dataIndex: "dealerName" },
                {
                  title: "Giờ hẹn",
                  dataIndex: "scheduledAt",
                  width: 150,
                  render: (value: string) => shortDateTimeVi(value),
                },
                {
                  title: "Khung giờ",
                  key: "slot",
                  width: 150,
                  render: (_value, row) => `${formatServiceDayVi(row.slot.date)} · ${row.slot.startTime}`,
                },
                {
                  title: "Trạng thái",
                  dataIndex: "status",
                  width: 140,
                  render: (value: string) => <ServiceStatusChip status={value} />,
                },
              ]}
            />
          </Card>
        </>
      ) : null}

      <Card
        title="Lịch hẹn"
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
        <Table<ServiceBookingRow>
          size="small"
          rowKey="id"
          loading={bookingsLoading}
          dataSource={bookings?.data ?? []}
          scroll={{ x: 1080 }}
          locale={{
            emptyText: (
              <TableEmpty title="Chưa có lịch hẹn" hint="Thử xóa bộ lọc trạng thái hoặc chọn đại lý khác." />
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
            {
              title: "Xe",
              key: "vehicle",
              render: (_value, row) => (
                <div>
                  <div className="font-mono font-semibold">{row.vehiclePlate}</div>
                  <div className="text-[11px] text-slate-500">{row.modelSlug}</div>
                </div>
              ),
            },
            {
              title: "Dịch vụ",
              key: "serviceType",
              render: (_value, row) => (
                <div>
                  <span>{serviceTypeLabelVi(row.serviceType)}</span>
                  {row.note ? (
                    <div className="max-w-56 truncate text-[11px] text-slate-500" title={row.note}>
                      Ghi chú: {row.note}
                    </div>
                  ) : null}
                </div>
              ),
            },
            { title: "Đại lý", dataIndex: "dealerName" },
            {
              title: "Giờ hẹn",
              dataIndex: "scheduledAt",
              width: 150,
              render: (value: string) => shortDateTimeVi(value),
            },
            {
              title: "Khung giờ",
              key: "slot",
              width: 150,
              render: (_value, row) => `${formatServiceDayVi(row.slot.date)} · ${row.slot.startTime}`,
            },
            {
              title: "Trạng thái",
              dataIndex: "status",
              width: 140,
              render: (value: string) => <ServiceStatusChip status={value} />,
            },
            {
              title: "Thao tác",
              key: "actions",
              width: 130,
              render: (_value, row) => {
                if (!row.allowedActions || row.allowedActions.length === 0) {
                  return <Typography.Text type="secondary">—</Typography.Text>;
                }
                return (
                  <Space size={6} wrap>
                    {row.allowedActions.map((action) => {
                      const meta = ACTION_META[action];
                      if (!meta) return null;
                      // Cancellation collects an operator reason in its own dialog.
                      if (action === "cancel") {
                        return (
                          <Button
                            key={action}
                            danger
                            size="small"
                            loading={busyId === row.id}
                            onClick={() => {
                              setCancelRow(row);
                              setCancelReason("");
                            }}
                          >
                            {meta.label}
                          </Button>
                        );
                      }
                      return (
                        <Popconfirm
                          key={action}
                          title={meta.confirmTitle}
                          okText={meta.label}
                          cancelText="Hủy"
                          onConfirm={() => void act(row, action)}
                        >
                          <Button type="primary" size="small" loading={busyId === row.id}>
                            {meta.label}
                          </Button>
                        </Popconfirm>
                      );
                    })}
                  </Space>
                );
              },
            },
          ]}
        />
      </Card>

      <Modal
        open={!!cancelRow}
        title={cancelRow ? `Huỷ lịch bảo dưỡng · ${cancelRow.vehiclePlate}` : "Huỷ lịch bảo dưỡng"}
        okText="Huỷ lịch"
        cancelText="Giữ lịch"
        okButtonProps={{ danger: true, disabled: cancelReason.trim().length < 3 }}
        confirmLoading={!!busyId}
        onOk={() => cancelRow && void cancelBooking(cancelRow, cancelReason)}
        onCancel={() => {
          setCancelRow(null);
          setCancelReason("");
        }}
      >
        <Form layout="vertical">
          <Form.Item label="Lý do huỷ" style={{ marginBottom: 0 }} extra="Khách hàng nhận được thông báo kèm lý do này.">
            <Input.TextArea
              aria-label="Lý do huỷ lịch bảo dưỡng"
              rows={3}
              maxLength={200}
              value={cancelReason}
              placeholder="Vd: Đại lý tạm đóng xưởng dịch vụ"
              onChange={(event) => setCancelReason(event.target.value)}
            />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
