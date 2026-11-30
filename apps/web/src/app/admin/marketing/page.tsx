"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";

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

const STATUS_STYLE: Record<string, string> = {
  RUNNING: "bg-emerald-100 text-emerald-800",
  ACTIVE: "bg-emerald-100 text-emerald-800",
  PAUSED: "bg-amber-100 text-amber-800",
  PENDING: "bg-amber-100 text-amber-800",
  DRAFT: "bg-slate-100 text-slate-600",
  COMPLETED: "bg-blue-100 text-blue-800",
  DISABLED: "bg-red-100 text-red-700",
  REJECTED: "bg-red-100 text-red-700",
  SUBSCRIBED: "bg-emerald-100 text-emerald-800",
  UNSUBSCRIBED: "bg-slate-100 text-slate-500",
};
const badge = (status: string) => `rounded-full px-2 py-1 text-xs font-bold ${STATUS_STYLE[status] ?? "bg-slate-100 text-slate-600"}`;

const inputClass = "w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900";
const labelClass = "mb-1 block text-[11px] font-bold uppercase tracking-wide text-slate-500";
const smallBtn = "rounded-lg px-3 py-1.5 text-xs font-bold disabled:opacity-40";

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
      {notice && <p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-700">{notice}</p>}
      <h1 className="text-xl font-extrabold text-slate-900">Vận hành Marketing</h1>
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-6">
        {cards.map(([label, value]) => (
          <div key={label} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{label}</p>
            <strong className="mt-2 block text-xl font-extrabold text-slate-900">{value}</strong>
          </div>
        ))}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">Chiến dịch</h2>
            <p className="text-xs text-slate-500">{campaigns.length} chiến dịch</p>
          </div>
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
              {campaigns.length === 0 && (
                <tr>
                  <td colSpan={12} className="px-3 py-8 text-center text-slate-500">Chưa có chiến dịch nào.</td>
                </tr>
              )}
              {campaigns.map((c) => (
                <tr key={c.id} className="border-t border-slate-100">
                  <td className="px-3 py-2 font-mono text-xs">{c.code}</td>
                  <td className="px-3 py-2 font-semibold">{c.name}</td>
                  <td className="px-3 py-2">{c.channel}</td>
                  <td className="px-3 py-2">{c.objective}</td>
                  <td className="px-3 py-2"><span className={badge(c.status)}>{c.status}</span></td>
                  <td className="px-3 py-2">{vnd(c.budgetVnd)}</td>
                  <td className="px-3 py-2">{vnd(c.stats?.spendVnd ?? "0")}</td>
                  <td className="px-3 py-2">{vnd(c.stats?.convertedValueVnd ?? "0")}</td>
                  <td className="px-3 py-2">{metric(c.stats?.ctr, "%")}</td>
                  <td className="px-3 py-2">{metric(c.stats?.cvr, "%")}</td>
                  <td className="px-3 py-2">{metric(c.stats?.roas, "x")}</td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {c.status === "RUNNING" ? (
                        <button
                          type="button"
                          disabled={busyId === c.id}
                          onClick={() => setCampaignStatus(c.id, "PAUSED")}
                          className={`${smallBtn} border border-amber-300 bg-amber-50 text-amber-800`}
                        >
                          Tạm dừng
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busyId === c.id}
                          onClick={() => setCampaignStatus(c.id, "RUNNING")}
                          className={`${smallBtn} bg-[#003F87] text-white`}
                        >
                          Chạy
                        </button>
                      )}
                      <input
                        type="number"
                        min={0}
                        value={spendDrafts[c.id] ?? ""}
                        onChange={(e) => setSpendDrafts((prev) => ({ ...prev, [c.id]: e.target.value }))}
                        placeholder="Số tiền (₫)"
                        className="w-28 rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        disabled={busyId === c.id}
                        onClick={() => recordSpend(c.id)}
                        className={`${smallBtn} border border-slate-300 bg-white text-slate-700`}
                      >
                        Ghi nhận chi phí
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-5 border-t border-slate-100 pt-5">
          <h3 className="text-sm font-extrabold text-slate-900">Tạo chiến dịch</h3>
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
                className="rounded-lg bg-[#003F87] px-4 py-2 text-xs font-bold text-white disabled:opacity-40"
              >
                {busy ? "Đang xử lý…" : "Tạo chiến dịch"}
              </button>
            </div>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">Coupon</h2>
            <p className="text-xs text-slate-500">{coupons.length} coupon</p>
          </div>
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
              {coupons.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-3 py-8 text-center text-slate-500">Chưa có coupon nào.</td>
                </tr>
              )}
              {coupons.map((c) => (
                <tr key={c.id} className="border-t border-slate-100">
                  <td className="px-3 py-2 font-mono text-xs">{c.code}</td>
                  <td className="px-3 py-2 font-semibold">{c.name}</td>
                  <td className="px-3 py-2">{c.discountType}</td>
                  <td className="px-3 py-2">{couponValueText(c)}</td>
                  <td className="px-3 py-2">{vnd(c.minOrderVnd ?? 0)}</td>
                  <td className="px-3 py-2">{Number(c._count?.redemptions ?? 0)} / {c.usageLimit == null ? "∞" : Number(c.usageLimit)}</td>
                  <td className="px-3 py-2"><span className={badge(c.status)}>{c.status}</span></td>
                  <td className="px-3 py-2">
                    <button
                      type="button"
                      disabled={busyId === c.id}
                      onClick={() => setCouponStatus(c.id, c.status === "ACTIVE" ? "DISABLED" : "ACTIVE")}
                      className={`${smallBtn} ${c.status === "ACTIVE" ? "border border-red-300 bg-red-50 text-red-700" : "bg-[#003F87] text-white"}`}
                    >
                      {c.status === "ACTIVE" ? "Tắt" : "Bật"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-5 border-t border-slate-100 pt-5">
          <h3 className="text-sm font-extrabold text-slate-900">Tạo coupon</h3>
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
                className="rounded-lg bg-[#003F87] px-4 py-2 text-xs font-bold text-white disabled:opacity-40"
              >
                {busy ? "Đang xử lý…" : "Tạo coupon"}
              </button>
            </div>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">Newsletter</h2>
            <p className="text-xs text-slate-500">{overview?.newsletter?.subscribers ?? 0} người đăng ký · {subscribers.length} bản ghi</p>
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
              {subscribers.length === 0 && (
                <tr>
                  <td colSpan={3} className="px-3 py-8 text-center text-slate-500">Chưa có người đăng ký nào.</td>
                </tr>
              )}
              {subscribers.slice(0, 20).map((s) => (
                <tr key={s.id} className="border-t border-slate-100">
                  <td className="px-3 py-2">{s.email}</td>
                  <td className="px-3 py-2"><span className={badge(s.status)}>{s.status}</span></td>
                  <td className="px-3 py-2 text-xs">{new Date(s.createdAt).toLocaleString("vi-VN")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
