"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/api";
import { formatWholeVnd } from "@/lib/commerce";

type SavedVehicle = { slug: string; name: string; priceVnd: string };

export function SavedVehicles({ token }: { token: string | null }) {
  const [items, setItems] = useState<SavedVehicle[]>([]);

  const load = useCallback(() => {
    if (!token) return;
    apiFetch<SavedVehicle[]>("/me/saves", { token })
      .then((rows) => setItems(Array.isArray(rows) ? rows : []))
      .catch(() => setItems([]));
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  async function remove(slug: string) {
    if (!token) return;
    await apiFetch(`/me/saves/${slug}`, { method: "DELETE", token });
    setItems((current) => current.filter((item) => item.slug !== slug));
  }

  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-6">
      <h2 className="text-base font-bold text-slate-950">Xe đã lưu</h2>
      {items.length === 0 ? (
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
