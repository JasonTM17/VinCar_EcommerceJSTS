"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { SellerGuard } from "@/app/seller/SellerGuard";
import { DeltaPctChip } from "@/components/finance/StatDeltaCard";
import { MiniBarChart } from "@/components/finance/MiniBarChart";
import {
  type MonthlyRevenue,
  type SellerOverview,
  type SellerTestDrive,
  EmptyState,
  SkeletonBlock,
  SkeletonKpiCards,
  SkeletonTableRows,
  StatusBadge,
  count,
  formatDate,
  formatDateTime,
  sellerToken,
  vnd,
} from "@/app/seller/_shared";

/** GET /selling/stats?months=6 — money as strings, pct as numbers-or-null. */
type SellerStats = {
  dealerId: string;
  months: number;
  totals: {
    orders: number;
    gmvVnd: string;
    netRevenueVnd: string;
    commissionVnd: string;
    discountAbsorbedVnd: string;
    avgOrderValueVnd: string;
    payoutPaidVnd: string;
    balanceVnd: string;
  };
  growth: { netRevenueMoMPct: number | null };
  series: Array<{
    month: string;
    orders: number;
    gmvVnd: string;
    netRevenueVnd: string;
    commissionVnd: string;
    discountVnd: string;
    payoutsVnd: string;
  }>;
  topModels: Array<{
    modelId: string;
    modelName: string;
    orders: number;
    gmvVnd: string;
  }>;
};

/** 'YYYY-MM' -> 'MM/yyyy' (vi-VN), anything else stays as-is. */
function monthLabel(month: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  return match ? `${match[2]}/${match[1]}` : month;
}

