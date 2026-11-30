"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { StatusBadge } from "@/components/admin/finance-ui/StatusBadge";
import { SkeletonKpiCards, SkeletonRows } from "@/components/admin/finance-ui/Skeleton";
import { EmptyRow } from "@/components/admin/finance-ui/EmptyState";

type MarketingOverview = {
  coupons?: { active?: number; totalRedemptions?: number; totalDiscountVnd?: string | number };
  campaigns?: { running?: number; totalSpendVnd?: string | number; attributedValueVnd?: string | number };
  newsletter?: { subscribers?: number };
  topCampaigns?: Campaign[];
};

type CampaignStats = {
  sent?: number;
  opened?: number;
  clicked?: number;
  converted?: number;
  spendVnd?: string | number;
  convertedValueVnd?: string | number;
  ctr?: number;
  cvr?: number;
  roas?: number | null;
};

type Campaign = {
  id: string;
  code: string;
  name: string;
  channel: string;
  objective: string;
  status: string;
  budgetVnd?: string | number;
  stats?: CampaignStats;
  startsAt?: string;
  endsAt?: string;
};

type Coupon = {
  id: string;
  code: string;
  name: string;
  discountType: string;
  discountValue?: string | number;
  maxDiscountVnd?: string | number | null;
  minOrderVnd?: string | number;
  usageLimit?: number | null;
  /** Prisma include shape: usage is returned as _count.redemptions. */
  _count?: { redemptions?: number };
  perUserLimit?: number;
  status: string;
};

type Subscriber = { id: string; email: string; status: string; createdAt: string };

type CreateCouponBody = {
  code: string;
  name: string;
  discountType: string;
  discountValue: string;
  maxDiscountVnd?: string;
  minOrderVnd?: string;
  startsAt: string;
  endsAt: string;
  usageLimit?: number;
  perUserLimit: number;
};

const CAMPAIGN_CHANNELS = ["EMAIL", "SMS", "PUSH", "BANNER", "SOCIAL", "AFFILIATE"];
const CAMPAIGN_OBJECTIVES = ["AWARENESS", "TRAFFIC", "LEADS", "SALES"];
const COUPON_TYPES = ["PERCENTAGE", "FIXED"];

const vnd = (value: string | number | null | undefined) => `${Number(value ?? 0).toLocaleString("vi-VN")} ₫`;
const metric = (value: number | null | undefined, suffix: string) =>
  `${Number(value ?? 0).toLocaleString("vi-VN", { maximumFractionDigits: 2 })}${suffix}`;
const token = () => localStorage.getItem("autonova_token");

const inputClass =
  "w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00B4D8]";
const labelClass = "mb-1 block text-[11px] font-bold uppercase tracking-wide text-slate-500";
const smallBtn =
  "rounded-lg px-3 py-1.5 text-xs font-bold focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00B4D8] disabled:cursor-not-allowed disabled:opacity-40";
const primaryBtn =
  "rounded-lg bg-[#003F87] px-4 py-2 text-xs font-bold text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00B4D8] disabled:cursor-not-allowed disabled:opacity-40";

function couponValueText(coupon: Coupon) {
  if (coupon.discountType === "PERCENTAGE") {
    return `${(Number(coupon.discountValue ?? 0) / 100).toLocaleString("vi-VN", { maximumFractionDigits: 2 })}%`;
  }
  return vnd(coupon.discountValue);
}

