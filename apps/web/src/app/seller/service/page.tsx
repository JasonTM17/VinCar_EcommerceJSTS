"use client";
import { SearchOutlined } from "@ant-design/icons";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, App, Button, Card, Col, Input, Popconfirm, Row, Segmented, Skeleton, Space, Statistic, Table, Tag, Typography } from "antd";
import type { TableColumnsType } from "antd";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { getDisplayVehicleName } from "@/lib/car-assets";
import { SellerGuard } from "@/app/seller/SellerGuard";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";
import {
  formatServiceDayVi,
  serviceDayKey,
  serviceStatusMeta,
  serviceTypeLabelVi,
  vietnamTodayKey,
} from "@/components/service/service-meta";
import {
  DealerScopeGate,
  isSellerScopeBlocked,
  buildSellingPath,
  count,
  sellerToken,
  shortId,
  useSellerDealerScope,
} from "@/app/seller/_shared";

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
    let today = 0;
    let awaitingConfirm = 0;
    let inService = 0;
    for (const row of rows) {
      if (serviceDayKey(row.slot?.date ?? "") === todayKey) today += 1;
      if (row.status === "BOOKED") awaitingConfirm += 1;
      if (row.status === "IN_SERVICE") inService += 1;
    }
    return { total: rows.length, today, awaitingConfirm, inService };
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
            onConfirm={() => void transition(row)}
          >
            <Button type="primary" size="small" loading={busyId === row.id}>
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

      {error && (
        <Alert
          type="error"
          showIcon
          title={error}
          action={
            <Button size="small" onClick={() => void load()}>
              Thử lại
            </Button>
          }
        />
      )}

      {!loading && (
        <Row gutter={[16, 16]}>
          <Col xs={12} md={6}>
            <Card size="small">
              <Statistic title="Lịch hẹn sắp tới" value={count(summary.total)} />
            </Card>
          </Col>
          <Col xs={12} md={6}>
            <Card size="small">
              <Statistic title="Hôm nay" value={count(summary.today)} />
            </Card>
          </Col>
          <Col xs={12} md={6}>
            <Card size="small">
              <Statistic title="Chờ xác nhận" value={count(summary.awaitingConfirm)} />
            </Card>
          </Col>
          <Col xs={12} md={6}>
            <Card size="small">
              <Statistic title="Đang bảo dưỡng" value={count(summary.inService)} />
            </Card>
          </Col>
        </Row>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="max-w-full overflow-x-auto">
          <Segmented
            options={STATUS_FILTERS}
            value={status}
            onChange={(value) => setStatus(String(value))}
            aria-label="Lọc lịch bảo dưỡng theo trạng thái"
          />
        </div>
        <Space>
          <Input.Search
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
