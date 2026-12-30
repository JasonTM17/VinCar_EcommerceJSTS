"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Alert,
  App,
  Button,
  Card,
  Form,
  Input,
  Modal,
  Popconfirm,
  Result,
  Segmented,
  Select,
  Skeleton,
  Space,
  Table,
  Typography,
} from "antd";
import type { TableProps } from "antd";
import { PlusOutlined } from "@ant-design/icons";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { CsvDownloadButton } from "@/components/finance/CsvDownloadButton";
import { statusLabelVi } from "@/components/admin/antd/StatusTag";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";
import { ModalFormError } from "@/components/admin/antd/ModalFormError";
import { CockpitKpiCard as KpiCard } from "@/components/admin/cockpit/CockpitKpiCard";
import { CockpitRatioChip as RatioChip } from "@/components/admin/cockpit/CockpitRatioChip";
import { DarkTrendChart as TrendChart } from "@/components/admin/cockpit/DarkTrendChart";
import { StatusDotChip } from "@/components/admin/cockpit/StatusDotChip";
import { FinanceInsightsPanel } from "@/components/admin/finance/FinanceInsightsPanel";
import { formatVnd as vnd, type FinanceInsights } from "@/lib/admin-finance-insights";
import { useAuth } from "@/hooks/useAuth";

type Dealer = { id: string; name: string; province?: string };

type RevenueReport = {
  gmvVnd?: string | number;
  netRevenueVnd?: string | number;
  couponDiscountVnd?: string | number;
  depositsCollectedVnd?: string | number;
  refundsVnd?: string | number;
  commissionAccruedVnd?: string | number;
  paidOutVnd?: string | number;
  byMonth?: RevenueMonth[];
  byDealer?: RevenueDealer[];
};

type RevenueMonth = {
  month?: string;
  orders?: number;
  gmvVnd?: string | number;
  netRevenueVnd?: string | number;
  commissionVnd?: string | number;
};

type RevenueDealer = {
  dealerId?: string;
  dealerName?: string | null;
  dealer?: { name: string } | null;
  orders?: number;
  gmvVnd?: string | number;
  commissionVnd?: string | number;
  balanceVnd?: string | number;
};

type CommissionRule = {
  id: string;
  dealerId?: string | null;
  dealer?: { name: string } | null;
  dealerName?: string | null;
  category?: string;
  rateBps?: number;
  status?: string;
};

type Payout = {
  id: string;
  dealerId: string;
  dealer?: { name: string } | null;
  dealerName?: string | null;
  periodStart: string;
  periodEnd: string;
  amountVnd?: string | number;
  status: string;
  note?: string | null;
  reviewedBy?: { email: string } | null;
  reviewedByEmail?: string | null;
};

type LedgerEntry = {
  id: string;
  dealerId: string;
  dealer?: { name: string } | null;
  dealerName?: string | null;
  type: string;
  direction: string;
  amountVnd?: string | number;
  note?: string | null;
  createdAt: string;
};

/** `GET /admin/ledger` used to return the newest 200 rows and nothing else, so
 * the ledger could never be read past that cap. It is paged now; the screen
 * accepts both shapes so it keeps working against an older API build. */
type LedgerQueue = {
  data: LedgerEntry[];
  meta: { page: number; limit: number; total: number; pages: number; hasNext: boolean; truncated: boolean };
};

type RefundItem = {
  id: string;
  orderId: string;
  amountVnd: string;
  reason?: string | null;
  status: string;
  createdAt: string;
  order?: { id: string; status: string; userId: string } | null;
};

/** `GET /admin/refunds` is paged server-side, so `total` is the queue size and
 * `data` is one page of it — the oldest requests are reachable instead of
 * falling off an invisible cap. */
type RefundQueue = {
  data: RefundItem[];
  meta: { page: number; limit: number; total: number; pages: number; hasNext: boolean; truncated: boolean };
};

type StatsGranularity = "MONTHLY" | "DAILY";

/** GET /admin/settlement/stats — money as strings, bps as integers, pct as numbers-or-null. */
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
  previous: {
    orders: number;
    gmvVnd: string;
    netRevenueVnd: string;
    commissionVnd: string;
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
    depositsVnd: string;
    refundsVnd: string;
    couponDiscountVnd: string;
    partial?: boolean;
  }>;
  funnel: {
    pendingValueVnd: string;
    depositPaidValueVnd: string;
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

const PAYOUT_STATUSES = ["PENDING", "APPROVED", "PAID", "REJECTED"];
const REFUND_STATUSES = ["REQUESTED", "PROCESSED", "REJECTED"];
const REFUND_PAGE_SIZE = 25;
const LEDGER_PAGE_SIZE = 25;

type FinanceSectionKey = "revenue" | "stats" | "rules" | "payouts" | "ledger" | "dealers";

const FINANCE_SECTION_ERROR_TITLES: Record<FinanceSectionKey, string> = {
  revenue: "Không tải được doanh thu theo kỳ",
  stats: "Không tải được thống kê tài chính",
  rules: "Không tải được quy tắc hoa hồng",
  payouts: "Không tải được đợt chi trả",
  ledger: "Không tải được sổ cái đại lý",
  dealers: "Không tải được danh sách đại lý",
};

const token = () => localStorage.getItem(STORAGE_KEYS.token);

const todayIso = () => new Date().toISOString().slice(0, 10);
const yearAgoIso = () => new Date(Date.now() - 364 * 86_400_000).toISOString().slice(0, 10);
const toEndOfDayIso = (dateStr: string) =>
  dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? `${dateStr}T23:59:59.999Z` : dateStr;
const validDateInput = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);
const isReportWindowValid = (from: string, to: string) => validDateInput(from) && validDateInput(to) && from <= to;

type PresetKey = "30d" | "3m" | "12m";
const PERIOD_PRESETS: Array<{ key: PresetKey; label: string }> = [
  { key: "30d", label: "30 ngày" },
  { key: "3m", label: "3 tháng" },
  { key: "12m", label: "12 tháng" },
];

function presetRange(key: PresetKey): { from: string; to: string } {
  const to = new Date();
  const from = new Date();
  if (key === "30d") from.setDate(from.getDate() - 30);
  else if (key === "3m") from.setMonth(from.getMonth() - 3);
  else from.setDate(from.getDate() - 364);
  return { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) };
}

function dealerLabel(
  dealerId: string | null | undefined,
  dealer: { name: string } | null | undefined,
  dealerName: string | null | undefined,
) {
  if (!dealerId) return "Toàn nền tảng";
  return dealer?.name ?? dealerName ?? dealerId.slice(-8);
}

function monthText(month: string | undefined) {
  if (!month) return "—";
  const date = month.length <= 7 ? new Date(`${month}-01T00:00:00Z`) : new Date(month);
  if (Number.isNaN(date.getTime())) return month;
  return `${String(date.getUTCMonth() + 1).padStart(2, "0")}/${date.getUTCFullYear()}`;
}

function dateText(value: string | null | undefined) {
  return value ? new Date(value).toLocaleDateString("vi-VN") : "—";
}

