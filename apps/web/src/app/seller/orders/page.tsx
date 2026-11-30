"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { SellerGuard } from "@/app/seller/SellerGuard";
import {
  type SellerOrder,
  EmptyState,
  SkeletonTableRows,
  StatusBadge,
  formatDateTime,
  sellerToken,
  vnd,
} from "@/app/seller/_shared";

const STATUS_FILTERS: Array<{ value: string; label: string }> = [
  { value: "", label: "TẤT CẢ" },
  { value: "PENDING_DEPOSIT", label: "PENDING_DEPOSIT" },
  { value: "DEPOSIT_PAID", label: "DEPOSIT_PAID" },
  { value: "DELIVERED", label: "DELIVERED" },
  { value: "CANCELLED", label: "CANCELLED" },
];

const ORDER_TABLE_HEAD = (
  <thead className="bg-slate-50 text-xs uppercase text-slate-500">
    <tr>
      <th className="px-3 py-2">Mã đơn</th>
      <th className="px-3 py-2">Trạng thái</th>
      <th className="px-3 py-2 text-right">Giá trị</th>
      <th className="px-3 py-2 text-right">Giảm giá</th>
      <th className="px-3 py-2">Mã coupon</th>
      <th className="px-3 py-2 text-right">Tiền cọc</th>
      <th className="px-3 py-2">Ngày tạo</th>
    </tr>
  </thead>
);

export default function SellerOrdersPage() {
  return (
    <SellerGuard>
      <SellerOrdersContent />
    </SellerGuard>
  );
}

function SellerOrdersContent() {
  const [status, setStatus] = useState("");
  const [orders, setOrders] = useState<SellerOrder[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const list = await apiFetch<SellerOrder[]>(
        status ? `/selling/orders?status=${encodeURIComponent(status)}` : "/selling/orders",
        { token: sellerToken() }
      );
      setOrders(list);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [status]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900">Đơn hàng</h1>
        <p className="mt-1 text-sm font-semibold text-slate-500">
          Theo dõi và quản lý toàn bộ đơn hàng của đại lý.
        </p>
      </div>

      {error && (
        <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Lọc đơn hàng theo trạng thái">
        {STATUS_FILTERS.map((filter) => {
          const active = filter.value === status;
          return (
            <button
              key={filter.value || "ALL"}
              type="button"
              onClick={() => setStatus(filter.value)}
              aria-pressed={active}
              className={`rounded-full px-4 py-1.5 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00B4D8]/60 ${
                active
                  ? "border border-[#00B4D8]/40 bg-[#003F87] text-white shadow-sm"
                  : "border border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900"
              }`}
            >
              {filter.label}
            </button>
          );
        })}
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        {loading ? (
          <div className="overflow-x-auto" aria-busy="true" aria-label="Đang tải đơn hàng">
            <table className="w-full min-w-[860px] text-left text-sm">
              {ORDER_TABLE_HEAD}
              <tbody>
                <SkeletonTableRows rows={6} cols={7} />
              </tbody>
            </table>
          </div>
        ) : orders.length === 0 ? (
          <EmptyState
            icon="receipt_long"
            title="Chưa có đơn hàng nào trong trạng thái này."
            hint="Hãy thử chọn trạng thái khác, hoặc chờ đơn hàng mới từ khách hàng."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-left text-sm">
              {ORDER_TABLE_HEAD}
              <tbody>
                {orders.map((order) => (
                  <tr key={order.id} className="border-t border-slate-100">
                    <td className="px-3 py-2 font-mono text-xs">{order.id.slice(-8)}</td>
                    <td className="px-3 py-2">
                      <StatusBadge status={order.status} />
                    </td>
                    <td className="px-3 py-2 text-right font-bold">{vnd(order.amountVnd)}</td>
                    <td className="px-3 py-2 text-right">{vnd(order.discountVnd)}</td>
                    <td className="px-3 py-2 font-mono text-xs">
                      {order.couponRedemption?.coupon.code ?? "—"}
                    </td>
                    <td className="px-3 py-2 text-right">{vnd(order.depositVnd)}</td>
                    <td className="px-3 py-2 text-xs">{formatDateTime(order.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
