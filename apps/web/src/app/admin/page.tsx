"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, App, Button, Card, Form, Input, InputNumber, Modal, Select, Space, Table, Tag, Typography } from "antd";
import type { TableProps } from "antd";
import { apiFetch } from "@/lib/api";
import { StatusTag } from "@/components/admin/antd/StatusTag";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";
import { KpiCard } from "@/components/admin/antd/KpiCard";

type Order = {
  id: string;
  status: string;
  dealerId?: string;
  amountVnd: string;
  depositVnd: string;
  discountVnd?: string;
  campaignCode?: string | null;
  createdAt: string;
  user: { name: string; email: string } | null;
  dealer: { id: string; name: string } | null;
  payments: { id: string; provider: string; amountVnd: string; status: string }[];
  refunds: { id: string; amountVnd: string; status: string; reason: string | null }[];
  reservation?: {
    id: string;
    status: string;
    vehicleUnitId?: string | null;
    vehicleUnit?: { id: string; vin: string | null; status: string } | null;
  } | null;
};

type Dealer = { id: string; name: string; province?: string; status?: string };
type VehicleUnit = {
  id: string;
  vin: string | null;
  status: string;
  dealerId: string;
  model?: { name: string } | null;
  trim?: { name: string } | null;
};
type Analytics = {
  orders: { total: number; byStatus: Record<string, number>; conversionRate: number; cancelled: number };
  money: { depositsCollectedVnd: string; refundsPendingVnd: string };
  testDrives: { total: number; byStatus: Record<string, number> };
};

const tokenStorageKey = "autonova_token";
const vnd = (value: string | number) => `${Number(value || 0).toLocaleString("vi-VN")} ₫`;

