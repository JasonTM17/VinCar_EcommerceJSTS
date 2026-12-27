"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, App, Button, Card, Form, Input, Modal, Popconfirm, Select, Space, Table, Typography } from "antd";
import type { TableProps } from "antd";
import { PlusOutlined, SendOutlined } from "@ant-design/icons";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";
import { CockpitKpiCard as KpiCard } from "@/components/admin/cockpit/CockpitKpiCard";
import { StatusDotChip } from "@/components/admin/cockpit/StatusDotChip";

type Analytics = {
  orders: { total: number; byStatus: Record<string, number>; conversionRate: number; cancelled: number };
  money: { depositsCollectedVnd: string; refundsPendingVnd: string };
  testDrives: { total: number; byStatus: Record<string, number> };
};
type Dealer = { id: string; name: string };
type Vehicle = { id: string; name: string; trims: { id: string; name: string }[] };
type Unit = {
  id: string;
  vin: string | null;
  status: string;
  dealerId: string;
  modelId: string;
  trimId?: string | null;
  model?: { name: string } | null;
  trim?: { name: string } | null;
  createdAt: string;
};
type Reservation = {
  id: string;
  status: string;
  orderId: string;
  vehicleUnitId: string | null;
  expiresAt: string;
  createdAt: string;
};
type OutboxEvent = {
  id: string;
  type: string;
  status: string;
  attempts: number;
  createdAt: string;
  processedAt: string | null;
};

const vnd = (value: string) => `${Number(value).toLocaleString("vi-VN")} ₫`;
const token = () => localStorage.getItem(STORAGE_KEYS.token);

const OUTBOX_EVENT_LABELS: Record<string, string> = {
  ORDER_CANCELLED: "Đơn hàng bị hủy",
  ORDER_CREATED: "Đơn hàng mới",
  PAYMENT_SUCCEEDED: "Thanh toán thành công",
  REFUND_PROCESSED: "Hoàn tiền đã xử lý",
  REFUND_REJECTED: "Hoàn tiền bị từ chối",
  REFUND_REQUESTED: "Yêu cầu hoàn tiền",
  TEST_DRIVE_BOOKED: "Lịch lái thử mới",
};

const outboxEventLabel = (type: string) => OUTBOX_EVENT_LABELS[type] ?? type;

