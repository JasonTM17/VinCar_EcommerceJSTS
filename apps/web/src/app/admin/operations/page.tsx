"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { StatusBadge } from "@/components/admin/finance-ui/StatusBadge";
import { SkeletonKpiCards, SkeletonRows } from "@/components/admin/finance-ui/Skeleton";
import { EmptyRow } from "@/components/admin/finance-ui/EmptyState";

type Analytics = {
  orders: { total: number; byStatus: Record<string, number>; conversionRate: number; cancelled: number };
  money: { depositsCollectedVnd: string; refundsPendingVnd: string };
  testDrives: { total: number; byStatus: Record<string, number> };
};
type Unit = { id: string; vin: string | null; status: string; dealerId: string; modelId: string; createdAt: string };
type Reservation = { id: string; status: string; orderId: string; vehicleUnitId: string | null; expiresAt: string; createdAt: string };

const vnd = (value: string) => `${Number(value).toLocaleString("vi-VN")} ₫`;
const token = () => localStorage.getItem("autonova_token");

export default function AdminOperations() {
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [units, setUnits] = useState<Unit[]>([]);
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    setError("");
    try {
      const auth = { token: token() };
      const [a, u, r] = await Promise.all([
        apiFetch<Analytics>("/admin/analytics", auth),
        apiFetch<Unit[]>("/admin/inventory", auth),
        apiFetch<Reservation[]>("/admin/inventory/reservations", auth),
      ]);
      setAnalytics(a); setUnits(Array.isArray(u) ? u : []); setReservations(Array.isArray(r) ? r : []);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setLoaded(true); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function releaseExpired() {
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await apiFetch<{ released: number }>("/admin/inventory/release-expired", { method: "POST", token: token() });
      setNotice(`Đã giải phóng ${result.released} reservation hết hạn.`);
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }

  const cards = analytics ? [
    ["Tổng đơn", String(analytics.orders.total)],
    ["Đã cọc", String(analytics.orders.byStatus.DEPOSIT_PAID ?? 0)],
    ["Tiền cọc", vnd(analytics.money.depositsCollectedVnd)],
    ["Chờ hoàn", vnd(analytics.money.refundsPendingVnd)],
    ["Lái thử", String(analytics.testDrives.total)],
    ["Tỉ lệ chuyển đổi", `${analytics.orders.conversionRate.toLocaleString("vi-VN", { maximumFractionDigits: 2 })}%`],
  ] : [];

  return (
    <div className="space-y-6">
      {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">{error}</p>}
      {notice && <p role="status" className="rounded-xl bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-700">{notice}</p>}
      {!loaded ? (
        <SkeletonKpiCards count={6} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-6" />
      ) : (
        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-6">
          {cards.map(([label, value]) => <div key={label} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{label}</p><strong className="mt-2 block text-xl font-extrabold text-slate-900">{value}</strong></div>)}
        </section>
      )}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">Inventory reservations</h2>
            <p className="text-xs text-slate-500">{loaded ? `${reservations.length} reservation gần nhất` : "Đang tải dữ liệu…"}</p>
          </div>
          <button
            disabled={busy}
            onClick={releaseExpired}
            title="Giải phóng các reservation đã quá hạn"
            className="rounded-lg bg-[#003F87] px-4 py-2 text-xs font-bold text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00B4D8] disabled:cursor-not-allowed disabled:opacity-40"
          >
            {busy ? "Đang xử lý…" : "Giải phóng hết hạn"}
          </button>
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2">Reservation</th>
                <th className="px-3 py-2">Order</th>
                <th className="px-3 py-2">Unit</th>
                <th className="px-3 py-2">Trạng thái</th>
                <th className="px-3 py-2">Hết hạn</th>
              </tr>
            </thead>
            <tbody>
              {!loaded ? (
                <SkeletonRows rows={5} cols={5} />
              ) : reservations.length === 0 ? (
                <EmptyRow
                  colSpan={5}
                  icon="timer"
                  title="Chưa có reservation nào"
                  hint="Reservation được tạo khi khách đặt cọc giữ xe — nhấn “Giải phóng hết hạn” để dọn các reservation quá hạn."
                />
              ) : (
                reservations.slice(0, 20).map((r) => (
                  <tr key={r.id} className="border-t border-slate-100">
                    <td className="px-3 py-2 font-mono text-xs">{r.id.slice(-8)}</td>
                    <td className="px-3 py-2 font-mono text-xs">{r.orderId.slice(-8)}</td>
                    <td className="px-3 py-2 font-mono text-xs">{r.vehicleUnitId?.slice(-8) ?? "—"}</td>
                    <td className="px-3 py-2"><StatusBadge status={r.status} /></td>
                    <td className="px-3 py-2 text-xs">{new Date(r.expiresAt).toLocaleString("vi-VN")}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">Vehicle units</h2>
            <p className="text-xs text-slate-500">{loaded ? `${units.length} vehicle unit trong kho` : "Đang tải dữ liệu…"}</p>
          </div>
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[620px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2">Unit</th>
                <th className="px-3 py-2">VIN</th>
                <th className="px-3 py-2">Dealer</th>
                <th className="px-3 py-2">Model</th>
                <th className="px-3 py-2">Trạng thái</th>
              </tr>
            </thead>
            <tbody>
              {!loaded ? (
                <SkeletonRows rows={6} cols={5} />
              ) : units.length === 0 ? (
                <EmptyRow
                  colSpan={5}
                  icon="directions_car"
                  title="Chưa có vehicle unit nào"
                  hint="Thêm xe vào kho từ trang danh mục để dữ liệu xuất hiện tại đây."
                />
              ) : (
                units.slice(0, 30).map((u) => (
                  <tr key={u.id} className="border-t border-slate-100">
                    <td className="px-3 py-2 font-mono text-xs">{u.id.slice(-8)}</td>
                    <td className="px-3 py-2 font-mono text-xs">{u.vin ?? "—"}</td>
                    <td className="px-3 py-2 font-mono text-xs">{u.dealerId.slice(-8)}</td>
                    <td className="px-3 py-2 font-mono text-xs">{u.modelId.slice(-8)}</td>
                    <td className="px-3 py-2"><StatusBadge status={u.status} /></td>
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