export default function Admin() {
  const { message } = App.useApp();
  const [orders, setOrders] = useState<Order[]>([]);
  const [dealers, setDealers] = useState<Dealer[]>([]);
  const [units, setUnits] = useState<VehicleUnit[]>([]);
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [role, setRole] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [dealerId, setDealerId] = useState("dealer-hcm");
  const [slotDate, setSlotDate] = useState("");
  const [slotTime, setSlotTime] = useState("10:00");
  const [capacity, setCapacity] = useState(3);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const [allocOrder, setAllocOrder] = useState<Order | null>(null);
  const [allocUnitId, setAllocUnitId] = useState("");
  const [allocBusy, setAllocBusy] = useState(false);

  const load = useCallback(async () => {
    setError("");
    const token = localStorage.getItem(tokenStorageKey);
    const rawUser = localStorage.getItem("autonova_user");
    if (!token || !rawUser) {
      setError("Vui lòng đăng nhập với tài khoản quản trị.");
      setLoaded(true);
      return;
    }
    const user = JSON.parse(rawUser) as { role?: string };
    setRole(user.role ?? null);
    if (!["ADMIN", "DEALER_MANAGER"].includes(user.role ?? "")) {
      setError("Tài khoản này không có quyền quản trị.");
      setLoaded(true);
      return;
    }
    try {
      const requests: Promise<any>[] = [
        apiFetch<Order[]>("/admin/orders", { token }),
        apiFetch<Dealer[]>("/dealers"),
        apiFetch<Analytics>("/admin/analytics", { token }).catch(() => null),
      ];
      if (user.role === "ADMIN") {
        requests.push(apiFetch<VehicleUnit[]>("/admin/inventory", { token }).catch(() => []));
      }
      const [orderData, dealerData, analyticsData, unitData] = await Promise.all(requests);
      setOrders(Array.isArray(orderData) ? orderData : []);
      const dList = Array.isArray(dealerData) ? dealerData : [];
      setDealers(dList);
      if (dList.length > 0 && !dList.some((d) => d.id === dealerId)) {
        setDealerId(dList[0].id);
      }
      setAnalytics(analyticsData);
      if (Array.isArray(unitData)) setUnits(unitData);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoaded(true);
    }
  }, [dealerId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function createSlot() {
    if (!slotDate) {
      void message.warning("Vui lòng chọn ngày mở khung giờ lái thử.");
      return;
    }
    const token = localStorage.getItem(tokenStorageKey);
    setBusy(true);
    setError("");
    try {
      await apiFetch("/admin/test-drive-slots", {
        method: "POST",
        token,
        body: JSON.stringify({
          dealerId,
          date: new Date(slotDate).toISOString(),
          startTime: slotTime,
          capacity: Number(capacity),
        }),
      });
      void message.success("Đã tạo khung giờ lái thử.");
      setSlotDate("");
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      void message.error(msg);
    } finally {
      setBusy(false);
    }
  }

  function openAllocateModal(order: Order) {
    setAllocOrder(order);
    const preferredId = order.reservation?.vehicleUnitId ?? "";
    const matching = unitsForOrder(order);
    if (preferredId && matching.some((u) => u.id === preferredId)) {
      setAllocUnitId(preferredId);
    } else if (matching.length > 0) {
      setAllocUnitId(matching[0].id);
    } else {
      setAllocUnitId("");
    }
  }

  function unitsForOrder(order: Order) {
    const targetDealerId = order.dealerId || order.dealer?.id;
    return units.filter(
      (u) =>
        (!targetDealerId || u.dealerId === targetDealerId) &&
        (u.status === "IN_STOCK" || u.id === order.reservation?.vehicleUnitId),
    );
  }

  async function confirmAllocate() {
    if (!allocOrder || !allocUnitId) {
      void message.warning("Vui lòng chọn xe để phân bổ.");
      return;
    }
    const token = localStorage.getItem(tokenStorageKey);
    setAllocBusy(true);
    try {
      await apiFetch(`/admin/orders/${allocOrder.id}/allocate`, {
        method: "POST",
        token,
        body: JSON.stringify({ vehicleUnitId: allocUnitId }),
      });
      void message.success("Đã phân bổ xe (VIN) cho đơn hàng.");
      setAllocOrder(null);
      setAllocUnitId("");
      await load();
    } catch (e) {
      void message.error(e instanceof Error ? e.message : String(e));
    } finally {
      setAllocBusy(false);
    }
  }

  const orderColumns: TableProps<Order>["columns"] = [
    {
      title: "Đơn hàng",
      dataIndex: "id",
      render: (value: string) => <span className="font-mono text-xs">{value.slice(-8)}</span>,
    },
    {
      title: "Khách hàng",
      render: (_, order) => (
        <Space orientation="vertical" size={0}>
          <span>{order.user?.name}</span>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {order.user?.email}
          </Typography.Text>
        </Space>
      ),
    },
    {
      title: "Đại lý",
      dataIndex: ["dealer", "name"],
      render: (value: string | null) => value ?? <Typography.Text type="secondary">—</Typography.Text>,
    },
    {
      title: "Giá trị",
      render: (_, order) => (
        <Space orientation="vertical" size={0}>
          <span>{vnd(order.amountVnd)}</span>
          {Number(order.discountVnd ?? 0) > 0 && (
            <Typography.Text type="success" style={{ fontSize: 11 }}>
              Giảm {vnd(order.discountVnd ?? 0)}
            </Typography.Text>
          )}
        </Space>
      ),
    },
    {
      title: "Thanh toán",
      render: (_, order) => (
        <Space orientation="vertical" size={2}>
          {order.payments.map((p) => (
            <span key={p.id} className="inline-flex items-center gap-1.5">
              <StatusTag status={p.status} />
              <span className="text-[10px] uppercase tracking-wide text-slate-400">{p.provider}</span>
            </span>
          ))}
        </Space>
      ),
    },
    {
      title: "Trạng thái",
      render: (_, order) => (
        <Space orientation="vertical" size={2}>
          <StatusTag status={order.status} />
          {order.reservation?.vehicleUnit?.vin && (
            <Tag color="blue" style={{ marginInlineEnd: 0, fontFamily: "monospace", fontSize: 11 }}>
              {order.reservation.vehicleUnit.vin}
            </Tag>
          )}
        </Space>
      ),
    },
    {
      title: "Hoàn tiền",
      render: (_, order) =>
        order.refunds.length === 0 ? (
          <Typography.Text type="secondary">—</Typography.Text>
        ) : (
          <Space orientation="vertical" size={2}>
            {order.refunds.map((r) => (
              <span key={r.id} className="inline-flex items-center gap-1.5" title={r.reason ?? undefined}>
                <StatusTag status={r.status} />
                <span className="text-xs">{vnd(r.amountVnd)}</span>
              </span>
            ))}
          </Space>
        ),
    },
    ...(role === "ADMIN"
      ? [
          {
            title: "Thao tác",
            render: (_: unknown, order: Order) =>
              order.status === "DEPOSIT_PAID" ? (
                <Button size="small" type="primary" onClick={() => openAllocateModal(order)}>
                  Phân bổ xe
                </Button>
              ) : (
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  —
                </Typography.Text>
              ),
          },
        ]
      : []),
  ];

  if (error) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 py-10">
        <Typography.Title level={4} style={{ marginTop: 0 }}>
          Bảng điều hành quản trị
        </Typography.Title>
        <Alert type="error" showIcon message={error} />
        <Space>
          <Button type="primary" href="/login?next=/admin">
            Đăng nhập lại
          </Button>
          <Button href="/">Về trang chủ</Button>
        </Space>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 4 }}>
            Bảng điều hành quản trị
          </Typography.Title>
          <Typography.Text type="secondary">Vai trò: {role ?? "—"}</Typography.Text>
        </div>
        <Space wrap>
          <Button href="/admin/catalog">Quản lý danh mục</Button>
          <Button href="/admin/operations">Vận hành &amp; Tồn kho</Button>
          <Button href="/">Về trang chủ</Button>
        </Space>
      </div>

      {analytics && (
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <KpiCard title="Tổng đơn hàng" value={analytics.orders.total} />
          <KpiCard title="Đơn đã đặt cọc" value={analytics.orders.byStatus.DEPOSIT_PAID ?? 0} />
          <KpiCard title="Tổng tiền cọc thu" value={vnd(analytics.money.depositsCollectedVnd)} />
          <KpiCard title="Lịch hẹn lái thử" value={analytics.testDrives.total} />
        </section>
      )}

      <Card title="Mở khung giờ lái thử">
        <Typography.Paragraph type="secondary" style={{ margin: 0, fontSize: 12 }}>
          Chọn showroom đại lý và khung giờ để khách hàng đặt lịch lái thử trực tuyến
        </Typography.Paragraph>
        <Form layout="vertical" className="mt-4 flex flex-wrap items-end gap-3">
          <Form.Item label="Đại lý" style={{ marginBottom: 0 }}>
            <Select
              value={dealerId}
              onChange={(value) => setDealerId(value)}
              options={dealers.map((d) => ({ label: d.name, value: d.id }))}
              style={{ minWidth: 230 }}
            />
          </Form.Item>
          <Form.Item label="Ngày" style={{ marginBottom: 0 }}>
            <Input
              type="date"
              value={slotDate}
              onChange={(e) => setSlotDate(e.target.value)}
              style={{ width: 176 }}
            />
          </Form.Item>
          <Form.Item label="Giờ bắt đầu" style={{ marginBottom: 0 }}>
            <Input
              type="time"
              value={slotTime}
              onChange={(e) => setSlotTime(e.target.value)}
              style={{ width: 144 }}
            />
          </Form.Item>
          <Form.Item label="Sức chứa" style={{ marginBottom: 0 }}>
            <InputNumber
              min={1}
              max={20}
              value={capacity}
              onChange={(value) => setCapacity(Number(value ?? 1))}
              style={{ width: 112 }}
            />
          </Form.Item>
          <Form.Item style={{ marginBottom: 0 }}>
            <Button type="primary" loading={busy} onClick={() => void createSlot()}>
              Tạo khung giờ
            </Button>
          </Form.Item>
        </Form>
      </Card>

      <Card
        title="Đơn hàng gần đây"
        extra={
          <Typography.Text type="secondary">
            {loaded ? `${orders.length} đơn hàng` : "Đang tải dữ liệu…"}
          </Typography.Text>
        }
      >
        <Table<Order>
          size="middle"
          rowKey="id"
          loading={!loaded}
          pagination={{ pageSize: 10, hideOnSinglePage: true }}
          scroll={{ x: 920 }}
          locale={{
            emptyText: (
              <TableEmpty
                title="Chưa có đơn hàng"
                hint="Đơn hàng mới sẽ xuất hiện tại đây khi khách hàng hoàn tất đặt cọc."
              />
            ),
          }}
          columns={orderColumns}
          dataSource={orders}
        />
      </Card>

      <Modal
        open={Boolean(allocOrder)}
        title={`Phân bổ xe (VIN) cho đơn #${allocOrder?.id.slice(-8) ?? ""}`}
        okText="Xác nhận phân bổ"
        cancelText="Hủy"
        confirmLoading={allocBusy}
        onOk={() => void confirmAllocate()}
        onCancel={() => setAllocOrder(null)}
        okButtonProps={{ disabled: !allocUnitId }}
      >
        {allocOrder && (
          <div className="space-y-4">
            <Typography.Paragraph style={{ marginBottom: 8 }}>
              Đại lý tiếp nhận: <strong>{allocOrder.dealer?.name ?? allocOrder.dealerId}</strong>
            </Typography.Paragraph>
            {unitsForOrder(allocOrder).length === 0 ? (
              <Alert
                type="warning"
                showIcon
                message="Đại lý này hiện chưa có xe IN_STOCK khả dụng. Hãy thêm xe trong mục Vận hành & Tồn kho trước khi phân bổ."
              />
            ) : (
              <Form layout="vertical">
                <Form.Item label="Chọn xe vật lý (Unit / VIN)">
                  <Select
                    value={allocUnitId}
                    onChange={(v) => setAllocUnitId(v)}
                    options={unitsForOrder(allocOrder).map((u) => ({
                      label: `${u.model?.name ?? "Xe"} ${u.trim?.name ?? ""} · ${u.vin ?? `Unit-${u.id.slice(-6)}`} (${u.status})`,
                      value: u.id,
                    }))}
                  />
                </Form.Item>
              </Form>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
