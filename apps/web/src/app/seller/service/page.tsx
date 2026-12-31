"use client";
import {
  CalendarOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  FileTextOutlined,
  SearchOutlined,
  ToolOutlined,
  WarningOutlined,
} from "@ant-design/icons";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, App, Button, Card, Col, Input, Popconfirm, Row, Segmented, Skeleton, Space, Table, Tag, Typography } from "antd";
import type { TableColumnsType } from "antd";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { getDisplayVehicleName } from "@/lib/car-assets";
import { SellerGuard } from "@/app/seller/SellerGuard";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";
import {
  SERVICE_TYPE_META,
  SERVICE_TYPES,
  formatServiceDayVi,
  serviceDayKey,
  serviceSlotInstantMs,
  serviceStatusMeta,
  serviceTypeLabelVi,
  vietnamTodayKey,
} from "@/components/service/service-meta";
import { RoleStatsAiGate } from "@/components/consult/RoleStatsAiGate";
import { BarChart, DonutChart, HorizontalBarList, KpiCard } from "@/components/charts";
import type { HorizontalBarRow } from "@/components/charts";
import { CHART_PALETTE, CHART_SERIES_COLORS, compactCount, percentOf } from "@/lib/charts";
import {
  DealerScopeGate,
  isSellerScopeBlocked,
  buildSellingPath,
  count,
  sellerToken,
  shortId,
  useSellerDealerScope,
} from "@/app/seller/_shared";

const CONTROL_CLASS = "min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC]";

/** Row of GET /selling/service-bookings (slot + user embedded server-side). */
type SellerServiceBooking = {
  id: string;
  serviceType: string;
  vehiclePlate: string;
  modelSlug: string;
  scheduledAt: string;
  status: string;
  note?: string | null;
  createdAt: string;
  slot: { date: string; startTime: string };
  user: { id: string; name: string };
};

const STATUS_FILTERS: Array<{ value: string; label: string }> = [
  { value: "", label: "Tất cả" },
  { value: "BOOKED", label: "Đã đặt lịch" },
  { value: "CONFIRMED", label: "Đã xác nhận" },
  { value: "IN_SERVICE", label: "Đang bảo dưỡng" },
  { value: "COMPLETED", label: "Hoàn thành" },
  { value: "CANCELLED", label: "Đã hủy" },
];

const SERVICE_STATUS_CHART_COLORS: Record<string, string> = {
  BOOKED: CHART_PALETTE.amber,
  CONFIRMED: CHART_PALETTE.blue,
  IN_SERVICE: CHART_PALETTE.cyan,
  COMPLETED: CHART_PALETTE.emerald,
  CANCELLED: CHART_PALETTE.rose,
};

const SERVICE_TYPE_CHART_COLORS: Record<string, string> = {
  MAINTENANCE: CHART_PALETTE.blue,
  BATTERY_CHECK: CHART_PALETTE.emerald,
  SOFTWARE_UPDATE: CHART_PALETTE.violet,
  REPAIR_INSPECTION: CHART_PALETTE.amber,
  OTHER: CHART_PALETTE.slate,
};

const SERVICE_AI_PROMPTS = [
  "Lịch bảo dưỡng hôm nay và sắp tới cần lưu ý gì?",
  "Có lịch nào quá giờ hoặc chờ xác nhận không?",
  "Loại dịch vụ nào khách đặt nhiều nhất?",
  "Nên ưu tiên xử lý lịch nào trước?",
];

/**
 * The single legal forward edge for each status, mirroring the backend
 * transitions exactly: BOOKED→CONFIRMED (confirm), CONFIRMED→IN_SERVICE
 * (start), IN_SERVICE→COMPLETED (complete). No other action is offered.
 */
const TRANSITIONS: Record<string, { action: "confirm" | "start" | "complete"; label: string; confirmTitle: string }> = {
  BOOKED: {
    action: "confirm",
    label: "Xác nhận",
    confirmTitle: "Xác nhận lịch bảo dưỡng này?",
  },
  CONFIRMED: {
    action: "start",
    label: "Bắt đầu",
    confirmTitle: "Xe đã vào xưởng — bắt đầu bảo dưỡng?",
  },
  IN_SERVICE: {
    action: "complete",
    label: "Hoàn thành",
    confirmTitle: "Xác nhận đã hoàn thành bảo dưỡng xe này?",
  },
};

