"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { SellerGuard } from "@/app/seller/SellerGuard";
import {
  type SellerPayout,
  PayoutStatusBadge,
  formatDate,
  formatDateTime,
  sellerToken,
  vnd,
} from "@/app/seller/_shared";

export default function SellerPayoutsPage() {
  return (
    <SellerGuard>
      <SellerPayoutsContent />
    </SellerGuard>
  );
}

function SellerPayoutsContent() {
  const [payouts, setPayouts] = useState<SellerPayout[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const list = await apiFetch<SellerPayout[]>("/selling/payouts", {
        token: sellerToken(),
      });
      setPayouts(list);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-extrabold text-slate-900">Thanh toán</h1>

      {error && (
        <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
          {error}
        </p>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        {loading ? (
          <p className="py-8 text-center text-sm font-semibold text-slate-500">
            Đang tải lịch sử thanh toán…
          </p>
        ) : payouts.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-500">Chưa có đợt thanh toán nào.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">Mã payout</th>
                  <th className="px-3 py-2">Kỳ thanh toán</th>
                  <th className="px-3 py-2 text-right">Số tiền</th>
                  <th className="px-3 py-2">Trạng thái</th>
                  <th className="px-3 py-2">Ghi chú</th>
                  <th className="px-3 py-2">Ngày tạo</th>
                </tr>
              </thead>
              <tbody>
                {payouts.map((payout) => (
                  <tr key={payout.id} className="border-t border-slate-100">
                    <td className="px-3 py-2 font-mono text-xs">{payout.id.slice(-8)}</td>
                    <td className="px-3 py-2 text-xs font-semibold text-slate-700">
                      {formatDate(payout.periodStart)} → {formatDate(payout.periodEnd)}
                    </td>
                    <td className="px-3 py-2 text-right font-bold">{vnd(payout.amountVnd)}</td>
                    <td className="px-3 py-2">
                      <PayoutStatusBadge status={payout.status} />
                    </td>
                    <td className="max-w-[220px] truncate px-3 py-2 text-xs text-slate-600">
                      {payout.note ?? "—"}
                    </td>
                    <td className="px-3 py-2 text-xs">{formatDateTime(payout.createdAt)}</td>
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
