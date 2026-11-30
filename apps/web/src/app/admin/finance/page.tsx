"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { CsvDownloadButton } from "@/components/finance/CsvDownloadButton";
import { RatioChip } from "@/components/finance/RatioChip";
import { StatDeltaCard } from "@/components/finance/StatDeltaCard";
import { TrendChart } from "@/components/finance/TrendChart";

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
  netVnd?: string | number;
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

const PAYOUT_STATUSES = ["PENDING", "APPROVED", "PAID", "REJECTED"];

const vnd = (value: string | number | null | undefined) => `${Number(value ?? 0).toLocaleString("vi-VN")} ₫`;
const token = () => localStorage.getItem("autonova_token");

const STATUS_STYLE: Record<string, string> = {
  ACTIVE: "bg-emerald-100 text-emerald-800",
  PAID: "bg-emerald-100 text-emerald-800",
  CREDIT: "bg-emerald-100 text-emerald-800",
  PENDING: "bg-amber-100 text-amber-800",
  APPROVED: "bg-blue-100 text-blue-800",
  DISABLED: "bg-red-100 text-red-700",
  REJECTED: "bg-red-100 text-red-700",
  DEBIT: "bg-red-100 text-red-700",
};
const badge = (status: string) => `rounded-full px-2 py-1 text-xs font-bold ${STATUS_STYLE[status] ?? "bg-slate-100 text-slate-600"}`;

const inputClass = "w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900";
const labelClass = "mb-1 block text-[11px] font-bold uppercase tracking-wide text-slate-500";
const smallBtn = "rounded-lg px-3 py-1.5 text-xs font-bold disabled:opacity-40";

const todayIso = () => new Date().toISOString().slice(0, 10);
const yearAgoIso = () => {
  const d = new Date();
  d.setMonth(d.getMonth() - 12);
  return d.toISOString().slice(0, 10);
};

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
  return month.length <= 7 ? month : new Date(month).toLocaleDateString("vi-VN", { year: "numeric", month: "short" });
}

function dateText(value: string | null | undefined) {
  return value ? new Date(value).toLocaleDateString("vi-VN") : "—";
}