export default function AdminOperations() {
  const { message } = App.useApp();
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [units, setUnits] = useState<Unit[]>([]);
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [outbox, setOutbox] = useState<OutboxEvent[]>([]);
  const [outboxError, setOutboxError] = useState("");
  const [dealers, setDealers] = useState<Dealer[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [dispatchBusy, setDispatchBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const [showAddUnit, setShowAddUnit] = useState(false);
  const [unitDealerId, setUnitDealerId] = useState("");
  const [unitModelId, setUnitModelId] = useState("");
  const [unitTrimId, setUnitTrimId] = useState("");
  const [unitVin, setUnitVin] = useState("");
  const [unitStatus, setUnitStatus] = useState("IN_STOCK");
  const [createBusy, setCreateBusy] = useState(false);

  const load = useCallback(async () => {
    setError("");
    setOutboxError("");
    try {
      const auth = { token: token() };
      const [a, u, r, o, d, v] = await Promise.all([
        apiFetch<Analytics>("/admin/analytics", auth),
        apiFetch<Unit[]>("/admin/inventory", auth),
        apiFetch<Reservation[]>("/admin/inventory/reservations", auth),
        apiFetch<OutboxEvent[]>("/admin/outbox", auth).catch((err) => {
          setOutboxError(apiErrorMessageVi(err));
          return [] as OutboxEvent[];
        }),
        apiFetch<Dealer[]>("/dealers"),
        apiFetch<{ data: Vehicle[] }>("/vehicles?limit=50"),
      ]);
      setAnalytics(a);
      setUnits(Array.isArray(u) ? u : []);
      setReservations(Array.isArray(r) ? r : []);
      setOutbox(Array.isArray(o) ? o : []);
      const dList = Array.isArray(d) ? d : [];
      setDealers(dList);
      if (dList.length > 0 && !unitDealerId) setUnitDealerId(dList[0].id);
      const vList = Array.isArray(v?.data) ? v.data : [];
      setVehicles(vList);
      if (vList.length > 0 && !unitModelId) {
        setUnitModelId(vList[0].id);
        setUnitTrimId(vList[0].trims?.[0]?.id ?? "");
      }
    } catch (e) {
      setError(apiErrorMessageVi(e));
    } finally {
      setLoaded(true);
    }
  }, [unitDealerId, unitModelId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function releaseExpired() {
    setBusy(true);
    setError("");
    try {
      const result = await apiFetch<{ released: number; remaining?: number }>("/admin/inventory/release-expired", {
        method: "POST",
        token: token(),
      });
      const backlog = typeof result.remaining === "number" && result.remaining > 0 ? ` Còn ${result.remaining} lượt chờ lượt quét sau.` : "";
      void message.success(`Đã giải phóng ${result.released} lượt giữ chỗ hết hạn.${backlog}`);
      await load();
    } catch (e) {
      const msg = apiErrorMessageVi(e);
      setError(msg);
      void message.error(msg);
    } finally {
      setBusy(false);
    }
  }

  async function dispatchOutbox() {
    setDispatchBusy(true);
    try {
      const result = await apiFetch<{ pending: number; processed: number }>("/admin/outbox/dispatch", {
        method: "POST",
        token: token(),
      });
      void message.success(`Đã xử lý ${result.processed}/${result.pending} sự kiện trong hàng đợi.`);
      await load();
    } catch (e) {
      void message.error(apiErrorMessageVi(e));
    } finally {
      setDispatchBusy(false);
    }
  }

  async function createUnit() {
    if (!unitDealerId || !unitModelId) {
      void message.warning("Vui lòng chọn đại lý và dòng xe.");
      return;
    }
    setCreateBusy(true);
    try {
      await apiFetch("/admin/inventory/vehicle-units", {
        method: "POST",
        token: token(),
        body: JSON.stringify({
          dealerId: unitDealerId,
          modelId: unitModelId,
          ...(unitTrimId ? { trimId: unitTrimId } : {}),
          ...(unitVin.trim() ? { vin: unitVin.trim() } : {}),
          status: unitStatus,
        }),
      });
      void message.success("Đã nhập thêm xe vào kho.");
      setUnitVin("");
      setShowAddUnit(false);
      await load();
    } catch (e) {
      void message.error(apiErrorMessageVi(e));
    } finally {
      setCreateBusy(false);
    }
  }

  const dealerNameById = new Map(dealers.map((d) => [d.id, d.name]));
  const selectedVehicle = vehicles.find((v) => v.id === unitModelId);

  const cards = analytics
    ? [
        ["Tổng đơn", String(analytics.orders.total)],
        ["Đã cọc", String(analytics.orders.byStatus.DEPOSIT_PAID ?? 0)],
        ["Tiền cọc", vnd(analytics.money.depositsCollectedVnd)],
        ["Chờ hoàn", vnd(analytics.money.refundsPendingVnd)],
        ["Lái thử", String(analytics.testDrives.total)],
        ["Tỉ lệ chuyển đổi", `${analytics.orders.conversionRate.toLocaleString("vi-VN", { maximumFractionDigits: 2 })}%`],
      ]
    : [];

  const reservationColumns: TableProps<Reservation>["columns"] = [
    {
      title: "Mã giữ chỗ",
      dataIndex: "id",
      render: (value: string) => <span className="font-mono text-xs">{value.slice(-8)}</span>,
    },
    {
      title: "Đơn hàng",
      dataIndex: "orderId",
      render: (value: string) => <span className="font-mono text-xs">{value.slice(-8)}</span>,
    },
    {
      title: "Mã xe",
      dataIndex: "vehicleUnitId",
      render: (value: string | null) => <span className="font-mono text-xs">{value?.slice(-8) ?? "—"}</span>,
    },
    { title: "Trạng thái", dataIndex: "status", render: (value: string) => <StatusDotChip status={value} /> },
    {
      title: "Hết hạn",
      dataIndex: "expiresAt",
      render: (value: string) => <span className="text-xs">{new Date(value).toLocaleString("vi-VN")}</span>,
    },
  ];

  const unitColumns: TableProps<Unit>["columns"] = [
    {
      title: "Mã xe",
      dataIndex: "id",
      render: (value: string) => <span className="font-mono text-xs">{value.slice(-8)}</span>,
    },
    {
      title: "Số khung (VIN)",
      dataIndex: "vin",
      render: (value: string | null) => <span className="font-mono text-xs">{value ?? "Chờ gán VIN"}</span>,
    },
    {
      title: "Đại lý",
      dataIndex: "dealerId",
      render: (value: string) => dealerNameById.get(value) ?? <span className="font-mono text-xs">{value}</span>,
    },
    {
      title: "Dòng xe & Phiên bản",
      render: (_, u) => (
        <Space orientation="vertical" size={0}>
          <span className="font-medium">{u.model?.name ?? u.modelId.slice(-8)}</span>
          {u.trim?.name && (
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {u.trim.name}
            </Typography.Text>
          )}
        </Space>
      ),
    },
    { title: "Trạng thái", dataIndex: "status", render: (value: string) => <StatusDotChip status={value} /> },
  ];

  const outboxColumns: TableProps<OutboxEvent>["columns"] = [
    { title: "Loại sự kiện", dataIndex: "type", render: (v: string) => <span className="text-xs" title={v}>{outboxEventLabel(v)}</span> },
    { title: "Trạng thái", dataIndex: "status", render: (v: string) => <StatusDotChip status={v} /> },
    { title: "Số lần thử", dataIndex: "attempts" },
    {
      title: "Tạo lúc",
      dataIndex: "createdAt",
      render: (v: string) => <span className="text-xs">{new Date(v).toLocaleString("vi-VN")}</span>,
    },
    {
      title: "Hoàn tất",
      dataIndex: "processedAt",
      render: (v: string | null) =>
        v ? <span className="text-xs">{new Date(v).toLocaleString("vi-VN")}</span> : <Typography.Text type="secondary">—</Typography.Text>,
    },
  ];

  return (
    <div className="space-y-6">
      {error && <Alert type="error" showIcon title={error} />}
      <Typography.Title level={2} style={{ marginTop: 0, marginBottom: 0 }}>
        Vận hành &amp; Tồn kho
      </Typography.Title>
      {!loaded ? (
        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-6" aria-hidden="true">
          {Array.from({ length: 6 }, (_, i) => (
            <KpiCard key={i} title="" value="" loading />
          ))}
        </section>
      ) : (
        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-6">
          {cards.map(([label, value]) => (
            <KpiCard key={label} title={label} value={value} />
          ))}
        </section>
      )}

      <Card
        title="Giữ chỗ tồn kho"
        extra={
          <Space wrap>
            <Typography.Text type="secondary">
              {loaded ? `${reservations.length} lượt giữ chỗ gần nhất` : "Đang tải dữ liệu…"}
            </Typography.Text>
            <Popconfirm
              title="Giải phóng các lượt giữ chỗ đã quá hạn?"
              okText="Giải phóng"
              cancelText="Hủy"
              onConfirm={() => releaseExpired()}
            >
              <Button type="primary" loading={busy} title="Giải phóng các lượt giữ chỗ đã quá hạn">
                Giải phóng hết hạn
              </Button>
            </Popconfirm>
          </Space>
        }
      >
        <Table<Reservation>
          size="middle"
          rowKey="id"
          loading={!loaded}
          pagination={{ pageSize: 10, hideOnSinglePage: true }}
          scroll={{ x: 680 }}
          locale={{
            emptyText: (
              <TableEmpty
                title="Chưa có lượt giữ chỗ nào"
                hint="Lượt giữ chỗ được tạo tự động khi khách hàng đặt cọc xe."
              />
            ),
          }}
          columns={reservationColumns}
          dataSource={reservations.slice(0, 20)}
        />
      </Card>

      <Card
        title="Kho xe đại lý"
        extra={
          <Space wrap>
            <Typography.Text type="secondary">
              {loaded
                ? units.length >= 500
                  ? "500 xe gần nhất (còn bản ghi cũ hơn)"
                  : `${units.length} xe trong kho`
                : "Đang tải dữ liệu…"}
            </Typography.Text>
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setShowAddUnit(true)}>
              Nhập xe vào kho
            </Button>
          </Space>
        }
      >
        <Table<Unit>
          size="middle"
          rowKey="id"
          loading={!loaded}
          pagination={{ pageSize: 10, hideOnSinglePage: true }}
          scroll={{ x: 680 }}
          locale={{
            emptyText: (
              <TableEmpty
                title="Chưa có xe nào trong kho"
                hint="Nhấn “Nhập xe vào kho” để bổ sung xe có sẵn cho showroom."
              />
            ),
          }}
          columns={unitColumns}
          dataSource={units}
        />
      </Card>

      <Card
        title="Hàng đợi sự kiện"
        extra={
          <Space wrap>
            <Typography.Text type="secondary">
              {loaded ? `${outbox.filter((e) => e.status === "PENDING").length} chờ xử lý` : "Đang tải…"}
            </Typography.Text>
            <Button icon={<SendOutlined />} loading={dispatchBusy} onClick={() => void dispatchOutbox()}>
              Xử lý ngay
            </Button>
          </Space>
        }
      >
        {outboxError && (
          <Alert
            type="error"
            showIcon
            title="Không tải được hàng đợi sự kiện."
            description={outboxError}
            action={
              <Button size="small" onClick={() => void load()}>
                Thử lại
              </Button>
            }
            style={{ marginBottom: 12 }}
          />
        )}
        <Table<OutboxEvent>
          size="middle"
          rowKey="id"
          loading={!loaded}
          pagination={{ pageSize: 8, hideOnSinglePage: true }}
          scroll={{ x: 640 }}
          locale={{
            emptyText: outboxError ? (
              <TableEmpty title="Chưa thể hiển thị hàng đợi do lỗi tải dữ liệu." hint="Nhấn “Thử lại” để tải lại hàng đợi sự kiện." />
            ) : (
              <TableEmpty title="Hàng đợi trống" hint="Các sự kiện thông báo đơn hàng & hoàn tiền sẽ hiển thị tại đây." />
            ),
          }}
          columns={outboxColumns}
          dataSource={outbox.slice(0, 20)}
        />
      </Card>

      <Modal
        open={showAddUnit}
        title="Nhập xe mới vào kho"
        okText="Thêm xe"
        cancelText="Hủy"
        confirmLoading={createBusy}
        onOk={() => void createUnit()}
        onCancel={() => setShowAddUnit(false)}
      >
        <Form layout="vertical" className="mt-4">
          <Form.Item label="Showroom đại lý" required>
            <Select
              aria-label="Chọn showroom đại lý"
              value={unitDealerId}
              onChange={(v) => setUnitDealerId(v)}
              options={dealers.map((d) => ({ label: d.name, value: d.id }))}
            />
          </Form.Item>
          <Form.Item label="Dòng xe" required>
            <Select
              aria-label="Chọn dòng xe"
              value={unitModelId}
              onChange={(v) => {
                setUnitModelId(v);
                const found = vehicles.find((item) => item.id === v);
                setUnitTrimId(found?.trims?.[0]?.id ?? "");
              }}
              options={vehicles.map((v) => ({ label: v.name, value: v.id }))}
            />
          </Form.Item>
          <Form.Item label="Phiên bản">
            <Select
              aria-label="Chọn phiên bản xe"
              value={unitTrimId}
              onChange={(v) => setUnitTrimId(v)}
              options={(selectedVehicle?.trims ?? []).map((t) => ({ label: t.name, value: t.id }))}
            />
          </Form.Item>
          <Form.Item label="Số khung (VIN)">
            <Input
              aria-label="Số khung xe"
              value={unitVin}
              onChange={(e) => setUnitVin(e.target.value)}
              placeholder="Ví dụ: RLLV7P26ST000123 (không bắt buộc)"
            />
          </Form.Item>
          <Form.Item label="Trạng thái ban đầu">
            <Select
              aria-label="Chọn trạng thái ban đầu của xe"
              value={unitStatus}
              onChange={(v) => setUnitStatus(v)}
              options={[
                { label: "Sẵn kho", value: "IN_STOCK" },
                { label: "Đang vận chuyển", value: "IN_TRANSIT" },
                { label: "Đặt trước", value: "PREORDER" },
              ]}
            />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