export default function SellerServicePage() {
  return (
    <SellerGuard>
      <SellerServiceContent />
    </SellerGuard>
  );
}

function SellerServiceContent() {
  const { message } = App.useApp();
  const scope = useSellerDealerScope();
  const scopeDealerId = scope.needsManagerScope ? scope.dealerId : undefined;

  const [status, setStatus] = useState("");
  const [searchText, setSearchText] = useState("");
  const [rows, setRows] = useState<SellerServiceBooking[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!scope.ready) return;
    setLoading(true);
    setError("");
    try {
      const list = await apiFetch<SellerServiceBooking[]>(
        buildSellingPath("/selling/service-bookings", scopeDealerId, status ? { status } : undefined),
        { token: sellerToken() },
      );
      setRows(Array.isArray(list) ? list : []);
    } catch (e) {
      setError(apiErrorMessageVi(e));
    } finally {
      setLoading(false);
    }
  }, [scope.ready, scopeDealerId, status]);

  useEffect(() => {
    void load();
  }, [load]);

  /**
   * Applies one staff transition. The row is replaced from the server response
   * so the table never invents state; a conflict (concurrent transition or an
   * illegal edge) reloads the agenda instead of pretending success.
   */
  async function transition(booking: SellerServiceBooking) {
    const edge = TRANSITIONS[booking.status];
    if (!edge) return;
    setBusyId(booking.id);
    try {
      const updated = await apiFetch<SellerServiceBooking>(
        buildSellingPath(`/selling/service-bookings/${booking.id}/${edge.action}`, scopeDealerId),
        { method: "PATCH", token: sellerToken() },
      );
      // The row is replaced from the server response; when a status filter is
      // active and the transition moves the row out of it, the row leaves the
      // view instead of silently violating the filter.
      setRows((current) =>
        current
          .map((row) => (row.id === booking.id ? { ...row, ...updated } : row))
          .filter((row) => !status || row.status === status),
      );
      message.success(`Đã cập nhật: ${serviceStatusMeta(updated.status).label}.`);
    } catch (e) {
      message.error(apiErrorMessageVi(e));
      void load();
    } finally {
      setBusyId(null);
    }
  }

  const filteredRows = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (row) =>
        row.id.toLowerCase().includes(q) ||
        row.user?.name?.toLowerCase().includes(q) ||
        row.vehiclePlate.toLowerCase().includes(q) ||
        row.modelSlug.toLowerCase().includes(q),
    );
  }, [rows, searchText]);

  const summary = useMemo(() => {
    const todayKey = vietnamTodayKey();
    const now = Date.now();
    let today = 0;
    let upcoming = 0;
    let overdue = 0;
    let awaitingConfirm = 0;
    let inService = 0;
    for (const row of rows) {
      if (serviceDayKey(row.slot?.date ?? "") === todayKey) today += 1;
      if (row.status === "BOOKED") awaitingConfirm += 1;
      if (row.status === "IN_SERVICE") inService += 1;
      const instant = serviceSlotInstantMs(row.slot?.date ?? "", row.slot?.startTime ?? "");
      if (Number.isFinite(instant)) {
        if (
          (row.status === "BOOKED" || row.status === "CONFIRMED" || row.status === "IN_SERVICE") &&
          instant >= now
        ) {
          upcoming += 1;
        }
        if ((row.status === "BOOKED" || row.status === "CONFIRMED") && instant < now) {
          overdue += 1;
        }
      }
    }
    return { total: rows.length, today, upcoming, overdue, awaitingConfirm, inService };
  }, [rows]);

  const statusRows = useMemo(() => {
    const order = STATUS_FILTERS.filter((item) => item.value).map((item) => item.value);
    const counts = new Map<string, number>(order.map((key) => [key, 0]));
    for (const row of rows) {
      const key = row.status || "UNKNOWN";
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return [...counts.entries()].map(([key, value]) => ({
      status: key,
      label: serviceStatusMeta(key).label,
      color: SERVICE_STATUS_CHART_COLORS[key] ?? CHART_PALETTE.slate,
      count: value,
    }));
  }, [rows]);

  const statusSlices = statusRows
    .filter((row) => row.count > 0)
    .map((row) => ({ label: row.label, value: row.count, color: row.color }));

  const typeRows: HorizontalBarRow[] = useMemo(() => {
    if (rows.length === 0) return [];
    const counts = new Map<string, number>();
    for (const row of rows) {
      const key = (SERVICE_TYPES as readonly string[]).includes(row.serviceType) ? row.serviceType : "OTHER";
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const keys: string[] = [
      ...SERVICE_TYPES,
      ...(counts.get("OTHER") ? ["OTHER"] : []),
    ];
    return keys.map((key) => {
      const value = counts.get(key) ?? 0;
      const label = key === "OTHER" ? "Dịch vụ khác" : (SERVICE_TYPE_META[key as keyof typeof SERVICE_TYPE_META]?.label ?? serviceTypeLabelVi(key));
      return {
        label,
        value,
        display: `${count(value)} lịch`,
        color: SERVICE_TYPE_CHART_COLORS[key] ?? CHART_PALETTE.slate,
        sharePct: percentOf(value, rows.length) ?? 0,
      };
    });
  }, [rows]);

  const dayChart = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of rows) {
      const key = serviceDayKey(row.slot?.date ?? "");
      if (/^\d{4}-\d{2}-\d{2}$/.test(key)) counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const keys = [...counts.keys()].sort().slice(0, 10);
    return {
      labels: keys.map((key) => formatServiceDayVi(key)),
      values: keys.map((key) => counts.get(key) ?? 0),
    };
  }, [rows]);

  const slotRows: HorizontalBarRow[] = useMemo(() => {
    if (rows.length === 0) return [];
    const counts = new Map<string, number>();
    for (const row of rows) {
      const key = row.slot?.startTime?.trim();
      if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return [...counts.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([slot, value], index) => ({
        label: slot,
        value,
        display: `${count(value)} lịch`,
        color: CHART_SERIES_COLORS[index % CHART_SERIES_COLORS.length],
        sharePct: percentOf(value, rows.length) ?? 0,
      }));
  }, [rows]);

  const columns: TableColumnsType<SellerServiceBooking> = [
    {
      title: "Mã lịch",
      dataIndex: "id",
      key: "id",
      render: (id: string) => <Typography.Text code>{shortId(id)}</Typography.Text>,
    },
    {
      title: "Khách hàng",
      key: "customer",
      render: (_value: unknown, row: SellerServiceBooking) => (
        <Typography.Text strong>{row.user?.name ?? "—"}</Typography.Text>
      ),
    },
    {
      title: "Xe",
      key: "vehicle",
      render: (_value: unknown, row: SellerServiceBooking) => (
        <div>
          <Typography.Text strong className="font-mono">
            {row.vehiclePlate}
          </Typography.Text>
          <div className="text-[11px] text-slate-500">
            {getDisplayVehicleName(row.modelSlug, row.modelSlug.toUpperCase())}
          </div>
        </div>
      ),
    },
    {
      title: "Dịch vụ",
      key: "serviceType",
      render: (_value: unknown, row: SellerServiceBooking) => (
        <div>
          <span>{serviceTypeLabelVi(row.serviceType)}</span>
          {row.note ? (
            <div className="text-[11px] text-slate-500 max-w-56 truncate" title={row.note}>
              Ghi chú: {row.note}
            </div>
          ) : null}
        </div>
      ),
    },
    {
      title: "Ngày hẹn",
      key: "date",
      render: (_value: unknown, row: SellerServiceBooking) => {
        const isToday = serviceDayKey(row.slot?.date ?? "") === vietnamTodayKey();
        return (
          <Space size={6}>
            <span>{formatServiceDayVi(row.slot?.date ?? "")}</span>
            {isToday ? <Tag color="cyan">Hôm nay</Tag> : null}
          </Space>
        );
      },
    },
    {
      title: "Khung giờ",
      key: "startTime",
      render: (_value: unknown, row: SellerServiceBooking) => (
        <Typography.Text strong>{row.slot?.startTime}</Typography.Text>
      ),
    },
    {
      title: "Trạng thái",
      dataIndex: "status",
      key: "status",
      render: (value: string) => {
        const meta = serviceStatusMeta(value);
        return <Tag color={meta.tagColor}>{meta.label}</Tag>;
      },
    },
    {
      title: "Thao tác",
      key: "actions",
      render: (_value: unknown, row: SellerServiceBooking) => {
        const edge = TRANSITIONS[row.status];
        if (!edge) return <Typography.Text type="secondary">—</Typography.Text>;
        return (
          <Popconfirm
            title={edge.confirmTitle}
            okText={edge.label}
            cancelText="Hủy"
            okButtonProps={{ className: CONTROL_CLASS }}
            cancelButtonProps={{ className: CONTROL_CLASS }}
            onConfirm={() => void transition(row)}
          >
            <Button type="primary" size="small" loading={busyId === row.id} className={CONTROL_CLASS}>
              {edge.label}
            </Button>
          </Popconfirm>
        );
      },
    },
  ];

  if (isSellerScopeBlocked(scope)) {
    return (
      <div className="space-y-6">
        <DealerScopeGate scope={scope} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Typography.Title level={2} style={{ marginTop: 0, marginBottom: 4 }}>
            Lịch bảo dưỡng &amp; dịch vụ xưởng
          </Typography.Title>
          <Typography.Text type="secondary">
            Lịch hẹn bảo dưỡng của khách từ hôm nay trở đi tại phòng trưng bày.
          </Typography.Text>
        </div>
      </div>

      <DealerScopeGate scope={scope} />

      {scope.ready && (
        <RoleStatsAiGate
          endpoint="/consult/seller"
          dealerId={scopeDealerId}
          title="Phân tích AI lịch bảo dưỡng"
          detail="Chỉ dùng lịch hẹn bảo dưỡng của phạm vi đại lý đang xem."
          prompts={SERVICE_AI_PROMPTS}
        />
      )}

      {error && (
        <Alert
          type="error"
          showIcon
          title={error}
          action={
            <Button size="small" className={CONTROL_CLASS} onClick={() => void load()}>
              Thử lại
            </Button>
          }
        />
      )}

      {loading ? (
        <section aria-label="Chỉ số lịch bảo dưỡng" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }, (_, index) => (
            <KpiCard key={index} label={`Đang tải chỉ số lịch hẹn ${index + 1}`} value="" loading deltaLabel="" />
          ))}
        </section>
      ) : (
        <>
          <section aria-label="Chỉ số lịch bảo dưỡng" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <KpiCard
              label="Tổng lịch hẹn"
              value={count(summary.total)}
              definition="Lịch trong danh sách đang tải (từ hôm nay trở đi)."
              deltaLabel=""
              tone="primary"
              icon={<CalendarOutlined />}
            />
            <KpiCard
              label="Sắp tới"
              value={count(summary.upcoming)}
              definition="Lịch đang hoạt động có giờ hẹn từ hiện tại trở đi."
              deltaLabel=""
              tone="success"
              icon={<CheckCircleOutlined />}
            />
            <KpiCard
              label="Quá giờ"
              value={count(summary.overdue)}
              definition="Lịch chờ xác nhận hoặc đã xác nhận nhưng đã qua giờ hẹn."
              deltaLabel=""
              tone={summary.overdue > 0 ? "danger" : "default"}
              icon={<WarningOutlined />}
            />
            <KpiCard
              label="Hôm nay"
              value={count(summary.today)}
              definition="Tất cả lịch hẹn trong ngày hôm nay (giờ Việt Nam)."
              deltaLabel=""
              icon={<ClockCircleOutlined />}
            />
            <KpiCard
              label="Chờ xác nhận"
              value={count(summary.awaitingConfirm)}
              definition="Lịch trạng thái BOOKED cần đại lý xác nhận."
              deltaLabel=""
              tone={summary.awaitingConfirm > 0 ? "warning" : "default"}
              icon={<FileTextOutlined />}
            />
            <KpiCard
              label="Đang bảo dưỡng"
              value={count(summary.inService)}
              definition="Lịch đã bắt đầu, chưa hoàn thành."
              deltaLabel=""
              icon={<ToolOutlined />}
            />
          </section>

          <Row gutter={[16, 16]}>
            <Col xs={24} lg={9}>
              <Card
                title="Cơ cấu trạng thái lịch hẹn"
                size="small"
                extra={<Typography.Text type="secondary">Theo bộ lọc hiện tại</Typography.Text>}
              >
                <DonutChart
                  slices={statusSlices}
                  centerValue={count(summary.total)}
                  centerLabel="lịch"
                  valueFormatter={(value) => `${count(value)} lịch`}
                  ariaLabel="Cơ cấu trạng thái lịch bảo dưỡng"
                  emptyTitle="Chưa có lịch bảo dưỡng nào để hiển thị cơ cấu."
                />
              </Card>
            </Col>
            <Col xs={24} lg={15}>
              <Card
                title="Lịch hẹn theo ngày"
                size="small"
                extra={<Typography.Text type="secondary">10 ngày gần nhất</Typography.Text>}
              >
                <BarChart
                  categories={dayChart.labels}
                  height={240}
                  valueFormatter={(value) => `${count(value)} lịch`}
                  axisFormatter={compactCount}
                  ariaLabel="Số lượng lịch bảo dưỡng theo ngày hẹn"
                  emptyTitle="Chưa có lịch bảo dưỡng nào để hiển thị theo ngày."
                  series={[{ label: "Số lịch", color: CHART_PALETTE.blue, values: dayChart.values }]}
                />
              </Card>
            </Col>
          </Row>

          <Row gutter={[16, 16]}>
            <Col xs={24} lg={12}>
              <Card title="Cơ cấu loại dịch vụ" size="small">
                <HorizontalBarList
                  rows={typeRows}
                  maxValue={rows.length || undefined}
                  valueFormatter={(value) => `${count(value)} lịch`}
                  ariaLabel="Cơ cấu lịch bảo dưỡng theo loại dịch vụ"
                  emptyTitle="Chưa có lịch bảo dưỡng nào để hiển thị loại dịch vụ."
                />
              </Card>
            </Col>
            <Col xs={24} lg={12}>
              <Card title="Khung giờ có nhiều lịch" size="small">
                <HorizontalBarList
                  rows={slotRows}
                  maxValue={rows.length || undefined}
                  valueFormatter={(value) => `${count(value)} lịch`}
                  ariaLabel="Các khung giờ có nhiều lịch bảo dưỡng"
                  emptyTitle="Chưa có khung giờ nào được đặt."
                />
              </Card>
            </Col>
          </Row>
        </>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="max-w-full overflow-x-auto">
          <Segmented
            className={CONTROL_CLASS}
            options={STATUS_FILTERS}
            value={status}
            onChange={(value) => setStatus(String(value))}
            aria-label="Lọc lịch bảo dưỡng theo trạng thái"
          />
        </div>
        <Space>
          <Input.Search
            className={CONTROL_CLASS}
            enterButton={<><span className="sr-only">Tìm kiếm</span><SearchOutlined aria-hidden="true" /></>}
            allowClear
            placeholder="Tìm khách hàng, biển số hoặc mã lịch..."
            aria-label="Tìm kiếm lịch bảo dưỡng"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            style={{ width: 260 }}
          />
        </Space>
      </div>

      <Card>
        <Table<SellerServiceBooking>
          rowKey="id"
          columns={columns}
          dataSource={loading ? [] : filteredRows}
          scroll={{ x: 860 }}
          locale={{
            emptyText: loading ? (
              <div aria-busy="true" aria-label="Đang tải lịch bảo dưỡng">
                <Skeleton active title={false} paragraph={{ rows: 6 }} />
              </div>
            ) : error ? (
              <TableEmpty title="Không tải được lịch bảo dưỡng." hint="Kiểm tra kết nối và thử lại." />
            ) : rows.length > 0 && filteredRows.length === 0 ? (
              <TableEmpty
                title="Không có lịch phù hợp bộ lọc."
                hint="Thử từ khóa khác hoặc chọn lại trạng thái."
              />
            ) : (
              <TableEmpty
                title="Chưa có lịch bảo dưỡng nào sắp tới."
                hint="Lịch hẹn mới của khách hàng sẽ xuất hiện tại đây."
              />
            ),
          }}
        />
      </Card>
    </div>
  );
}