export default function AdminMarketing() {
  const [overview, setOverview] = useState<MarketingOverview | null>(null);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [subscribers, setSubscribers] = useState<Subscriber[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [busyId, setBusyId] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [showCampaignForm, setShowCampaignForm] = useState(false);
  const [showCouponForm, setShowCouponForm] = useState(false);

  const [cCode, setCCode] = useState("");
  const [cName, setCName] = useState("");
  const [cChannel, setCChannel] = useState(CAMPAIGN_CHANNELS[0]);
  const [cObjective, setCObjective] = useState("SALES");
  const [cBudget, setCBudget] = useState("");
  const [cStartsAt, setCStartsAt] = useState("");
  const [cEndsAt, setCEndsAt] = useState("");

  const [pCode, setPCode] = useState("");
  const [pName, setPName] = useState("");
  const [pType, setPType] = useState("PERCENTAGE");
  const [pValue, setPValue] = useState("");
  const [pMaxDiscount, setPMaxDiscount] = useState("");
  const [pMinOrder, setPMinOrder] = useState("");
  const [pStartsAt, setPStartsAt] = useState("");
  const [pEndsAt, setPEndsAt] = useState("");
  const [pUsageLimit, setPUsageLimit] = useState("");
  const [pPerUserLimit, setPPerUserLimit] = useState("1");

  const [spendDrafts, setSpendDrafts] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setError("");
    try {
      const auth = { token: token() };
      const [o, c, p, s] = await Promise.all([
        apiFetch<MarketingOverview>("/admin/marketing/overview", auth),
        apiFetch<Campaign[]>("/admin/campaigns", auth),
        apiFetch<Coupon[]>("/admin/coupons", auth),
        apiFetch<Subscriber[]>("/admin/newsletter/subscribers", auth),
      ]);
      setOverview(o);
      setCampaigns(Array.isArray(c) ? c : []);
      setCoupons(Array.isArray(p) ? p : []);
      setSubscribers(Array.isArray(s) ? s : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function createCampaign() {
    if (!cCode.trim() || !cName.trim() || !cStartsAt || !cEndsAt) {
      setError("Vui lòng nhập đầy đủ mã, tên và thời gian bắt đầu/kết thúc của chiến dịch.");
      return;
    }
    const budget = cBudget.trim() ? Number(cBudget) : 0;
    if (!Number.isFinite(budget) || budget < 0) {
      setError("Ngân sách chiến dịch không hợp lệ.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await apiFetch("/admin/campaigns", {
        method: "POST",
        token: token(),
        body: JSON.stringify({
          code: cCode.trim(),
          name: cName.trim(),
          channel: cChannel,
          objective: cObjective,
          budgetVnd: String(Math.round(budget)),
          startsAt: new Date(cStartsAt).toISOString(),
          endsAt: new Date(cEndsAt).toISOString(),
        }),
      });
      setNotice(`Đã tạo chiến dịch ${cCode.trim()}.`);
      setCCode("");
      setCName("");
      setCBudget("");
      setCStartsAt("");
      setCEndsAt("");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function setCampaignStatus(id: string, status: "RUNNING" | "PAUSED" | "COMPLETED") {
    setBusyId(id);
    setError("");
    setNotice("");
    try {
      await apiFetch(`/admin/campaigns/${id}/status`, {
        method: "PATCH",
        token: token(),
        body: JSON.stringify({ status }),
      });
      setNotice("Đã cập nhật trạng thái chiến dịch.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyId("");
    }
  }

  async function recordSpend(id: string) {
    const amount = Number(spendDrafts[id] ?? "");
    if (!Number.isFinite(amount) || amount <= 0) {
      setError("Vui lòng nhập số tiền chi phí hợp lệ.");
      return;
    }
    setBusyId(id);
    setError("");
    setNotice("");
    try {
      await apiFetch(`/admin/campaigns/${id}/spend`, {
        method: "POST",
        token: token(),
        body: JSON.stringify({ amountVnd: String(Math.round(amount)) }),
      });
      setSpendDrafts((prev) => ({ ...prev, [id]: "" }));
      setNotice("Đã ghi nhận chi phí cho chiến dịch.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyId("");
    }
  }

  async function createCoupon() {
    const code = pCode.trim().toUpperCase();
    if (!code || !pName.trim() || !pValue.trim() || !pStartsAt || !pEndsAt) {
      setError("Vui lòng nhập đầy đủ mã, tên, giá trị và thời gian bắt đầu/kết thúc của coupon.");
      return;
    }
    const value = Number(pValue);
    if (!Number.isFinite(value) || value < 0) {
      setError("Giá trị giảm giá không hợp lệ.");
      return;
    }
    if (pType === "PERCENTAGE" && value > 5000) {
      setError("Giá trị PERCENTAGE tính theo basis points, tối đa 5000 (500 = 5%).");
      return;
    }
    const perUser = pPerUserLimit.trim() ? Number(pPerUserLimit) : 1;
    if (!Number.isFinite(perUser) || perUser < 1) {
      setError("Giới hạn mỗi người dùng không hợp lệ.");
      return;
    }
    if (pUsageLimit.trim() && (!Number.isFinite(Number(pUsageLimit)) || Number(pUsageLimit) < 1)) {
      setError("Giới hạn lượt dùng không hợp lệ.");
      return;
    }
    const body: CreateCouponBody = {
      code,
      name: pName.trim(),
      discountType: pType,
      discountValue: String(Math.round(value)),
      startsAt: new Date(pStartsAt).toISOString(),
      endsAt: new Date(pEndsAt).toISOString(),
      perUserLimit: Math.round(perUser),
      ...(pMaxDiscount.trim() ? { maxDiscountVnd: String(Math.round(Number(pMaxDiscount))) } : {}),
      ...(pMinOrder.trim() ? { minOrderVnd: String(Math.round(Number(pMinOrder))) } : {}),
      ...(pUsageLimit.trim() ? { usageLimit: Math.round(Number(pUsageLimit)) } : {}),
    };
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await apiFetch("/admin/coupons", {
        method: "POST",
        token: token(),
        body: JSON.stringify(body),
      });
      setNotice(`Đã tạo coupon ${code}.`);
      setPCode("");
      setPName("");
      setPValue("");
      setPMaxDiscount("");
      setPMinOrder("");
      setPStartsAt("");
      setPEndsAt("");
      setPUsageLimit("");
      setPPerUserLimit("1");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function setCouponStatus(id: string, status: "ACTIVE" | "DISABLED") {
    setBusyId(id);
    setError("");
    setNotice("");
    try {
      await apiFetch(`/admin/coupons/${id}/status`, {
        method: "PATCH",
        token: token(),
        body: JSON.stringify({ status }),
      });
      setNotice("Đã cập nhật trạng thái coupon.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyId("");
    }
  }

  const cards = overview
    ? [
        ["Chiến dịch đang chạy", String(overview.campaigns?.running ?? 0)],
        ["Tổng chi tiêu", vnd(overview.campaigns?.totalSpendVnd ?? "0")],
        ["Giá trị quy về chiến dịch", vnd(overview.campaigns?.attributedValueVnd ?? "0")],
        ["Coupon đang hoạt động", String(overview.coupons?.active ?? 0)],
        ["Lượt dùng coupon", String(overview.coupons?.totalRedemptions ?? 0)],
        ["Người đăng ký newsletter", String(overview.newsletter?.subscribers ?? 0)],
      ]
    : [];

  return (
    <div className="space-y-6">
      {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">{error}</p>}
      {notice && <p role="status" className="rounded-xl bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-700">{notice}</p>}
      <h1 className="text-xl font-extrabold text-slate-900">Vận hành Marketing</h1>
      {!loaded ? (
        <SkeletonKpiCards count={6} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-6" />
      ) : (
        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-6">
          {cards.map(([label, value]) => (
            <div key={label} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{label}</p>
              <strong className="mt-2 block text-xl font-extrabold text-slate-900">{value}</strong>
            </div>
          ))}
        </section>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">Chiến dịch</h2>
            <p className="text-xs text-slate-500">{loaded ? `${campaigns.length} chiến dịch` : "Đang tải dữ liệu…"}</p>
          </div>
          <button
            type="button"
            onClick={() => setShowCampaignForm((v) => !v)}
            aria-expanded={showCampaignForm}
            aria-controls="campaign-create-form"
            className={`${smallBtn} ${showCampaignForm ? "border border-slate-300 bg-white text-slate-700" : "bg-[#003F87] text-white"}`}
          >
            {showCampaignForm ? "Đóng" : "Tạo mới"}
          </button>
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[1080px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2">Mã</th>
                <th className="px-3 py-2">Tên</th>
                <th className="px-3 py-2">Kênh</th>
                <th className="px-3 py-2">Mục tiêu</th>
                <th className="px-3 py-2">Trạng thái</th>
                <th className="px-3 py-2">Ngân sách</th>
                <th className="px-3 py-2">Chi tiêu</th>
                <th className="px-3 py-2">Giá trị</th>
                <th className="px-3 py-2">CTR</th>
                <th className="px-3 py-2">CVR</th>
                <th className="px-3 py-2">ROAS</th>
                <th className="px-3 py-2">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {!loaded ? (
                <SkeletonRows rows={4} cols={12} />
              ) : campaigns.length === 0 ? (
                <EmptyRow
                  colSpan={12}
                  icon="campaign"
                  title="Chưa có chiến dịch"
                  hint="Nhấn “Tạo mới” ở góc trên bên phải để tạo chiến dịch marketing đầu tiên."
                />
              ) : (
                campaigns.map((c) => (
                  <tr key={c.id} className="border-t border-slate-100">
                    <td className="px-3 py-2 font-mono text-xs">{c.code}</td>
                    <td className="px-3 py-2 font-semibold">{c.name}</td>
                    <td className="px-3 py-2">{c.channel}</td>
                    <td className="px-3 py-2">{c.objective}</td>
                    <td className="px-3 py-2"><StatusBadge status={c.status} /></td>
                    <td className="px-3 py-2">{vnd(c.budgetVnd)}</td>
                    <td className="px-3 py-2">{vnd(c.stats?.spendVnd ?? "0")}</td>
                    <td className="px-3 py-2">{vnd(c.stats?.convertedValueVnd ?? "0")}</td>
                    <td className="px-3 py-2">{metric(c.stats?.ctr, "%")}</td>
                    <td className="px-3 py-2">{metric(c.stats?.cvr, "%")}</td>
                    <td className="px-3 py-2">{c.stats?.roas == null ? "—" : metric(c.stats.roas, "x")}</td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap items-center gap-2">
                        {c.status === "RUNNING" ? (
                          <button
                            type="button"
                            disabled={busyId === c.id}
                            onClick={() => setCampaignStatus(c.id, "PAUSED")}
                            className={`${smallBtn} border border-amber-300 bg-amber-50 text-amber-800`}
                          >
                            {busyId === c.id ? "Đang xử lý…" : "Tạm dừng"}
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busyId === c.id}
                            onClick={() => setCampaignStatus(c.id, "RUNNING")}
                            className={`${smallBtn} bg-[#003F87] text-white`}
                          >
                            {busyId === c.id ? "Đang xử lý…" : "Chạy"}
                          </button>
                        )}
                        <input
                          type="number"
                          min={0}
                          value={spendDrafts[c.id] ?? ""}
                          onChange={(e) => setSpendDrafts((prev) => ({ ...prev, [c.id]: e.target.value }))}
                          placeholder="Số tiền (₫)"
                          aria-label={`Số tiền chi phí cho chiến dịch ${c.code}`}
                          className="w-28 rounded-lg border border-slate-300 px-2 py-1.5 text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00B4D8]"
                        />
                        <button
                          type="button"
                          disabled={busyId === c.id}
                          onClick={() => recordSpend(c.id)}
                          className={`${smallBtn} border border-slate-300 bg-white text-slate-700`}
                        >
                          {busyId === c.id ? "Đang xử lý…" : "Ghi nhận chi phí"}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {showCampaignForm && (
          <div id="campaign-create-form" className="mt-5 border-t border-slate-100 pt-5">
            <h3 className="text-sm font-extrabold text-slate-900">Tạo chiến dịch</h3>
            <p className="text-xs text-slate-500">Điền thông tin rồi nhấn “Tạo chiến dịch” — form sẽ tự reset sau khi tạo.</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <label className="block">
                <span className={labelClass}>Mã chiến dịch</span>
                <input value={cCode} onChange={(e) => setCCode(e.target.value)} className={inputClass} placeholder="SUMMER_2025" />
              </label>
              <label className="block">
                <span className={labelClass}>Tên chiến dịch</span>
                <input value={cName} onChange={(e) => setCName(e.target.value)} className={inputClass} placeholder="Flash sale hè" />
              </label>
              <label className="block">
                <span className={labelClass}>Kênh</span>
                <select value={cChannel} onChange={(e) => setCChannel(e.target.value)} className={inputClass}>
                  {CAMPAIGN_CHANNELS.map((ch) => (
                    <option key={ch} value={ch}>{ch}</option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className={labelClass}>Mục tiêu</span>
                <select value={cObjective} onChange={(e) => setCObjective(e.target.value)} className={inputClass}>
                  {CAMPAIGN_OBJECTIVES.map((o) => (
                    <option key={o} value={o}>{o}</option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className={labelClass}>Ngân sách (₫)</span>
                <input type="number" min={0} value={cBudget} onChange={(e) => setCBudget(e.target.value)} className={inputClass} placeholder="50000000" />
              </label>
              <label className="block">
                <span className={labelClass}>Bắt đầu</span>
                <input type="datetime-local" value={cStartsAt} onChange={(e) => setCStartsAt(e.target.value)} className={inputClass} />
              </label>
              <label className="block">
                <span className={labelClass}>Kết thúc</span>
                <input type="datetime-local" value={cEndsAt} onChange={(e) => setCEndsAt(e.target.value)} className={inputClass} />
              </label>
              <div className="flex items-end">
                <button
                  type="button"
                  disabled={busy}
                  onClick={createCampaign}
                  className={primaryBtn}
                >
                  {busy ? "Đang xử lý…" : "Tạo chiến dịch"}
                </button>
              </div>
            </div>
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">Coupon</h2>
            <p className="text-xs text-slate-500">{loaded ? `${coupons.length} coupon` : "Đang tải dữ liệu…"}</p>
          </div>
          <button
            type="button"
            onClick={() => setShowCouponForm((v) => !v)}
            aria-expanded={showCouponForm}
            aria-controls="coupon-create-form"
            className={`${smallBtn} ${showCouponForm ? "border border-slate-300 bg-white text-slate-700" : "bg-[#003F87] text-white"}`}
          >
            {showCouponForm ? "Đóng" : "Tạo mới"}
          </button>
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[860px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2">Mã</th>
                <th className="px-3 py-2">Tên</th>
                <th className="px-3 py-2">Loại</th>
                <th className="px-3 py-2">Giá trị</th>
                <th className="px-3 py-2">Đơn tối thiểu</th>
                <th className="px-3 py-2">Lượt dùng</th>
                <th className="px-3 py-2">Trạng thái</th>
                <th className="px-3 py-2">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {!loaded ? (
                <SkeletonRows rows={4} cols={8} />
              ) : coupons.length === 0 ? (
                <EmptyRow
                  colSpan={8}
                  icon="confirmation_number"
                  title="Chưa có coupon"
                  hint="Nhấn “Tạo mới” ở góc trên bên phải để tạo mã giảm giá đầu tiên."
                />
              ) : (
                coupons.map((c) => (
                  <tr key={c.id} className="border-t border-slate-100">
                    <td className="px-3 py-2 font-mono text-xs">{c.code}</td>
                    <td className="px-3 py-2 font-semibold">{c.name}</td>
                    <td className="px-3 py-2">{c.discountType}</td>
                    <td className="px-3 py-2">{couponValueText(c)}</td>
                    <td className="px-3 py-2">{vnd(c.minOrderVnd ?? 0)}</td>
                    <td className="px-3 py-2">{Number(c._count?.redemptions ?? 0)} / {c.usageLimit == null ? "∞" : Number(c.usageLimit)}</td>
                    <td className="px-3 py-2"><StatusBadge status={c.status} /></td>
                    <td className="px-3 py-2">
                      <button
                        type="button"
                        disabled={busyId === c.id}
                        onClick={() => setCouponStatus(c.id, c.status === "ACTIVE" ? "DISABLED" : "ACTIVE")}
                        className={`${smallBtn} ${c.status === "ACTIVE" ? "border border-red-300 bg-red-50 text-red-700" : "bg-[#003F87] text-white"}`}
                      >
                        {busyId === c.id ? "Đang xử lý…" : c.status === "ACTIVE" ? "Tắt" : "Bật"}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {showCouponForm && (
          <div id="coupon-create-form" className="mt-5 border-t border-slate-100 pt-5">
            <h3 className="text-sm font-extrabold text-slate-900">Tạo coupon</h3>
            <p className="text-xs text-slate-500">Điền thông tin rồi nhấn “Tạo coupon” — form sẽ tự reset sau khi tạo.</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <label className="block">
                <span className={labelClass}>Mã coupon</span>
                <input value={pCode} onChange={(e) => setPCode(e.target.value.toUpperCase())} className={inputClass} placeholder="SUMMER10" />
              </label>
              <label className="block">
                <span className={labelClass}>Tên coupon</span>
                <input value={pName} onChange={(e) => setPName(e.target.value)} className={inputClass} placeholder="Giảm 10% mùa hè" />
              </label>
              <label className="block">
                <span className={labelClass}>Loại giảm giá</span>
                <select value={pType} onChange={(e) => setPType(e.target.value)} className={inputClass}>
                  {COUPON_TYPES.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className={labelClass}>Giá trị</span>
                <input type="number" min={0} value={pValue} onChange={(e) => setPValue(e.target.value)} className={inputClass} placeholder="500" />
                <span className="mt-1 block text-[11px] text-slate-500">
                  PERCENTAGE: basis points, tối đa 5000 (500 = 5%). FIXED: giá trị VND.
                </span>
              </label>
              <label className="block">
                <span className={labelClass}>Giảm tối đa (₫)</span>
                <input type="number" min={0} value={pMaxDiscount} onChange={(e) => setPMaxDiscount(e.target.value)} className={inputClass} placeholder="Không bắt buộc" />
              </label>
              <label className="block">
                <span className={labelClass}>Đơn hàng tối thiểu (₫)</span>
                <input type="number" min={0} value={pMinOrder} onChange={(e) => setPMinOrder(e.target.value)} className={inputClass} placeholder="Không bắt buộc" />
              </label>
              <label className="block">
                <span className={labelClass}>Bắt đầu</span>
                <input type="datetime-local" value={pStartsAt} onChange={(e) => setPStartsAt(e.target.value)} className={inputClass} />
              </label>
              <label className="block">
                <span className={labelClass}>Kết thúc</span>
                <input type="datetime-local" value={pEndsAt} onChange={(e) => setPEndsAt(e.target.value)} className={inputClass} />
              </label>
              <label className="block">
                <span className={labelClass}>Giới hạn lượt dùng</span>
                <input type="number" min={1} value={pUsageLimit} onChange={(e) => setPUsageLimit(e.target.value)} className={inputClass} placeholder="Không bắt buộc" />
              </label>
              <label className="block">
                <span className={labelClass}>Giới hạn mỗi người</span>
                <input type="number" min={1} value={pPerUserLimit} onChange={(e) => setPPerUserLimit(e.target.value)} className={inputClass} />
              </label>
              <div className="flex items-end">
                <button
                  type="button"
                  disabled={busy}
                  onClick={createCoupon}
                  className={primaryBtn}
                >
                  {busy ? "Đang xử lý…" : "Tạo coupon"}
                </button>
              </div>
            </div>
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">Newsletter</h2>
            <p className="text-xs text-slate-500">
              {loaded
                ? `${overview?.newsletter?.subscribers ?? 0} người đăng ký · ${subscribers.length} bản ghi`
                : "Đang tải dữ liệu…"}
            </p>
          </div>
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2">Email</th>
                <th className="px-3 py-2">Trạng thái</th>
                <th className="px-3 py-2">Ngày đăng ký</th>
              </tr>
            </thead>
            <tbody>
              {!loaded ? (
                <SkeletonRows rows={5} cols={3} />
              ) : subscribers.length === 0 ? (
                <EmptyRow
                  colSpan={3}
                  icon="mark_email_read"
                  title="Chưa có người đăng ký"
                  hint="Email khách đăng ký nhận bản tin từ trang chủ sẽ xuất hiện tại đây."
                />
              ) : (
                subscribers.slice(0, 20).map((s) => (
                  <tr key={s.id} className="border-t border-slate-100">
                    <td className="px-3 py-2">{s.email}</td>
                    <td className="px-3 py-2"><StatusBadge status={s.status} /></td>
                    <td className="px-3 py-2 text-xs">{new Date(s.createdAt).toLocaleString("vi-VN")}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
