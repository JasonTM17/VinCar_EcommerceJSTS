"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import Link from "next/link";
import { GarageDrafts, PriceWatches } from "./Garage";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { formatWholeVnd } from "@/lib/commerce";
import { useFeatureFlag } from "@/lib/feature-flags";

type SavedVehicle = { slug: string; name: string; priceVnd: string };
type TabId = "saved" | "drafts" | "watches";

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2";

export function SavedVehicles({ token }: { token: string | null }) {
  const draftsEnabled = useFeatureFlag("garageDrafts");
  const watchesEnabled = useFeatureFlag("priceAlerts");
  const [items, setItems] = useState<SavedVehicle[]>([]);
  const [loading, setLoading] = useState(true);
  // A failed load must not render as "no saved vehicles": the error state gets
  // its own retry card, like the other customer-portal tabs.
  const [error, setError] = useState("");
  const [active, setActive] = useState<TabId>("saved");
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const tabs: Array<{ id: TabId; label: string }> = [
    { id: "saved", label: "Xe đã lưu" },
    ...(draftsEnabled === true ? [{ id: "drafts" as const, label: "Cấu hình" }] : []),
    ...(watchesEnabled === true ? [{ id: "watches" as const, label: "Theo dõi giá" }] : []),
  ];

  useEffect(() => {
    if (!tabs.some((tab) => tab.id === active)) setActive("saved");
  }, [active, tabs]);

  useEffect(() => {
    // Deep link from the configurator "Xem gara" status message.
    if (window.location.hash === "#garage" && draftsEnabled === true) setActive("drafts");
  }, [draftsEnabled]);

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

  function onTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const keys = ["ArrowRight", "ArrowLeft", "Home", "End"];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? tabs.length - 1
          : event.key === "ArrowRight"
            ? (index + 1) % tabs.length
            : (index - 1 + tabs.length) % tabs.length;
    setActive(tabs[next].id);
    requestAnimationFrame(() => tabRefs.current[next]?.focus());
  }

  const hasTabs = tabs.length > 1;

  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-6">
      <h2 className="text-base font-bold text-slate-950">Xe đã lưu</h2>
      {hasTabs && (
        <div role="tablist" aria-label="Gara cá nhân" className="mt-3 flex flex-wrap gap-2 border-b border-slate-100 pb-3">
          {tabs.map((tab, index) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`garage-tab-${tab.id}`}
              aria-selected={active === tab.id}
              aria-controls={`garage-panel-${tab.id}`}
              tabIndex={active === tab.id ? 0 : -1}
              ref={(node) => {
                tabRefs.current[index] = node;
              }}
              onKeyDown={(event) => onTabKeyDown(event, index)}
              onClick={() => setActive(tab.id)}
              className={`inline-flex min-h-11 items-center rounded-full px-4 text-xs font-semibold transition-colors ${FOCUS} ${
                active === tab.id ? "bg-slate-950 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      )}

      <div
        id={`garage-panel-${active}`}
        role={hasTabs ? "tabpanel" : undefined}
        aria-labelledby={hasTabs ? `garage-tab-${active}` : undefined}
        className="mt-4"
      >
        {active === "saved" && (
          <>
            {error ? (
              <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-xs text-red-700">
                <p className="font-semibold">{error}</p>
                <button
                  type="button"
                  onClick={load}
                  className={`mt-2 inline-flex min-h-11 items-center rounded-full bg-slate-950 px-4 font-semibold text-white transition-colors hover:bg-[#0066CC] ${FOCUS}`}
                >
                  Thử lại
                </button>
              </div>
            ) : loading ? (
              <p role="status" className="text-xs text-slate-500">
                Đang tải danh sách xe đã lưu...
              </p>
            ) : items.length === 0 ? (
              <p className="text-xs text-slate-500">Chưa lưu mẫu xe nào.</p>
            ) : (
              <ul className="grid gap-3 sm:grid-cols-2">
                {items.map((item) => (
                  <li key={item.slug} className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 p-4">
                    <div>
                      <p className="font-semibold text-slate-950">{item.name}</p>
                      <p className="mt-1 text-sm tabular-nums text-slate-600">{formatWholeVnd(item.priceVnd)}</p>
                      <Link
                        href={`/vehicles/${item.slug}`}
                        className={`mt-2 inline-block text-xs font-bold text-[#0066CC] ${FOCUS}`}
                      >
                        Xem xe
                      </Link>
                    </div>
                    <button
                      type="button"
                      onClick={() => void remove(item.slug)}
                      className={`inline-flex min-h-11 items-center px-1 text-xs font-semibold text-red-700 ${FOCUS}`}
                    >
                      Bỏ lưu
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
        {active === "drafts" && token && <GarageDrafts key={token} token={token} />}
        {active === "watches" && token && <PriceWatches key={token} token={token} />}
      </div>
    </section>
  );
}
