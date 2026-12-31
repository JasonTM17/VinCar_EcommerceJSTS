"use client";

import {
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
} from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Car, Search } from "lucide-react";
import type { Vehicle } from "@/types";
import type { VehicleReviewAggregate } from "@/lib/seo";
import {
  EMPTY_VEHICLE_FILTER,
  filterVehicles,
  parseVehicleFilter,
  vehiclesHref,
  vehiclesHistoryAction,
  type VehicleFilter,
} from "@/lib/vehicles-filter";
import { VehicleCard } from "./VehicleCard";

interface VehiclesCatalogProps {
  vehicles: Vehicle[];
  /** Validated published-review aggregates keyed by vehicle id; absent ids render no badge. */
  reviewAggregates: Record<string, VehicleReviewAggregate>;
  loadError: boolean;
}

/**
 * Subscribes to App Router URL changes (including same-route `Link`
 * navigations) without suspending the parent catalog during static prerender.
 */
function SearchParamsSync({ onParamsChange }: { onParamsChange: (search: string) => void }) {
  const searchParams = useSearchParams();
  const search = searchParams.toString();
  useEffect(() => {
    onParamsChange(search);
  }, [search, onParamsChange]);
  return null;
}

function isPlainPrimaryClick(event: MouseEvent<HTMLAnchorElement>): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

export function VehiclesCatalog({ vehicles, reviewAggregates, loadError }: VehiclesCatalogProps) {
  // Initial state is always unfiltered so the prerendered/hydrated markup matches
  // and every vehicle card is present in static HTML; the URL query is applied after mount.
  const [filter, setFilter] = useState<VehicleFilter>(EMPTY_VEHICLE_FILTER);
  const [qInput, setQInput] = useState("");
  const [categoryInput, setCategoryInput] = useState("");
  const [retryHref, setRetryHref] = useState("/vehicles");
  const searchInputRef = useRef<HTMLInputElement>(null);

  const syncFromSearch = useCallback((search: string) => {
    const next = parseVehicleFilter(search);
    setFilter(next);
    setQInput(next.q);
    setCategoryInput(next.category);
    setRetryHref(vehiclesHref(next));
  }, []);

  useEffect(() => {
    const syncFromLocation = () => syncFromSearch(window.location.search);
    syncFromLocation();
    window.addEventListener("popstate", syncFromLocation);
    return () => window.removeEventListener("popstate", syncFromLocation);
  }, [syncFromSearch]);

  const applyFilter = (next: VehicleFilter) => {
    const targetHref = vehiclesHref(next);
    const currentHref = `${window.location.pathname}${window.location.search}`;
    const historyAction = vehiclesHistoryAction(currentHref, targetHref);
    if (historyAction === "push") {
      window.history.pushState(window.history.state, "", targetHref);
    } else if (historyAction === "replace") {
      window.history.replaceState(window.history.state, "", targetHref);
    }
    setFilter(next);
    setQInput(next.q);
    setCategoryInput(next.category);
    setRetryHref(targetHref);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    applyFilter({ q: qInput.trim(), category: categoryInput.trim() });
  };

  const handleClear = (event: MouseEvent<HTMLAnchorElement>) => {
    if (!isPlainPrimaryClick(event)) return;
    event.preventDefault();
    applyFilter(EMPTY_VEHICLE_FILTER);
    searchInputRef.current?.focus();
  };

  const filteredVehicles = filterVehicles(vehicles, filter);
  const hasActiveFilter = Boolean(filter.q || filter.category);

  return (
    <>
      <Suspense fallback={null}>
        <SearchParamsSync onParamsChange={syncFromSearch} />
      </Suspense>

      <div className="border-b border-slate-200 pb-8">
        <form
          method="get"
          action="/vehicles"
          className="mt-6 flex flex-wrap gap-3 items-center"
          onSubmit={handleSubmit}
        >
          <div className="relative flex-1 min-w-[240px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              ref={searchInputRef}
              name="q"
              aria-label="Tìm theo tên xe"
              value={qInput}
              onChange={(event) => setQInput(event.target.value)}
              placeholder="Tìm theo tên xe (Sport GT, 5 SUV, 7 MPV, Mini M4...)"
              className="w-full rounded-full border border-slate-300 bg-white pl-10 pr-4 py-2.5 text-xs text-slate-800 placeholder:text-slate-500 focus:border-[#0066CC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1"
            />
          </div>

          <select
            name="category"
            aria-label="Lọc theo phân khúc xe"
            value={categoryInput}
            onChange={(event) => setCategoryInput(event.target.value)}
            className="rounded-full border border-slate-300 bg-white px-4 py-2.5 text-xs text-slate-700 font-medium focus:border-[#0066CC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1"
          >
            <option value="">Tất cả phân khúc</option>
            <option value="SUV">SUV điện</option>
            <option value="Sedan">Sedan điện</option>
            <option value="Hatchback">Hatchback đô thị</option>
            <option value="Coupe">Coupé thể thao</option>
            <option value="MPV">MPV 7 chỗ</option>
            <option value="Pickup">Bán tải điện</option>
            <option value="Mini">Xe mini đô thị</option>
            <option value="Van">Van tải điện</option>
          </select>

          <button
            type="submit"
            className="rounded-full bg-slate-950 hover:bg-[#0066CC] px-6 py-2.5 text-xs font-semibold text-white shadow-sm transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1"
          >
            Lọc kết quả
          </button>

          {hasActiveFilter && (
            <Link
              href="/vehicles"
              onClick={handleClear}
              className="rounded-full border border-slate-300 px-4 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1"
            >
              Xóa bộ lọc
            </Link>
          )}
        </form>
      </div>

      {loadError ? (
        <div className="text-center py-20 bg-white rounded-3xl border border-red-200 mt-8">
          <Car className="w-10 h-10 text-red-300 mx-auto" />
          <p className="mt-2 text-sm font-semibold text-slate-700">Không tải được dữ liệu, vui lòng thử lại.</p>
          <a
            href={retryHref}
            className="mt-4 inline-block rounded-full bg-slate-950 hover:bg-[#0066CC] px-6 py-2.5 text-xs font-semibold text-white shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1"
          >
            Thử lại
          </a>
        </div>
      ) : filteredVehicles.length === 0 ? (
        <div
          role="status"
          aria-live="polite"
          className="text-center py-20 bg-white rounded-3xl border border-slate-200 mt-8"
        >
          <Car className="w-10 h-10 text-slate-400 mx-auto" />
          <p className="mt-2 text-sm font-semibold text-slate-700">Không tìm thấy dòng xe phù hợp.</p>
          <Link
            href="/vehicles"
            onClick={handleClear}
            className="mt-4 inline-block text-xs text-[#0066CC] font-semibold hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1 rounded"
          >
            Xem toàn bộ xe
          </Link>
        </div>
      ) : (
        <div className="mt-8 grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
          {filteredVehicles.map((vehicle) => (
            <VehicleCard
              key={vehicle.id}
              vehicle={vehicle}
              reviewAggregate={reviewAggregates[vehicle.id] ?? null}
            />
          ))}
        </div>
      )}

      <div className="mt-8 pt-4 border-t border-slate-200 flex flex-wrap justify-between gap-x-4 gap-y-1 text-xs text-slate-500">
        <span role="status" aria-live="polite" aria-atomic="true">
          {loadError
            ? "Dữ liệu đang được cập nhật"
            : `Tổng cộng ${filteredVehicles.length} dòng xe đang niêm yết`}
        </span>
        <span>Hưởng trọn ưu đãi lệ phí trước bạ 0% cho xe thuần điện</span>
      </div>
    </>
  );
}