/** KPI card: uppercase label, formatted money value, Material Symbols icon. */
type KpiCard = { label: string; value: string; icon: string };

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
  const [stats, setStats] = useState<SellerStats | null>(null);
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

  // Loaded separately so a stats failure cannot tear down the rest of the page.
  const loadStats = useCallback(async () => {
    try {
      const s = await apiFetch<SellerStats>("/selling/stats?months=6", { token: sellerToken() });
      setStats(s);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    void loadStats();
  }, [loadStats]);

  const kpiCards: KpiCard[] = overview
    ? [
        { label: "GMV", value: vnd(overview.money.gmvVnd), icon: "trending_up" },
        { label: "Doanh thu netto", value: vnd(overview.money.netRevenueVnd), icon: "account_balance_wallet" },
        { label: "Hoa hồng nền tảng", value: vnd(overview.money.commissionVnd), icon: "percent" },
        { label: "Số dư", value: vnd(overview.money.balanceVnd), icon: "savings" },
        { label: "Payout đang chờ", value: vnd(overview.money.pendingPayoutsVnd), icon: "hourglass_top" },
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
  const inventoryTotal = inventoryEntries.reduce((sum, [, value]) => sum + value, 0);

  const statsTotals = stats?.totals;
  const rawStatsSeries = stats?.series;
  const statsSeries = Array.isArray(rawStatsSeries) ? rawStatsSeries : [];
  const netRevenueBars = statsSeries.map((row) => ({
    label: monthLabel(row.month),
    value: Number(row.netRevenueVnd ?? 0),
  }));
  const rawTopModels = stats?.topModels;
  const topModels = Array.isArray(rawTopModels) ? rawTopModels.slice(0, 5) : [];
  const statsTiles: Array<[string, string]> = statsTotals
    ? [
        ["GMV", vnd(statsTotals.gmvVnd ?? "0")],
        ["Doanh thu netto", vnd(statsTotals.netRevenueVnd ?? "0")],
        ["Hoa hồng nền tảng", vnd(statsTotals.commissionVnd ?? "0")],
        ["Chiết khấu đã dùng", vnd(statsTotals.discountAbsorbedVnd ?? "0")],
        ["Payout đã nhận", vnd(statsTotals.payoutPaidVnd ?? "0")],
        ["Số dư", vnd(statsTotals.balanceVnd ?? "0")],
        ["AOV (giá trị đơn TB)", vnd(statsTotals.avgOrderValueVnd ?? "0")],
      ]
    : [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900">Tổng quan</h1>
        <p className="mt-1 text-sm font-semibold text-slate-500">
          {overview ? (
            <>
              Đại lý: <span className="text-[#003F87]">{overview.dealer.name}</span>
            </>
          ) : (
            "Số liệu kinh doanh của đại lý, cập nhật theo thời gian thực."
          )}
        </p>
      </div>

      {error && (
        <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
          {error}
        </p>
      )}

      {!overview && !error && (
        <div className="space-y-6" aria-busy="true" aria-label="Đang tải dữ liệu">
          <SkeletonKpiCards count={5} />
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <SkeletonBlock className="h-5 w-40" />
            <div className="mt-4 flex flex-wrap gap-2">
              {Array.from({ length: 4 }, (_, index) => (
                <SkeletonBlock key={index} className="h-8 w-32 rounded-full" />
              ))}
            </div>
            <SkeletonBlock className="mt-4 h-4 w-full max-w-md" />
          </section>
          <div className="grid gap-6 lg:grid-cols-3">
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-2">
              <SkeletonBlock className="h-5 w-44" />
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
                    <SkeletonTableRows rows={5} cols={5} />
                  </tbody>
                </table>
              </div>
            </section>
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <SkeletonBlock className="h-5 w-36" />
              <ul className="mt-5 space-y-3.5">
                {Array.from({ length: 4 }, (_, index) => (
                  <li key={index} className="flex items-center justify-between gap-2">
                    <SkeletonBlock className="h-4 w-32" />
                    <SkeletonBlock className="h-4 w-20" />
                  </li>
                ))}
              </ul>
            </section>
          </div>
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <SkeletonBlock className="h-5 w-40" />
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
                  <SkeletonTableRows rows={6} cols={4} />
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {overview && (
        <>
          <section className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-5">
            {kpiCards.map((card) => (
              <div key={card.label} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{card.label}</p>
                  <span
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#003F87]/5 text-[#003F87]"
                    aria-hidden="true"
                  >
                    <span className="material-symbols-outlined text-base">{card.icon}</span>
                  </span>
                </div>
                <strong className="mt-2 block min-w-0 break-words text-xl font-extrabold text-slate-900">
                  {card.value}
                </strong>
              </div>
            ))}
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-lg font-extrabold text-slate-900">Đơn hàng &amp; kho xe</h2>
            <p className="mt-0.5 text-xs text-slate-500">Phân bố trạng thái đơn hàng và tồn kho hiện tại</p>
            {Object.keys(overview.orders.byStatus).length === 0 ? (
              <p className="mt-4 text-sm text-slate-500">
                Chưa có đơn hàng nào — trạng thái sẽ xuất hiện khi có đơn hàng đầu tiên.
              </p>
            ) : (
              <div className="mt-4 flex flex-wrap gap-2">
                {Object.entries(overview.orders.byStatus).map(([status, statusCount]) => (
                  <span
                    key={status}
                    className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5"
                  >
                    <StatusBadge status={status} />
                    <strong className="text-sm font-extrabold text-slate-900">{count(statusCount)}</strong>
                  </span>
                ))}
              </div>
            )}
            <p className="mt-4 text-xs text-slate-500">
              Kho xe của đại lý: <strong className="text-slate-900">{count(inventoryTotal)}</strong> xe
              {inventoryEntries.map(([label, value]) => (
                <span key={label}>
                  {" "}
                  · {label}: <strong className="text-slate-900">{count(value)}</strong>
                </span>
              ))}
            </p>
          </section>

          <div className="grid gap-6 lg:grid-cols-3">
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-2">
              <h2 className="text-lg font-extrabold text-slate-900">Đơn hàng gần đây</h2>
              <p className="mt-0.5 text-xs text-slate-500">Các đơn hàng mới nhất của đại lý</p>
              {overview.recentOrders.length === 0 ? (
                <EmptyState
                  icon="receipt_long"
                  title="Chưa có đơn hàng nào."
                  hint="Đơn hàng mới từ khách hàng sẽ xuất hiện tại đây."
                />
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
                            <StatusBadge status={order.status} />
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
              <p className="mt-0.5 text-xs text-slate-500">Lịch lái thử của khách hàng từ hôm nay trở đi</p>
              {testDrives.length === 0 ? (
                <EmptyState
                  icon="event"
                  title="Chưa có lịch lái thử nào sắp tới."
                  hint="Lịch hẹn lái thử mới của khách hàng sẽ xuất hiện tại đây."
                />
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
            <p className="mt-0.5 text-xs text-slate-500">6 tháng gần nhất</p>
            {revenue.length === 0 ? (
              <EmptyState
                icon="bar_chart"
                title="Chưa có dữ liệu doanh thu."
                hint="Doanh thu sẽ được ghi nhận sau khi bạn có đơn hàng đầu tiên."
              />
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
                        <td className="px-3 py-2 font-bold">{monthLabel(row.month)}</td>
                        <td className="px-3 py-2 text-right">{count(row.orders)}</td>
                        <td className="px-3 py-2 text-right font-bold">{vnd(row.gmvVnd)}</td>
                        <td className="px-3 py-2 text-right">{vnd(row.netRevenueVnd)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-extrabold text-slate-900">Thống kê tài chính</h2>
                <p className="mt-0.5 text-xs text-slate-500">6 tháng gần nhất</p>
              </div>
              {stats && (
                <div className="flex items-center gap-2">
                  <DeltaPctChip deltaPct={stats.growth?.netRevenueMoMPct ?? null} />
                  <span className="text-xs text-slate-500">Doanh thu netto so với tháng trước</span>
                </div>
              )}
            </div>
            {!stats ? (
              error ? (
                <p className="mt-3 text-sm font-semibold text-red-600">
                  Không tải được thống kê tài chính.
                </p>
              ) : (
                <div className="mt-4" aria-busy="true" aria-label="Đang tải thống kê tài chính">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                    {Array.from({ length: 7 }, (_, index) => (
                      <div key={index} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                        <SkeletonBlock className="h-3 w-24" />
                        <SkeletonBlock className="mt-2 h-5 w-28" />
                      </div>
                    ))}
                  </div>
                  <div className="mt-5 grid gap-6 lg:grid-cols-2">
                    <div aria-hidden="true" className="h-40 animate-pulse rounded-xl bg-slate-100" />
                    <ul className="space-y-3">
                      {Array.from({ length: 5 }, (_, index) => (
                        <li key={index} className="flex items-center justify-between gap-2">
                          <SkeletonBlock className="h-4 w-40" />
                          <SkeletonBlock className="h-4 w-24" />
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              )
            ) : (
              <>
                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                  {statsTiles.map(([label, value]) => (
                    <div key={label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                      <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{label}</p>
                      <strong className="mt-1 block min-w-0 break-words text-lg font-extrabold text-slate-900">
                        {value}
                      </strong>
                    </div>
                  ))}
                </div>
                <div className="mt-5 grid gap-6 lg:grid-cols-2">
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900">Doanh thu netto theo tháng</h3>
                    <div className="mt-2">
                      <MiniBarChart data={netRevenueBars} />
                    </div>
                  </div>
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900">Mẫu xe bán chạy</h3>
                    {topModels.length === 0 ? (
                      <EmptyState
                        icon="directions_car"
                        title="Chưa có dữ liệu mẫu xe."
                        hint="Mẫu xe bán chạy sẽ xuất hiện khi có đơn hàng hoàn tất."
                      />
                    ) : (
                      <ul className="mt-2 divide-y divide-slate-100">
                        {topModels.map((m, i) => (
                          <li key={m.modelId ?? i} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                            <span className="inline-flex items-center gap-2 text-sm font-bold text-slate-900">
                              <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-slate-100 text-xs font-extrabold text-slate-600">
                                {i + 1}
                              </span>
                              {m.modelName ?? "—"}
                            </span>
                            <span className="text-xs text-slate-500">
                              {count(Number(m.orders ?? 0))} đơn ·{" "}
                              <strong className="text-slate-900">{vnd(m.gmvVnd ?? "0")}</strong>
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </>
            )}
          </section>
        </>
      )}
    </div>
  );
}
