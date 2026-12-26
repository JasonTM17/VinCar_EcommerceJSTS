"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, App, Button, Card, Popconfirm, Select, Space, Table, Typography } from "antd";
import { ReloadOutlined } from "@ant-design/icons";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { formatCount, formatVnd, shortDateTimeVi } from "@/lib/admin-finance-insights";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";
import { CockpitKpiCard as KpiCard } from "@/components/admin/cockpit/CockpitKpiCard";
import { StatusDotChip } from "@/components/admin/cockpit/StatusDotChip";

type AgingBucket = {
  key: string;
  label: string;
  minDays: number;
  maxDays: number | null;
  count: number;
  valueVnd: string;
};

type DealerHealth = {
  dealerId: string;
  dealerName: string;
  province: string;
  inStock: number;
  inTransit: number;
  preorder: number;
  reserved: number;
  allocated: number;
  staleCount: number;
  inStockValueVnd: string;
  oldestInStockAgeDays: number;
  avgInStockAgeDays: number;
};

type ModelHealth = {
  modelId: string;
  modelName: string;
  slug: string;
  inStock: number;
  inTransit: number;
  preorder: number;
  reserved: number;
  allocated: number;
  staleCount: number;
  inStockValueVnd: string;
  oldestInStockAgeDays: number;
};

type AgingUnit = {
  id: string;
  vin: string | null;
  dealerId: string;
  dealerName: string;
  modelId: string;
  modelName: string;
  trimName: string | null;
  status: string;
  createdAt: string;
  ageDays: number;
  valueVnd: string;
};

type HeldReservation = {
  id: string;
  orderId: string;
  orderStatus: string;
  dealerId: string;
  expiresAt: string;
  createdAt: string;
  state: "ACTIVE" | "EXPIRING_SOON" | "EXPIRED";
  minutesUntilExpiry: number;
  unitVin: string | null;
  unitModelName: string | null;
};

type InventoryAlert = {
  code: string;
  severity: "INFO" | "WARNING" | "CRITICAL";
  count: number;
  valueVnd?: string;
  message: string;
};

type InventoryHealth = {
  generatedAt: string;
  staleDays: number;
  truncated: boolean;
  summary: {
    totalUnits: number;
    activeUnits: number;
    byStatus: Record<string, number>;
    inStock: number;
    inTransit: number;
    preorder: number;
    reserved: number;
    allocated: number;
    inStockValueVnd: string;
    aging: {
      avgInStockAgeDays: number;
      oldestAgeDays: number;
      staleCount: number;
      staleValueVnd: string;
      buckets: AgingBucket[];
    };
    reservations: {
      held: number;
      expired: number;
      expiringSoon: number;
      earliestExpiryAt: string | null;
    };
  };
  byDealer: DealerHealth[];
  byModel: ModelHealth[];
  agingUnits: AgingUnit[];
  heldReservations: HeldReservation[];
  alerts: InventoryAlert[];
  thresholds: { staleDays: number; expiringSoonMinutes: number; maxUnitsAnalyzed: number };
};

type Dealer = { id: string; name: string };

const token = () => localStorage.getItem(STORAGE_KEYS.token);

const RESERVATION_STATE: Record<HeldReservation["state"], { label: string; tone: string }> = {
  ACTIVE: { label: "Đang giữ", tone: "ACTIVE" },
  EXPIRING_SOON: { label: "Sắp hết hạn", tone: "PENDING" },
  EXPIRED: { label: "Đã hết hạn", tone: "EXPIRED" },
};

const STATUS_LABELS: Record<string, string> = {
  IN_STOCK: "Trong kho",
  IN_TRANSIT: "Đang vận chuyển",
  PREORDER: "Đặt trước",
  RESERVED: "Đang giữ",
  ALLOCATED: "Đã phân bổ",
  SOLD: "Đã bán",
};

