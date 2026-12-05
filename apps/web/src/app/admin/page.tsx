"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Alert,
  App,
  Button,
  Card,
  Col,
  Form,
  Input,
  InputNumber,
  Modal,
  Progress,
  Row,
  Segmented,
  Select,
  Space,
  Table,
  Tag,
  Typography,
} from "antd";
import type { TableProps } from "antd";
import { BarChartOutlined, DownloadOutlined, RiseOutlined, ShopOutlined } from "@ant-design/icons";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { StatusTag, statusLabelVi } from "@/components/admin/antd/StatusTag";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";
import { KpiCard } from "@/components/admin/antd/KpiCard";
import { StatDeltaCard, DeltaPctChip } from "@/components/finance/StatDeltaCard";
import { RatioChip } from "@/components/finance/RatioChip";
import { TrendChart } from "@/components/finance/TrendChart";
import { CsvDownloadButton } from "@/components/finance/CsvDownloadButton";
import { downloadCsvFile } from "@/app/seller/_shared";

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
  orders: {
    total: number;
    byStatus: Record<string, number>;
    conversionRate: number;
    completionRate?: number;
    cancelled: number;
  };
  money: { depositsCollectedVnd: string; refundsPendingVnd: string };
  marketing?: {
    campaignsByStatus: Record<string, number>;
    couponRedemptions30d: number;
    couponDiscountVnd30d: string;
    newsletterSubscribers: number;
    spendVnd30d?: string;
    attributedValueVnd30d?: string;
    roas30d?: number | null;
  };
  finance?: {
    commissionAccruedVnd: string;
    dealerEarningsVnd: string;
    pendingPayoutsVnd: string;
  };
  testDrives: { total: number; byStatus: Record<string, number> };
  dealers?: Array<{ dealerId: string; orders: number; orderValueVnd: string }>;
};

type SettlementStats = {
  from: string;
  to: string;
  granularity: string;
  totals: {
    orders: number;
    gmvVnd: string;
    netRevenueVnd: string;
    couponDiscountVnd: string;
    commissionVnd: string;
    depositsCollectedVnd: string;
    refundsVnd: string;
    avgOrderValueVnd: string;
    takeRateBps: number;
    discountBurdenBps: number;
    refundRateBps: number;
    cancelRateBps: number;
  };
  deltas: {
    ordersPct: number | null;
    gmvPct: number | null;
    netRevenuePct: number | null;
    commissionPct: number | null;
  };
  series: Array<{
    bucket: string;
    orders: number;
    gmvVnd: string;
    netRevenueVnd: string;
    commissionVnd: string;
  }>;
  funnel: {
    pendingValueVnd: string;
    depositPaidValueVnd: string;
    deliveredValueVnd: string;
    cancelledValueVnd: string;
  };
  dealers: Array<{
    dealerId: string;
    dealerName: string | null;
    orders: number;
    gmvVnd: string;
    netRevenueVnd: string;
    commissionVnd: string;
    takeRateBps: number;
    balanceVnd: string;
  }>;
};

type ManagerDealerOverview = {
  dealer: { id: string; name: string; province: string; city: string; status: string };
  orders: { total: number; byStatus: Record<string, number>; depositPaid: number; delivered: number; cancelled: number };
  money: { gmvVnd: string; netRevenueVnd: string; commissionVnd: string; balanceVnd: string; pendingPayoutsVnd: string };
  inventory: { inStock: number; inTransit: number; preorder: number; reserved: number; allocated: number; sold: number };
  testDrives: { upcoming: number; total: number };
};

type ManagerDealerStats = {
  dealerId: string;
  months: number;
  totals: { orders: number; gmvVnd: string; netRevenueVnd: string; commissionVnd: string; avgOrderValueVnd: string; balanceVnd: string };
  growth: { netRevenueMoMPct: number | null };
  series: Array<{ month: string; orders: number; gmvVnd: string; netRevenueVnd: string; commissionVnd: string }>;
  topModels: Array<{ modelId: string; modelName: string; orders: number; gmvVnd: string }>;
};

type SectionErrorKey = "analytics" | "inventory" | "settlement" | "managerOverview" | "managerStats";

const SECTION_ERROR_TITLES: Record<SectionErrorKey, string> = {
  analytics: "Không tải được chỉ số phân tích",
  inventory: "Không tải được tồn kho",
  settlement: "Không tải được thống kê đối soát",
  managerOverview: "Không tải được tổng quan phòng trưng bày",
  managerStats: "Không tải được thống kê phòng trưng bày",
};

