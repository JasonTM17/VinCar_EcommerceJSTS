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
import { AdminAiInsightPanel } from "@/components/admin/AdminAiInsightPanel";
import {
  DonutChart,
  GroupedBarChart,
  KpiCard,
  RankingBar,
} from "@/components/admin/AdminStatCharts";
import { CHART_COLORS, bucketLabel, formatPercentVi } from "@/components/admin/AdminStatChartCore";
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

const STATUS_COLORS: Record<string, string> = {
  CONFIRMED: CHART_COLORS.blue,
  COMPLETED: CHART_COLORS.green,
  CANCELLED: CHART_COLORS.rose,
  NO_SHOW: CHART_COLORS.amber,
};

const DELIVERY_COLORS: Record<string, string> = {
  AT_DEALER: CHART_COLORS.blue,
  AT_HOME: CHART_COLORS.purple,
};

function bpsToPercent(bps: number | null | undefined): number {
  const value = Number(bps ?? 0);
  return Number.isFinite(value) ? Math.round((value / 100) * 10) / 10 : 0;
}

function utilizationColor(utilizationBps: number): string {
  if (utilizationBps > 10000) return CHART_COLORS.rose;
  if (utilizationBps < 3000) return CHART_COLORS.amber;
  return CHART_COLORS.green;
}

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

  const selectedDealerName = dealers.find((dealer) => dealer.id === dealerId)?.name;
  const aiContext = `Cửa sổ ${overview?.days ?? days} ngày · chuyển đổi ${overview?.conversionWindowDays ?? conversionWindowDays} ngày · ${selectedDealerName ?? "Tất cả đại lý"}`;
  const aiContextNote =
    "Tín hiệu AI tổng hợp theo cửa sổ 30 ngày gần nhất; bộ lọc lái thử hiện tại chỉ là ngữ cảnh cho câu hỏi.";
  const aiPrompts = [
    `Vì sao tỷ lệ chuyển đổi lái thử sang đơn hàng đang ở mức ${bpsPct(summary?.conversionRateBps)}?`,
    "Tỷ lệ hủy và khách vắng mặt nên được xử lý thế nào?",
    "Đại lý hoặc dòng xe nào chuyển đổi tốt nhất và kém nhất?",
    "Công suất khung giờ lái thử có đang lãng phí hoặc quá tải không?",
    "Agenda 7 ngày tới cần chuẩn bị những gì?",
    "GMV gắn attribution từ lái thử có đáng tin cậy không?",
  ];

  const statusDonut = STATUS_ORDER.map((key) => ({
    label: statusLabel(key),
    value: summary?.byStatus?.[key] ?? 0,
    color: STATUS_COLORS[key] ?? CHART_COLORS.slate,
    formatted: `${formatCount(summary?.byStatus?.[key] ?? 0)} lịch`,
  })).filter((item) => item.value > 0);
  const statusRanking = STATUS_ORDER.map((key) => ({
    label: statusLabel(key),
    value: summary?.byStatus?.[key] ?? 0,
    formatted: `${formatCount(summary?.byStatus?.[key] ?? 0)} lịch`,
    secondary: `${formatPercentVi(totalInWindow > 0 ? ((summary?.byStatus?.[key] ?? 0) / totalInWindow) * 100 : null, 1)} tổng lịch`,
    color: STATUS_COLORS[key] ?? CHART_COLORS.slate,
  }));
  const deliveryDonut = ["AT_DEALER", "AT_HOME"]
    .map((key) => ({
      label: deliveryLabel(key),
      value: summary?.byDeliveryMode?.[key] ?? 0,
      color: DELIVERY_COLORS[key] ?? CHART_COLORS.slate,
      formatted: `${formatCount(summary?.byDeliveryMode?.[key] ?? 0)} lịch`,
    }))
    .filter((item) => item.value > 0);
  const rateBuckets = ["Hoàn tất", "Chuyển đổi", "Hủy", "Vắng mặt", "Lấp đầy slot"];
  const rateValues = [
    bpsToPercent(summary?.completionRateBps),
    bpsToPercent(summary?.conversionRateBps),
    bpsToPercent(summary?.cancellationRateBps),
    bpsToPercent(summary?.noShowRateBps),
    bpsToPercent(summary?.slotCapacity?.utilizationBps),
  ];
  const rateSeries = [
    {
      label: "Tỷ lệ (%)",
      color: CHART_COLORS.blue,
      values: rateValues,
    },
  ];
  const dealerConversionRanking = [...(overview?.byDealer ?? [])]
    .sort((a, b) => b.conversionRateBps - a.conversionRateBps)
    .slice(0, 10)
    .map((dealer) => ({
      label: dealer.dealerName,
      value: dealer.completedBookings > 0 ? dealer.conversionRateBps : 0,
      formatted: dealer.completedBookings > 0 ? bpsPct(dealer.conversionRateBps) : "—",
      secondary: `${formatCount(dealer.convertedBookings)}/${formatCount(dealer.completedBookings)} lịch hoàn tất · ${formatCount(dealer.total)} tổng · GMV ${formatVnd(dealer.attributedGmvVnd)}`,
      color: dealer.completedBookings > 0 && dealer.conversionRateBps < 1000 ? CHART_COLORS.amber : CHART_COLORS.cyan,
    }));
  const modelConversionRanking = [...(overview?.byModel ?? [])]
    .sort((a, b) => b.conversionRateBps - a.conversionRateBps)
    .slice(0, 10)
    .map((model) => ({
      label: model.modelSlug,
      value: model.completedBookings > 0 ? model.conversionRateBps : 0,
      formatted: model.completedBookings > 0 ? bpsPct(model.conversionRateBps) : "—",
      secondary: `${formatCount(model.convertedBookings)}/${formatCount(model.completedBookings)} lịch hoàn tất · ${formatCount(model.total)} tổng · GMV ${formatVnd(model.attributedGmvVnd)}`,
      color: model.completedBookings > 0 && model.conversionRateBps < 1000 ? CHART_COLORS.amber : CHART_COLORS.cyan,
    }));
  const slotUtilizationRanking = [...(overview?.byDealer ?? [])]
    .filter((dealer) => dealer.slotCapacity && dealer.slotCapacity.capacity > 0)
    .sort((a, b) => b.slotCapacity.utilizationBps - a.slotCapacity.utilizationBps)
    .slice(0, 10)
    .map((dealer) => ({
      label: dealer.dealerName,
      value: dealer.slotCapacity.utilizationBps,
      formatted: bpsPct(dealer.slotCapacity.utilizationBps),
      secondary: `${formatCount(dealer.slotCapacity.booked)}/${formatCount(dealer.slotCapacity.capacity)} lượt · còn ${formatCount(dealer.slotCapacity.openCapacity)} · ${dealer.province || "—"}`,
      color: utilizationColor(dealer.slotCapacity.utilizationBps),
    }));
  const upcomingByDate = new Map<string, number>();
  for (const item of overview?.upcoming ?? []) {
    const dateKey = item.slot?.date;
    if (!dateKey) continue;
    upcomingByDate.set(dateKey, (upcomingByDate.get(dateKey) ?? 0) + 1);
  }
  const upcomingAgendaBuckets = [...upcomingByDate.keys()].sort();
  const upcomingAgendaSeries = [
    {
      label: "Lịch hẹn",
      color: CHART_COLORS.blue,
      values: upcomingAgendaBuckets.map((dateKey) => upcomingByDate.get(dateKey) ?? 0),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Typography.Title level={2} style={{ margin: 0 }}>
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
          title={combinedError}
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
              title={alert.message}
            />
          ))}
        </div>
      ) : null}

      <AdminAiInsightPanel
        role="ADMIN"
        title="Phân tích bằng AI · Vận hành lái thử"
        context={aiContext}
        contextNote={aiContextNote}
        prompts={aiPrompts}
        placeholder="Hỏi về phễu lái thử, chuyển đổi, hủy/vắng mặt, công suất slot hoặc đại lý…"
      />

      {!overview && overviewLoading ? (
        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 2xl:grid-cols-8" aria-hidden="true">
          {Array.from({ length: 8 }, (_, index) => (
            <KpiCard key={index} title="" value="" loading />
          ))}
        </section>
      ) : overview && summary ? (
        <>
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 2xl:grid-cols-8" aria-label="Chỉ số vận hành lái thử">
            <KpiCard
              title="Lịch lái thử"
              value={formatCount(summary.totalBookings)}
              meta={`${overview.days} ngày qua`}
              deltaHint={`Hôm nay ${formatCount(summary.todayCount)} · xác nhận ${formatCount(summary.futureConfirmedCount)}`}
            />
            <KpiCard
              title="Hoàn tất"
              value={formatCount(summary.byStatus.COMPLETED ?? 0)}
              meta={`${formatCount(summary.byStatus.CONFIRMED ?? 0)} xác nhận · ${formatCount(summary.byStatus.CANCELLED ?? 0)} hủy · ${formatCount(summary.noShowCount ?? 0)} vắng mặt`}
              deltaHint={`Hoàn tất ${bpsPct(summary.completionRateBps)}`}
            />
            <KpiCard
              title="Tỷ lệ hủy"
              value={bpsPct(summary.cancellationRateBps)}
              meta={`Hoàn tất ${bpsPct(summary.completionRateBps)}`}
              deltaHint={`${formatCount(summary.byStatus.CANCELLED ?? 0)} lịch đã hủy`}
            />
            <KpiCard
              title="Vắng mặt"
              value={formatCount(summary.noShowCount ?? 0)}
              meta={`Tỷ lệ ${bpsPct(summary.noShowRateBps)}`}
              deltaHint={`Trong ${formatCount(summary.totalBookings)} lịch`}
            />
            <KpiCard
              title="Sắp tới 7 ngày"
              value={formatCount(summary.upcoming7dCount)}
              meta={`Hôm nay ${formatCount(summary.todayCount)} · xác nhận ${formatCount(summary.futureConfirmedCount)}`}
              deltaHint={`${formatCount(summary.futureConfirmedCount)} lịch đã xác nhận`}
            />
            <KpiCard
              title="Công suất slot"
              value={bpsPct(summary.slotCapacity.utilizationBps)}
              meta={
                summary.slotCapacity.capacity > 0
                  ? `${formatCount(summary.slotCapacity.booked)}/${formatCount(summary.slotCapacity.capacity)} lượt · ${overview.days} ngày tới`
                  : `${overview.days} ngày tới · chưa có khung giờ`
              }
              deltaHint={
                summary.slotCapacity.capacity > 0
                  ? `Còn ${formatCount(summary.slotCapacity.openCapacity)} lượt trống`
                  : "Chưa có khung giờ"
              }
            />
            <KpiCard
              title="Tỷ lệ chuyển đổi"
              value={bpsPct(summary.conversionRateBps)}
              meta={`${formatCount(summary.convertedBookings)}/${formatCount(summary.completedBookings)} lịch hoàn tất${
                overview.truncated.completedBookings ? " · rút gọn" : ""
              }`}
              deltaHint={`Cửa sổ chuyển đổi ${overview.conversionWindowDays} ngày`}
            />
            <KpiCard
              title="GMV gắn attribution"
              value={formatVnd(summary.attributedGmvVnd)}
              meta={`${formatCount(summary.attributedOrders)} đơn · TB ${formatVnd(summary.attributedAvgOrderValueVnd)}`}
              deltaHint={`${formatCount(summary.attributedOrders)} đơn gắn attribution`}
            />
          </section>

          <section className="grid gap-4 xl:grid-cols-2" aria-label="Biểu đồ phễu và tỷ lệ lái thử">
            <Card title="Phễu trạng thái & hình thức nhận xe" size="small">
              <div className="grid gap-5 lg:grid-cols-2">
                <div>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    Xếp hạng theo trạng thái
                  </Typography.Text>
                  <div className="mt-2">
                    <RankingBar
                      title="Phễu trạng thái lái thử"
                      ariaLabel="Số lịch lái thử theo trạng thái"
                      items={statusRanking}
                      formatValue={(value) => `${formatCount(value)} lịch`}
                      showShare
                      shareTotal={totalInWindow}
                      emptyTitle="Chưa có lịch lái thử trong cửa sổ này"
                    />
                  </div>
                </div>
                <div>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    Cơ cấu trạng thái
                  </Typography.Text>
                  <div className="mt-2">
                    <DonutChart
                      title="Cơ cấu trạng thái lái thử"
                      ariaLabel="Phân bố trạng thái lịch lái thử"
                      data={statusDonut}
                      centerLabel="Lịch"
                      totalFormatted={`${formatCount(totalInWindow)} lịch`}
                      formatValue={(value) => `${formatCount(value)} lịch`}
                      emptyTitle="Chưa có lịch lái thử trong cửa sổ này"
                    />
                  </div>
                </div>
              </div>
              <div className="mt-5 border-t border-white/10 pt-5">
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  Hình thức nhận xe
                </Typography.Text>
                <div className="mt-3">
                  <DonutChart
                    title="Cơ cấu hình thức nhận xe"
                    ariaLabel="Phân bố hình thức nhận xe khi lái thử"
                    data={deliveryDonut}
                    centerLabel="Lịch"
                    totalFormatted={`${formatCount(totalByDeliveryMode)} lịch`}
                    formatValue={(value) => `${formatCount(value)} lịch`}
                    emptyTitle="Chưa có dữ liệu hình thức nhận xe"
                  />
                </div>
              </div>
            </Card>

            <Card title="Hiệu suất vận hành & chuyển đổi" size="small">
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                So sánh tỷ lệ hủy, vắng mặt, hoàn tất, chuyển đổi và lấp đầy slot (%)
              </Typography.Text>
              <div className="mt-3">
                <GroupedBarChart
                  title="Hiệu suất vận hành lái thử"
                  ariaLabel="Tỷ lệ hoàn tất, chuyển đổi, hủy, vắng mặt và lấp đầy slot"
                  buckets={rateBuckets}
                  series={rateSeries}
                  height={240}
                  formatValue={(value) => formatPercentVi(value, 1)}
                  formatBucket={(bucket) => bucket}
                  emptyTitle="Chưa có số liệu vận hành để hiển thị"
                />
              </div>
            </Card>
          </section>

          <section className="grid gap-4 xl:grid-cols-2" aria-label="Xếp hạng chuyển đổi và công suất slot">
            <Card title="Chuyển đổi theo đại lý & dòng xe" size="small">
              <div className="space-y-5">
                <div>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    Theo đại lý
                  </Typography.Text>
                  <div className="mt-2">
                    <RankingBar
                      title="Tỷ lệ chuyển đổi theo đại lý"
                      ariaLabel="Xếp hạng đại lý theo tỷ lệ chuyển đổi lái thử"
                      items={dealerConversionRanking}
                      formatValue={(value) => bpsPct(value)}
                      maxItems={8}
                      emptyTitle="Chưa có dữ liệu chuyển đổi theo đại lý"
                    />
                  </div>
                </div>
                <div className="border-t border-white/10 pt-5">
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    Theo dòng xe
                  </Typography.Text>
                  <div className="mt-2">
                    <RankingBar
                      title="Tỷ lệ chuyển đổi theo dòng xe"
                      ariaLabel="Xếp hạng dòng xe theo tỷ lệ chuyển đổi lái thử"
                      items={modelConversionRanking}
                      formatValue={(value) => bpsPct(value)}
                      maxItems={8}
                      emptyTitle="Chưa có dữ liệu chuyển đổi theo dòng xe"
                    />
                  </div>
                </div>
              </div>
            </Card>

            <Card title="Công suất khung giờ & agenda sắp tới" size="small">
              <div className="space-y-5">
                <div>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    Tỷ lệ lấp đầy slot theo đại lý
                  </Typography.Text>
                  <div className="mt-2">
                    <RankingBar
                      title="Lấp đầy khung giờ theo đại lý"
                      ariaLabel="Tỷ lệ lấp đầy khung giờ lái thử theo đại lý"
                      items={slotUtilizationRanking}
                      formatValue={(value) => bpsPct(value)}
                      maxItems={8}
                      emptyTitle="Chưa có khung giờ lái thử để tính công suất"
                    />
                  </div>
                </div>
                <div className="border-t border-white/10 pt-5">
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    Agenda sắp tới theo ngày
                  </Typography.Text>
                  <div className="mt-2">
                    <GroupedBarChart
                      title="Agenda lái thử sắp tới theo ngày"
                      ariaLabel="Số lịch lái thử sắp tới theo ngày"
                      buckets={upcomingAgendaBuckets}
                      series={upcomingAgendaSeries}
                      height={200}
                      formatValue={(value) => `${formatCount(value)} lịch`}
                      formatBucket={(bucket) => bucketLabel(bucket)}
                      emptyTitle="Không có lịch trong 7 ngày tới"
                    />
                  </div>
                </div>
              </div>
            </Card>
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
                  Hình thức nhận xe
                </Typography.Text>
                <div className="mt-2 space-y-3">
                  {["AT_DEALER", "AT_HOME"].map((key) => {
                    const count = summary.byDeliveryMode[key] ?? 0;
                    const share = totalByDeliveryMode > 0 ? Math.round((count / totalByDeliveryMode) * 100) : 0;
                    return (
                      <div key={key}>
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-medium text-slate-200">{deliveryLabel(key)}</span>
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
                      <span className="font-medium text-slate-200">{item.label}</span>
                      <span className="font-semibold tabular-nums text-white">{item.value}</span>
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
