"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { formatWholeVnd } from "@/lib/commerce";

type SavedVehicle = { slug: string; name: string; priceVnd: string };

export function SavedVehicles({ token }: { token: string | null }) {
  const [items, setItems] = useState<SavedVehicle[]>([]);
  const [loading, setLoading] = useState(true);
  // A failed load must not render as "no saved vehicles": the error state gets
  // its own retry card, like the other customer-portal tabs.
  const [error, setError] = useState("");

  const load = useCallback(() => {
    if (!token) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    apiFetch<SavedVehicle[]>("/me/saves", { token })
      .then((rows) => setItems(Array.isArray(rows) ? rows : []))
      .catch((err) => setError(apiErrorMessageVi(err)))
      .finally(() => setLoading(false));
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  async function remove(slug: string) {
    if (!token) return;
    setError("");
    try {
      await apiFetch(`/me/saves/${slug}`, { method: "DELETE", token });
      setItems((current) => current.filter((item) => item.slug !== slug));
    } catch (err) {
      setError("Không thể bỏ lưu mẫu xe này. " + apiErrorMessageVi(err));
    }
  }

  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-6">
      <h2 className="text-base font-bold text-slate-950">Xe đã lưu</h2>
      {error ? (
        <div className="mt-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-xs text-red-700">
          <p className="font-semibold">{error}</p>
          <button
            type="button"
            onClick={load}
            className="mt-2 inline-flex rounded-full bg-slate-950 px-4 py-1.5 font-semibold text-white transition-colors hover:bg-[#0066CC]"
          >
            Thử lại
          </button>
        </div>
      ) : loading ? (
        <p className="mt-2 text-xs text-slate-400">Đang tải danh sách xe đã lưu...</p>
      ) : items.length === 0 ? (
        <p className="mt-2 text-xs text-slate-500">Chưa lưu mẫu xe nào.</p>
      ) : (
        <ul className="mt-4 grid gap-3 sm:grid-cols-2">
          {items.map((item) => (
            <li key={item.slug} className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 p-4">
              <div>
                <p className="font-semibold text-slate-950">{item.name}</p>
                <p className="mt-1 text-sm tabular-nums text-slate-600">{formatWholeVnd(item.priceVnd)}</p>
                <Link href={`/vehicles/${item.slug}`} className="mt-2 inline-block text-xs font-bold text-[#0066CC]">
                  Xem xe
                </Link>
              </div>
              <button type="button" onClick={() => void remove(item.slug)} className="text-xs font-semibold text-red-700">
                Bỏ lưu
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