const tokenStorageKey = STORAGE_KEYS.token;
/** BigInt-safe VND display: integer digit strings are parsed via BigInt, never through float. */
const vnd = (value: string | number | bigint | null | undefined) => {
  if (value === null || value === undefined || value === "") return "0 ₫";
  let amount: bigint;
  if (typeof value === "bigint") amount = value;
  else if (typeof value === "number") amount = BigInt(Math.trunc(value));
  else if (/^-?\d+$/.test(value.trim())) amount = BigInt(value.trim());
  else {
    const parsed = Number(value);
    amount = Number.isFinite(parsed) ? BigInt(Math.trunc(parsed)) : 0n;
  }
  return `${new Intl.NumberFormat("vi-VN").format(amount)} ₫`;
};

type PeriodKey = "30d" | "3m" | "12m";
const PERIOD_OPTIONS: Array<{ label: string; value: PeriodKey }> = [
  { label: "30 ngày", value: "30d" },
  { label: "3 tháng", value: "3m" },
  { label: "12 tháng", value: "12m" },
];

function computePeriodRange(key: PeriodKey): { from: string; to: string; granularity: "DAILY" | "MONTHLY" } {
  const to = new Date();
  const from = new Date();
  if (key === "30d") {
    from.setDate(from.getDate() - 30);
    return { from: from.toISOString().slice(0, 10), to: `${to.toISOString().slice(0, 10)}T23:59:59.999Z`, granularity: "DAILY" };
  }
  if (key === "3m") {
    from.setMonth(from.getMonth() - 3);
    return { from: from.toISOString().slice(0, 10), to: `${to.toISOString().slice(0, 10)}T23:59:59.999Z`, granularity: "MONTHLY" };
  }
  from.setDate(from.getDate() - 364);
  return { from: from.toISOString().slice(0, 10), to: `${to.toISOString().slice(0, 10)}T23:59:59.999Z`, granularity: "MONTHLY" };
}