function expiresInLabel(minutes: number): string {
  if (minutes <= 0) {
    const overdue = Math.abs(minutes);
    return overdue >= 60 ? `Quá ${Math.floor(overdue / 60)} giờ ${overdue % 60} phút` : `Quá ${overdue} phút`;
  }
  if (minutes >= 60) return `Còn ${Math.floor(minutes / 60)} giờ ${minutes % 60} phút`;
  return `Còn ${minutes} phút`;
}

export default function AdminInventoryPage() {
  const { message } = App.useApp();
  const [health, setHealth] = useState<InventoryHealth | null>(null);
  const [dealers, setDealers] = useState<Dealer[]>([]);
  const [dealerId, setDealerId] = useState("");
  const [staleDays, setStaleDays] = useState("90");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [releasing, setReleasing] = useState(false);

  const load = useCallback(async () => {
    setError("");
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (dealerId) params.set("dealerId", dealerId);
      params.set("staleDays", staleDays);
      const data = await apiFetch<InventoryHealth>(`/admin/inventory/health?${params.toString()}`, { token: token() });
      setHealth(data);
    } catch (e) {
      setError(apiErrorMessageVi(e));
    } finally {
      setLoading(false);
    }
  }, [dealerId, staleDays]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    apiFetch<Dealer[]>("/dealers")
      .then((list) => setDealers(Array.isArray(list) ? list : []))
      .catch(() => {});
  }, []);

  async function releaseExpired() {
    setReleasing(true);
    setError("");
    try {
      const result = await apiFetch<{ released: number; remaining?: number }>("/admin/inventory/release-expired", {
        method: "POST",
        token: token(),
      });
      const backlog = typeof result.remaining === "number" && result.remaining > 0 ? ` Còn ${result.remaining} lượt chờ xử lý.` : "";
      void message.success(`Đã giải phóng ${result.released} lượt giữ chỗ hết hạn.${backlog}`);
      await load();
    } catch (e) {
      const msg = apiErrorMessageVi(e);
      setError(msg);
      void message.error(msg);
    } finally {
      setReleasing(false);
    }
  }

  const staleThreshold = health?.staleDays ?? Number(staleDays);
  const summary = health?.summary;
  const inStockCount = summary?.inStock ?? 0;
  const buckets = useMemo(() => summary?.aging.buckets ?? [], [summary]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Typography.Title level={2} style={{ margin: 0 }}>
            Sức khỏe kho xe
          </Typography.Title>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            Tuổi tồn kho tính từ ngày tạo bản ghi xe; giá trị theo giá niêm yết của phiên bản.
          </Typography.Text>
        </div>
        <Space wrap>
          <Select
            aria-label="Lọc theo đại lý"
            allowClear
            placeholder="Tất cả đại lý"
            value={dealerId || undefined}
            onChange={(value) => setDealerId(value ?? "")}
            options={dealers.map((dealer) => ({ value: dealer.id, label: dealer.name }))}
            style={{ width: 200 }}
          />
          <Select
            aria-label="Ngưỡng tồn lâu (ngày)"
            value={staleDays}
            onChange={setStaleDays}
            options={[
              { value: "60", label: "Tồn lâu ≥ 60 ngày" },
              { value: "90", label: "Tồn lâu ≥ 90 ngày" },
              { value: "120", label: "Tồn lâu ≥ 120 ngày" },
            ]}
            style={{ width: 180 }}
          />
          <Button icon={<ReloadOutlined />} loading={loading} onClick={() => void load()}>
            Làm mới
          </Button>
          <Popconfirm
            title="Giải phóng toàn bộ lượt giữ chỗ đã hết hạn?"
            okText="Giải phóng"
            cancelText="Hủy"
            onConfirm={() => releaseExpired()}
          >
            <Button type="primary" loading={releasing}>
              Giải phóng hết hạn
            </Button>
          </Popconfirm>
        </Space>
      </div>

      {error ? <Alert type="error" showIcon title={error} closable onClose={() => setError("")} /> : null}

      {health && health.alerts.length > 0 ? (
        <div className="space-y-2">
          {health.alerts.map((alert) => (
            <Alert
              key={alert.code}
              showIcon
              type={alert.severity === "CRITICAL" ? "error" : alert.severity === "WARNING" ? "warning" : "info"}
              title={alert.message}
              description={
                alert.valueVnd !== undefined
                  ? `Giá trị tồn liên quan: ${formatVnd(alert.valueVnd)}`
                  : undefined
              }
            />
          ))}
        </div>
      ) : null}

      {!health && loading ? (
        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-6" aria-hidden="true">
          {Array.from({ length: 6 }, (_, index) => (
            <KpiCard key={index} title="" value="" loading />
          ))}
        </section>
      ) : summary ? (
        <>
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
            <KpiCard
              title="Tồn kho khả dụng"
              value={formatCount(summary.inStock)}
              meta={`${formatVnd(summary.inStockValueVnd)}`}
              sparkline="inventory"
            />
            <KpiCard
              title="Vận chuyển / đặt trước"
              value={formatCount(summary.inTransit + summary.preorder)}
              meta={`${summary.inTransit} vận chuyển · ${summary.preorder} đặt trước`}
              sparkline="none"
            />
            <KpiCard
              title="Đang giữ / phân bổ"
              value={formatCount(summary.reserved + summary.allocated)}
              meta={`${summary.reserved} giữ · ${summary.allocated} phân bổ`}
              sparkline="none"
            />
            <KpiCard
              title="Tổng xe hoạt động"
              value={formatCount(summary.activeUnits)}
              meta={`${formatCount(summary.byStatus.SOLD ?? 0)} xe đã bán`}
              sparkline="none"
            />
            <KpiCard
              title="Tuổi tồn trung bình"
              value={`${summary.aging.avgInStockAgeDays} ngày`}
              meta={`Lâu nhất ${summary.aging.oldestAgeDays} ngày`}
              sparkline="none"
            />
            <KpiCard
              title={`Tồn lâu (≥ ${staleThreshold} ngày)`}
              value={formatCount(summary.aging.staleCount)}
              meta={formatVnd(summary.aging.staleValueVnd)}
              sparkline="none"
            />
          </section>

          <Card title="Phân bố tuổi tồn kho (xe trong kho)" size="small">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {buckets.map((bucket) => {
                const share = inStockCount > 0 ? Math.round((bucket.count / inStockCount) * 100) : 0;
                const tone =
                  bucket.key === "over_90"
                    ? "bg-red-500"
                    : bucket.key === "61_90"
                      ? "bg-amber-500"
                      : bucket.key === "31_60"
                        ? "bg-sky-500"
                        : "bg-emerald-500";
                return (
                  <div key={bucket.key} className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
                    <div className="flex items-center justify-between text-xs font-semibold text-slate-300">
                      <span>{bucket.label}</span>
                      <span>{share}%</span>
                    </div>
                    <div className="mt-2 text-2xl font-bold tabular-nums text-white">{formatCount(bucket.count)} xe</div>
                    <div className="mt-1 text-xs text-slate-400">{formatVnd(bucket.valueVnd)}</div>
                    <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10">
                      <div className={`h-full rounded-full ${tone}`} style={{ width: `${share}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>

          <div className="grid gap-4 xl:grid-cols-2">
            <Card title="Theo đại lý" size="small" extra={<Typography.Text type="secondary">{formatCount(health.byDealer.length)} đại lý</Typography.Text>}>
              <Table<DealerHealth>
                size="small"
                rowKey="dealerId"
                loading={loading}
                dataSource={health.byDealer}
                pagination={{ pageSize: 8, hideOnSinglePage: true }}
                scroll={{ x: 760 }}
                locale={{ emptyText: <TableEmpty title="Chưa có xe trong kho" hint="Thêm xe tại trang Vận hành để bắt đầu theo dõi." /> }}
                columns={[
                  {
                    title: "Đại lý",
                    dataIndex: "dealerName",
                    render: (value: string, row) => (
                      <div>
                        <div className="font-semibold">{value}</div>
                        <div className="text-[11px] text-slate-500">{row.province}</div>
                      </div>
                    ),
                  },
                  { title: "Trong kho", dataIndex: "inStock", align: "right", width: 80, render: (value: number) => formatCount(value) },
                  {
                    title: "Vận chuyển",
                    dataIndex: "inTransit",
                    align: "right",
                    width: 90,
                    render: (value: number, row) => formatCount(value + row.preorder),
                  },
                  { title: "Giữ", dataIndex: "reserved", align: "right", width: 60, render: (value: number) => formatCount(value) },
                  { title: "Phân bổ", dataIndex: "allocated", align: "right", width: 70, render: (value: number) => formatCount(value) },
                  {
                    title: "Tồn lâu",
                    dataIndex: "staleCount",
                    align: "right",
                    width: 80,
                    render: (value: number) => (
                      <span className={value > 0 ? "font-semibold text-red-600" : ""}>{formatCount(value)}</span>
                    ),
                  },
                  {
                    title: "Giá trị tồn",
                    dataIndex: "inStockValueVnd",
                    align: "right",
                    render: (value: string) => <span className="tabular-nums">{formatVnd(value)}</span>,
                  },
                  {
                    title: "Tuổi TB",
                    dataIndex: "avgInStockAgeDays",
                    align: "right",
                    width: 80,
                    render: (value: number, row) => `${value} / ${row.oldestInStockAgeDays} ngày`,
                  },
                ]}
              />
            </Card>

            <Card title="Theo dòng xe" size="small" extra={<Typography.Text type="secondary">{formatCount(health.byModel.length)} dòng xe</Typography.Text>}>
              <Table<ModelHealth>
                size="small"
                rowKey="modelId"
                loading={loading}
                dataSource={health.byModel}
                pagination={{ pageSize: 8, hideOnSinglePage: true }}
                scroll={{ x: 720 }}
                locale={{ emptyText: <TableEmpty title="Chưa có xe trong kho" hint="Thêm xe tại trang Vận hành để bắt đầu theo dõi." /> }}
                columns={[
                  { title: "Dòng xe", dataIndex: "modelName", render: (value: string) => <span className="font-semibold">{value}</span> },
                  { title: "Trong kho", dataIndex: "inStock", align: "right", width: 80, render: (value: number) => formatCount(value) },
                  {
                    title: "Vận chuyển",
                    dataIndex: "inTransit",
                    align: "right",
                    width: 90,
                    render: (value: number, row) => formatCount(value + row.preorder),
                  },
                  { title: "Giữ", dataIndex: "reserved", align: "right", width: 60, render: (value: number) => formatCount(value) },
                  { title: "Phân bổ", dataIndex: "allocated", align: "right", width: 70, render: (value: number) => formatCount(value) },
                  {
                    title: "Tồn lâu",
                    dataIndex: "staleCount",
                    align: "right",
                    width: 80,
                    render: (value: number) => (
                      <span className={value > 0 ? "font-semibold text-red-600" : ""}>{formatCount(value)}</span>
                    ),
                  },
                  {
                    title: "Giá trị tồn",
                    dataIndex: "inStockValueVnd",
                    align: "right",
                    render: (value: string) => <span className="tabular-nums">{formatVnd(value)}</span>,
                  },
                  {
                    title: "Lâu nhất",
                    dataIndex: "oldestInStockAgeDays",
                    align: "right",
                    width: 90,
                    render: (value: number) => `${value} ngày`,
                  },
                ]}
              />
            </Card>
          </div>

          <Card
            title="Xe tồn lâu nhất"
            size="small"
            extra={<Typography.Text type="secondary">Tối đa 20 xe cũ nhất còn trong kho</Typography.Text>}
          >
            <Table<AgingUnit>
              size="small"
              rowKey="id"
              loading={loading}
              dataSource={health.agingUnits}
              pagination={{ pageSize: 10, hideOnSinglePage: true }}
              scroll={{ x: 860 }}
              locale={{ emptyText: <TableEmpty title="Không có xe tồn kho" hint="Kho hiện không có xe nào ở trạng thái IN_STOCK." /> }}
              columns={[
                {
                  title: "Xe",
                  dataIndex: "modelName",
                  render: (value: string, row) => (
                    <div>
                      <div className="font-semibold">{value}</div>
                      <div className="text-[11px] text-slate-500">{row.trimName ?? "—"}</div>
                    </div>
                  ),
                },
                {
                  title: "VIN",
                  dataIndex: "vin",
                  width: 150,
                  render: (value: string | null) => (value ? <Typography.Text code>{value}</Typography.Text> : "—"),
                },
                { title: "Đại lý", dataIndex: "dealerName", width: 170 },
                {
                  title: "Trạng thái",
                  dataIndex: "status",
                  width: 130,
                  render: (value: string) => <StatusDotChip status={value} label={STATUS_LABELS[value] ?? value} />,
                },
                { title: "Nhập kho", dataIndex: "createdAt", width: 150, render: (value: string) => shortDateTimeVi(value) },
                {
                  title: "Tuổi tồn",
                  dataIndex: "ageDays",
                  align: "right",
                  width: 100,
                  render: (value: number) => (
                    <span className={value >= staleThreshold ? "font-semibold text-red-600" : ""}>{value} ngày</span>
                  ),
                },
                {
                  title: "Giá trị",
                  dataIndex: "valueVnd",
                  align: "right",
                  render: (value: string) => <span className="tabular-nums">{formatVnd(value)}</span>,
                },
              ]}
            />
          </Card>

          <Card
            title="Giữ chỗ đang mở"
            size="small"
            extra={
              <Typography.Text type="secondary">
                {formatCount(summary.reservations.held)} đang giữ · {formatCount(summary.reservations.expired)} hết hạn ·{" "}
                {formatCount(summary.reservations.expiringSoon)} sắp hết hạn
              </Typography.Text>
            }
          >
            <Table<HeldReservation>
              size="small"
              rowKey="id"
              loading={loading}
              dataSource={health.heldReservations}
              pagination={{ pageSize: 10, hideOnSinglePage: true }}
              scroll={{ x: 860 }}
              locale={{ emptyText: <TableEmpty title="Không có lượt giữ chỗ nào" hint="Mọi giữ chỗ đã được chốt hoặc giải phóng." /> }}
              columns={[
                {
                  title: "Đơn hàng",
                  dataIndex: "orderId",
                  render: (value: string) => <Typography.Text code copyable={{ text: value }}>{value.slice(0, 12)}.</Typography.Text>,
                },
                {
                  title: "Xe",
                  dataIndex: "unitModelName",
                  render: (value: string | null, row) => (
                    <div>
                      <div className="font-semibold">{value ?? "Chưa gán xe"}</div>
                      <div className="text-[11px] text-slate-500">{row.unitVin ?? "—"}</div>
                    </div>
                  ),
                },
                {
                  title: "Đơn",
                  dataIndex: "orderStatus",
                  width: 150,
                  render: (value: string) => <StatusDotChip status={value} />,
                },
                {
                  title: "Hết hạn lúc",
                  dataIndex: "expiresAt",
                  width: 160,
                  render: (value: string) => shortDateTimeVi(value),
                },
                {
                  title: "Tình trạng",
                  dataIndex: "state",
                  width: 150,
                  render: (value: HeldReservation["state"]) => (
                    <StatusDotChip status={RESERVATION_STATE[value].tone} label={RESERVATION_STATE[value].label} />
                  ),
                },
                {
                  title: "Còn lại",
                  dataIndex: "minutesUntilExpiry",
                  align: "right",
                  width: 150,
                  render: (value: number) => expiresInLabel(value),
                },
              ]}
            />
          </Card>
        </>
      ) : null}
    </div>
  );
}
