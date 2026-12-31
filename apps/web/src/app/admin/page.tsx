"use client";
import { SearchOutlined } from "@ant-design/icons";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  App,
  Button,
  Card,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Progress,
  Segmented,
  Select,
  Space,
  Table,
  Tag,
  Typography,
} from "antd";
import type { TableProps } from "antd";
import { BarChart3, Download, Store, TrendingUp, TriangleAlert } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { selectedOrderIdFromSearch, withSelectedOrderParam } from "@/lib/admin-orders-ui";
import {
  ADMIN_ORDER_SEARCH_MAX_LENGTH,
  adminOrderStatusCountList,
  adminOrdersDateRangeError,
  adminOrdersFilterKey,
  adminOrdersFilterSuffix,
  adminOrdersListPath,
  adminOrdersSummaryPath,
  hasActiveAdminOrderFilters,
  normalizeAdminOrderFilters,
  normalizeAdminOrdersSummary,
  type AdminOrderSort,
  type AdminOrdersFilters,
  type AdminOrdersSummary,
} from "@/lib/admin-orders-query";
import { orderDeliveryApiPath } from "@/lib/order-delivery";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { statusLabelVi } from "@/components/admin/antd/StatusTag";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";
import { OrderDetailDrawer } from "@/components/admin/OrderDetailDrawer";
import { AdminAiInsightPanel } from "@/components/admin/AdminAiInsightPanel";
import { CockpitKpiCard } from "@/components/admin/cockpit/CockpitKpiCard";
import { CockpitRatioChip } from "@/components/admin/cockpit/CockpitRatioChip";
import { DarkTrendChart } from "@/components/admin/cockpit/DarkTrendChart";
import { StatusDotChip } from "@/components/admin/cockpit/StatusDotChip";
import { CsvDownloadButton } from "@/components/finance/CsvDownloadButton";
import { downloadCsvFile } from "@/lib/csv";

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
    paidCumulativeValueVnd?: string;
    allocatedValueVnd?: string;
    deliveredValueVnd: string;
    cancelledValueVnd: string;
    totalCount?: number;
    pendingCount?: number;
    depositPaidCount?: number;
    paidCumulativeCount?: number;
    allocatedCount?: number;
    deliveredCount?: number;
    cancelledCount?: number;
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