export default function Admin() {
  const { message } = App.useApp();
  const [orders, setOrders] = useState<Order[]>([]);
  const [dealers, setDealers] = useState<Dealer[]>([]);
  const [units, setUnits] = useState<VehicleUnit[]>([]);
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [settlementStats, setSettlementStats] = useState<SettlementStats | null>(null);
  const [periodKey, setPeriodKey] = useState<PeriodKey>("12m");

  const [managerDealerId, setManagerDealerId] = useState("");
  const [managerOverview, setManagerOverview] = useState<ManagerDealerOverview | null>(null);
  const [managerStats, setManagerStats] = useState<ManagerDealerStats | null>(null);

  const [role, setRole] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [dealerId, setDealerId] = useState("");
  const [slotDate, setSlotDate] = useState("");
  const [slotTime, setSlotTime] = useState("10:00");
  const [capacity, setCapacity] = useState(3);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [sectionErrors, setSectionErrors] = useState<Partial<Record<SectionErrorKey, string>>>({});

  const [orderSearch, setOrderSearch] = useState("");
  const [orderStatusFilter, setOrderStatusFilter] = useState("");
  const [orderDealerFilter, setOrderDealerFilter] = useState("");

  const [allocOrder, setAllocOrder] = useState<Order | null>(null);
  const [allocUnitId, setAllocUnitId] = useState("");
  const [allocBusy, setAllocBusy] = useState(false);

  const load = useCallback(async () => {
    setError("");
    const token = localStorage.getItem(tokenStorageKey);
    const rawUser = localStorage.getItem(STORAGE_KEYS.user);
    if (!token || !rawUser) {
      setError("Vui lòng đăng nhập với tài khoản quản trị.");
      setLoaded(true);
      return;
    }
    // Corrupt storage must degrade to "not signed in", never crash the hub.
    let userRole: string | null = null;
    try {
      userRole = (JSON.parse(rawUser) as { role?: string }).role ?? null;
    } catch {
      userRole = null;
    }
    setRole(userRole);
    if (!["ADMIN", "DEALER_MANAGER"].includes(userRole ?? "")) {
      setError("Tài khoản này không có quyền quản trị.");
      setLoaded(true);
      return;
    }
    try {
      const nextSectionErrors: Partial<Record<SectionErrorKey, string>> = {};
      const captureSection = async <T,>(key: SectionErrorKey, promise: Promise<T>, fallback: T): Promise<T> => {
        try {
          return await promise;
        } catch (err) {
          nextSectionErrors[key] = apiErrorMessageVi(err);
          return fallback;
        }
      };

      if (userRole === "ADMIN") {
        const dealerData = await apiFetch<Dealer[]>("/dealers");
        const dList = Array.isArray(dealerData) ? dealerData : [];
        setDealers(dList);
        if (dList.length > 0 && !dList.some((d) => d.id === dealerId)) {
          setDealerId(dList[0].id);
        }

        const range = computePeriodRange(periodKey);
        const [orderData, analyticsData, unitData, statsData] = await Promise.all([
          apiFetch<Order[]>("/admin/orders", { token }),
          captureSection("analytics", apiFetch<Analytics>("/admin/analytics", { token }), null),
          captureSection("inventory", apiFetch<VehicleUnit[]>("/admin/inventory", { token }), [] as VehicleUnit[]),
          captureSection(
            "settlement",
            apiFetch<SettlementStats>(
              `/admin/settlement/stats?from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}&granularity=${range.granularity}`,
              { token },
            ),
            null,
          ),
        ]);
        setOrders(Array.isArray(orderData) ? orderData : []);
        setAnalytics(analyticsData);
        setUnits(Array.isArray(unitData) ? unitData : []);
        setSettlementStats(statsData);
        setManagerOverview(null);
        setManagerStats(null);
      } else {
        // DEALER_MANAGER: the server pins an omitted dealerId to the manager's
        // bound dealer. Do not guess/probe a foreign dealer client-side; an
        // unbound account must surface as an error instead of falling open.
        const [orderData, mOverview, mStats] = await Promise.all([
          apiFetch<Order[]>("/admin/orders", { token }),
          captureSection("managerOverview", apiFetch<ManagerDealerOverview>("/selling/overview", { token }), null),
          captureSection("managerStats", apiFetch<ManagerDealerStats>("/selling/stats?months=6", { token }), null),
        ]);
        setOrders(Array.isArray(orderData) ? orderData : []);
        setManagerOverview(mOverview);
        setManagerStats(mStats);
        setAnalytics(null);
        setSettlementStats(null);
        setUnits([]);

        const ownDealer = mOverview?.dealer ?? null;
        const scopedDealers: Dealer[] = ownDealer
          ? [{ id: ownDealer.id, name: ownDealer.name, province: ownDealer.province, status: ownDealer.status }]
          : [];
        setDealers(scopedDealers);
        if (ownDealer) {
          if (dealerId !== ownDealer.id) setDealerId(ownDealer.id);
          if (managerDealerId !== ownDealer.id) setManagerDealerId(ownDealer.id);
        } else if (managerDealerId) {
          setManagerDealerId("");
        }
      }
      setSectionErrors(nextSectionErrors);
    } catch (e) {
      setError(apiErrorMessageVi(e));
    } finally {
      setLoaded(true);
    }
  }, [dealerId, managerDealerId, periodKey]);

  useEffect(() => {
    void load();
  }, [load]);

  async function createSlot() {
    if (!slotDate) {
      void message.warning("Vui lòng chọn ngày mở khung giờ lái thử.");
      return;
    }
    if (!dealerId) {
      void message.warning("Vui lòng chọn đại lý (showroom) trước khi tạo khung giờ.");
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
      const msg = apiErrorMessageVi(e);
      void message.error(msg);
    } finally {
      setBusy(false);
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
      void message.error(apiErrorMessageVi(e));
    } finally {
      setAllocBusy(false);
    }
  }

  const filteredOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    return orders.filter((o) => {
      if (orderStatusFilter && o.status !== orderStatusFilter) return false;
      const effectiveDealer = o.dealerId ?? o.dealer?.id ?? "";
      if (orderDealerFilter && effectiveDealer !== orderDealerFilter) return false;
      if (!q) return true;
      return (
        o.id.toLowerCase().includes(q) ||
        (o.user?.name ?? "").toLowerCase().includes(q) ||
        (o.user?.email ?? "").toLowerCase().includes(q) ||
        (o.reservation?.vehicleUnit?.vin ?? "").toLowerCase().includes(q)
      );
    });
  }, [orders, orderSearch, orderStatusFilter, orderDealerFilter]);

  const inventorySummary = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const u of units) counts[u.status] = (counts[u.status] ?? 0) + 1;
    return counts;
  }, [units]);

  const adminTrendData = useMemo(
    () =>
      (settlementStats?.series ?? []).map((row) => ({
        bucket: row.bucket,
        values: [
          { label: "Giá trị giao dịch", value: Number(row.gmvVnd ?? 0), color: "#003F87" },
          { label: "Doanh thu thuần", value: Number(row.netRevenueVnd ?? 0), color: "#00B4D8" },
          { label: "Hoa hồng", value: Number(row.commissionVnd ?? 0), color: "#F59E0B" },
        ],
      })),
    [settlementStats],
  );

  const managerTrendData = useMemo(
    () =>
      (managerStats?.series ?? []).map((row) => ({
        bucket: row.month,
        values: [
          { label: "Giá trị giao dịch", value: Number(row.gmvVnd ?? 0), color: "#003F87" },
          { label: "Doanh thu thuần", value: Number(row.netRevenueVnd ?? 0), color: "#00B4D8" },
          { label: "Hoa hồng", value: Number(row.commissionVnd ?? 0), color: "#F59E0B" },
        ],
      })),
    [managerStats],
  );

  const totalPlatformGmv = Number(settlementStats?.totals.gmvVnd ?? 0);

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

  const dealerLeaderboardColumns: TableProps<SettlementStats["dealers"][number]>["columns"] = [
    {
      title: "Showroom / Đại lý",
      render: (_, d) => (
        <Space orientation="vertical" size={0}>
          <span className="font-semibold text-slate-900">{d.dealerName ?? d.dealerId}</span>
          <Typography.Text type="secondary" style={{ fontSize: 11 }}>{d.dealerId}</Typography.Text>
        </Space>
      ),
    },
    { title: "Số đơn", dataIndex: "orders", align: "right", render: (v: number) => Number(v ?? 0).toLocaleString("vi-VN") },
    { title: "Giá trị giao dịch", dataIndex: "gmvVnd", align: "right", render: (v: string) => <strong>{vnd(v)}</strong> },
    { title: "Doanh thu thuần", dataIndex: "netRevenueVnd", align: "right", render: (v: string) => vnd(v) },
    { title: "Hoa hồng", dataIndex: "commissionVnd", align: "right", render: (v: string) => vnd(v) },
    {
      title: "Tỷ lệ hoa hồng",
      dataIndex: "takeRateBps",
      align: "right",
      render: (v: number) => `${(Number(v ?? 0) / 100).toFixed(2)}%`,
    },
    {
      title: "Tỷ trọng giao dịch",
      render: (_, d) => {
        const share = totalPlatformGmv > 0 ? Math.round((Number(d.gmvVnd ?? 0) / totalPlatformGmv) * 100) : 0;
        return <Progress percent={share} size="small" strokeColor="#0066CC" style={{ minWidth: 90 }} />;
      },
    },
    { title: "Số dư công nợ", dataIndex: "balanceVnd", align: "right", render: (v: string) => vnd(v) },
    {
      title: "Chi tiết",
      render: (_, d) => (
        <Link href={`/seller?dealerId=${encodeURIComponent(d.dealerId)}`}>
          <Button size="small" icon={<BarChartOutlined />}>Xem KPI</Button>
        </Link>
      ),
    },
  ];

  if (error) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 py-10">
        <Typography.Title level={4} style={{ marginTop: 0 }}>
          Bảng điều hành quản trị
        </Typography.Title>
        <Alert type="error" showIcon message={error} />
        <Space>
          <Button type="primary" onClick={() => void load()}>
            Thử lại
          </Button>
          <Button href="/login?next=/admin">Đăng nhập lại</Button>
          <Button href="/">Về trang chủ</Button>
        </Space>
      </div>
    );
  }

  const funnelTotalOrders = analytics?.orders.total ?? 0;
  const funnelPending = analytics?.orders.byStatus.PENDING_DEPOSIT ?? 0;
  const funnelPaid = analytics?.orders.byStatus.DEPOSIT_PAID ?? 0;
  const funnelDelivered = analytics?.orders.byStatus.DELIVERED ?? 0;
  const funnelCancelled = analytics?.orders.cancelled ?? 0;

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Space align="center" wrap>
            <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 0 }}>
              {role === "ADMIN" ? "Trung tâm Điều hành & Chỉ số Bán hàng" : "Bảng điều hành Quản lý Đại lý"}
            </Typography.Title>
            {role && (
              <Tag color={role === "ADMIN" ? "blue" : "cyan"}>
                {role === "ADMIN" ? "Quản trị viên · Toàn hệ thống" : "Quản lý đại lý · Khu vực"}
              </Tag>
            )}
          </Space>
          <Typography.Text type="secondary" style={{ display: "block", marginTop: 4 }}>
            {role === "ADMIN"
              ? "Giám sát doanh số đa showroom, phễu chuyển đổi đơn hàng, hoa hồng và tồn kho toàn quốc."
              : "Theo dõi doanh số theo từng Showroom, hiệu suất chuyển đổi đặt cọc và điều phối lịch lái thử."}
          </Typography.Text>
        </div>
        <Space wrap>
          {role === "ADMIN" && (
            <>
              <Segmented
                aria-label="Kỳ phân tích"
                options={PERIOD_OPTIONS}
                value={periodKey}
                onChange={(v) => setPeriodKey(v as PeriodKey)}
              />
              <Button href="/admin/finance" icon={<RiseOutlined />}>Tài chính</Button>
              <Button href="/admin/operations">Vận hành &amp; Tồn kho</Button>
            </>
          )}
          <Button href="/seller" icon={<ShopOutlined />}>KPI từng Showroom</Button>
        </Space>
      </div>

      {(Object.keys(SECTION_ERROR_TITLES) as SectionErrorKey[]).map((key) =>
        sectionErrors[key] ? (
          <Alert
            key={key}
            type="error"
            showIcon
            message={SECTION_ERROR_TITLES[key]}
            description={sectionErrors[key]}
            action={
              <Button size="small" onClick={() => void load()}>
                Thử lại
              </Button>
            }
          />
        ) : null,
      )}

      {/* ADMIN Executive Sales Cockpit */}
      {role === "ADMIN" && (
        <>
          {settlementStats && (
            <section className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <StatDeltaCard label="Tổng giá trị giao dịch" value={vnd(settlementStats.totals.gmvVnd)} deltaPct={settlementStats.deltas.gmvPct} />
                <StatDeltaCard label="Doanh thu thuần" value={vnd(settlementStats.totals.netRevenueVnd)} deltaPct={settlementStats.deltas.netRevenuePct} />
                <StatDeltaCard label="Hoa hồng nền tảng" value={vnd(settlementStats.totals.commissionVnd)} deltaPct={settlementStats.deltas.commissionPct} />
                <StatDeltaCard label="Đơn hàng hợp lệ" value={Number(settlementStats.totals.orders).toLocaleString("vi-VN")} deltaPct={settlementStats.deltas.ordersPct} />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <RatioChip label="Tỷ lệ hoa hồng" bps={settlementStats.totals.takeRateBps} />
                <RatioChip label="Gánh nặng mã giảm giá" bps={settlementStats.totals.discountBurdenBps} />
                <RatioChip label="Tỉ lệ hoàn cọc" bps={settlementStats.totals.refundRateBps} />
                <RatioChip label="Tỉ lệ huỷ" bps={settlementStats.totals.cancelRateBps} />
                <span className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1.5">
                  <span className="text-xs font-bold uppercase tracking-wide text-slate-500">Giá trị đơn TB</span>
                  <strong className="text-sm font-extrabold text-slate-900">{vnd(settlementStats.totals.avgOrderValueVnd)}</strong>
                </span>
              </div>
            </section>
          )}

          {analytics && (
            <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <KpiCard title="Tổng đơn toàn sàn" value={analytics.orders.total} />
              <KpiCard title="Tiền cọc đã thu" value={vnd(analytics.money.depositsCollectedVnd)} />
              <KpiCard title="Tỉ lệ chốt cọc" value={`${analytics.orders.conversionRate}%`} />
              <KpiCard title="Lịch hẹn lái thử" value={analytics.testDrives.total} />
            </section>
          )}

          <Row gutter={[16, 16]}>
            <Col xs={24} lg={15}>
              <Card
                title="Biểu đồ doanh số & Hoa hồng toàn nền tảng"
                extra={
                  <Space>
                    <CsvDownloadButton
                      path={`/admin/reports/finance.csv?from=${encodeURIComponent(computePeriodRange(periodKey).from)}&to=${encodeURIComponent(computePeriodRange(periodKey).to)}`}
                      label="CSV Tài chính"
                    />
                  </Space>
                }
              >
                <TrendChart data={adminTrendData} height={270} />
              </Card>
            </Col>
            <Col xs={24} lg={9}>
              <Card title="Phễu chuyển đổi & tác động tiếp thị (30N)" style={{ height: "100%" }}>
                {analytics ? (
                  <div className="space-y-4">
                    <div className="space-y-2.5 text-xs">
                      {[
                        { label: "Chờ đặt cọc", countVal: funnelPending, val: settlementStats?.funnel.pendingValueVnd, color: "#f59e0b" },
                        { label: "Đã đặt cọc", countVal: funnelPaid, val: settlementStats?.funnel.depositPaidValueVnd, color: "#0066CC" },
                        { label: "Đã bàn giao", countVal: funnelDelivered, val: settlementStats?.funnel.deliveredValueVnd, color: "#10b981" },
                        { label: "Đã huỷ", countVal: funnelCancelled, val: settlementStats?.funnel.cancelledValueVnd, color: "#ef4444" },
                      ].map((stage) => {
                        const pct = funnelTotalOrders > 0 ? Math.round((stage.countVal / funnelTotalOrders) * 100) : 0;
                        return (
                          <div key={stage.label}>
                            <div className="flex justify-between mb-1">
                              <span>{stage.label}: <strong>{stage.countVal}</strong> đơn ({pct}%)</span>
                              {stage.val && <span className="text-slate-500">{vnd(stage.val)}</span>}
                            </div>
                            <Progress percent={pct} strokeColor={stage.color} showInfo={false} size="small" />
                          </div>
                        );
                      })}
                    </div>

                    {analytics.marketing && (
                      <div className="pt-3 border-t border-slate-100 grid grid-cols-2 gap-2 text-xs">
                        <div className="rounded-lg bg-slate-50 p-2.5">
                          <span className="text-slate-500 block">Mã giảm giá đã dùng (30N)</span>
                          <strong className="text-sm text-slate-900">{analytics.marketing.couponRedemptions30d} lượt</strong>
                        </div>
                        <div className="rounded-lg bg-slate-50 p-2.5">
                          <span className="text-slate-500 block">Giá trị ưu đãi (30N)</span>
                          <strong className="text-sm text-slate-900">{vnd(analytics.marketing.couponDiscountVnd30d)}</strong>
                        </div>
                        <div className="rounded-lg bg-slate-50 p-2.5">
                          <span className="text-slate-500 block">Đăng ký bản tin</span>
                          <strong className="text-sm text-slate-900">{analytics.marketing.newsletterSubscribers} khách</strong>
                        </div>
                        <div className="rounded-lg bg-slate-50 p-2.5">
                          <span className="text-slate-500 block">Xe sẵn kho</span>
                          <strong className="text-sm text-emerald-700">{inventorySummary.IN_STOCK ?? 0} xe</strong>
                        </div>
                        <div className="rounded-lg bg-slate-50 p-2.5">
                          <span className="text-slate-500 block">Chi tiếp thị (30N)</span>
                          <strong className="text-sm text-slate-900">
                            {analytics.marketing.spendVnd30d == null ? "—" : vnd(analytics.marketing.spendVnd30d)}
                          </strong>
                        </div>
                        <div className="rounded-lg bg-slate-50 p-2.5">
                          <span className="text-slate-500 block">Giá trị quy đổi (30N)</span>
                          <strong className="text-sm text-slate-900">
                            {analytics.marketing.attributedValueVnd30d == null ? "—" : vnd(analytics.marketing.attributedValueVnd30d)}
                          </strong>
                        </div>
                        <div className="rounded-lg bg-slate-50 p-2.5">
                          <span className="text-slate-500 block">Doanh thu/chi phí quảng cáo (30N)</span>
                          <strong className="text-sm text-slate-900">
                            {analytics.marketing.roas30d == null
                              ? "—"
                              : `${analytics.marketing.roas30d.toLocaleString("vi-VN", { maximumFractionDigits: 2 })}×`}
                          </strong>
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <TableEmpty title="Đang tổng hợp dữ liệu phễu" hint="Số liệu sẽ hiển thị sau khi tải analytics." />
                )}
              </Card>
            </Col>
          </Row>

          {settlementStats && (
            <Card
              title="Bảng xếp hạng hiệu suất Showroom / Đại lý"
              extra={<Typography.Text type="secondary">Sắp xếp theo đóng góp giá trị giao dịch</Typography.Text>}
            >
              <Table<SettlementStats["dealers"][number]>
                size="middle"
                rowKey="dealerId"
                pagination={{ pageSize: 10, hideOnSinglePage: true }}
                scroll={{ x: 960 }}
                locale={{
                  emptyText: (
                    <TableEmpty
                      title="Chưa có dữ liệu đại lý trong kỳ"
                      hint="Các đơn hàng trong kỳ sẽ tự động xếp hạng theo Showroom tại đây."
                    />
                  ),
                }}
                columns={dealerLeaderboardColumns}
                dataSource={settlementStats.dealers}
              />
            </Card>
          )}
        </>
      )}

      {/* DEALER_MANAGER Regional Cockpit */}
      {role === "DEALER_MANAGER" && (
        <section className="space-y-4">
          <Card size="small">
            {dealers.length === 0 ? (
              <Typography.Text type="secondary">
                Không tải được danh sách showroom từ máy chủ — vui lòng thử tải lại trang.
              </Typography.Text>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <Space wrap>
                  <Tag color="cyan">Chọn Showroom giám sát</Tag>
                  <Select
                    value={managerDealerId}
                    onChange={(v) => setManagerDealerId(v)}
                    options={dealers.map((d) => ({ label: d.name, value: d.id }))}
                    style={{ minWidth: 260 }}
                    disabled={dealers.length <= 1}
                    aria-label="Chọn phòng trưng bày giám sát"
                  />
                </Space>
                {managerDealerId && (
                  <Link href={`/seller?dealerId=${encodeURIComponent(managerDealerId)}`}>
                    <Button type="primary" icon={<BarChartOutlined />}>
                      Mở chi tiết Showroom này
                    </Button>
                  </Link>
                )}
              </div>
            )}
          </Card>

          {managerOverview && (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              <KpiCard title="Giá trị giao dịch showroom" value={vnd(managerOverview.money.gmvVnd)} />
              <Card size="small" styles={{ body: { padding: 16 } }}>
                <div className="flex items-center justify-between gap-2">
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>Doanh thu thuần</Typography.Text>
                  <DeltaPctChip deltaPct={managerStats?.growth.netRevenueMoMPct} />
                </div>
                <div className="mt-1 text-xl font-extrabold text-slate-900">
                  {vnd(managerOverview.money.netRevenueVnd)}
                </div>
              </Card>
              <KpiCard title="Hoa hồng nền tảng" value={vnd(managerOverview.money.commissionVnd)} />
              <KpiCard title="Số dư đối soát" value={vnd(managerOverview.money.balanceVnd)} />
              <KpiCard title="Lái thử sắp tới" value={`${managerOverview.testDrives.upcoming} / ${managerOverview.testDrives.total}`} />
            </div>
          )}

          {managerStats && (
            <Card title="Biểu đồ doanh số 6 tháng — Showroom đang chọn">
              <TrendChart data={managerTrendData} height={240} />
            </Card>
          )}
        </section>
      )}

      {/* Shared Test-Drive Slot Management */}
      <Card title="Mở khung giờ lái thử">
        <Typography.Paragraph type="secondary" style={{ margin: 0, fontSize: 12 }}>
          Chọn showroom đại lý và khung giờ để khách hàng đặt lịch lái thử trực tuyến
        </Typography.Paragraph>
        {dealers.length === 0 && (
          <Alert
            className="mt-3"
            type="warning"
            showIcon
            message="Chưa có đại lý/showroom nào trong hệ thống — không thể tạo khung giờ lái thử."
          />
        )}
        <Form layout="vertical" className="mt-4 flex flex-wrap items-end gap-3">
          <Form.Item label="Đại lý" style={{ marginBottom: 0 }}>
            <Select
              value={dealerId}
              onChange={(value) => setDealerId(value)}
              options={dealers.map((d) => ({ label: d.name, value: d.id }))}
              style={{ minWidth: 230 }}
              disabled={role === "DEALER_MANAGER" || dealers.length === 0}
              aria-label="Chọn đại lý mở khung giờ lái thử"
            />
          </Form.Item>
          <Form.Item label="Ngày" style={{ marginBottom: 0 }}>
            <Input
              aria-label="Ngày mở khung giờ lái thử"
              type="date"
              value={slotDate}
              onChange={(e) => setSlotDate(e.target.value)}
              style={{ width: 176 }}
            />
          </Form.Item>
          <Form.Item label="Giờ bắt đầu" style={{ marginBottom: 0 }}>
            <Input
              aria-label="Giờ bắt đầu khung giờ lái thử"
              type="time"
              value={slotTime}
              onChange={(e) => setSlotTime(e.target.value)}
              style={{ width: 144 }}
            />
          </Form.Item>
          <Form.Item label="Sức chứa" style={{ marginBottom: 0 }}>
            <InputNumber
              aria-label="Sức chứa khung giờ lái thử"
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

      {/* Filterable Orders Table */}
      <Card
        title="Đơn hàng gần đây"
        extra={
          <Space wrap>
            <Typography.Text type="secondary">
              {loaded ? `${filteredOrders.length}/${orders.length} đơn hàng` : "Đang tải dữ liệu…"}
            </Typography.Text>
            {role === "ADMIN" ? (
              <CsvDownloadButton path="/admin/reports/orders.csv" label="Xuất CSV toàn sàn" />
            ) : (
              <Button
                size="small"
                icon={<DownloadOutlined />}
                disabled={filteredOrders.length === 0}
                onClick={() =>
                  downloadCsvFile(
                    "lacviet-orders-manager.csv",
                    ["Ma_Don", "Khach_Hang", "Thu_Dien_Tu", "Dai_Ly", "Trang_Thai", "Gia_Tri_VND", "Dat_Coc_VND", "Ngay_Tao"],
                    filteredOrders.map((o) => [
                      o.id,
                      o.user?.name ?? "",
                      o.user?.email ?? "",
                      o.dealer?.name ?? "",
                      o.status,
                      o.amountVnd,
                      o.depositVnd,
                      o.createdAt,
                    ]),
                  )
                }
              >
                Xuất CSV
              </Button>
            )}
          </Space>
        }
      >
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <Input.Search
            aria-label="Tìm kiếm đơn hàng"
            allowClear
            placeholder="Tìm theo mã đơn, tên khách, thư điện tử hoặc số VIN..."
            value={orderSearch}
            onChange={(e) => setOrderSearch(e.target.value)}
            style={{ width: 280 }}
          />
          <Select
            value={orderStatusFilter}
            onChange={(v) => setOrderStatusFilter(v)}
            style={{ width: 190 }}
            aria-label="Lọc đơn hàng theo trạng thái"
            options={[
              { label: "Tất cả trạng thái", value: "" },
              { label: statusLabelVi("PENDING_DEPOSIT"), value: "PENDING_DEPOSIT" },
              { label: statusLabelVi("DEPOSIT_PAID"), value: "DEPOSIT_PAID" },
              { label: statusLabelVi("DELIVERED"), value: "DELIVERED" },
              { label: statusLabelVi("CANCELLED"), value: "CANCELLED" },
            ]}
          />
          <Select
            value={orderDealerFilter}
            onChange={(v) => setOrderDealerFilter(v)}
            style={{ minWidth: 230 }}
            aria-label="Lọc đơn hàng theo đại lý"
            options={[{ label: "Tất cả đại lý / phòng trưng bày", value: "" }, ...dealers.map((d) => ({ label: d.name, value: d.id }))]}
          />
        </div>

        <Table<Order>
          size="middle"
          rowKey="id"
          loading={!loaded}
          pagination={{ pageSize: 10, hideOnSinglePage: true }}
          scroll={{ x: 960 }}
          locale={{
            emptyText: (
              <TableEmpty
                title="Chưa có đơn hàng khớp bộ lọc"
                hint="Đơn hàng mới sẽ xuất hiện tại đây khi khách hàng hoàn tất đặt cọc."
              />
            ),
          }}
          columns={orderColumns}
          dataSource={filteredOrders}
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
                message="Đại lý này hiện chưa có xe sẵn kho. Hãy thêm xe trong mục Vận hành & Tồn kho trước khi phân bổ."
              />
            ) : (
              <Form layout="vertical">
                <Form.Item label="Chọn xe vật lý (số VIN)">
                  <Select
                    value={allocUnitId}
                    onChange={(v) => setAllocUnitId(v)}
                    aria-label="Chọn xe vật lý để phân bổ"
                    options={unitsForOrder(allocOrder).map((u) => ({
                      label: `${u.model?.name ?? "Xe"} ${u.trim?.name ?? ""} · ${u.vin ?? `Xe-${u.id.slice(-6)}`} · ${statusLabelVi(u.status)}`,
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