export default function AdminFinance() {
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
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [busyId, setBusyId] = useState("");
  const [rejectingId, setRejectingId] = useState("");
  const [rejectNote, setRejectNote] = useState("");
  const [granularity, setGranularity] = useState<StatsGranularity>("MONTHLY");
  const [stats, setStats] = useState<SettlementStats | null>(null);

  const [ruleDealerId, setRuleDealerId] = useState("");
  const [ruleCategory, setRuleCategory] = useState("ALL");
  const [ruleRateBps, setRuleRateBps] = useState("");

  const [payoutDealerId, setPayoutDealerId] = useState("");
  const [payoutFrom, setPayoutFrom] = useState("");
  const [payoutTo, setPayoutTo] = useState("");
  const [payoutNote, setPayoutNote] = useState("");

  const loadRevenue = useCallback(async () => {
    setError("");
    try {
      const report = await apiFetch<RevenueReport>(
        `/admin/settlement/revenue?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
        { token: token() },
      );
      setRevenue(report);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [from, to]);

  const loadStats = useCallback(async () => {
    setError("");
    try {
      const result = await apiFetch<SettlementStats>(
        `/admin/settlement/stats?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&granularity=${granularity}`,
        { token: token() },
      );
      setStats(result);
    } catch (e) {
      // Drop stale data (e.g. DAILY over a > 92-day window) and surface the API error in the banner.
      setStats(null);
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [from, to, granularity]);

  const loadRules = useCallback(async () => {
    setError("");
    try {
      const list = await apiFetch<CommissionRule[]>("/admin/commission-rules", { token: token() });
      setRules(Array.isArray(list) ? list : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  const loadPayouts = useCallback(async () => {
    setError("");
    try {
      const query = payoutFilter ? `?status=${encodeURIComponent(payoutFilter)}` : "";
      const list = await apiFetch<Payout[]>(`/admin/payouts${query}`, { token: token() });
      setPayouts(Array.isArray(list) ? list : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [payoutFilter]);

  const loadLedger = useCallback(async () => {
    setError("");
    try {
      const query = ledgerDealerId ? `?dealerId=${encodeURIComponent(ledgerDealerId)}` : "";
      const list = await apiFetch<LedgerEntry[]>(`/admin/ledger${query}`, { token: token() });
      setLedger(Array.isArray(list) ? list : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [ledgerDealerId]);

  const loadDealers = useCallback(async () => {
    setError("");
    try {
      const list = await apiFetch<Dealer[]>("/dealers");
      setDealers(Array.isArray(list) ? list : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    void loadRevenue();
  }, [loadRevenue]);
  useEffect(() => {
    void loadStats();
  }, [loadStats]);
  useEffect(() => {
    void loadRules();
  }, [loadRules]);
  useEffect(() => {
    void loadPayouts();
  }, [loadPayouts]);
  useEffect(() => {
    void loadLedger();
  }, [loadLedger]);
  useEffect(() => {
    void loadDealers();
  }, [loadDealers]);

  async function createRule() {
    const rate = Number(ruleRateBps);
    if (!ruleCategory.trim()) {
      setError("Vui lòng nhập hạng mục của quy tắc hoa hồng.");
      return;
    }
    if (!Number.isFinite(rate) || rate < 0 || rate > 10000) {
      setError("Tỷ lệ hoa hồng phải từ 0 đến 10000 basis points (10000 = 100%).");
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
      await loadRules();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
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
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyId("");
    }
  }

  async function createPayout() {
    if (!payoutDealerId || !payoutFrom || !payoutTo) {
      setError("Vui lòng chọn đại lý và khoảng thời gian của payout.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await apiFetch("/admin/payouts", {
        method: "POST",
        token: token(),
        body: JSON.stringify({
          dealerId: payoutDealerId,
          periodStart: new Date(payoutFrom).toISOString(),
          periodEnd: new Date(payoutTo).toISOString(),
          ...(payoutNote.trim() ? { note: payoutNote.trim() } : {}),
        }),
      });
      setNotice("Đã tạo yêu cầu thanh toán.");
      setPayoutDealerId("");
      setPayoutFrom("");
      setPayoutTo("");
      setPayoutNote("");
      await loadPayouts();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function refreshSettlement() {
    await Promise.allSettled([loadPayouts(), loadRevenue(), loadLedger()]);
  }

  async function payoutAction(id: string, action: "approve" | "pay") {
    setBusyId(id);
    setError("");
    setNotice("");
    try {
      await apiFetch(`/admin/payouts/${id}/${action}`, { method: "POST", token: token() });
      setNotice(action === "approve" ? "Đã duyệt payout." : "Đã xác nhận thanh toán payout.");
      await refreshSettlement();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyId("");
    }
  }

  async function rejectPayout(id: string) {
    if (!rejectNote.trim()) {
      setError("Vui lòng nhập lý do từ chối payout.");
      return;
    }
    setBusyId(id);
    setError("");
    setNotice("");
    try {
      await apiFetch(`/admin/payouts/${id}/reject`, {
        method: "POST",
        token: token(),
        body: JSON.stringify({ note: rejectNote.trim() }),
      });
      setNotice("Đã từ chối payout.");
      setRejectingId("");
      setRejectNote("");
      await refreshSettlement();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyId("");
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
    values: [
      { label: "GMV", value: Number(row.gmvVnd ?? 0), color: "#003F87" },
      { label: "Doanh thu netto", value: Number(row.netRevenueVnd ?? 0), color: "#00B4D8" },
      { label: "Hoa hồng", value: Number(row.commissionVnd ?? 0), color: "#F59E0B" },
    ],
  }));

  const cards = revenue
    ? [
        ["GMV", vnd(revenue.gmvVnd)],
        ["Doanh thu thuần", vnd(revenue.netRevenueVnd)],
        ["Giảm giá coupon", vnd(revenue.couponDiscountVnd)],
        ["Tiền cọc đã thu", vnd(revenue.depositsCollectedVnd)],
        ["Hoàn tiền", vnd(revenue.refundsVnd)],
        ["Hoa hồng tích lũy", vnd(revenue.commissionAccruedVnd)],
        ["Đã thanh toán", vnd(revenue.paidOutVnd)],
      ]
    : [];

  return (
    <div className="space-y-6">
      {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">{error}</p>}
      {notice && <p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-700">{notice}</p>}
      <h1 className="text-xl font-extrabold text-slate-900">Tài chính &amp; Thanh toán</h1>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-lg font-extrabold text-slate-900">Kỳ báo cáo</h2>
        <div className="mt-3 flex flex-wrap gap-3">
          <label className="block">
            <span className={labelClass}>Từ ngày</span>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={inputClass} />
          </label>
          <label className="block">
            <span className={labelClass}>Đến ngày</span>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={inputClass} />
          </label>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">Thống kê tài chính</h2>
            <p className="text-xs text-slate-500">So sánh với kỳ liền trước</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(["MONTHLY", "DAILY"] as const).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setGranularity(g)}
                className={`rounded-full px-3 py-1 text-xs font-bold ${
                  granularity === g ? "bg-[#003F87] text-white" : "border border-slate-300 bg-white text-slate-600"
                }`}
              >
                {g === "MONTHLY" ? "THEO THÁNG" : "THEO NGÀY"}
              </button>
            ))}
            <CsvDownloadButton
              path={`/admin/reports/finance.csv?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`}
              label="Tải CSV"
            />
          </div>
        </div>
        {granularity === "DAILY" && (
          <p className="mt-2 text-xs text-slate-500">
            Chế độ theo ngày nên dùng khoảng ≤ 30 ngày (tối đa 92 ngày).
          </p>
        )}
        {!stats ? (
          <p className="mt-4 text-sm font-semibold text-slate-500">
            {error ? "Không tải được thống kê tài chính." : "Đang tải dữ liệu…"}
          </p>
        ) : (
          <>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <StatDeltaCard label="GMV" value={vnd(statsTotals?.gmvVnd)} deltaPct={statsDeltas?.gmvPct ?? null} />
              <StatDeltaCard
                label="Doanh thu netto"
                value={vnd(statsTotals?.netRevenueVnd)}
                deltaPct={statsDeltas?.netRevenuePct ?? null}
              />
              <StatDeltaCard
                label="Hoa hồng"
                value={vnd(statsTotals?.commissionVnd)}
                deltaPct={statsDeltas?.commissionPct ?? null}
              />
              <StatDeltaCard
                label="Đơn hàng"
                value={Number(statsTotals?.orders ?? 0).toLocaleString("vi-VN")}
                deltaPct={statsDeltas?.ordersPct ?? null}
              />
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <RatioChip label="Take rate" bps={statsTotals?.takeRateBps} />
              <RatioChip label="Gánh nặng coupon" bps={statsTotals?.discountBurdenBps} />
              <RatioChip label="Tỉ lệ hoàn cọc" bps={statsTotals?.refundRateBps} />
              <RatioChip label="Tỉ lệ huỷ" bps={statsTotals?.cancelRateBps} />
              <span className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1.5">
                <span className="text-xs font-bold uppercase tracking-wide text-slate-500">AOV</span>
                <strong className="text-sm font-extrabold text-slate-900">{vnd(statsTotals?.avgOrderValueVnd)}</strong>
              </span>
            </div>
            <div className="mt-5">
              <h3 className="text-sm font-extrabold text-slate-900">Xu hướng doanh thu</h3>
              <div className="mt-2">
                <TrendChart data={statsTrendData} height={280} />
              </div>
            </div>
            <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {([
                ["Đang chờ cọc", statsFunnel?.pendingValueVnd],
                ["Đã cọc", statsFunnel?.depositPaidValueVnd],
                ["Đã giao", statsFunnel?.deliveredValueVnd],
                ["Đã huỷ", statsFunnel?.cancelledValueVnd],
              ] as Array<[string, string | undefined]>).map(([label, value]) => (
                <div key={label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{label}</p>
                  <strong className="mt-1 block text-lg font-extrabold text-slate-900">{vnd(value)}</strong>
                </div>
              ))}
            </div>
            <h3 className="mt-6 text-sm font-extrabold text-slate-900">Đại lý nổi bật</h3>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Đại lý</th>
                    <th className="px-3 py-2">Đơn hàng</th>
                    <th className="px-3 py-2">GMV</th>
                    <th className="px-3 py-2">Hoa hồng</th>
                    <th className="px-3 py-2">Take rate</th>
                    <th className="px-3 py-2">Số dư</th>
                  </tr>
                </thead>
                <tbody>
                  {statsDealers.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-3 py-6 text-center text-slate-500">Chưa có dữ liệu đại lý trong kỳ.</td>
                    </tr>
                  )}
                  {statsDealers.map((d, i) => (
                    <tr key={d.dealerId ?? i} className="border-t border-slate-100">
                      <td className="px-3 py-2 font-semibold">
                        {d.dealerName ?? (d.dealerId ? d.dealerId.slice(-8) : "—")}
                      </td>
                      <td className="px-3 py-2">{Number(d.orders ?? 0)}</td>
                      <td className="px-3 py-2">{vnd(d.gmvVnd)}</td>
                      <td className="px-3 py-2">{vnd(d.commissionVnd)}</td>
                      <td className="px-3 py-2">
                        {(Number(d.takeRateBps ?? 0) / 100).toLocaleString("vi-VN", { maximumFractionDigits: 2 })}%
                      </td>
                      <td className="px-3 py-2">{vnd(d.balanceVnd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map(([label, value]) => (
          <div key={label} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{label}</p>
            <strong className="mt-2 block text-xl font-extrabold text-slate-900">{value}</strong>
          </div>
        ))}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-lg font-extrabold text-slate-900">Doanh thu theo kỳ</h2>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2">Tháng</th>
                <th className="px-3 py-2">Đơn hàng</th>
                <th className="px-3 py-2">GMV</th>
                <th className="px-3 py-2">Thuần</th>
                <th className="px-3 py-2">Hoa hồng</th>
              </tr>
            </thead>
            <tbody>
              {(revenue?.byMonth ?? []).length === 0 && (
                <tr>
                  <td colSpan={5} className="px-3 py-8 text-center text-slate-500">Chưa có dữ liệu trong kỳ.</td>
                </tr>
              )}
              {(revenue?.byMonth ?? []).map((m, i) => (
                <tr key={`${m.month ?? i}`} className="border-t border-slate-100">
                  <td className="px-3 py-2 font-semibold">{monthText(m.month)}</td>
                  <td className="px-3 py-2">{Number(m.orders ?? 0)}</td>
                  <td className="px-3 py-2">{vnd(m.gmvVnd)}</td>
                  <td className="px-3 py-2">{vnd(m.netVnd)}</td>
                  <td className="px-3 py-2">{vnd(m.commissionVnd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <h3 className="mt-6 text-sm font-extrabold text-slate-900">Theo đại lý</h3>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2">Đại lý</th>
                <th className="px-3 py-2">Đơn hàng</th>
                <th className="px-3 py-2">GMV</th>
                <th className="px-3 py-2">Hoa hồng</th>
                <th className="px-3 py-2">Số dư</th>
              </tr>
            </thead>
            <tbody>
              {(revenue?.byDealer ?? []).length === 0 && (
                <tr>
                  <td colSpan={5} className="px-3 py-8 text-center text-slate-500">Chưa có dữ liệu trong kỳ.</td>
                </tr>
              )}
              {(revenue?.byDealer ?? []).map((d, i) => (
                <tr key={d.dealerId ?? i} className="border-t border-slate-100">
                  <td className="px-3 py-2 font-semibold">{dealerLabel(d.dealerId, d.dealer, d.dealerName)}</td>
                  <td className="px-3 py-2">{Number(d.orders ?? 0)}</td>
                  <td className="px-3 py-2">{vnd(d.gmvVnd)}</td>
                  <td className="px-3 py-2">{vnd(d.commissionVnd)}</td>
                  <td className="px-3 py-2">{vnd(d.balanceVnd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">Quy tắc hoa hồng</h2>
            <p className="text-xs text-slate-500">{rules.length} quy tắc</p>
          </div>
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2">Đại lý</th>
                <th className="px-3 py-2">Hạng mục</th>
                <th className="px-3 py-2">Tỷ lệ</th>
                <th className="px-3 py-2">Trạng thái</th>
                <th className="px-3 py-2">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {rules.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-3 py-8 text-center text-slate-500">Chưa có quy tắc hoa hồng nào.</td>
                </tr>
              )}
              {rules.map((r) => (
                <tr key={r.id} className="border-t border-slate-100">
                  <td className="px-3 py-2 font-semibold">{dealerLabel(r.dealerId, r.dealer, r.dealerName)}</td>
                  <td className="px-3 py-2">{r.category ?? "ALL"}</td>
                  <td className="px-3 py-2">{(Number(r.rateBps ?? 0) / 100).toLocaleString("vi-VN", { maximumFractionDigits: 2 })}%</td>
                  <td className="px-3 py-2"><span className={badge(r.status ?? "")}>{r.status ?? "—"}</span></td>
                  <td className="px-3 py-2">
                    <button
                      type="button"
                      disabled={busyId === r.id}
                      onClick={() => toggleRule(r)}
                      className={`${smallBtn} ${r.status === "ACTIVE" ? "border border-red-300 bg-red-50 text-red-700" : "bg-[#003F87] text-white"}`}
                    >
                      {r.status === "ACTIVE" ? "Tắt" : "Bật"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-5 border-t border-slate-100 pt-5">
          <h3 className="text-sm font-extrabold text-slate-900">Tạo quy tắc hoa hồng</h3>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block">
              <span className={labelClass}>Đại lý</span>
              <select value={ruleDealerId} onChange={(e) => setRuleDealerId(e.target.value)} className={inputClass}>
                <option value="">Toàn nền tảng</option>
                {dealers.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className={labelClass}>Hạng mục</span>
              <input value={ruleCategory} onChange={(e) => setRuleCategory(e.target.value)} className={inputClass} placeholder="ALL" />
            </label>
            <label className="block">
              <span className={labelClass}>Tỷ lệ (bps)</span>
              <input type="number" min={0} max={10000} value={ruleRateBps} onChange={(e) => setRuleRateBps(e.target.value)} className={inputClass} placeholder="200 = 2%" />
            </label>
            <div className="flex items-end">
              <button
                type="button"
                disabled={busy}
                onClick={createRule}
                className="rounded-lg bg-[#003F87] px-4 py-2 text-xs font-bold text-white disabled:opacity-40"
              >
                {busy ? "Đang xử lý…" : "Tạo quy tắc"}
              </button>
            </div>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">Thanh toán đại lý</h2>
            <p className="text-xs text-slate-500">{payouts.length} payout</p>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {["", ...PAYOUT_STATUSES].map((status) => (
            <button
              key={status || "ALL"}
              type="button"
              onClick={() => setPayoutFilter(status)}
              className={`rounded-full px-3 py-1 text-xs font-bold ${payoutFilter === status ? "bg-[#003F87] text-white" : "border border-slate-300 bg-white text-slate-600"}`}
            >
              {status === "" ? "TẤT CẢ" : status}
            </button>
          ))}
        </div>
        {rejectingId && (
          <div className="mt-4 flex flex-wrap items-end gap-3 rounded-xl bg-slate-50 p-3">
            <label className="block min-w-[220px] flex-1">
              <span className={labelClass}>Lý do từ chối</span>
              <input value={rejectNote} onChange={(e) => setRejectNote(e.target.value)} className={inputClass} placeholder="Ví dụ: Sai kỳ thanh toán" />
            </label>
            <button
              type="button"
              disabled={busyId === rejectingId || !rejectNote.trim()}
              onClick={() => rejectPayout(rejectingId)}
              className="rounded-lg bg-red-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-40"
            >
              Xác nhận từ chối
            </button>
            <button
              type="button"
              onClick={() => {
                setRejectingId("");
                setRejectNote("");
              }}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700"
            >
              Hủy
            </button>
          </div>
        )}
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[980px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2">Đại lý</th>
                <th className="px-3 py-2">Kỳ thanh toán</th>
                <th className="px-3 py-2">Số tiền</th>
                <th className="px-3 py-2">Trạng thái</th>
                <th className="px-3 py-2">Người duyệt</th>
                <th className="px-3 py-2">Ghi chú</th>
                <th className="px-3 py-2">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {payouts.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-3 py-8 text-center text-slate-500">Chưa có payout nào.</td>
                </tr>
              )}
              {payouts.map((p) => (
                <tr key={p.id} className="border-t border-slate-100">
                  <td className="px-3 py-2 font-semibold">{dealerLabel(p.dealerId, p.dealer, p.dealerName)}</td>
                  <td className="px-3 py-2 text-xs">{dateText(p.periodStart)} → {dateText(p.periodEnd)}</td>
                  <td className="px-3 py-2">{vnd(p.amountVnd)}</td>
                  <td className="px-3 py-2"><span className={badge(p.status)}>{p.status}</span></td>
                  <td className="px-3 py-2 text-xs">{p.reviewedBy?.email ?? p.reviewedByEmail ?? "—"}</td>
                  <td className="px-3 py-2 text-xs">{p.note ?? "—"}</td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap gap-2">
                      {p.status === "PENDING" && (
                        <button
                          type="button"
                          disabled={busyId === p.id}
                          onClick={() => payoutAction(p.id, "approve")}
                          className={`${smallBtn} bg-[#003F87] text-white`}
                        >
                          Duyệt
                        </button>
                      )}
                      {(p.status === "PENDING" || p.status === "APPROVED") && (
                        <button
                          type="button"
                          disabled={busyId === p.id}
                          onClick={() => {
                            setRejectingId(p.id);
                            setRejectNote("");
                          }}
                          className={`${smallBtn} border border-red-300 bg-red-50 text-red-700`}
                        >
                          Từ chối
                        </button>
                      )}
                      {p.status === "APPROVED" && (
                        <button
                          type="button"
                          disabled={busyId === p.id}
                          onClick={() => payoutAction(p.id, "pay")}
                          className={`${smallBtn} bg-emerald-600 text-white`}
                        >
                          Thanh toán
                        </button>
                      )}
                      {p.status !== "PENDING" && p.status !== "APPROVED" && <span className="text-xs text-slate-400">—</span>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-5 border-t border-slate-100 pt-5">
          <h3 className="text-sm font-extrabold text-slate-900">Tạo payout</h3>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block">
              <span className={labelClass}>Đại lý</span>
              <select value={payoutDealerId} onChange={(e) => setPayoutDealerId(e.target.value)} className={inputClass}>
                <option value="">— Chọn đại lý —</option>
                {dealers.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className={labelClass}>Kỳ bắt đầu</span>
              <input type="date" value={payoutFrom} onChange={(e) => setPayoutFrom(e.target.value)} className={inputClass} />
            </label>
            <label className="block">
              <span className={labelClass}>Kỳ kết thúc</span>
              <input type="date" value={payoutTo} onChange={(e) => setPayoutTo(e.target.value)} className={inputClass} />
            </label>
            <label className="block">
              <span className={labelClass}>Ghi chú</span>
              <input value={payoutNote} onChange={(e) => setPayoutNote(e.target.value)} className={inputClass} placeholder="Không bắt buộc" />
            </label>
            <div className="flex items-end">
              <button
                type="button"
                disabled={busy}
                onClick={createPayout}
                className="rounded-lg bg-[#003F87] px-4 py-2 text-xs font-bold text-white disabled:opacity-40"
              >
                {busy ? "Đang xử lý…" : "Tạo payout"}
              </button>
            </div>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">Sổ cái đại lý</h2>
            <p className="text-xs text-slate-500">{ledger.length} bút toán</p>
          </div>
          <label className="block min-w-[220px]">
            <span className={labelClass}>Đại lý</span>
            <select value={ledgerDealerId} onChange={(e) => setLedgerDealerId(e.target.value)} className={inputClass}>
              <option value="">Tất cả đại lý</option>
              {dealers.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[820px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2">Thời gian</th>
                <th className="px-3 py-2">Đại lý</th>
                <th className="px-3 py-2">Loại</th>
                <th className="px-3 py-2">Hướng</th>
                <th className="px-3 py-2">Số tiền</th>
                <th className="px-3 py-2">Ghi chú</th>
              </tr>
            </thead>
            <tbody>
              {ledger.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-3 py-8 text-center text-slate-500">Chưa có bút toán nào.</td>
                </tr>
              )}
              {ledger.map((entry) => (
                <tr key={entry.id} className="border-t border-slate-100">
                  <td className="px-3 py-2 text-xs">{new Date(entry.createdAt).toLocaleString("vi-VN")}</td>
                  <td className="px-3 py-2 font-semibold">{dealerLabel(entry.dealerId, entry.dealer, entry.dealerName)}</td>
                  <td className="px-3 py-2">{entry.type}</td>
                  <td className="px-3 py-2"><span className={badge(entry.direction)}>{entry.direction}</span></td>
                  <td className="px-3 py-2">{vnd(entry.amountVnd)}</td>
                  <td className="px-3 py-2 text-xs">{entry.note ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
