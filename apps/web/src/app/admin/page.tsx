"use client";
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { StatusBadge } from "@/components/admin/finance-ui/StatusBadge";
import { SkeletonRows } from "@/components/admin/finance-ui/Skeleton";
import { EmptyRow } from "@/components/admin/finance-ui/EmptyState";

type Order = {
  id: string;
  status: string;
  amountVnd: string;
  depositVnd: string;
  createdAt: string;
  user: { name: string; email: string } | null;
  dealer: { name: string } | null;
  payments: { id: string; provider: string; amountVnd: string; status: string }[];
  refunds: { id: string; amountVnd: string; status: string; reason: string | null }[];
};

const tokenStorageKey = "autonova_token";

const inputClass =
  "w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00B4D8]";
const labelClass = "mb-1 block text-[11px] font-bold uppercase tracking-wide text-slate-500";
const primaryBtn =
  "rounded-lg bg-[#003F87] px-4 py-2 text-xs font-bold text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00B4D8] disabled:cursor-not-allowed disabled:opacity-40";

export default function Admin() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [role, setRole] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [dealerId, setDealerId] = useState("dealer-hcm");
  const [slotDate, setSlotDate] = useState("");
  const [slotTime, setSlotTime] = useState("10:00");
  const [capacity, setCapacity] = useState(3);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    const token = localStorage.getItem(tokenStorageKey);
    const rawUser = localStorage.getItem("autonova_user");
    if (!token || !rawUser) {
      setError("Vui lòng đăng nhập với tài khoản quản trị.");
      return;
    }
    const user = JSON.parse(rawUser) as { role?: string };
    setRole(user.role ?? null);
    if (!["ADMIN", "DEALER_MANAGER"].includes(user.role ?? "")) {
      setError("Tài khoản này không có quyền quản trị.");
      return;
    }
    try {
      setOrders(await apiFetch<Order[]>("/admin/orders", { headers: { Authorization: `Bearer ${token}` } }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function createSlot() {
    const token = localStorage.getItem(tokenStorageKey);
    setBusy(true);
    setNotice("");
    setError("");
    try {
      await apiFetch("/admin/test-drive-slots", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify({ dealerId, date: new Date(slotDate).toISOString(), startTime: slotTime, capacity: Number(capacity) }),
      });
      setNotice("Đã tạo khung giờ lái thử.");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  if (error) return <main className="mx-auto max-w-3xl px-4 py-16"><h1 className="text-xl font-extrabold text-slate-900">Quản trị</h1><p role="alert" className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">{error}</p><a href="/login" className="mt-4 inline-block rounded-lg bg-[#003F87] px-4 py-2 text-xs font-bold text-white">Đăng nhập</a></main>;

  return (
    <main className="mx-auto max-w-7xl px-4 py-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">Bảng điều hành quản trị</h1>
          <p className="mt-1 text-sm text-slate-500">Vai trò: {role ?? "—"}</p>
        </div>
        <div className="flex items-center gap-2">
          <a href="/admin/catalog" className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700">Quản lý danh mục</a>
          <a href="/" className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700">Về trang chủ</a>
        </div>
      </div>

      <section className="mt-8 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-lg font-extrabold text-slate-900">Khung giờ lái thử</h2>
        <p className="text-xs text-slate-500">Tạo khung giờ để khách hàng đăng ký lái thử</p>
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <label className="block">
            <span className={labelClass}>Ngày</span>
            <input type="date" value={slotDate} onChange={(e) => setSlotDate(e.target.value)} className={`${inputClass} w-44`} />
          </label>
          <label className="block">
            <span className={labelClass}>Giờ bắt đầu</span>
            <input type="time" value={slotTime} onChange={(e) => setSlotTime(e.target.value)} className={`${inputClass} w-36`} />
          </label>
          <label className="block">
            <span className={labelClass}>Sức chứa</span>
            <input type="number" min={1} value={capacity} onChange={(e) => setCapacity(Number(e.target.value))} className={`${inputClass} w-28`} />
          </label>
          <div className="flex items-end">
            <button type="button" onClick={createSlot} disabled={busy} className={primaryBtn}>
              {busy ? "Đang xử lý…" : "Tạo khung giờ"}
            </button>
          </div>
        </div>
        {notice && <p role="status" className="mt-3 rounded-xl bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-700">{notice}</p>}
      </section>

      <section className="mt-8 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">Đơn hàng</h2>
            <p className="text-xs text-slate-500">{loaded ? `${orders.length} đơn hàng` : "Đang tải dữ liệu…"}</p>
          </div>
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Đơn hàng</th>
                <th className="px-4 py-3">Khách hàng</th>
                <th className="px-4 py-3">Đại lý</th>
                <th className="px-4 py-3">Giá trị</th>
                <th className="px-4 py-3">Thanh toán</th>
                <th className="px-4 py-3">Trạng thái</th>
                <th className="px-4 py-3">Hoàn tiền</th>
              </tr>
            </thead>
            <tbody>
              {!loaded ? (
                <SkeletonRows rows={5} cols={7} />
              ) : orders.length === 0 ? (
                <EmptyRow
                  colSpan={7}
                  icon="receipt_long"
                  title="Chưa có đơn hàng"
                  hint="Đơn hàng mới sẽ xuất hiện tại đây khi khách hàng hoàn tất đặt cọc."
                />
              ) : (
                orders.map((order) => (
                  <tr key={order.id} className="border-t border-slate-100 align-top">
                    <td className="px-4 py-3 font-mono text-xs">{order.id.slice(-8)}</td>
                    <td className="px-4 py-3">{order.user?.name}<br /><span className="text-xs text-slate-500">{order.user?.email}</span></td>
                    <td className="px-4 py-3">{order.dealer?.name}</td>
                    <td className="px-4 py-3">{Number(order.amountVnd).toLocaleString("vi-VN")} ₫</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-col items-start gap-1">
                        {order.payments.map((p) => (
                          <span key={p.id} className="inline-flex items-center gap-1.5">
                            <StatusBadge status={p.status} />
                            <span className="text-[10px] uppercase tracking-wide text-slate-400">{p.provider}</span>
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3"><StatusBadge status={order.status} /></td>
                    <td className="px-4 py-3">
                      {order.refunds.length === 0 ? <span className="text-xs text-slate-400">—</span> : (
                        <div className="flex flex-col items-start gap-1">
                          {order.refunds.map((r) => (
                            <span key={r.id} className="inline-flex items-center gap-1.5" title={r.reason ?? undefined}>
                              <StatusBadge status={r.status} />
                              <span className="text-xs">{Number(r.amountVnd).toLocaleString("vi-VN")} ₫</span>
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