const ORDER_SORT_OPTIONS: Array<{ label: string; value: AdminOrderSort }> = [
  { label: "Mới nhất", value: "createdAt_desc" },
  { label: "Cũ nhất", value: "createdAt_asc" },
  { label: "Giá trị cao nhất", value: "amount_desc" },
  { label: "Giá trị thấp nhất", value: "amount_asc" },
  { label: "Tiền cọc cao nhất", value: "deposit_desc" },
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
  const [orderTotal, setOrderTotal] = useState(0);
  // Server offset tracks raw rows fetched (not deduped/filtered visible rows),
  // so duplicate pages caused by new orders shifting offsets still advance.
  const [orderOffset, setOrderOffset] = useState(0);
  const [ordersExhausted, setOrdersExhausted] = useState(false);
  const [orderListShifted, setOrderListShifted] = useState(false);
  const [loadingMoreOrders, setLoadingMoreOrders] = useState(false);
  const orderOffsetRef = useRef(0);
  const loadMoreReqRef = useRef(0);
  const [dealers, setDealers] = useState<Dealer[]>([]);
  const [units, setUnits] = useState<VehicleUnit[]>([]);
  // Units offered by the allocate modal: fetched from the server for the
  // order's dealer, so a unit outside the dashboard's first batch is still
  // reachable.
  const [allocUnits, setAllocUnits] = useState<VehicleUnit[]>([]);
  const [allocUnitsLoading, setAllocUnitsLoading] = useState(false);
  const [allocUnitsError, setAllocUnitsError] = useState("");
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
  // Rapid period switches or action-triggered reloads must not let an older
  // response overwrite the newer period's numbers (or its errors/loaded flag).
  const loadSeqRef = useRef(0);

  const [orderSearch, setOrderSearch] = useState("");
  const [debouncedOrderSearch, setDebouncedOrderSearch] = useState("");
  const [orderStatusFilter, setOrderStatusFilter] = useState("");
  const [orderDealerFilter, setOrderDealerFilter] = useState("");
  const [orderFrom, setOrderFrom] = useState("");
  const [orderTo, setOrderTo] = useState("");
  const [orderSort, setOrderSort] = useState<AdminOrderSort>("createdAt_desc");
  const [orderSummary, setOrderSummary] = useState<AdminOrdersSummary | null>(null);
  const [ordersRefreshing, setOrdersRefreshing] = useState(false);
  const [orderListError, setOrderListError] = useState("");
  // Every list/summary request captures this sequence; debounced filter
  // changes, period reloads and retries bump it so stale responses cannot
  // overwrite the newest filter's rows or summary cards.
  const orderQuerySeqRef = useRef(0);
  const lastOrderFilterKeyRef = useRef("");

  const [allocOrder, setAllocOrder] = useState<Order | null>(null);
  const [allocUnitId, setAllocUnitId] = useState("");
  const [allocBusy, setAllocBusy] = useState(false);
  const [deliveringOrderId, setDeliveringOrderId] = useState<string | null>(null);
  const [detailOrderId, setDetailOrderId] = useState<string | null>(null);
  const initialOrderParamSyncedRef = useRef(false);

  const applyDetailUrl = useCallback((nextId: string | null) => {
    if (typeof window === "undefined") return;
    const currentSearch = window.location.search;
    const nextSearch = withSelectedOrderParam(currentSearch, nextId);
    if (nextSearch === currentSearch) return;
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${nextSearch}${window.location.hash}`,
    );
  }, []);

  const openOrderDetail = useCallback(
    (orderId: string) => {
      setDetailOrderId(orderId);
      applyDetailUrl(orderId);
    },
    [applyDetailUrl],
  );

  const closeOrderDetail = useCallback(() => {
    setDetailOrderId(null);
    applyDetailUrl(null);
  }, [applyDetailUrl]);

  // Deep-link `?order=<id>` on first load and on browser back/forward, without
  // a full navigation and without a state->URL effect that could loop.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const syncFromLocation = () => {
      const nextId = selectedOrderIdFromSearch(window.location.search);
      setDetailOrderId((previous) => (previous === nextId ? previous : nextId));
    };
    if (!initialOrderParamSyncedRef.current) {
      initialOrderParamSyncedRef.current = true;
      syncFromLocation();
    }
    window.addEventListener("popstate", syncFromLocation);
    return () => window.removeEventListener("popstate", syncFromLocation);
  }, []);

  const activeOrderFilters = useMemo<AdminOrdersFilters>(
    () => ({
      q: debouncedOrderSearch,
      status: orderStatusFilter,
      dealerId: orderDealerFilter,
      from: orderFrom,
      to: orderTo,
      sort: orderSort,
    }),
    [debouncedOrderSearch, orderStatusFilter, orderDealerFilter, orderFrom, orderTo, orderSort],
  );
  const activeOrderFiltersRef = useRef<AdminOrdersFilters>(activeOrderFilters);
  activeOrderFiltersRef.current = activeOrderFilters;

  // Debounce only free-text search; every filter change then refetches page 1
  // plus the filtered summary from the server instead of filtering loaded rows.
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedOrderSearch(orderSearch.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [orderSearch]);

  const loadOrders = useCallback(async (filtersInput?: AdminOrdersFilters) => {
    const filters = normalizeAdminOrderFilters(filtersInput ?? activeOrderFiltersRef.current);
    const filterKey = adminOrdersFilterKey(filters);
    lastOrderFilterKeyRef.current = filterKey;
    const dateError = adminOrdersDateRangeError(filters.from, filters.to);
    const cancelPending = () => {
      orderQuerySeqRef.current += 1;
      loadMoreReqRef.current += 1;
      setLoadingMoreOrders(false);
    };
    if (dateError) {
      cancelPending();
      setOrdersRefreshing(false);
      setOrderListError(dateError);
      setOrders([]);
      setOrderSummary(null);
      setOrderTotal(0);
      orderOffsetRef.current = 0;
      setOrderOffset(0);
      setOrdersExhausted(true);
      setOrderListShifted(false);
      return;
    }
    const token = localStorage.getItem(tokenStorageKey);
    if (!token) return;
    if (role !== "ADMIN" && role !== "DEALER_MANAGER") return;
    const seq = orderQuerySeqRef.current + 1;
    orderQuerySeqRef.current = seq;
    loadMoreReqRef.current += 1;
    setLoadingMoreOrders(false);
    setOrdersRefreshing(true);
    setOrderListError("");
    try {
      const [orderData, summaryData] = await Promise.all([
        apiFetch<Order[]>(adminOrdersListPath(filters, { skip: 0, take: 100 }), { token }),
        apiFetch<unknown>(adminOrdersSummaryPath(filters), { token }),
      ]);
      if (seq !== orderQuerySeqRef.current) return;
      const rawOrders = Array.isArray(orderData) ? orderData : [];
      const summary = normalizeAdminOrdersSummary(summaryData, rawOrders.length);
      orderOffsetRef.current = rawOrders.length;
      setOrderOffset(rawOrders.length);
      setOrdersExhausted(rawOrders.length === 0 || rawOrders.length >= summary.total);
      setOrderListShifted(false);
      setOrders(rawOrders);
      setOrderSummary(summary);
      setOrderTotal(summary.total);
    } catch (e) {
      if (seq !== orderQuerySeqRef.current) return;
      setOrderListError(apiErrorMessageVi(e));
      setOrders([]);
      setOrderSummary(null);
      setOrderTotal(0);
      orderOffsetRef.current = 0;
      setOrderOffset(0);
      setOrdersExhausted(true);
      setOrderListShifted(false);
    } finally {
      if (seq === orderQuerySeqRef.current) setOrdersRefreshing(false);
    }
  }, [role]);

  const load = useCallback(async () => {
    const seq = loadSeqRef.current + 1;
    loadSeqRef.current = seq;
    // Any in-flight load-more belongs to the previous load/period.
    loadMoreReqRef.current += 1;
    setLoadingMoreOrders(false);
    // A full reload supersedes any in-flight filter query too.
    const orderSeqAtStart = orderQuerySeqRef.current + 1;
    orderQuerySeqRef.current = orderSeqAtStart;
    setOrdersRefreshing(false);
    setOrderListError("");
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

      const orderFilters = activeOrderFiltersRef.current;
      const orderFilterKey = adminOrdersFilterKey(orderFilters);
      const orderListUrl = adminOrdersListPath(orderFilters, { skip: 0, take: 100 });
      const orderSummaryUrl = adminOrdersSummaryPath(orderFilters);

      if (userRole === "ADMIN") {
        const dealerData = await apiFetch<Dealer[]>("/dealers");
        if (seq !== loadSeqRef.current) return;
        const dList = Array.isArray(dealerData) ? dealerData : [];
        setDealers(dList);
        setDealerId((previous) =>
          dList.length > 0 && !dList.some((dealer) => dealer.id === previous) ? dList[0].id : previous,
        );

        const range = computePeriodRange(periodKey);
        const [orderData, orderSummaryData, analyticsData, unitData, statsData] = await Promise.all([
          apiFetch<Order[]>(orderListUrl, { token }),
          apiFetch<unknown>(orderSummaryUrl, { token }),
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
        if (seq !== loadSeqRef.current) return;
        if (orderSeqAtStart === orderQuerySeqRef.current) {
          const rawOrders = Array.isArray(orderData) ? orderData : [];
          const summary = normalizeAdminOrdersSummary(orderSummaryData, rawOrders.length);
          orderOffsetRef.current = rawOrders.length;
          setOrderOffset(rawOrders.length);
          setOrdersExhausted(rawOrders.length === 0 || rawOrders.length >= summary.total);
          setOrderListShifted(false);
          setOrders(rawOrders);
          setOrderSummary(summary);
          setOrderTotal(summary.total);
          lastOrderFilterKeyRef.current = orderFilterKey;
        }
        setAnalytics(analyticsData);
        setUnits(Array.isArray(unitData) ? unitData : []);
        setSettlementStats(statsData);
        setManagerOverview(null);
        setManagerStats(null);
      } else {
        // DEALER_MANAGER: the server pins an omitted dealerId to the manager's
        // bound dealer. Do not guess/probe a foreign dealer client-side; an
        // unbound account must surface as an error instead of falling open.
        const [orderData, orderSummaryData, mOverview, mStats] = await Promise.all([
          apiFetch<Order[]>(orderListUrl, { token }),
          apiFetch<unknown>(orderSummaryUrl, { token }),
          captureSection("managerOverview", apiFetch<ManagerDealerOverview>("/selling/overview", { token }), null),
          captureSection("managerStats", apiFetch<ManagerDealerStats>("/selling/stats?months=6", { token }), null),
        ]);
        if (seq !== loadSeqRef.current) return;
        if (orderSeqAtStart === orderQuerySeqRef.current) {
          const rawOrders = Array.isArray(orderData) ? orderData : [];
          const summary = normalizeAdminOrdersSummary(orderSummaryData, rawOrders.length);
          orderOffsetRef.current = rawOrders.length;
          setOrderOffset(rawOrders.length);
          setOrdersExhausted(rawOrders.length === 0 || rawOrders.length >= summary.total);
          setOrderListShifted(false);
          setOrders(rawOrders);
          setOrderSummary(summary);
          setOrderTotal(summary.total);
          lastOrderFilterKeyRef.current = orderFilterKey;
        }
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
          setDealerId((previous) => (previous === ownDealer.id ? previous : ownDealer.id));
          setManagerDealerId((previous) => (previous === ownDealer.id ? previous : ownDealer.id));
        } else {
          setManagerDealerId((previous) => (previous ? "" : previous));
        }
      }
      setSectionErrors(nextSectionErrors);
    } catch (e) {
      if (seq !== loadSeqRef.current) return;
      setError(apiErrorMessageVi(e));
    } finally {
      if (seq === loadSeqRef.current) setLoaded(true);
    }
    // Chỉ kỳ báo cáo đổi dữ liệu phía server; dealer mặc định được đồng bộ bằng
    // functional update nên không được kéo cả trang tải lại (mỗi lần như vậy
    // nhân đôi request orders/analytics/inventory).
  }, [periodKey]);

  useEffect(() => {
    void load();
  }, [load]);

  // Filter changes fetch the matching page from the backend after the search
  // debounce; role transitions from the initial load keep the same filter key
  // so they never trigger a duplicate request.
  useEffect(() => {
    if (role !== "ADMIN" && role !== "DEALER_MANAGER") return;
    if (adminOrdersFilterKey(activeOrderFilters) === lastOrderFilterKeyRef.current) return;
    void loadOrders(activeOrderFilters);
  }, [activeOrderFilters, role, loadOrders]);

  function clearOrderFilters() {
    setOrderSearch("");
    setDebouncedOrderSearch("");
    setOrderStatusFilter("");
    setOrderDealerFilter("");
    setOrderFrom("");
    setOrderTo("");
    setOrderSort("createdAt_desc");
  }

  async function loadMoreOrders() {
    if (loadingMoreOrders || ordersExhausted) return;
    if (orderOffset >= orderTotal && !orderListShifted) return;
    const token = localStorage.getItem(tokenStorageKey);
    if (!token) return;
    const loadSeqAtStart = loadSeqRef.current;
    const requestSeq = ++loadMoreReqRef.current;
    const offset = orderOffsetRef.current;
    const filterSuffix = adminOrdersFilterSuffix(activeOrderFiltersRef.current);
    setLoadingMoreOrders(true);
    try {
      const next = await apiFetch<Order[]>(`/admin/orders?skip=${offset}&take=100${filterSuffix}`, { token });
      if (loadSeqAtStart !== loadSeqRef.current || requestSeq !== loadMoreReqRef.current) return;
      const items = Array.isArray(next) ? next : [];
      if (items.length === 0) {
        setOrdersExhausted(true);
        setOrderListShifted(false);
        setOrderTotal(orders.length);
        void message.info("Đã tải hết đơn hàng.");
        return;
      }
      const nextOffset = offset + items.length;
      orderOffsetRef.current = nextOffset;
      setOrderOffset(nextOffset);
      const seen = new Set(orders.map((order) => order.id));
      const fresh = items.filter((order) => !seen.has(order.id));
      if (fresh.length === 0) {
        // New orders shifted the server offsets so this page repeated already
        // loaded rows. Keep the cursor advanced and the button visible; tell
        // the operator to reload instead of pretending history is exhausted.
        setOrderListShifted(true);
        void message.warning("Có đơn hàng mới ở đầu danh sách; tải lại để đồng bộ.");
        return;
      }
      setOrderListShifted(false);
      setOrders((previous) => {
        const seenNow = new Set(previous.map((order) => order.id));
        return [...previous, ...fresh.filter((order) => !seenNow.has(order.id))];
      });
    } catch (e) {
      if (loadSeqAtStart !== loadSeqRef.current || requestSeq !== loadMoreReqRef.current) return;
      void message.error(apiErrorMessageVi(e));
    } finally {
      if (loadSeqAtStart === loadSeqRef.current && requestSeq === loadMoreReqRef.current) {
        setLoadingMoreOrders(false);
      }
    }
  }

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
          date: slotDate,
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

  /** Server-side, dealer-scoped unit list for the allocation picker. */
  async function loadAllocUnits(order: Order) {
    const token = localStorage.getItem(tokenStorageKey);
    const targetDealerId = order.dealerId || order.dealer?.id;
    setAllocUnitsLoading(true);
    setAllocUnitsError("");
    try {
      const query = targetDealerId ? `?dealerId=${encodeURIComponent(targetDealerId)}` : "";
      const list = await apiFetch<VehicleUnit[]>(`/admin/inventory${query}`, { token });
      setAllocUnits(Array.isArray(list) ? list : []);
    } catch (e) {
      // Keep the dashboard snapshot usable, but say the list is partial.
      setAllocUnits([]);
      setAllocUnitsError(apiErrorMessageVi(e));
    } finally {
      setAllocUnitsLoading(false);
    }
  }

  function openAllocateModal(order: Order) {
    setAllocOrder(order);
    const preferredId = order.reservation?.vehicleUnitId ?? "";
    setAllocUnitId(preferredId);
    void loadAllocUnits(order);
  }

  /** Server list first, dashboard snapshot as fallback when the fetch failed. */
  function allocableUnits(order: Order) {
    const source = allocUnits.length > 0 || !allocUnitsError ? allocUnits : units;
    const targetDealerId = order.dealerId || order.dealer?.id;
    return source.filter(
      (u) =>
        (!targetDealerId || u.dealerId === targetDealerId) &&
        (u.status === "IN_STOCK" || u.id === order.reservation?.vehicleUnitId),
    );
  }

  // Preselect the first allocable unit once the server list actually arrives.
  useEffect(() => {
    if (!allocOrder || allocUnitId || allocUnitsLoading) return;
    const list = allocableUnits(allocOrder);
    if (list.length > 0) setAllocUnitId(list[0].id);
  }, [allocOrder, allocUnitId, allocUnits, allocUnitsLoading]);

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

  /**
   * ALLOCATED -> DELIVERED handover. Both hub roles use the single dealer-scoped
   * `/selling` edge: ADMIN names the order's dealer in the query string (the API
   * rejects scope-less admin calls), while a DEALER_MANAGER is pinned server-side
   * and the hint is ignored — so passing the order's dealer is correct for both.
   */
  async function confirmDelivery(order: Order) {
    if (order.status !== "ALLOCATED") return;
    const token = localStorage.getItem(tokenStorageKey);
    setDeliveringOrderId(order.id);
    try {
      await apiFetch(orderDeliveryApiPath(order.id, order.dealerId ?? order.dealer?.id), {
        method: "POST",
        token,
        body: JSON.stringify({}),
      });
      void message.success("Đã xác nhận giao xe.");
      await load();
    } catch (e) {
      void message.error(apiErrorMessageVi(e));
    } finally {
      setDeliveringOrderId(null);
    }
  }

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
          { label: "Giá trị giao dịch", value: Number(row.gmvVnd ?? 0), color: "#3b9dff" },
          { label: "Doanh thu thuần", value: Number(row.netRevenueVnd ?? 0), color: "#22d3ee" },
          { label: "Hoa hồng", value: Number(row.commissionVnd ?? 0), color: "#c0c1ff" },
        ],
      })),
    [settlementStats],
  );

  const managerTrendData = useMemo(
    () =>
      (managerStats?.series ?? []).map((row) => ({
        bucket: row.month,
        values: [
          { label: "Giá trị giao dịch", value: Number(row.gmvVnd ?? 0), color: "#3b9dff" },
          { label: "Doanh thu thuần", value: Number(row.netRevenueVnd ?? 0), color: "#22d3ee" },
          { label: "Hoa hồng", value: Number(row.commissionVnd ?? 0), color: "#c0c1ff" },
        ],
      })),
    [managerStats],
  );

  const totalPlatformGmv = Number(settlementStats?.totals.gmvVnd ?? 0);

  const settlementSparklines = useMemo(() => {
    const series = settlementStats?.series ?? [];
    return {
      gmv: series.map((row) => Number(row.gmvVnd ?? 0)),
      netRevenue: series.map((row) => Number(row.netRevenueVnd ?? 0)),
      commission: series.map((row) => Number(row.commissionVnd ?? 0)),
      orders: series.map((row) => Number(row.orders ?? 0)),
    };
  }, [settlementStats]);

  const managerSparklines = useMemo(() => {
    const series = managerStats?.series ?? [];
    return {
      gmv: series.map((row) => Number(row.gmvVnd ?? 0)),
      netRevenue: series.map((row) => Number(row.netRevenueVnd ?? 0)),
      commission: series.map((row) => Number(row.commissionVnd ?? 0)),
      orders: series.map((row) => Number(row.orders ?? 0)),
    };
  }, [managerStats]);

  const recentOrders = useMemo(
    () =>
      [...orders]
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .slice(0, 4),
    [orders],
  );

  const lowStockGroups = useMemo(() => {
    const grouped = new Map<string, { key: string; label: string; count: number }>();
    let totalInStock = 0;
    for (const unit of units) {
      if (unit.status !== "IN_STOCK") continue;
      totalInStock += 1;
      const modelName = unit.model?.name ?? "Xe chưa phân loại";
      const trimName = unit.trim?.name ? ` (${unit.trim.name})` : "";
      const label = `${modelName}${trimName}`;
      const key = `${unit.model?.name ?? "unknown"}:${unit.trim?.name ?? "base"}`;
      const current = grouped.get(key) ?? { key, label, count: 0 };
      current.count += 1;
      grouped.set(key, current);
    }
    return [...grouped.values()]
      .sort((a, b) => a.count - b.count || a.label.localeCompare(b.label, "vi-VN"))
      .slice(0, 3)
      .map((item) => ({ ...item, percent: totalInStock > 0 ? (item.count / totalInStock) * 100 : 0 }));
  }, [units]);

  const orderColumns: TableProps<Order>["columns"] = [
    {
      title: "Đơn hàng",
      dataIndex: "id",
      render: (value: string, order) => (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            openOrderDetail(order.id);
          }}
          aria-label={`Xem chi tiết đơn ${order.id}`}
          className="inline-flex min-h-11 items-center rounded px-1.5 text-xs font-semibold tracking-[0.04em] text-[#a2c9ff] hover:text-[#d4e4fa] hover:underline focus-visible:ring-2 focus-visible:ring-[#3b9dff]"
        >
          {value.slice(-8)}
        </button>
      ),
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
              <StatusDotChip status={p.status} />
              <span className="text-[10px] uppercase tracking-wide text-[#8a919e]">{p.provider}</span>
            </span>
          ))}
        </Space>
      ),
    },
    {
      title: "Trạng thái",
      render: (_, order) => (
        <Space orientation="vertical" size={2}>
          <StatusDotChip status={order.status} />
          {order.reservation?.vehicleUnit?.vin && (
            <Tag
              style={{
                marginInlineEnd: 0,
                fontSize: 11,
                color: "#a2c9ff",
                background: "rgba(59, 157, 255, 0.1)",
                borderColor: "rgba(59, 157, 255, 0.25)",
                fontVariantNumeric: "tabular-nums",
              }}
            >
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
                <StatusDotChip status={r.status} />
                <span className="text-xs">{vnd(r.amountVnd)}</span>
              </span>
            ))}
          </Space>
        ),
    },
    ...(role === "ADMIN" || role === "DEALER_MANAGER"
      ? [
          {
            title: "Thao tác",
            render: (_: unknown, order: Order) => (
              <div
                className="inline-flex flex-wrap items-center gap-2"
                onClick={(event) => event.stopPropagation()}
              >
                <Button
                  size="small"
                  aria-label={`Xem chi tiết đơn ${order.id}`}
                  className="min-h-11 focus-visible:ring-2 focus-visible:ring-[#3b9dff]"
                  onClick={() => openOrderDetail(order.id)}
                >
                  Xem chi tiết
                </Button>
                {order.status === "DEPOSIT_PAID" && role === "ADMIN" ? (
                  <Button size="small" type="primary" onClick={() => openAllocateModal(order)}>
                    Phân bổ xe
                  </Button>
                ) : null}
                {order.status === "ALLOCATED" ? (
                  <Popconfirm
                    title="Xác nhận đã bàn giao xe cho khách?"
                    okText="Xác nhận giao xe"
                    cancelText="Hủy"
                    onConfirm={() => void confirmDelivery(order)}
                  >
                    <Button size="small" type="primary" loading={deliveringOrderId === order.id}>
                      Xác nhận giao xe
                    </Button>
                  </Popconfirm>
                ) : null}
              </div>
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
          <span className="font-semibold text-[#d4e4fa]">{d.dealerName ?? d.dealerId}</span>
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
        return <Progress percent={share} size="small" strokeColor="#3b9dff" style={{ minWidth: 90 }} />;
      },
    },
    { title: "Số dư công nợ", dataIndex: "balanceVnd", align: "right", render: (v: string) => vnd(v) },
    {
      title: "Chi tiết",
      render: (_, d) => (
        <Button
          size="small"
          icon={<BarChart3 size={15} />}
          href={`/seller?dealerId=${encodeURIComponent(d.dealerId)}`}
          aria-label={`Xem chi tiết ${d.dealerName ?? d.dealerId}`}
        >
          Xem chi tiết
        </Button>
      ),
    },
  ];

  if (error) {
    return (
      <div className="mx-auto max-w-3xl py-10">
        <div className="admin-glass-card rounded-xl p-6 sm:p-8">
          <h1 className="text-[22px] font-semibold leading-7 tracking-[-0.01em] text-[#d4e4fa]">Bảng điều hành quản trị</h1>
          <div className="mt-5">
            <Alert type="error" showIcon title={error} />
          </div>
          <div className="mt-5 flex flex-wrap gap-3">
            <Button type="primary" onClick={() => void load()}>
              Thử lại
            </Button>
            <Button href="/login?next=/admin">Đăng nhập lại</Button>
            <Button href="/">Về trang chủ</Button>
          </div>
        </div>
      </div>
    );
  }

  // An order's status is its *current* state, so a delivered order left
  // DEPOSIT_PAID behind: the stages below are cumulative, which is the only
  // shape that can carry a conversion rate and a drop-off count per step.
  // Counts come from GET /admin/settlement/stats' selected window GROUP BY,
  // the same cohort as the money values shown beside them — never the all-time
  // analytics order totals.
  const settlementFunnel = settlementStats?.funnel;
  const funnelTotalOrders = settlementFunnel?.totalCount ?? 0;
  const funnelPending = settlementFunnel?.pendingCount ?? 0;
  const funnelCancelled = settlementFunnel?.cancelledCount ?? 0;
  const funnelDelivered = settlementFunnel?.deliveredCount ?? 0;
  const funnelAllocated = settlementFunnel?.allocatedCount ?? 0;
  const funnelPaid = settlementFunnel?.paidCumulativeCount ?? 0;
  const funnelStageRate = (count: number, previous: number) =>
    previous > 0 ? Math.round((count / previous) * 100) : 0;
  const selectedPeriodLabel = PERIOD_OPTIONS.find((option) => option.value === periodKey)?.label ?? "";

  return (
    <div className="space-y-6">
      {/* Command header — data and actions unchanged, visual system replaced. */}
      <section className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-[22px] font-semibold leading-7 tracking-[-0.01em] text-[#d4e4fa] sm:text-[28px] sm:leading-9 sm:tracking-[-0.015em]">
              {role === "ADMIN" ? "Trung tâm Điều hành & Chỉ số Bán hàng" : "Bảng điều hành Quản lý Đại lý"}
            </h1>
            {role ? (
              <Tag color={role === "ADMIN" ? "blue" : "cyan"} className="m-0">
                {role === "ADMIN" ? "Quản trị viên · Toàn hệ thống" : "Quản lý đại lý · Khu vực"}
              </Tag>
            ) : null}
          </div>
          <p className="mt-1 max-w-3xl text-[13px] leading-[18px] text-[#c0c7d4]">
            {role === "ADMIN"
              ? "Giám sát doanh số đa showroom, phễu chuyển đổi đơn hàng, hoa hồng và tồn kho toàn quốc."
              : "Theo dõi doanh số theo từng Showroom, hiệu suất chuyển đổi đặt cọc và điều phối lịch lái thử."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          {role === "ADMIN" ? (
            <>
              <Segmented
                aria-label="Kỳ phân tích"
                options={PERIOD_OPTIONS}
                value={periodKey}
                onChange={(v) => setPeriodKey(v as PeriodKey)}
              />
              <Button href="/admin/finance" icon={<TrendingUp size={16} />}>
                Tài chính
              </Button>
              <Button href="/admin/operations">Vận hành &amp; Tồn kho</Button>
            </>
          ) : null}
          <Button href="/seller" icon={<Store size={16} />}>
            Xem chi tiết Showroom
          </Button>
        </div>
      </section>

      {(Object.keys(SECTION_ERROR_TITLES) as SectionErrorKey[]).map((key) =>
        sectionErrors[key] ? (
          <Alert
            key={key}
            type="error"
            showIcon
            title={SECTION_ERROR_TITLES[key]}
            description={sectionErrors[key]}
            action={
              <Button size="small" onClick={() => void load()}>
                Thử lại
              </Button>
            }
          />
        ) : null,
      )}

      {/* ADMIN executive cockpit */}
      {role === "ADMIN" && (
        <div className="space-y-5">
          {settlementStats ? (
            <section className="space-y-4" aria-label="Chỉ số tài chính nền tảng">
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
                <CockpitKpiCard
                  title="Tổng giá trị giao dịch"
                  value={vnd(settlementStats.totals.gmvVnd)}
                  deltaPct={settlementStats.deltas.gmvPct}
                  deltaHint="(kỳ trước)"
                  sparkline="revenue"
                  sparklineValues={settlementSparklines.gmv}
                />
                <CockpitKpiCard
                  title="Doanh thu thuần"
                  value={vnd(settlementStats.totals.netRevenueVnd)}
                  deltaPct={settlementStats.deltas.netRevenuePct}
                  deltaHint="(kỳ trước)"
                  sparkline="orders"
                  sparklineValues={settlementSparklines.netRevenue}
                />
                <CockpitKpiCard
                  title="Hoa hồng nền tảng"
                  value={vnd(settlementStats.totals.commissionVnd)}
                  deltaPct={settlementStats.deltas.commissionPct}
                  deltaHint="(kỳ trước)"
                  sparkline="inventory"
                  sparklineValues={settlementSparklines.commission}
                />
                <CockpitKpiCard
                  title="Đơn hàng hợp lệ"
                  value={Number(settlementStats.totals.orders).toLocaleString("vi-VN")}
                  deltaPct={settlementStats.deltas.ordersPct}
                  deltaHint="(kỳ trước)"
                  sparkline="testDrive"
                  sparklineValues={settlementSparklines.orders}
                />
              </div>
              <div className="admin-glass-card flex flex-wrap items-center gap-2 rounded-xl p-3 sm:p-4">
                <CockpitRatioChip label="Tỷ lệ hoa hồng" bps={settlementStats.totals.takeRateBps} />
                <CockpitRatioChip label="Gánh nặng mã giảm giá" bps={settlementStats.totals.discountBurdenBps} />
                <CockpitRatioChip label="Tỉ lệ hoàn cọc" bps={settlementStats.totals.refundRateBps} />
                <CockpitRatioChip label="Tỉ lệ huỷ" bps={settlementStats.totals.cancelRateBps} />
                <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5">
                  <span className="text-[11px] font-medium uppercase leading-[14px] tracking-[0.04em] text-[#8a919e]">Giá trị đơn TB</span>
                  <strong className="text-[13px] font-semibold leading-[18px] text-[#d4e4fa]">{vnd(settlementStats.totals.avgOrderValueVnd)}</strong>
                </span>
              </div>
            </section>
          ) : null}

          {analytics ? (
            <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Chỉ số vận hành toàn sàn (mọi thời điểm)">
              <CockpitKpiCard title="Tổng đơn toàn sàn" value={analytics.orders.total} meta="Toàn sàn" sparkline="orders" />
              <CockpitKpiCard title="Tiền cọc đã thu" value={vnd(analytics.money.depositsCollectedVnd)} meta="Toàn sàn" sparkline="revenue" />
              <CockpitKpiCard title="Tỉ lệ chốt cọc" value={`${analytics.orders.conversionRate}%`} meta="Toàn sàn" sparkline="inventory" />
              <CockpitKpiCard title="Lịch hẹn lái thử" value={analytics.testDrives.total} meta="Toàn sàn" sparkline="testDrive" />
            </section>
          ) : null}

          <AdminAiInsightPanel role={role} />

          <section className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            <div className="xl:col-span-8">
              <Card
                title="Biểu đồ doanh số & Hoa hồng toàn nền tảng"
                extra={
                  <CsvDownloadButton
                    path={`/admin/reports/finance.csv?from=${encodeURIComponent(computePeriodRange(periodKey).from)}&to=${encodeURIComponent(computePeriodRange(periodKey).to)}`}
                    label="CSV Tài chính"
                  />
                }
              >
                {loaded ? (
                  <DarkTrendChart data={adminTrendData} height={270} />
                ) : (
                  <div className="h-[270px] animate-pulse rounded-lg bg-white/5" aria-label="Đang tải biểu đồ" />
                )}
              </Card>
            </div>

            <div className="flex flex-col gap-5 xl:col-span-4">
              <div className="admin-glass-card rounded-xl p-5">
                <div className="mb-4 flex items-center justify-between gap-3">
                  <h2 className="text-[15px] font-semibold leading-[22px] text-[#d4e4fa]">Đơn hàng gần đây</h2>
                  <a className="text-[11px] font-medium leading-[14px] text-[#a2c9ff] hover:underline" href="#admin-orders">
                    Xem tất cả
                  </a>
                </div>
                {!loaded ? (
                  <p className="rounded-lg border border-dashed border-[#404752]/70 px-3 py-4 text-[13px] leading-[18px] text-[#8a919e]" aria-busy="true">
                    Đang tải đơn hàng…
                  </p>
                ) : recentOrders.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-[#404752]/70 px-3 py-4 text-[13px] leading-[18px] text-[#8a919e]">
                    Chưa có đơn hàng nào.
                  </p>
                ) : (
                  <div>
                    {recentOrders.map((order, index) => (
                      <div
                        key={order.id}
                        className={`flex min-h-[52px] items-center justify-between gap-3 py-2 ${index < recentOrders.length - 1 ? "border-b border-[#404752]/15" : ""}`}
                      >
                        <div className="min-w-0">
                          <div className="truncate text-[14px] font-medium leading-5 text-[#d4e4fa]">Đơn #{order.id.slice(-8)}</div>
                          <div className="truncate text-[11px] leading-[14px] text-[#8a919e]">
                            {order.user?.name ?? "Khách hàng"} · {new Date(order.createdAt).toLocaleDateString("vi-VN")}
                          </div>
                        </div>
                        <StatusDotChip status={order.status} />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="admin-glass-card rounded-xl p-5">
                <div className="mb-4 flex items-center justify-between gap-3">
                  <h2 className="text-[15px] font-semibold leading-[22px] text-[#d4e4fa]">Xe sắp hết trong kho</h2>
                  <TriangleAlert aria-hidden size={20} className="text-[#ffb4ab]" />
                </div>
                {!loaded ? (
                  <p className="rounded-lg border border-dashed border-[#404752]/70 px-3 py-4 text-[13px] leading-[18px] text-[#8a919e]" aria-busy="true">
                    Đang tải tồn kho…
                  </p>
                ) : lowStockGroups.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-[#404752]/70 px-3 py-4 text-[13px] leading-[18px] text-[#8a919e]">
                    Chưa có xe sẵn kho để theo dõi.
                  </p>
                ) : (
                  <div className="space-y-4">
                    {lowStockGroups.map((item) => {
                      const color = item.count <= 3 ? "#ffb4ab" : item.count <= 6 ? "#8c8fff" : "#3b9dff";
                      return (
                        <div key={item.key}>
                          <div className="mb-1.5 flex justify-between gap-3 text-[13px] leading-[18px]">
                            <span className="min-w-0 truncate font-medium text-[#d4e4fa]">{item.label}</span>
                            <span className="shrink-0 font-semibold" style={{ color }}>
                              {item.count} xe
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#273647]">
                            <div className="h-full rounded-full" style={{ width: `${item.percent}%`, backgroundColor: color }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </section>

          <Card
            title="Phễu chuyển đổi theo kỳ"
            extra={<Typography.Text type="secondary">Kỳ {selectedPeriodLabel}</Typography.Text>}
          >
            {settlementStats ? (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                <div className="space-y-3 lg:col-span-5">
                  {[
                    { label: "Đơn tạo mới", count: funnelTotalOrders, previous: null, color: "#c0c7d4", val: undefined },
                    {
                      label: "Đã đặt cọc",
                      count: funnelPaid,
                      previous: funnelTotalOrders,
                      color: "#8c8fff",
                      val: settlementFunnel?.paidCumulativeValueVnd ?? settlementFunnel?.depositPaidValueVnd,
                    },
                    { label: "Đã phân bổ", count: funnelAllocated, previous: funnelPaid, color: "#fbbf24", val: settlementFunnel?.allocatedValueVnd },
                    { label: "Đã bàn giao", count: funnelDelivered, previous: funnelAllocated, color: "#34d399", val: settlementFunnel?.deliveredValueVnd },
                  ].map((stage) => {
                    const pct = stage.previous == null ? 100 : funnelStageRate(stage.count, stage.previous);
                    const lost = stage.previous == null ? 0 : Math.max(0, stage.previous - stage.count);
                    return (
                      <div key={stage.label}>
                        <div className="mb-1 flex flex-wrap justify-between gap-2 text-[12px] leading-4">
                          <span className="text-[#d4e4fa]">
                            {stage.label}: <strong>{stage.count}</strong> đơn
                            {stage.previous == null ? null : <> · <strong>{pct}%</strong> so bước trước</>}
                            {lost > 0 ? <span className="text-[#8a919e]"> · rơi {lost} đơn</span> : null}
                          </span>
                          {stage.val ? <span className="text-[#8a919e]">{vnd(stage.val)}</span> : null}
                        </div>
                        <Progress percent={pct} strokeColor={stage.color} showInfo={false} size="small" />
                      </div>
                    );
                  })}
                  <div className="rounded-lg border border-[#ffb4ab]/25 bg-[#ffb4ab]/10 p-3 text-[12px] leading-4 text-[#ffb4ab]">
                    Đã huỷ <strong>{funnelCancelled}</strong> đơn
                    {settlementFunnel?.cancelledValueVnd ? <> · {vnd(settlementFunnel.cancelledValueVnd)}</> : null}
                    <> · còn chờ cọc {funnelPending} đơn</>
                  </div>
                </div>

                {analytics?.marketing ? (
                  <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2 lg:col-span-7 xl:grid-cols-3">
                    <div className="rounded-lg border border-white/5 bg-[#010f1f]/50 p-3">
                      <span className="block text-[#8a919e]">Mã giảm giá đã dùng (30N)</span>
                      <strong className="mt-1 block text-sm font-semibold text-[#d4e4fa]">{analytics.marketing.couponRedemptions30d} lượt</strong>
                    </div>
                    <div className="rounded-lg border border-white/5 bg-[#010f1f]/50 p-3">
                      <span className="block text-[#8a919e]">Giá trị ưu đãi (30N)</span>
                      <strong className="mt-1 block text-sm font-semibold text-[#d4e4fa]">{vnd(analytics.marketing.couponDiscountVnd30d)}</strong>
                    </div>
                    <div className="rounded-lg border border-white/5 bg-[#010f1f]/50 p-3">
                      <span className="block text-[#8a919e]">Đăng ký bản tin</span>
                      <strong className="mt-1 block text-sm font-semibold text-[#d4e4fa]">{analytics.marketing.newsletterSubscribers} khách</strong>
                    </div>
                    <div className="rounded-lg border border-white/5 bg-[#010f1f]/50 p-3">
                      <span className="block text-[#8a919e]">Xe sẵn kho</span>
                      <strong className="mt-1 block text-sm font-semibold text-[#34d399]">{inventorySummary.IN_STOCK ?? 0} xe</strong>
                    </div>
                    <div className="rounded-lg border border-white/5 bg-[#010f1f]/50 p-3">
                      <span className="block text-[#8a919e]">Chi tiếp thị (30N)</span>
                      <strong className="mt-1 block text-sm font-semibold text-[#d4e4fa]">
                        {analytics.marketing.spendVnd30d == null ? "—" : vnd(analytics.marketing.spendVnd30d)}
                      </strong>
                    </div>
                    <div className="rounded-lg border border-white/5 bg-[#010f1f]/50 p-3">
                      <span className="block text-[#8a919e]">Giá trị quy đổi (30N)</span>
                      <strong className="mt-1 block text-sm font-semibold text-[#d4e4fa]">
                        {analytics.marketing.attributedValueVnd30d == null ? "—" : vnd(analytics.marketing.attributedValueVnd30d)}
                      </strong>
                    </div>
                    <div className="rounded-lg border border-white/5 bg-[#010f1f]/50 p-3 sm:col-span-2 xl:col-span-1">
                      <span className="block text-[#8a919e]">Doanh thu/chi phí quảng cáo (30N)</span>
                      <strong className="mt-1 block text-sm font-semibold text-[#d4e4fa]">
                        {analytics.marketing.roas30d == null
                          ? "—"
                          : `${analytics.marketing.roas30d.toLocaleString("vi-VN", { maximumFractionDigits: 2 })}×`}
                      </strong>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : (
              <TableEmpty title="Đang tổng hợp dữ liệu phễu" hint="Số liệu sẽ hiển thị sau khi tải thống kê đối soát." />
            )}
          </Card>

          {settlementStats ? (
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
          ) : null}
        </div>
      )}

      {/* DEALER_MANAGER regional cockpit */}
      {role === "DEALER_MANAGER" && (
        <section className="space-y-5">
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
                    style={{ width: "min(100%, 260px)", minWidth: 220 }}
                    disabled={dealers.length <= 1}
                    aria-label="Chọn phòng trưng bày giám sát"
                  />
                </Space>
                {managerDealerId ? (
                  <Button
                    type="primary"
                    icon={<BarChart3 size={16} />}
                    href={`/seller?dealerId=${encodeURIComponent(managerDealerId)}`}
                  >
                    Xem chi tiết Showroom
                  </Button>
                ) : null}
              </div>
            )}
          </Card>

          {managerOverview ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
              <CockpitKpiCard
                title="Giá trị giao dịch showroom"
                value={vnd(managerOverview.money.gmvVnd)}
                sparkline="revenue"
                sparklineValues={managerSparklines.gmv}
              />
              <CockpitKpiCard
                title="Doanh thu thuần"
                value={vnd(managerOverview.money.netRevenueVnd)}
                deltaPct={managerStats?.growth.netRevenueMoMPct}
                sparkline="orders"
                sparklineValues={managerSparklines.netRevenue}
              />
              <CockpitKpiCard
                title="Hoa hồng nền tảng"
                value={vnd(managerOverview.money.commissionVnd)}
                sparkline="inventory"
                sparklineValues={managerSparklines.commission}
              />
              <CockpitKpiCard title="Số dư đối soát" value={vnd(managerOverview.money.balanceVnd)} sparkline="none" />
              <CockpitKpiCard
                title="Lái thử sắp tới"
                value={`${managerOverview.testDrives.upcoming} / ${managerOverview.testDrives.total}`}
                sparkline="none"
              />
            </div>
          ) : null}

          {managerStats ? (
            <Card title="Biểu đồ doanh số 6 tháng — Showroom đang chọn">
              <DarkTrendChart data={managerTrendData} height={240} />
            </Card>
          ) : null}
        </section>
      )}

      {/* Shared test-drive slot management */}
      <Card title="Mở khung giờ lái thử">
        <Typography.Paragraph type="secondary" style={{ margin: 0, fontSize: 12 }}>
          Chọn showroom đại lý và khung giờ để khách hàng đặt lịch lái thử trực tuyến
        </Typography.Paragraph>
        {dealers.length === 0 ? (
          <Alert
            className="mt-3"
            type="warning"
            showIcon
            title="Chưa có đại lý/showroom nào trong hệ thống — không thể tạo khung giờ lái thử."
          />
        ) : null}
        <Form layout="vertical" className="mt-4 flex flex-wrap items-end gap-3">
          <Form.Item label="Đại lý" style={{ marginBottom: 0 }}>
            <Select
              value={dealerId}
              onChange={(value) => setDealerId(value)}
              options={dealers.map((d) => ({ label: d.name, value: d.id }))}
              style={{ width: "min(100%, 230px)", minWidth: 210 }}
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

      {/* Filterable orders table */}
      <section id="admin-orders" className="scroll-mt-24">
        <Card
          title="Đơn hàng gần đây"
          extra={
            <Space wrap>
              <Typography.Text type="secondary">
                {loaded
                  ? ordersRefreshing
                    ? "Đang tải đơn hàng theo bộ lọc…"
                    : `${orders.length.toLocaleString("vi-VN")}/${orderTotal.toLocaleString("vi-VN")} đơn khớp bộ lọc`
                  : "Đang tải dữ liệu…"}
              </Typography.Text>
              {loaded && !ordersExhausted && (orderOffset < orderTotal || orderListShifted) && (
                <Button size="small" loading={loadingMoreOrders} onClick={() => void loadMoreOrders()}>
                  Tải thêm {orderTotal > orders.length ? `${(orderTotal - orders.length).toLocaleString("vi-VN")} đơn` : "đơn"}
                </Button>
              )}
              {role === "ADMIN" ? (
                <CsvDownloadButton path="/admin/reports/orders.csv" label="Xuất CSV toàn sàn" />
              ) : (
                <Button
                  size="small"
                  icon={<Download size={15} />}
                  disabled={orders.length === 0}
                  onClick={() =>
                    downloadCsvFile(
                      "lacviet-orders-manager.csv",
                      ["Ma_Don", "Khach_Hang", "Thu_Dien_Tu", "Dai_Ly", "Trang_Thai", "Gia_Tri_VND", "Dat_Coc_VND", "Ngay_Tao"],
                      orders.map((o) => [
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
                  Xuất CSV ({orders.length})
                </Button>
              )}
            </Space>
          }
        >
          <div
            className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4"
            aria-label="Thống kê đơn hàng theo bộ lọc"
            aria-busy={ordersRefreshing}
          >
            {[
              {
                label: "Đơn khớp bộ lọc",
                value: orderSummary ? orderSummary.total.toLocaleString("vi-VN") : "—",
              },
              {
                label: "GMV theo bộ lọc",
                value: orderSummary ? vnd(orderSummary.gmvVnd) : "—",
              },
              {
                label: "Tiền cọc theo bộ lọc",
                value: orderSummary ? vnd(orderSummary.depositVnd) : "—",
              },
              {
                label: "Giảm giá theo bộ lọc",
                value: orderSummary ? vnd(orderSummary.discountVnd) : "—",
              },
            ].map((item) => (
              <div key={item.label} className="admin-glass-card rounded-xl p-3">
                <span className="block text-[11px] uppercase leading-4 tracking-[0.04em] text-[#8a919e]">
                  {item.label}
                </span>
                <strong className="mt-1 block text-[15px] font-semibold leading-5 text-[#d4e4fa]">
                  {ordersRefreshing ? "…" : item.value}
                </strong>
              </div>
            ))}
          </div>
          {orderSummary ? (
            <div
              className="mb-4 flex flex-wrap items-center gap-2"
              aria-label="Số đơn theo trạng thái theo bộ lọc"
            >
              {adminOrderStatusCountList(orderSummary).map((row) => (
                <span
                  key={row.status}
                  className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5"
                >
                  <StatusDotChip status={row.status} />
                  <strong className="text-[12px] font-semibold text-[#d4e4fa]">
                    {row.count.toLocaleString("vi-VN")}
                  </strong>
                </span>
              ))}
            </div>
          ) : null}
          {orderListError ? (
            <Alert
              className="mb-4"
              type="error"
              showIcon
              title="Không tải được danh sách đơn hàng theo bộ lọc"
              description={orderListError}
              action={
                <Button size="small" onClick={() => void loadOrders()}>
                  Thử lại
                </Button>
              }
            />
          ) : null}

          <div className="mb-4 flex flex-wrap items-center gap-3">
            <Input.Search
              enterButton={<><span className="sr-only">Tìm kiếm</span><SearchOutlined aria-hidden="true" /></>}
              aria-label="Tìm kiếm đơn hàng"
              allowClear
              maxLength={ADMIN_ORDER_SEARCH_MAX_LENGTH}
              placeholder="Tìm theo mã đơn, tên khách, thư điện tử hoặc số VIN..."
              value={orderSearch}
              onChange={(e) => setOrderSearch(e.target.value)}
              style={{ width: "min(100%, 280px)" }}
            />
            <Select
              value={orderStatusFilter}
              onChange={(v) => setOrderStatusFilter(v)}
              style={{ width: "min(100%, 190px)" }}
              aria-label="Lọc đơn hàng theo trạng thái"
              options={[
                { label: "Tất cả trạng thái", value: "" },
                { label: statusLabelVi("PENDING_DEPOSIT"), value: "PENDING_DEPOSIT" },
                { label: statusLabelVi("DEPOSIT_PAID"), value: "DEPOSIT_PAID" },
                { label: statusLabelVi("ALLOCATED"), value: "ALLOCATED" },
                { label: statusLabelVi("DELIVERED"), value: "DELIVERED" },
                { label: statusLabelVi("CANCELLED"), value: "CANCELLED" },
              ]}
            />
            <Select
              value={orderDealerFilter}
              onChange={(v) => setOrderDealerFilter(v)}
              style={{ width: "min(100%, 230px)" }}
              aria-label="Lọc đơn hàng theo đại lý"
              options={[{ label: "Tất cả đại lý / phòng trưng bày", value: "" }, ...dealers.map((d) => ({ label: d.name, value: d.id }))]}
            />
            <Input
              type="date"
              aria-label="Lọc đơn hàng từ ngày"
              value={orderFrom}
              onChange={(e) => setOrderFrom(e.target.value)}
              style={{ width: "min(100%, 160px)" }}
            />
            <Input
              type="date"
              aria-label="Lọc đơn hàng đến ngày"
              value={orderTo}
              onChange={(e) => setOrderTo(e.target.value)}
              style={{ width: "min(100%, 160px)" }}
            />
            <Select
              value={orderSort}
              onChange={(v) => setOrderSort(v as AdminOrderSort)}
              style={{ width: "min(100%, 190px)" }}
              aria-label="Sắp xếp đơn hàng"
              options={ORDER_SORT_OPTIONS}
            />
            {hasActiveAdminOrderFilters(activeOrderFilters) ? (
              <Button size="small" onClick={clearOrderFilters}>
                Xóa bộ lọc
              </Button>
            ) : null}
          </div>

          <Table<Order>
            size="middle"
            rowKey="id"
            loading={!loaded || ordersRefreshing}
            pagination={{ pageSize: 10, hideOnSinglePage: true }}
            scroll={{ x: 960 }}
            onRow={(order) => ({
              onClick: (event) => {
                const target = event.target as HTMLElement | null;
                if (
                  target?.closest(
                    "button, a, input, select, textarea, [role='button'], .ant-popover, .ant-dropdown",
                  )
                ) {
                  return;
                }
                openOrderDetail(order.id);
              },
              style: { cursor: "pointer" },
            })}
            locale={{
              emptyText: (
                <TableEmpty
                  title="Chưa có đơn hàng khớp bộ lọc"
                  hint="Đơn hàng mới sẽ xuất hiện tại đây khi khách hàng hoàn tất đặt cọc."
                />
              ),
            }}
            columns={orderColumns}
            dataSource={orders}
          />
        </Card>
      </section>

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
        {allocOrder ? (
          <div className="space-y-4">
            <Typography.Paragraph style={{ marginBottom: 8 }}>
              Đại lý tiếp nhận: <strong>{allocOrder.dealer?.name ?? allocOrder.dealerId}</strong>
            </Typography.Paragraph>
            {allocUnitsError ? (
              <Alert
                type="warning"
                showIcon
                title="Không tải được danh sách xe từ máy chủ, đang dùng bản tạm trên màn hình."
                action={
                  <Button size="small" onClick={() => void loadAllocUnits(allocOrder)}>
                    Thử lại
                  </Button>
                }
              />
            ) : null}
            {allocUnitsLoading ? (
              <Typography.Paragraph type="secondary">Đang tải danh sách xe của đại lý…</Typography.Paragraph>
            ) : allocableUnits(allocOrder).length === 0 ? (
              <Alert
                type="warning"
                showIcon
                title="Đại lý này hiện chưa có xe sẵn kho. Hãy thêm xe trong mục Vận hành & Tồn kho trước khi phân bổ."
              />
            ) : (
              <Form layout="vertical">
                <Form.Item label="Chọn xe vật lý (số VIN)">
                  <Select
                    value={allocUnitId}
                    onChange={(v) => setAllocUnitId(v)}
                    aria-label="Chọn xe vật lý để phân bổ"
                    showSearch
                    optionFilterProp="label"
                    options={allocableUnits(allocOrder).map((u) => ({
                      label: `${u.model?.name ?? "Xe"} ${u.trim?.name ?? ""} · ${u.vin ?? `Xe-${u.id.slice(-6)}`} · ${statusLabelVi(u.status)}`,
                      value: u.id,
                    }))}
                  />
                </Form.Item>
              </Form>
            )}
          </div>
        ) : null}
      </Modal>

      <OrderDetailDrawer
        open={Boolean(detailOrderId) && (role === "ADMIN" || role === "DEALER_MANAGER")}
        orderId={detailOrderId}
        role={role}
        onClose={closeOrderDetail}
      />
    </div>
  );
}