export default function AdminFinance() {
  const { message } = App.useApp();
  const { user, loading: authLoading } = useAuth();
  const isAdmin = user?.role === "ADMIN";
  const [from, setFrom] = useState<string>(() => yearAgoIso());
  const [to, setTo] = useState<string>(() => todayIso());
  const [revenue, setRevenue] = useState<RevenueReport | null>(null);
  const [rules, setRules] = useState<CommissionRule[]>([]);
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [dealers, setDealers] = useState<Dealer[]>([]);
  const [payoutFilter, setPayoutFilter] = useState("");
  const [ledgerDealerId, setLedgerDealerId] = useState("");
  const [error, setError] = useState("");
  const [sectionErrors, setSectionErrors] = useState<Partial<Record<FinanceSectionKey, string>>>({});
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [busyId, setBusyId] = useState("");
  const [busyAction, setBusyAction] = useState("");
  const [rejectingId, setRejectingId] = useState("");
  const [rejectNote, setRejectNote] = useState("");
  const [granularity, setGranularity] = useState<StatsGranularity>("MONTHLY");
  const [stats, setStats] = useState<SettlementStats | null>(null);
  const [insights, setInsights] = useState<FinanceInsights | null>(null);
  const [insightsLoaded, setInsightsLoaded] = useState(false);
  const [insightsError, setInsightsError] = useState("");
  const [revenueLoaded, setRevenueLoaded] = useState(false);
  const [statsLoaded, setStatsLoaded] = useState(false);
  const [rulesLoaded, setRulesLoaded] = useState(false);
  const [payoutsLoaded, setPayoutsLoaded] = useState(false);
  const [ledgerLoaded, setLedgerLoaded] = useState(false);
  const [ledgerPage, setLedgerPage] = useState(1);
  const [ledgerTotal, setLedgerTotal] = useState(0);
  const [refunds, setRefunds] = useState<RefundItem[]>([]);
  const [refundFilter, setRefundFilter] = useState("REQUESTED");
  const [refundPage, setRefundPage] = useState(1);
  const [refundTotal, setRefundTotal] = useState(0);
  const [refundsLoaded, setRefundsLoaded] = useState(false);
  const [refundsError, setRefundsError] = useState("");
  const [rejectRefundItem, setRejectRefundItem] = useState<RefundItem | null>(null);
  const [refundNote, setRefundNote] = useState("");

  const [ruleDealerId, setRuleDealerId] = useState("");
  const [ruleCategory, setRuleCategory] = useState("ALL");
  const [ruleRateBps, setRuleRateBps] = useState("");

  const [payoutDealerId, setPayoutDealerId] = useState("");
  const [payoutFrom, setPayoutFrom] = useState("");
  const [payoutTo, setPayoutTo] = useState("");
  const [payoutNote, setPayoutNote] = useState("");

  const [adjustDealerId, setAdjustDealerId] = useState("");
  const [adjustDirection, setAdjustDirection] = useState<"CREDIT" | "DEBIT">("CREDIT");
  const [adjustAmount, setAdjustAmount] = useState("");
  const [adjustNote, setAdjustNote] = useState("");

  const [showRuleForm, setShowRuleForm] = useState(false);
  const [showPayoutForm, setShowPayoutForm] = useState(false);
  const [showAdjustForm, setShowAdjustForm] = useState(false);

  // One sequence per loader: a response (success, error or loaded flag) is
  // applied only when it belongs to the latest request for that section, so an
  // older filter/page response can never overwrite a newer one.
  const revenueSeq = useRef(0);
  const statsSeq = useRef(0);
  const insightsSeq = useRef(0);
  const rulesSeq = useRef(0);
  const payoutsSeq = useRef(0);
  const ledgerSeq = useRef(0);
  const dealersSeq = useRef(0);
  const refundsSeq = useRef(0);

  const clearSectionError = useCallback(
    (key: FinanceSectionKey) =>
      setSectionErrors((previous) => (previous[key] ? { ...previous, [key]: "" } : previous)),
    [],
  );

  const loadRevenue = useCallback(async () => {
    const seq = ++revenueSeq.current;
    clearSectionError("revenue");
    try {
      const report = await apiFetch<RevenueReport>(
        `/admin/settlement/revenue?from=${encodeURIComponent(from)}&to=${encodeURIComponent(toEndOfDayIso(to))}`,
        { token: token() },
      );
      if (seq !== revenueSeq.current) return;
      setRevenue(report);
    } catch (e) {
      if (seq !== revenueSeq.current) return;
      setRevenue(null);
      setSectionErrors((previous) => ({ ...previous, revenue: apiErrorMessageVi(e) }));
    } finally {
      if (seq === revenueSeq.current) setRevenueLoaded(true);
    }
  }, [from, to, clearSectionError]);

  const loadStats = useCallback(async () => {
    const seq = ++statsSeq.current;
    clearSectionError("stats");
    try {
      const result = await apiFetch<SettlementStats>(
        `/admin/settlement/stats?from=${encodeURIComponent(from)}&to=${encodeURIComponent(toEndOfDayIso(to))}&granularity=${granularity}`,
        { token: token() },
      );
      if (seq !== statsSeq.current) return;
      setStats(result);
    } catch (e) {
      if (seq !== statsSeq.current) return;
      // Drop stale data (e.g. DAILY over a > 92-day window) and surface the API error in the banner.
      setStats(null);
      setSectionErrors((previous) => ({ ...previous, stats: apiErrorMessageVi(e) }));
    } finally {
      if (seq === statsSeq.current) setStatsLoaded(true);
    }
  }, [from, to, granularity, clearSectionError]);

  const loadInsights = useCallback(async () => {
    const seq = ++insightsSeq.current;
    setInsightsError("");
    try {
      const result = await apiFetch<FinanceInsights>(
        `/admin/finance/insights?from=${encodeURIComponent(from)}&to=${encodeURIComponent(toEndOfDayIso(to))}`,
        { token: token() },
      );
      if (seq !== insightsSeq.current) return;
      setInsights(result);
    } catch (e) {
      if (seq !== insightsSeq.current) return;
      setInsights(null);
      setInsightsError(apiErrorMessageVi(e));
    } finally {
      if (seq === insightsSeq.current) setInsightsLoaded(true);
    }
  }, [from, to]);

  const loadRules = useCallback(async () => {
    const seq = ++rulesSeq.current;
    clearSectionError("rules");
    try {
      const list = await apiFetch<CommissionRule[]>("/admin/commission-rules", { token: token() });
      if (seq !== rulesSeq.current) return;
      setRules(Array.isArray(list) ? list : []);
    } catch (e) {
      if (seq !== rulesSeq.current) return;
      setRules([]);
      setSectionErrors((previous) => ({ ...previous, rules: apiErrorMessageVi(e) }));
    } finally {
      if (seq === rulesSeq.current) setRulesLoaded(true);
    }
  }, [clearSectionError]);

  const loadPayouts = useCallback(async () => {
    const seq = ++payoutsSeq.current;
    clearSectionError("payouts");
    try {
      const query = payoutFilter ? `?status=${encodeURIComponent(payoutFilter)}` : "";
      const list = await apiFetch<Payout[]>(`/admin/payouts${query}`, { token: token() });
      if (seq !== payoutsSeq.current) return;
      setPayouts(Array.isArray(list) ? list : []);
    } catch (e) {
      if (seq !== payoutsSeq.current) return;
      setPayouts([]);
      setSectionErrors((previous) => ({ ...previous, payouts: apiErrorMessageVi(e) }));
    } finally {
      if (seq === payoutsSeq.current) setPayoutsLoaded(true);
    }
  }, [payoutFilter, clearSectionError]);

  const loadLedger = useCallback(async () => {
    const seq = ++ledgerSeq.current;
    clearSectionError("ledger");
    try {
      const params = new URLSearchParams({ page: String(ledgerPage), limit: String(LEDGER_PAGE_SIZE) });
      if (ledgerDealerId) params.set("dealerId", ledgerDealerId);
      const queue = await apiFetch<LedgerQueue | LedgerEntry[]>(`/admin/ledger?${params.toString()}`, { token: token() });
      if (seq !== ledgerSeq.current) return;
      // Tolerate both shapes: an API build that still returns a bare array keeps
      // rendering, and a paged build adds the real ledger total.
      const rows = Array.isArray(queue) ? queue : Array.isArray(queue?.data) ? queue.data : [];
      const total = Array.isArray(queue) ? rows.length : Number(queue?.meta?.total ?? rows.length);
      setLedger(rows);
      setLedgerTotal(Number.isFinite(total) ? total : rows.length);
      // The last page can empty out after a new posting/refund; step back instead
      // of showing an empty page while older postings still exist.
      if (rows.length === 0 && ledgerPage > 1) setLedgerPage(ledgerPage - 1);
    } catch (e) {
      if (seq !== ledgerSeq.current) return;
      setLedger([]);
      setLedgerTotal(0);
      setSectionErrors((previous) => ({ ...previous, ledger: apiErrorMessageVi(e) }));
    } finally {
      if (seq === ledgerSeq.current) setLedgerLoaded(true);
    }
  }, [ledgerDealerId, ledgerPage, clearSectionError]);

  const loadDealers = useCallback(async () => {
    const seq = ++dealersSeq.current;
    clearSectionError("dealers");
    try {
      const list = await apiFetch<Dealer[]>("/dealers");
      if (seq !== dealersSeq.current) return;
      setDealers(Array.isArray(list) ? list : []);
    } catch (e) {
      if (seq !== dealersSeq.current) return;
      setSectionErrors((previous) => ({ ...previous, dealers: apiErrorMessageVi(e) }));
    }
  }, [clearSectionError]);

  const loadRefunds = useCallback(async () => {
    const seq = ++refundsSeq.current;
    setRefundsError("");
    try {
      const params = new URLSearchParams({ page: String(refundPage), limit: String(REFUND_PAGE_SIZE) });
      if (refundFilter) params.set("status", refundFilter);
      const queue = await apiFetch<RefundQueue>(`/admin/refunds?${params.toString()}`, { token: token() });
      if (seq !== refundsSeq.current) return;
      const rows = Array.isArray(queue?.data) ? queue.data : [];
      const total = Number(queue?.meta?.total ?? rows.length);
      const pages = Number(queue?.meta?.pages ?? 1);
      setRefunds(rows);
      setRefundTotal(Number.isFinite(total) ? total : rows.length);
      // Acting on the only row of the last page empties it; step back instead
      // of showing an empty page while the queue still has rows.
      if (rows.length === 0 && refundPage > 1 && Number.isFinite(pages) && pages >= 1) {
        setRefundPage(Math.min(refundPage - 1, pages));
      }
    } catch (e) {
      if (seq !== refundsSeq.current) return;
      setRefunds([]);
      setRefundTotal(0);
      setRefundsError(apiErrorMessageVi(e));
    } finally {
      if (seq === refundsSeq.current) setRefundsLoaded(true);
    }
  }, [refundFilter, refundPage]);

  function retrySection(key: FinanceSectionKey) {
    setError("");
    if (key === "revenue") void loadRevenue();
    else if (key === "stats") void loadStats();
    else if (key === "rules") void loadRules();
    else if (key === "payouts") void loadPayouts();
    else if (key === "ledger") void loadLedger();
    else void loadDealers();
  }

  // A report-window or granularity change starts a new context: an action-level
  // error from the previous period must not remain on screen, while per-section
  // loader errors stay isolated to their own loaders.
  useEffect(() => {
    setError("");
  }, [from, to, granularity]);

  useEffect(() => {
    if (isAdmin && isReportWindowValid(from, to)) void loadRevenue();
  }, [isAdmin, loadRevenue, from, to]);
  useEffect(() => {
    if (isAdmin && isReportWindowValid(from, to)) void loadStats();
  }, [isAdmin, loadStats, from, to]);
  useEffect(() => {
    if (isAdmin && isReportWindowValid(from, to)) void loadInsights();
  }, [isAdmin, loadInsights, from, to]);
  useEffect(() => {
    if (isAdmin) void loadRules();
  }, [isAdmin, loadRules]);
  useEffect(() => {
    if (isAdmin) void loadPayouts();
  }, [isAdmin, loadPayouts]);
  useEffect(() => {
    if (isAdmin) void loadLedger();
  }, [isAdmin, loadLedger]);
  useEffect(() => {
    if (isAdmin) void loadDealers();
  }, [isAdmin, loadDealers]);
  useEffect(() => {
    if (isAdmin) void loadRefunds();
  }, [isAdmin, loadRefunds]);

  useEffect(() => {
    if (error) void message.error(error);
  }, [error, message]);

  useEffect(() => {
    if (notice) void message.success(notice);
  }, [notice, message]);

  async function createRule() {
    const rate = Number(ruleRateBps);
    if (!ruleCategory.trim()) {
      setError("Vui lòng nhập hạng mục của quy tắc hoa hồng.");
      return;
    }
    if (!Number.isFinite(rate) || rate < 0 || rate > 10000) {
      setError("Tỷ lệ hoa hồng phải từ 0 đến 10000 điểm cơ sở (10000 = 100%).");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await apiFetch("/admin/commission-rules", {
        method: "POST",
        token: token(),
        body: JSON.stringify({
          category: ruleCategory.trim(),
          rateBps: Math.round(rate),
          ...(ruleDealerId ? { dealerId: ruleDealerId } : {}),
        }),
      });
      setNotice("Đã tạo quy tắc hoa hồng.");
      setRuleDealerId("");
      setRuleCategory("ALL");
      setRuleRateBps("");
      setShowRuleForm(false);
      await loadRules();
    } catch (e) {
      setError(apiErrorMessageVi(e));
    } finally {
      setBusy(false);
    }
  }

  async function toggleRule(rule: CommissionRule) {
    const next = rule.status === "ACTIVE" ? "DISABLED" : "ACTIVE";
    setBusyId(rule.id);
    setError("");
    setNotice("");
    try {
      await apiFetch(`/admin/commission-rules/${rule.id}/status`, {
        method: "PATCH",
        token: token(),
        body: JSON.stringify({ status: next }),
      });
      setNotice("Đã cập nhật trạng thái quy tắc hoa hồng.");
      await loadRules();
    } catch (e) {
      setError(apiErrorMessageVi(e));
    } finally {
      setBusyId("");
    }
  }

  async function createPayout() {
    if (!payoutDealerId || !payoutFrom || !payoutTo) {
      setError("Vui lòng chọn đại lý và khoảng thời gian của đợt chi trả.");
      return;
    }
    if (new Date(payoutFrom).getTime() > new Date(payoutTo).getTime()) {
      setError("Ngày bắt đầu kỳ chi trả phải trước hoặc bằng ngày kết thúc.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const created = await apiFetch<{ amountVnd?: string | number; periodEarningsVnd?: string }>("/admin/payouts", {
        method: "POST",
        token: token(),
        body: JSON.stringify({
          dealerId: payoutDealerId,
          periodStart: new Date(payoutFrom).toISOString(),
          periodEnd: new Date(payoutTo).toISOString(),
          ...(payoutNote.trim() ? { note: payoutNote.trim() } : {}),
        }),
      });
      // The API answers with the period's net earnings next to the reserved
      // amount, so the operator sees exactly what the label covers.
      setNotice(
        `Đã tạo yêu cầu thanh toán ${vnd(created.amountVnd)}` +
          (created.periodEarningsVnd !== undefined ? ` · kỳ phát sinh ${vnd(created.periodEarningsVnd)}` : "") +
          ".",
      );
      setPayoutDealerId("");
      setPayoutFrom("");
      setPayoutTo("");
      setPayoutNote("");
      setShowPayoutForm(false);
      await loadPayouts();
    } catch (e) {
      setError(apiErrorMessageVi(e));
    } finally {
      setBusy(false);
    }
  }

  async function submitAdjust() {
    if (busy) return;
    const digits = adjustAmount.replace(/\D/g, "");
    if (!adjustDealerId) {
      setError("Vui lòng chọn đại lý cần điều chỉnh số dư.");
      return;
    }
    if (!/^\d+$/.test(digits) || BigInt(digits) <= 0n) {
      setError("Số tiền điều chỉnh phải là số nguyên dương lớn hơn 0.");
      return;
    }
    if (adjustNote.trim().length < 5) {
      setError("Ghi chú điều chỉnh cần ít nhất 5 ký tự làm căn cứ kiểm toán.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await apiFetch("/admin/ledger/adjust", {
        method: "POST",
        token: token(),
        body: JSON.stringify({
          dealerId: adjustDealerId,
          direction: adjustDirection,
          // BigInt normalization strips leading zeros; the API requires a raw integer string.
          amountVnd: BigInt(digits).toString(),
          note: adjustNote.trim(),
        }),
      });
      setNotice("Đã ghi bút toán điều chỉnh sổ cái.");
      setAdjustDealerId("");
      setAdjustDirection("CREDIT");
      setAdjustAmount("");
      setAdjustNote("");
      setShowAdjustForm(false);
      await loadLedger();
    } catch (e) {
      setError(apiErrorMessageVi(e));
    } finally {
      setBusy(false);
    }
  }

  async function refreshSettlement() {
    await Promise.allSettled([loadPayouts(), loadRevenue(), loadLedger()]);
  }

  async function payoutAction(id: string, action: "approve" | "pay") {
    setBusyId(id);
    setBusyAction(action);
    setError("");
    setNotice("");
    try {
      await apiFetch(`/admin/payouts/${id}/${action}`, { method: "POST", token: token() });
      setNotice(action === "approve" ? "Đã duyệt đợt chi trả." : "Đã xác nhận thanh toán đợt chi trả.");
      await refreshSettlement();
    } catch (e) {
      setError(apiErrorMessageVi(e));
    } finally {
      setBusyId("");
      setBusyAction("");
    }
  }

  async function rejectPayout(id: string) {
    if (!rejectNote.trim()) {
      setError("Vui lòng nhập lý do từ chối đợt chi trả.");
      return;
    }
    setBusyId(id);
    setBusyAction("reject");
    setError("");
    setNotice("");
    try {
      await apiFetch(`/admin/payouts/${id}/reject`, {
        method: "POST",
        token: token(),
        body: JSON.stringify({ note: rejectNote.trim() }),
      });
      setNotice("Đã từ chối đợt chi trả.");
      setRejectingId("");
      setRejectNote("");
      await refreshSettlement();
    } catch (e) {
      setError(apiErrorMessageVi(e));
    } finally {
      setBusyId("");
      setBusyAction("");
    }
  }

  async function refundAction(id: string, action: "approve" | "reject", note?: string) {
    setBusyId(id);
    setBusyAction(`refund_${action}`);
    setError("");
    setNotice("");
    try {
      await apiFetch(`/admin/refunds/${id}/${action}`, {
        method: "POST",
        token: token(),
        body: JSON.stringify(note?.trim() ? { note: note.trim() } : {}),
      });
      setNotice(action === "approve" ? "Đã duyệt hoàn tiền cho khách hàng." : "Đã từ chối yêu cầu hoàn tiền.");
      setRejectRefundItem(null);
      setRefundNote("");
      await Promise.allSettled([loadRefunds(), loadRevenue(), loadStats(), loadLedger()]);
    } catch (e) {
      setError(apiErrorMessageVi(e));
    } finally {
      setBusyId("");
      setBusyAction("");
    }
  }

  const statsTotals = stats?.totals;
  const statsDeltas = stats?.deltas;
  const statsFunnel = stats?.funnel;
  const rawStatsDealers = stats?.dealers;
  const statsDealers = Array.isArray(rawStatsDealers) ? rawStatsDealers : [];
  const rawStatsSeries = stats?.series;
  const statsSeries = Array.isArray(rawStatsSeries) ? rawStatsSeries : [];
  const statsTrendData = statsSeries.map((row) => ({
    bucket: row.bucket,
    partial: Boolean(row.partial),
    values: [
      { label: "Giá trị giao dịch", value: Number(row.gmvVnd ?? 0), color: "#3b9dff" },
      { label: "Doanh thu thuần", value: Number(row.netRevenueVnd ?? 0), color: "#22d3ee" },
      { label: "Hoa hồng", value: Number(row.commissionVnd ?? 0), color: "#fbbf24" },
    ],
  }));

  const cards = revenue
    ? [
        ["Tổng giá trị giao dịch", vnd(revenue.gmvVnd)],
        ["Doanh thu thuần", vnd(revenue.netRevenueVnd)],
        ["Giảm giá từ mã ưu đãi", vnd(revenue.couponDiscountVnd)],
        ["Tiền cọc đã thu", vnd(revenue.depositsCollectedVnd)],
        ["Hoàn tiền", vnd(revenue.refundsVnd)],
        ["Hoa hồng tích lũy", vnd(revenue.commissionAccruedVnd)],
        ["Đã thanh toán", vnd(revenue.paidOutVnd)],
      ]
    : [];

  const activePreset = PERIOD_PRESETS.find(({ key }) => {
    const range = presetRange(key);
    return from === range.from && to === range.to;
  })?.key;

  const dealerOptions = dealers.map((d) => ({ label: d.name, value: d.id }));

  // adjustAmount is stripped to digits on input, so the only invalid states are empty or all-zero.
  const adjustAmountPositive = /^\d+$/.test(adjustAmount) && BigInt(adjustAmount) > 0n;
  const adjustNoteValid = adjustNote.trim().length >= 5;
  const adjustValid = Boolean(adjustDealerId) && adjustAmountPositive && adjustNoteValid;
  const adjustDealerName = dealers.find((d) => d.id === adjustDealerId)?.name ?? "";
  const adjustConfirmSummary = adjustValid
    ? `${adjustDirection === "CREDIT" ? "Cộng" : "Trừ"} ${vnd(adjustAmount)} ${
        adjustDirection === "CREDIT" ? "vào" : "khỏi"
      } số dư của đại lý ${adjustDealerName}. Bút toán ghi ngay vào sổ cái.`
    : "";

  const statsDealerColumns: TableProps<SettlementStats["dealers"][number]>["columns"] = [
    {
      title: "Đại lý",
      render: (_, d) => <span className="font-semibold">{d.dealerName ?? (d.dealerId ? d.dealerId.slice(-8) : "—")}</span>,
    },
    { title: "Đơn hàng", dataIndex: "orders", render: (value: number) => Number(value ?? 0) },
    { title: "Giá trị giao dịch", dataIndex: "gmvVnd", render: (value: string) => vnd(value) },
    { title: "Hoa hồng", dataIndex: "commissionVnd", render: (value: string) => vnd(value) },
    {
      title: "Tỷ lệ hoa hồng",
      dataIndex: "takeRateBps",
      render: (value: number) => (Number(value ?? 0) / 100).toLocaleString("vi-VN", { maximumFractionDigits: 2 }) + "%",
    },
    { title: "Số dư hiện tại", dataIndex: "balanceVnd", render: (value: string) => vnd(value) },
  ];

  const revenueMonthColumns: TableProps<RevenueMonth>["columns"] = [
    {
      title: "Tháng",
      dataIndex: "month",
      render: (value: string | undefined) => <span className="font-semibold">{monthText(value)}</span>,
    },
    { title: "Đơn hàng", dataIndex: "orders", render: (value: number | undefined) => Number(value ?? 0) },
    { title: "Giá trị giao dịch", dataIndex: "gmvVnd", render: (value: string | number | undefined) => vnd(value) },
    { title: "Thuần", dataIndex: "netRevenueVnd", render: (value: string | number | undefined) => vnd(value) },
    { title: "Hoa hồng", dataIndex: "commissionVnd", render: (value: string | number | undefined) => vnd(value) },
  ];

  const revenueDealerColumns: TableProps<RevenueDealer>["columns"] = [
    {
      title: "Đại lý",
      render: (_, d) => <span className="font-semibold">{dealerLabel(d.dealerId, d.dealer, d.dealerName)}</span>,
    },
    { title: "Đơn hàng", dataIndex: "orders", render: (value: number | undefined) => Number(value ?? 0) },
    { title: "Giá trị giao dịch", dataIndex: "gmvVnd", render: (value: string | number | undefined) => vnd(value) },
    { title: "Hoa hồng", dataIndex: "commissionVnd", render: (value: string | number | undefined) => vnd(value) },
    { title: "Số dư", dataIndex: "balanceVnd", render: (value: string | number | undefined) => vnd(value) },
  ];

  const ruleColumns: TableProps<CommissionRule>["columns"] = [
    {
      title: "Đại lý",
      render: (_, r) => <span className="font-semibold">{dealerLabel(r.dealerId, r.dealer, r.dealerName)}</span>,
    },
    { title: "Hạng mục", dataIndex: "category", render: (value: string | undefined) => (value === "ALL" ? "Tất cả" : value ?? "Tất cả") },
    {
      title: "Tỷ lệ",
      dataIndex: "rateBps",
      render: (value: number | undefined) =>
        (Number(value ?? 0) / 100).toLocaleString("vi-VN", { maximumFractionDigits: 2 }) + "%",
    },
    { title: "Trạng thái", dataIndex: "status", render: (value: string | undefined) => <StatusDotChip status={value} /> },
    {
      title: "Thao tác",
      render: (_, r) =>
        r.status === "ACTIVE" ? (
          <Popconfirm
            title="Tắt quy tắc hoa hồng này?"
            okText="Tắt"
            cancelText="Hủy"
            okButtonProps={{ danger: true }}
            onConfirm={() => toggleRule(r)}
          >
            <Button size="small" danger loading={busyId === r.id}>
              Tắt
            </Button>
          </Popconfirm>
        ) : (
          <Button size="small" type="primary" loading={busyId === r.id} onClick={() => toggleRule(r)}>
            Bật
          </Button>
        ),
    },
  ];

  const payoutColumns: TableProps<Payout>["columns"] = [
    {
      title: "Đại lý",
      render: (_, p) => <span className="font-semibold">{dealerLabel(p.dealerId, p.dealer, p.dealerName)}</span>,
    },
    {
      title: "Kỳ thanh toán",
      render: (_, p) => (
        <span className="text-xs">
          {dateText(p.periodStart)} → {dateText(p.periodEnd)}
        </span>
      ),
    },
    { title: "Số tiền", dataIndex: "amountVnd", render: (value: string | number | undefined) => vnd(value) },
    { title: "Trạng thái", dataIndex: "status", render: (value: string) => <StatusDotChip status={value} /> },
    {
      title: "Người duyệt",
      render: (_, p) => <span className="text-xs">{p.reviewedBy?.email ?? p.reviewedByEmail ?? "—"}</span>,
    },
    { title: "Ghi chú", dataIndex: "note", render: (value: string | null | undefined) => <span className="text-xs">{value ?? "—"}</span> },
    {
      title: "Thao tác",
      render: (_, p) => (
        <Space wrap size={8}>
          <Button
            size="small"
            type="primary"
            loading={busyId === p.id && busyAction === "approve"}
            disabled={p.status !== "PENDING"}
            title={p.status === "PENDING" ? "Duyệt yêu cầu thanh toán này" : "Chỉ khoản chi trả đang chờ mới duyệt được"}
            onClick={() => payoutAction(p.id, "approve")}
          >
            Duyệt
          </Button>
          <Popconfirm
            title="Từ chối đợt chi trả này?"
            description="Cần nhập lý do từ chối ở bước tiếp theo."
            okText="Từ chối"
            cancelText="Hủy"
            okButtonProps={{ danger: true }}
            onConfirm={() => {
              setError("");
              setRejectingId(p.id);
              setRejectNote("");
            }}
          >
            <Button
              size="small"
              danger
              disabled={busyId === p.id || (p.status !== "PENDING" && p.status !== "APPROVED")}
              title={p.status === "PENDING" || p.status === "APPROVED" ? "Từ chối khoản chi trả (cần nhập lý do)" : "Chỉ khoản chi trả đang chờ hoặc đã duyệt mới từ chối được"}
            >
              Từ chối
            </Button>
          </Popconfirm>
          <Button
            size="small"
            color="green"
            variant="solid"
            loading={busyId === p.id && busyAction === "pay"}
            disabled={p.status !== "APPROVED"}
            title={p.status === "APPROVED" ? "Xác nhận đã chuyển tiền cho đại lý" : "Khoản chi trả phải được duyệt trước khi thanh toán"}
            onClick={() => payoutAction(p.id, "pay")}
          >
            Thanh toán
          </Button>
        </Space>
      ),
    },
  ];

  const ledgerColumns: TableProps<LedgerEntry>["columns"] = [
    {
      title: "Thời gian",
      dataIndex: "createdAt",
      render: (value: string) => <span className="text-xs">{new Date(value).toLocaleString("vi-VN")}</span>,
    },
    {
      title: "Đại lý",
      render: (_, entry) => <span className="font-semibold">{dealerLabel(entry.dealerId, entry.dealer, entry.dealerName)}</span>,
    },
    { title: "Loại", dataIndex: "type", render: (value: string | undefined) => ({ COMMISSION_ACCRUAL: "Ghi nhận hoa hồng", ADJUSTMENT: "Điều chỉnh" }[value ?? ""] ?? value ?? "—") },
    { title: "Hướng", dataIndex: "direction", render: (value: string) => <StatusDotChip status={value} /> },
    { title: "Số tiền", dataIndex: "amountVnd", render: (value: string | number | undefined) => vnd(value) },
    { title: "Ghi chú", dataIndex: "note", render: (value: string | null | undefined) => <span className="text-xs">{value ?? "—"}</span> },
  ];

  const refundColumns: TableProps<RefundItem>["columns"] = [
    {
      title: "Đơn hàng",
      dataIndex: "orderId",
      render: (value: string) => <span className="font-mono text-xs">{value.slice(-8)}</span>,
    },
    {
      title: "Số tiền hoàn",
      dataIndex: "amountVnd",
      render: (value: string) => <span className="font-semibold">{vnd(value)}</span>,
    },
    {
      title: "Lý do",
      dataIndex: "reason",
      render: (value: string | null | undefined) => <span className="text-xs">{value ?? "—"}</span>,
    },
    {
      title: "Trạng thái",
      dataIndex: "status",
      render: (value: string) => <StatusDotChip status={value} />,
    },
    {
      title: "Ngày tạo",
      dataIndex: "createdAt",
      render: (value: string) => <span className="text-xs">{new Date(value).toLocaleString("vi-VN")}</span>,
    },
    {
      title: "Thao tác",
      render: (_, rf) => (
        <Space wrap size={8}>
          <Popconfirm
            title="Duyệt hoàn tiền cho khách hàng này?"
            description={`Số tiền ${vnd(rf.amountVnd)} sẽ được chuyển sang trạng thái đã xử lý.`}
            okText="Duyệt hoàn"
            cancelText="Hủy"
            disabled={rf.status !== "REQUESTED"}
            onConfirm={() => void refundAction(rf.id, "approve")}
          >
            <Button
              size="small"
              type="primary"
              loading={busyId === rf.id && busyAction === "refund_approve"}
              disabled={rf.status !== "REQUESTED"}
            >
              Duyệt hoàn
            </Button>
          </Popconfirm>
          <Button
            size="small"
            danger
            disabled={rf.status !== "REQUESTED"}
            loading={busyId === rf.id && busyAction === "refund_reject"}
            onClick={() => {
              setError("");
              setRejectRefundItem(rf);
              setRefundNote("");
            }}
          >
            Từ chối
          </Button>
        </Space>
      ),
    },
  ];

  if (!authLoading && user && !isAdmin) {
    return (
      <Result
        status="403"
        title="Không có quyền truy cập"
        subTitle="Trang tài chính & thanh toán tổng hợp chỉ dành cho Quản trị viên (ADMIN)."
        extra={<Button type="primary" href="/admin">Quay lại Bảng điều hành</Button>}
      />
    );
  }

  return (
    <div className="space-y-6">
      {error && <Alert type="error" showIcon title={error} />}
      {(Object.keys(FINANCE_SECTION_ERROR_TITLES) as FinanceSectionKey[]).map((key) =>
        sectionErrors[key] ? (
          <Alert
            key={key}
            type="error"
            showIcon
            title={FINANCE_SECTION_ERROR_TITLES[key]}
            description={sectionErrors[key]}
            action={
              <Button size="small" onClick={() => retrySection(key)}>
                Thử lại
              </Button>
            }
          />
        ) : null,
      )}
      <Typography.Title level={2} style={{ marginTop: 0, marginBottom: 0 }}>Tài chính &amp; Thanh toán</Typography.Title>

      <Card title="Kỳ báo cáo">
        <Typography.Paragraph type="secondary" style={{ margin: 0, fontSize: 12 }}>
          Chọn khoảng thời gian hoặc dùng nhanh một chu kỳ có sẵn
        </Typography.Paragraph>
        <div className="mt-3">
          <Segmented
            aria-label="Chu kỳ nhanh"
            value={activePreset}
            onChange={(value) => {
              const range = presetRange(value as PresetKey);
              setFrom(range.from);
              setTo(range.to);
            }}
            options={PERIOD_PRESETS.map(({ key, label }) => ({ label, value: key }))}
          />
        </div>
        <Form layout="vertical" className="mt-3 flex flex-wrap gap-3">
          <Form.Item label="Từ ngày" style={{ marginBottom: 0 }}>
            <Input aria-label="Từ ngày báo cáo" type="date" value={from} onChange={(e) => setFrom(e.target.value)} style={{ width: 176 }} />
          </Form.Item>
          <Form.Item label="Đến ngày" style={{ marginBottom: 0 }}>
            <Input aria-label="Đến ngày báo cáo" type="date" value={to} onChange={(e) => setTo(e.target.value)} style={{ width: 176 }} />
          </Form.Item>
        </Form>
      </Card>

      <Card
        title="Thống kê tài chính"
        extra={
          <Space wrap>
            <Segmented
              aria-label="Chế độ hiển thị"
              value={granularity}
              onChange={(value) => {
                const next = value as StatsGranularity;
                if (next === "DAILY") {
                  // API chặn DAILY trên 92 ngày; co khoảng trước khi gọi để lần
                  // chuyển chế độ không bao giờ là một lỗi 400.
                  const spanDays = (Date.parse(to) - Date.parse(from)) / 86_400_000;
                  if (spanDays > 91) {
                    setFrom(new Date(Date.parse(to) - 29 * 86_400_000).toISOString().slice(0, 10));
                    setNotice("Đã thu khoảng thời gian về 30 ngày để xem theo ngày.");
                  }
                }
                setGranularity(next);
              }}
              options={[
                { label: "THEO THÁNG", value: "MONTHLY" },
                { label: "THEO NGÀY", value: "DAILY" },
              ]}
            />
            <CsvDownloadButton
              path={`/admin/reports/finance.csv?from=${encodeURIComponent(from)}&to=${encodeURIComponent(toEndOfDayIso(to))}`}
              label="Tải CSV"
            />
          </Space>
        }
      >
        <Typography.Paragraph type="secondary" style={{ margin: 0, fontSize: 12 }}>
          So sánh với kỳ liền trước
        </Typography.Paragraph>
        {granularity === "DAILY" && (
          <Typography.Paragraph type="secondary" style={{ marginTop: 8, marginBottom: 0, fontSize: 12 }}>
            Chế độ theo ngày nên dùng khoảng ≤ 30 ngày (tối đa 92 ngày).
          </Typography.Paragraph>
        )}
        {!statsLoaded ? (
          <div className="mt-4 space-y-4" aria-hidden="true">
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {Array.from({ length: 4 }, (_, i) => (
                <Card key={i} size="small" styles={{ body: { padding: 16 } }}>
                  <Skeleton active title={false} paragraph={{ rows: 2 }} />
                </Card>
              ))}
            </div>
            <Skeleton active title={false} paragraph={{ rows: 8 }} />
          </div>
        ) : stats ? (
          <>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <KpiCard title="Tổng giá trị giao dịch" value={vnd(statsTotals?.gmvVnd)} deltaPct={statsDeltas?.gmvPct ?? null} deltaHint="(kỳ trước)" sparkline="none" />
              <KpiCard
                title="Doanh thu thuần"
                value={vnd(statsTotals?.netRevenueVnd)}
                deltaPct={statsDeltas?.netRevenuePct ?? null}
                deltaHint="(kỳ trước)"
                sparkline="none"
              />
              <KpiCard
                title="Hoa hồng"
                value={vnd(statsTotals?.commissionVnd)}
                deltaPct={statsDeltas?.commissionPct ?? null}
                deltaHint="(kỳ trước)"
                sparkline="none"
              />
              <KpiCard
                title="Đơn hàng"
                value={Number(statsTotals?.orders ?? 0).toLocaleString("vi-VN")}
                deltaPct={statsDeltas?.ordersPct ?? null}
                deltaHint="(kỳ trước)"
                sparkline="none"
              />
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <RatioChip label="Tỷ lệ hoa hồng" bps={statsTotals?.takeRateBps} />
              <RatioChip label="Gánh nặng mã giảm giá" bps={statsTotals?.discountBurdenBps} />
              <RatioChip label="Tỉ lệ hoàn cọc" bps={statsTotals?.refundRateBps} />
              <RatioChip label="Tỉ lệ huỷ" bps={statsTotals?.cancelRateBps} />
              <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 backdrop-blur-sm">
                <span className="text-[11px] font-medium uppercase leading-[14px] tracking-[0.04em] text-[#8a919e]">Giá trị đơn TB</span>
                <strong className="text-[13px] font-semibold leading-[18px] text-[#d4e4fa]">{vnd(statsTotals?.avgOrderValueVnd)}</strong>
              </span>
            </div>
            <Typography.Paragraph type="secondary" style={{ marginTop: 8, fontSize: 12 }}>
              Các tỷ lệ được quy đổi từ điểm cơ sở (100 điểm = 1%): tỷ lệ hoa hồng là phần hoa hồng thu trên tổng giá trị
              giao dịch; gánh nặng mã giảm giá là phần ưu đãi tiêu hao trên tổng giá trị giao dịch của kỳ báo cáo.
            </Typography.Paragraph>
            <div className="mt-5">
              <Typography.Title level={2} style={{ marginBottom: 8 }}>Xu hướng doanh thu</Typography.Title>
              <TrendChart data={statsTrendData} height={280} />
            </div>
            <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {([
                ["Đang chờ cọc", statsFunnel?.pendingValueVnd],
                ["Đã cọc", statsFunnel?.depositPaidValueVnd],
                ["Đã giao", statsFunnel?.deliveredValueVnd],
                ["Đã huỷ", statsFunnel?.cancelledValueVnd],
              ] as Array<[string, string | undefined]>).map(([label, value]) => (
                <KpiCard key={label} title={label} value={vnd(value)} />
              ))}
            </div>
            <Typography.Title level={2} style={{ marginTop: 24 }}>Đại lý nổi bật</Typography.Title>
            <Table<SettlementStats["dealers"][number]>
              size="middle"
              rowKey="dealerId"
              loading={!statsLoaded}
              pagination={{ pageSize: 10, hideOnSinglePage: true }}
              scroll={{ x: 760 }}
              locale={{
                emptyText: (
                  <TableEmpty
                    title="Chưa có dữ liệu đại lý trong kỳ"
                    hint="Đơn hàng phát sinh trong kỳ sẽ được tổng hợp theo đại lý tại đây."
                  />
                ),
              }}
              columns={statsDealerColumns}
              dataSource={statsDealers}
              footer={() => (
                <span className="text-[11px] text-[#8a919e]">Số dư tính trên toàn bộ sổ cái của đại lý, không giới hạn kỳ lọc.</span>
              )}
            />
          </>
        ) : (
          <div className="mt-4">
            <TableEmpty
              title="Không tải được thống kê tài chính"
              hint="Thử thu hẹp khoảng thời gian (chế độ theo ngày tối đa 92 ngày) rồi chọn lại chế độ hiển thị."
            />
          </div>
        )}
      </Card>

      <FinanceInsightsPanel
        insights={insights}
        loading={!insightsLoaded}
        error={insightsError}
        onRetry={() => {
          setError("");
          void loadInsights();
        }}
        csvPath={`/admin/reports/finance-insights.csv?from=${encodeURIComponent(from)}&to=${encodeURIComponent(toEndOfDayIso(to))}`}
      />

      {!revenueLoaded ? (
        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-hidden="true">
          {Array.from({ length: 7 }, (_, i) => (
            <KpiCard key={i} title="" value="" loading />
          ))}
        </section>
      ) : (
        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {cards.map(([label, value]) => (
            <KpiCard key={label} title={label} value={value} />
          ))}
        </section>
      )}

      <Card title="Doanh thu theo kỳ">
        <Typography.Paragraph type="secondary" style={{ margin: 0, fontSize: 12 }}>
          Tổng hợp giá trị giao dịch, doanh thu thuần và hoa hồng theo tháng
        </Typography.Paragraph>
        <Table<RevenueMonth>
          className="mt-4"
          size="middle"
          rowKey={(record) => record.month ?? "unknown-month"}
          loading={!revenueLoaded}
          pagination={{ pageSize: 10, hideOnSinglePage: true }}
          scroll={{ x: 680 }}
          locale={{
            emptyText: (
              <TableEmpty
                title="Chưa có dữ liệu trong kỳ"
                hint="Mở rộng khoảng thời gian ở phần “Kỳ báo cáo” phía trên để thấy doanh thu theo tháng."
              />
            ),
          }}
          columns={revenueMonthColumns}
          dataSource={revenue?.byMonth ?? []}
        />
        <Typography.Title level={2} style={{ marginTop: 24 }}>Theo đại lý</Typography.Title>
        <Table<RevenueDealer>
          size="middle"
          rowKey={(record) => record.dealerId ?? "no-dealer"}
          loading={!revenueLoaded}
          pagination={{ pageSize: 10, hideOnSinglePage: true }}
          scroll={{ x: 720 }}
          locale={{
            emptyText: (
              <TableEmpty
                title="Chưa có dữ liệu trong kỳ"
                hint="Doanh thu theo đại lý sẽ xuất hiện tại đây khi có đơn hàng trong kỳ báo cáo."
              />
            ),
          }}
          columns={revenueDealerColumns}
          dataSource={revenue?.byDealer ?? []}
        />
      </Card>

      <Card
        title="Quy tắc hoa hồng"
        extra={
          <Space wrap>
            <Typography.Text type="secondary">
              {rulesLoaded ? `${rules.length} quy tắc` : "Đang tải dữ liệu…"}
            </Typography.Text>
            <Button type="primary" icon={<PlusOutlined />} onClick={() => { setError(""); setShowRuleForm(true); }}>
              Tạo mới
            </Button>
          </Space>
        }
      >
        <Table<CommissionRule>
          size="middle"
          rowKey="id"
          loading={!rulesLoaded}
          pagination={{ pageSize: 10, hideOnSinglePage: true }}
          scroll={{ x: 640 }}
          locale={{
            emptyText: (
              <TableEmpty
                title="Chưa có quy tắc hoa hồng"
                hint="Tạo quy tắc đầu tiên ở biểu mẫu “Tạo mới” để bắt đầu tích lũy hoa hồng cho đại lý."
              />
            ),
          }}
          columns={ruleColumns}
          dataSource={rules}
        />
        <Modal
          open={showRuleForm}
          title="Tạo mới quy tắc hoa hồng"
          okText="Tạo quy tắc"
          cancelText="Hủy"
          confirmLoading={busy}
          onOk={() => void createRule()}
          onCancel={() => setShowRuleForm(false)}
          width={720}
        >
          <ModalFormError message={error} />
          <Typography.Paragraph type="secondary" style={{ fontSize: 12 }}>
            Quy tắc áp dụng cho toàn nền tảng hoặc một đại lý cụ thể
          </Typography.Paragraph>
          <Form layout="vertical" className="grid gap-x-6 sm:grid-cols-3">
            <Form.Item label="Đại lý">
              <Select
                aria-label="Chọn đại lý áp dụng quy tắc"
                value={ruleDealerId}
                onChange={(value) => setRuleDealerId(value)}
                options={[{ label: "Toàn nền tảng", value: "" }, ...dealerOptions]}
              />
            </Form.Item>
            <Form.Item label="Hạng mục">
              <Input aria-label="Hạng mục quy tắc hoa hồng" value={ruleCategory} onChange={(e) => setRuleCategory(e.target.value)} placeholder="Tất cả" />
            </Form.Item>
            <Form.Item label="Tỷ lệ (điểm cơ sở)">
              <Input
                aria-label="Tỷ lệ hoa hồng theo điểm cơ sở"
                type="number"
                min={0}
                max={10000}
                value={ruleRateBps}
                onChange={(e) => setRuleRateBps(e.target.value)}
                placeholder="200 = 2%"
              />
            </Form.Item>
          </Form>
        </Modal>
      </Card>

      <Card
        title="Thanh toán đại lý"
        extra={
          <Typography.Text type="secondary">
            {payoutsLoaded
              ? payouts.length >= 200
                ? "200 đợt gần nhất (còn bản ghi cũ hơn)"
                : `${payouts.length} đợt chi trả`
              : "Đang tải dữ liệu…"}
          </Typography.Text>
        }
      >
        <Segmented
          aria-label="Lọc trạng thái chi trả"
          value={payoutFilter}
          onChange={(value) => setPayoutFilter(value as string)}
          options={[{ label: "Tất cả", value: "" }, ...PAYOUT_STATUSES.map((s) => ({ label: statusLabelVi(s), value: s }))]}
        />
        {rejectingId && (
          <Form layout="vertical" className="mt-4 flex flex-wrap items-end gap-3 rounded-xl border border-white/5 bg-[#010f1f]/50 p-3">
            <Form.Item label="Lý do từ chối" className="min-w-[220px] flex-1" style={{ marginBottom: 0 }}>
              <Input
                aria-label="Lý do từ chối đợt chi trả"
                value={rejectNote}
                onChange={(e) => setRejectNote(e.target.value)}
                placeholder="Ví dụ: Sai kỳ thanh toán"
              />
            </Form.Item>
            <Form.Item style={{ marginBottom: 0 }}>
              <Button
                danger
                loading={busyId === rejectingId && busyAction === "reject"}
                disabled={busyId === rejectingId || !rejectNote.trim()}
                onClick={() => rejectPayout(rejectingId)}
              >
                Xác nhận từ chối
              </Button>
            </Form.Item>
            <Form.Item style={{ marginBottom: 0 }}>
              <Button
                onClick={() => {
                  setRejectingId("");
                  setRejectNote("");
                }}
              >
                Hủy
              </Button>
            </Form.Item>
          </Form>
        )}
        <Table<Payout>
          className="mt-4"
          size="middle"
          rowKey="id"
          loading={!payoutsLoaded}
          pagination={{ pageSize: 10, hideOnSinglePage: true }}
          scroll={{ x: 980 }}
          locale={{
            emptyText: (
              <TableEmpty
                title={payoutFilter ? `Không có đợt chi trả nào ở trạng thái “${statusLabelVi(payoutFilter)}”` : "Chưa có đợt chi trả nào"}
                hint={payoutFilter
                  ? "Thử đổi bộ lọc trạng thái phía trên hoặc tạo payout mới ở biểu mẫu “Tạo mới” dưới đây."
                  : "Chọn đại lý và kỳ thanh toán ở biểu mẫu “Tạo mới” dưới đây để tạo payout đầu tiên."}
              />
            ),
          }}
          columns={payoutColumns}
          dataSource={payouts}
        />
        <div className="mt-5 border-t border-white/5 pt-5">
          <Typography.Title level={2} style={{ marginTop: 0 }}>Tạo đợt chi trả</Typography.Title>
          <Typography.Paragraph type="secondary" style={{ marginBottom: 16, fontSize: 12 }}>
            Đợt chi trả mới ở trạng thái chờ xử lý và cần được duyệt trước khi thanh toán
          </Typography.Paragraph>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => { setError(""); setShowPayoutForm(true); }}>
            Tạo mới
          </Button>
        </div>
        <Modal
          open={showPayoutForm}
          title="Tạo mới đợt chi trả"
          okText="Tạo đợt chi trả"
          cancelText="Hủy"
          confirmLoading={busy}
          onOk={() => void createPayout()}
          onCancel={() => setShowPayoutForm(false)}
          width={720}
        >
          <ModalFormError message={error} />
          <Form layout="vertical" className="grid gap-x-6 sm:grid-cols-2">
            <Form.Item label="Đại lý">
              <Select
                aria-label="Chọn đại lý chi trả"
                value={payoutDealerId}
                onChange={(value) => setPayoutDealerId(value)}
                options={[{ label: "— Chọn đại lý —", value: "" }, ...dealerOptions]}
              />
            </Form.Item>
            <Form.Item label="Kỳ bắt đầu">
              <Input aria-label="Ngày bắt đầu kỳ chi trả" type="date" value={payoutFrom} onChange={(e) => setPayoutFrom(e.target.value)} />
            </Form.Item>
            <Form.Item label="Kỳ kết thúc">
              <Input aria-label="Ngày kết thúc kỳ chi trả" type="date" value={payoutTo} onChange={(e) => setPayoutTo(e.target.value)} />
            </Form.Item>
            <Form.Item label="Ghi chú">
              <Input aria-label="Ghi chú đợt chi trả" value={payoutNote} onChange={(e) => setPayoutNote(e.target.value)} placeholder="Không bắt buộc" />
            </Form.Item>
          </Form>
        </Modal>
      </Card>

      <Card
        title="Hàng đợi hoàn tiền"
        extra={
          <Space wrap>
            <Typography.Text type="secondary">
              {refundsLoaded ? `${refundTotal.toLocaleString("vi-VN")} yêu cầu hoàn tiền` : "Đang tải dữ liệu…"}
            </Typography.Text>
            <Segmented
              aria-label="Lọc trạng thái hoàn tiền"
              value={refundFilter}
              onChange={(value) => {
                setRefundFilter(value as string);
                setRefundPage(1);
              }}
              options={[{ label: "Tất cả", value: "" }, ...REFUND_STATUSES.map((s) => ({ label: statusLabelVi(s), value: s }))]}
            />
          </Space>
        }
      >
        {refundsError && (
          <Alert
            type="error"
            showIcon
            title="Không tải được hàng đợi hoàn tiền."
            description={refundsError}
            action={
              <Button
                size="small"
                onClick={() => {
                  setError("");
                  void loadRefunds();
                }}
              >
                Thử lại
              </Button>
            }
            style={{ marginBottom: 12 }}
          />
        )}
        <Table<RefundItem>
          size="middle"
          rowKey="id"
          loading={!refundsLoaded}
          pagination={{
            current: refundPage,
            pageSize: REFUND_PAGE_SIZE,
            total: refundTotal,
            showSizeChanger: false,
            hideOnSinglePage: true,
            onChange: (nextPage) => setRefundPage(nextPage),
          }}
          scroll={{ x: 760 }}
          locale={{
            emptyText: (
              <TableEmpty
                title={refundsError ? "Chưa thể hiển thị hàng đợi hoàn tiền do lỗi tải dữ liệu." : "Không có yêu cầu hoàn tiền"}
                hint={refundsError ? "Nhấn “Thử lại” để tải lại hàng đợi hoàn tiền." : "Các đơn hàng đã thanh toán cọc khi khách hủy sẽ tạo yêu cầu hoàn tiền tại đây."}
              />
            ),
          }}
          columns={refundColumns}
          dataSource={refunds}
        />
        <Modal
          open={Boolean(rejectRefundItem)}
          title={`Từ chối hoàn tiền đơn #${rejectRefundItem?.orderId.slice(-8) ?? ""}`}
          okText="Xác nhận từ chối"
          cancelText="Hủy"
          okButtonProps={{ danger: true }}
          confirmLoading={Boolean(rejectRefundItem && busyId === rejectRefundItem.id && busyAction === "refund_reject")}
          onOk={() => rejectRefundItem && void refundAction(rejectRefundItem.id, "reject", refundNote)}
          onCancel={() => {
            setRejectRefundItem(null);
            setRefundNote("");
          }}
        >
          <ModalFormError message={error} />
          <Form layout="vertical" className="mt-3">
            <Form.Item label="Lý do từ chối hoàn tiền">
              <Input
                aria-label="Lý do từ chối hoàn tiền"
                value={refundNote}
                onChange={(e) => setRefundNote(e.target.value)}
                placeholder="Ví dụ: Đã quá thời hạn hoàn cọc theo điều khoản"
              />
            </Form.Item>
          </Form>
        </Modal>
      </Card>

      <Card
        title="Sổ cái đại lý"
        extra={
          <Space wrap>
            <Typography.Text type="secondary">
              {ledgerLoaded ? `${ledgerTotal.toLocaleString("vi-VN")} bút toán` : "Đang tải dữ liệu…"}
            </Typography.Text>
            <Select
              aria-label="Đại lý"
              value={ledgerDealerId}
              onChange={(value) => {
                setLedgerDealerId(value);
                setLedgerPage(1);
              }}
              options={[{ label: "Tất cả đại lý", value: "" }, ...dealerOptions]}
              style={{ minWidth: 220 }}
            />
          </Space>
        }
      >
        <Table<LedgerEntry>
          size="middle"
          rowKey="id"
          loading={!ledgerLoaded}
          pagination={{
            current: ledgerPage,
            pageSize: LEDGER_PAGE_SIZE,
            total: ledgerTotal,
            showSizeChanger: false,
            hideOnSinglePage: true,
            onChange: (nextPage) => setLedgerPage(nextPage),
          }}
          scroll={{ x: 820 }}
          locale={{
            emptyText: (
              <TableEmpty
                title="Chưa có bút toán nào"
                hint="Bút toán xuất hiện khi có hoa hồng tích lũy, đợt chi trả hoặc điều chỉnh số dư đại lý."
              />
            ),
          }}
          columns={ledgerColumns}
          dataSource={ledger}
        />
        <div className="mt-5 border-t border-white/5 pt-5">
          <Typography.Title level={2} style={{ marginTop: 0 }}>Tạo bút toán điều chỉnh</Typography.Title>
          <Typography.Paragraph type="secondary" style={{ marginBottom: 16, fontSize: 12 }}>
            Điều chỉnh thủ công ghi ngay vào sổ cái đại lý và cần ghi chú làm căn cứ kiểm toán
          </Typography.Paragraph>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => { setError(""); setShowAdjustForm(true); }}>
            Tạo mới
          </Button>
        </div>
        <Modal
          open={showAdjustForm}
          title="Tạo mới bút toán điều chỉnh"
          onCancel={() => setShowAdjustForm(false)}
          width={720}
          footer={[
            <Button key="cancel" onClick={() => setShowAdjustForm(false)}>
              Hủy
            </Button>,
            <Popconfirm
              key="submit"
              title="Xác nhận điều chỉnh số dư?"
              description={adjustConfirmSummary}
              okText="Xác nhận"
              cancelText="Hủy"
              okButtonProps={{ danger: true }}
              onConfirm={() => void submitAdjust()}
            >
              <Button type="primary" loading={busy} disabled={!adjustValid}>
                Ghi bút toán
              </Button>
            </Popconfirm>,
          ]}
        >
          <ModalFormError message={error} />
          <Form layout="vertical" className="grid gap-x-6 sm:grid-cols-2">
            <Form.Item label="Đại lý" required>
              <Select
                aria-label="Chọn đại lý điều chỉnh số dư"
                value={adjustDealerId}
                onChange={(value) => setAdjustDealerId(value)}
                options={[{ label: "— Chọn đại lý —", value: "" }, ...dealerOptions]}
              />
            </Form.Item>
            <Form.Item label="Hướng điều chỉnh">
              <Select
                aria-label="Hướng điều chỉnh số dư"
                value={adjustDirection}
                onChange={(value) => setAdjustDirection(value as "CREDIT" | "DEBIT")}
                options={[
                  { label: "Cộng tiền (ghi có)", value: "CREDIT" },
                  { label: "Trừ tiền (ghi nợ)", value: "DEBIT" },
                ]}
              />
            </Form.Item>
            <Form.Item
              label="Số tiền (đồng)"
              required
              validateStatus={adjustAmount !== "" && !adjustAmountPositive ? "error" : undefined}
              help={adjustAmount !== "" && !adjustAmountPositive ? "Số tiền điều chỉnh phải lớn hơn 0." : undefined}
            >
              <Input
                aria-label="Số tiền điều chỉnh"
                inputMode="numeric"
                value={adjustAmount}
                onChange={(e) => setAdjustAmount(e.target.value.replace(/\D/g, ""))}
                placeholder="Ví dụ: 5000000"
              />
              {adjustAmountPositive && (
                <Typography.Text type="secondary" style={{ display: "block", marginTop: 4, fontSize: 12 }}>
                  {vnd(adjustAmount)}
                </Typography.Text>
              )}
            </Form.Item>
            <Form.Item
              label="Ghi chú kiểm toán"
              required
              className="sm:col-span-2"
              validateStatus={adjustNote !== "" && !adjustNoteValid ? "error" : undefined}
              help={adjustNote !== "" && !adjustNoteValid ? "Ghi chú cần ít nhất 5 ký tự." : undefined}
            >
              <Input.TextArea
                aria-label="Ghi chú bút toán điều chỉnh"
                rows={2}
                value={adjustNote}
                onChange={(e) => setAdjustNote(e.target.value)}
                placeholder="Ví dụ: Bù trừ sai lệch đối soát tháng 5"
              />
            </Form.Item>
          </Form>
        </Modal>
      </Card>
    </div>
  );
}
