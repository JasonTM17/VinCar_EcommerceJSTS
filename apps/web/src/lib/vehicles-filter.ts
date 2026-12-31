import type { Vehicle } from "../types/vehicle.ts";

export type VehicleFilter = {
  q: string;
  category: string;
};

export type VehiclesHistoryAction = "skip" | "replace" | "push";

/** Category values offered by the listing filter; unknown URL values normalize to "". */
export const VEHICLE_CATEGORY_VALUES = [
  "SUV",
  "Sedan",
  "Hatchback",
  "Coupe",
  "MPV",
  "Pickup",
  "Mini",
  "Van",
] as const;

const KNOWN_VEHICLE_CATEGORIES = new Set<string>(VEHICLE_CATEGORY_VALUES);

export const EMPTY_VEHICLE_FILTER: VehicleFilter = { q: "", category: "" };

/** Reads `q` and `category` from a URL query string; values are trimmed, unknown categories become "". */
export function parseVehicleFilter(search: string): VehicleFilter {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const rawCategory = (params.get("category") ?? "").trim();
  return {
    q: (params.get("q") ?? "").trim(),
    category: KNOWN_VEHICLE_CATEGORIES.has(rawCategory) ? rawCategory : "",
  };
}

/** Builds the canonical `/vehicles` query string; omitted fields are not emitted. */
export function buildVehiclesQuery(filter: Pick<VehicleFilter, "q" | "category">): string {
  const params = new URLSearchParams();
  const q = filter.q.trim();
  const category = filter.category.trim();
  if (q) params.set("q", q);
  if (category) params.set("category", category);
  const query = params.toString();
  return query ? `?${query}` : "";
}

/** Canonical listing href, with filters encoded when present. */
export function vehiclesHref(filter: Pick<VehicleFilter, "q" | "category">): string {
  return `/vehicles${buildVehiclesQuery(filter)}`;
}

function splitHref(href: string): { pathname: string; search: string } {
  try {
    const url = new URL(href, "http://localhost");
    return { pathname: url.pathname, search: url.search };
  } catch {
    return { pathname: "", search: "" };
  }
}

/**
 * Decides how a filter navigation should touch browser history:
 * identical hrefs skip it, a non-canonical variant of the same filter replaces
 * the current entry (no duplicate back/forward stop), and a new filter pushes.
 */
export function vehiclesHistoryAction(currentHref: string, targetHref: string): VehiclesHistoryAction {
  if (currentHref === targetHref) return "skip";
  const current = splitHref(currentHref);
  const target = splitHref(targetHref);
  const sameFilter =
    buildVehiclesQuery(parseVehicleFilter(current.search)) ===
    buildVehiclesQuery(parseVehicleFilter(target.search));
  if (current.pathname === target.pathname && sameFilter) return "replace";
  return "push";
}

/**
 * Applies the listing filter: `q` is a trimmed, case-insensitive substring of
 * the vehicle name; `category` is an exact match; both combine with AND.
 * The showroom visibility filter is applied server-side before this runs.
 */
export function filterVehicles<T extends Pick<Vehicle, "name" | "category">>(
  vehicles: T[],
  filter: VehicleFilter,
): T[] {
  const q = filter.q.trim().toLocaleLowerCase("vi");
  const category = filter.category.trim();
  if (!q && !category) return vehicles;
  return vehicles.filter((vehicle) => {
    if (q && !vehicle.name.toLocaleLowerCase("vi").includes(q)) return false;
    if (category && vehicle.category !== category) return false;
    return true;
  });
}
