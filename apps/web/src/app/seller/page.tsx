"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { SellerGuard } from "@/app/seller/SellerGuard";
import {
  type MonthlyRevenue,
  type SellerOverview,
  type SellerTestDrive,
  OrderStatusBadge,
  formatDate,
  formatDateTime,
  sellerToken,
  vnd,
} from "@/app/seller/_shared";

export default function SellerOverviewPage() {
  return (
    <SellerGuard>
      <SellerOverviewContent />
    </SellerGuard>
  );
}

function SellerOverviewContent() {
  const [overview, setOverview] = useState<SellerOverview | null>(null);
  const [revenue, setRevenue] = useState<MonthlyRevenue[]>([]);
  const [testDrives, setTestDrives] = useState<SellerTestDrive[]>([]);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    const auth = { token: sellerToken() };
    try {
      const [o, r, t] = await Promise.all([
        apiFetch<SellerOverview>("/selling/overview", auth),
        apiFetch<MonthlyRevenue[]>("/selling/revenue?months=6", auth),
        apiFetch<SellerTestDrive[]>("/selling/test-drives", auth),
      ]);
      setOverview(o);
      setRevenue(r);
      setTestDrives(t);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const kpiCards: Array<[string, string]> = overview
    ? [
        ["GMV", vnd(overview.money.gmvVnd)],
        ["Doanh thu netto", vnd(overview.money.netRevenueVnd)],
        ["Hoa hồng nền tảng", vnd(overview.money.commissionVnd)],
        ["Số dư", vnd(overview.money.balanceVnd)],
        ["Payout đang chờ", vnd(overview.money.pendingPayoutsVnd)],
      ]
    : [];

  const inventoryEntries: Array<[string, number]> = overview
    ? [
        ["IN_STOCK", overview.inventory.inStock],
        ["IN_TRANSIT", overview.inventory.inTransit],
        ["PREORDER", overview.inventory.preorder],
        ["RESERVED", overview.inventory.reserved],
        ["ALLOCATED", overview.inventory.allocated],
        ["SOLD", overview.inventory.sold],
      ]
    : [];
  const inventoryTotal = inventoryEntries.reduce((sum, [, count]) => sum + count, 0);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900">Tổng quan</h1>
        {overview && (
          <p className="mt-1 text-sm font-semibold text-slate-500">
            Đại lý: <span className="text-[#003F87]">{overview.dealer.name}</span>
          </p>
        )}
      </div>

      {error && (
        <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
          {error}
        </p>
      )}

      {!overview && !error && (
        <p className="py-8 text-center text-sm font-semibold text-slate-500">Đang tải dữ liệu…</p>
      )}

      {overview && (
        <>
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
            {kpiCards.map(([label, value]) => (
              <div key={label} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{label}</p>
                <strong className="mt-2 block text-xl font-extrabold text-slate-900">{value}</strong>
              </div>
            ))}
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-lg font-extrabold text-slate-900">Đơn hàng &amp; kho xe</h2>
            <div className="mt-4 flex flex-wrap gap-2">
              {Object.entries(overview.orders.byStatus).map(([status, count]) => (
                <span
                  key={status}
                  className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5"
                >
                  <OrderStatusBadge status={status} />
                  <strong className="text-sm font-extrabold text-slate-900">{count}</strong>
                </span>
              ))}
            </div>
            <p className="mt-4 text-xs text-slate-500">
              Kho xe của đại lý:{" "}
              <strong className="text-slate-900">{inventoryTotal}</strong> xe
              {inventoryEntries.map(([label, count]) => (
                <span key={label}>
                  {" "}
                  · {label}: <strong className="text-slate-900">{count}</strong>
                </span>
              ))}
            </p>
          </section>

          <div className="grid gap-6 lg:grid-cols-3">
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-2">
              <h2 className="text-lg font-extrabold text-slate-900">Đơn hàng gần đây</h2>
              {overview.recentOrders.length === 0 ? (
                <p className="mt-3 text-sm text-slate-500">Chưa có đơn hàng nào.</p>
              ) : (
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full min-w-[680px] text-left text-sm">
                    <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                      <tr>
                        <th className="px-3 py-2">Mã đơn</th>
                        <th className="px-3 py-2">Trạng thái</th>
                        <th className="px-3 py-2 text-right">Giá trị</th>
                        <th className="px-3 py-2 text-right">Giảm giá</th>
                        <th className="px-3 py-2">Ngày tạo</th>
                      </tr>
                    </thead>
                    <tbody>
                      {overview.recentOrders.map((order) => (
                        <tr key={order.id} className="border-t border-slate-100">
                          <td className="px-3 py-2 font-mono text-xs">{order.id.slice(-8)}</td>
                          <td className="px-3 py-2">
                            <OrderStatusBadge status={order.status} />
                          </td>
                          <td className="px-3 py-2 text-right font-bold">{vnd(order.amountVnd)}</td>
                          <td className="px-3 py-2 text-right">{vnd(order.discountVnd)}</td>
                          <td className="px-3 py-2 text-xs">{formatDateTime(order.createdAt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-lg font-extrabold text-slate-900">Lái thử sắp tới</h2>
              {testDrives.length === 0 ? (
                <p className="mt-3 text-sm text-slate-500">Chưa có lịch lái thử nào sắp tới.</p>
              ) : (
                <ul className="mt-4 divide-y divide-slate-100">
                  {testDrives.map((drive) => (
                    <li key={drive.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                      <span className="inline-flex items-center gap-2 text-sm font-bold text-slate-900">
                        <span className="material-symbols-outlined text-base text-[#00B4D8]">event</span>
                        {formatDate(drive.slot.date)} · {drive.slot.startTime}
                      </span>
                      <span className="text-sm text-slate-600">{drive.user.name}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-lg font-extrabold text-slate-900">Doanh thu theo tháng</h2>
            <p className="text-xs text-slate-500">6 tháng gần nhất</p>
            {revenue.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">Chưa có dữ liệu doanh thu.</p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[560px] text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Tháng</th>
                      <th className="px-3 py-2 text-right">Đơn hàng</th>
                      <th className="px-3 py-2 text-right">GMV</th>
                      <th className="px-3 py-2 text-right">Doanh thu netto</th>
                    </tr>
                  </thead>
                  <tbody>
                    {revenue.map((row) => (
                      <tr key={row.month} className="border-t border-slate-100">
                        <td className="px-3 py-2 font-bold">{row.month}</td>
                        <td className="px-3 py-2 text-right">{row.orders}</td>
                        <td className="px-3 py-2 text-right font-bold">{vnd(row.gmvVnd)}</td>
                        <td className="px-3 py-2 text-right">{vnd(row.netRevenueVnd)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
