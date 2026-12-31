import assert from "node:assert/strict";
import test from "node:test";

const {
  EMPTY_VEHICLE_FILTER,
  buildVehiclesQuery,
  filterVehicles,
  parseVehicleFilter,
  vehiclesHref,
  vehiclesHistoryAction,
} = await import("./vehicles-filter.ts");

const vehicles = [
  { id: "1", name: "Lạc Việt LV-Sport GT", category: "Coupe" },
  { id: "2", name: "Lạc Việt LV-5 SUV", category: "SUV" },
  { id: "3", name: "Lạc Việt LV-Urban C5", category: "Sedan" },
  { id: "4", name: "Lạc Việt LV-7 MPV", category: "MPV" },
];

test("parseVehicleFilter reads, decodes and trims q/category", () => {
  assert.deepEqual(parseVehicleFilter("?q=%20Sport%20GT%20&category=SUV"), {
    q: "Sport GT",
    category: "SUV",
  });
  assert.deepEqual(parseVehicleFilter("q=5+SUV&category=Coupe"), { q: "5 SUV", category: "Coupe" });
  assert.deepEqual(parseVehicleFilter(""), EMPTY_VEHICLE_FILTER);
  assert.deepEqual(parseVehicleFilter("?page=2"), EMPTY_VEHICLE_FILTER);
  assert.deepEqual(parseVehicleFilter("?q=%20%20&category=%20"), EMPTY_VEHICLE_FILTER);
  // Only the first value of a repeated parameter is used, consistently with URLSearchParams.
  assert.equal(parseVehicleFilter("?q=Sport&q=SUV").q, "Sport");
});

test("parseVehicleFilter normalizes unknown or lowercase categories to all categories", () => {
  assert.equal(parseVehicleFilter("?category=suv").category, "");
  assert.equal(parseVehicleFilter("?category=SUV%20").category, "SUV");
  assert.equal(parseVehicleFilter("?category=SUV").category, "SUV");
  assert.equal(parseVehicleFilter("?category=Coupe").category, "Coupe");
  assert.equal(parseVehicleFilter("?category=Unknown").category, "");
  assert.equal(parseVehicleFilter("?category=SUVX").category, "");
  // A valid q survives an unknown category; the invalid category is dropped.
  assert.deepEqual(parseVehicleFilter("?q=Sport&category=suv"), { q: "Sport", category: "" });
});

test("buildVehiclesQuery and vehiclesHref encode only active filters", () => {
  assert.equal(buildVehiclesQuery(EMPTY_VEHICLE_FILTER), "");
  assert.equal(buildVehiclesQuery({ q: "  ", category: "  " }), "");
  assert.equal(buildVehiclesQuery({ q: "Sport GT", category: "SUV" }), "?q=Sport+GT&category=SUV");
  assert.equal(buildVehiclesQuery({ q: "", category: "SUV" }), "?category=SUV");
  assert.equal(buildVehiclesQuery({ q: " 5 SUV ", category: "" }), "?q=5+SUV");
  assert.equal(vehiclesHref(EMPTY_VEHICLE_FILTER), "/vehicles");
  assert.equal(vehiclesHref({ q: "MPV", category: "MPV" }), "/vehicles?q=MPV&category=MPV");
});

test("vehiclesHistoryAction skips identical hrefs, replaces canonical-only changes and pushes new filters", () => {
  assert.equal(vehiclesHistoryAction("/vehicles", "/vehicles"), "skip");
  assert.equal(vehiclesHistoryAction("/vehicles?q=SUV", "/vehicles?q=SUV"), "skip");
  // Reordered/canonicalized query keeps the same filter: no duplicate history entry.
  assert.equal(
    vehiclesHistoryAction("/vehicles?category=SUV&q=Sport", "/vehicles?q=Sport&category=SUV"),
    "replace",
  );
  // Unknown category normalized away on submit clears the URL in place.
  assert.equal(vehiclesHistoryAction("/vehicles?category=suv", "/vehicles"), "replace");
  assert.equal(vehiclesHistoryAction("/vehicles", "/vehicles?q=SUV"), "push");
  assert.equal(vehiclesHistoryAction("/vehicles?q=SUV", "/vehicles?q=MPV"), "push");
  assert.equal(vehiclesHistoryAction("/vehicles?q=SUV", "/vehicles"), "push");
  assert.equal(vehiclesHistoryAction("/vehicles", "/compare?q=SUV"), "push");
});

test("filterVehicles applies trimmed case-insensitive name substring for q", () => {
  assert.deepEqual(
    filterVehicles(vehicles, { q: "  sport gt  ", category: "" }).map((v) => v.id),
    ["1"],
  );
  assert.deepEqual(
    filterVehicles(vehicles, { q: "SPORT", category: "" }).map((v) => v.id),
    ["1"],
  );
  assert.deepEqual(
    filterVehicles(vehicles, { q: "lạc việt", category: "" }).map((v) => v.id),
    ["1", "2", "3", "4"],
  );
  // Non-contiguous tokens do not match: q is a substring, not multi-word search.
  assert.deepEqual(filterVehicles(vehicles, { q: "LV 5", category: "" }), []);
});

test("filterVehicles applies exact category matching and combines with q", () => {
  assert.deepEqual(
    filterVehicles(vehicles, { q: "", category: "SUV" }).map((v) => v.id),
    ["2"],
  );
  // Category is exact, not case-insensitive.
  assert.deepEqual(filterVehicles(vehicles, { q: "", category: "suv" }), []);
  assert.deepEqual(filterVehicles(vehicles, { q: "", category: "S" }), []);
  assert.deepEqual(
    filterVehicles(vehicles, { q: "5", category: "SUV" }).map((v) => v.id),
    ["2"],
  );
  assert.deepEqual(filterVehicles(vehicles, { q: "Sport", category: "SUV" }), []);
  assert.deepEqual(filterVehicles(vehicles, { q: "không có", category: "SUV" }), []);
});

test("filterVehicles returns the original list when no filter is active", () => {
  assert.equal(filterVehicles(vehicles, EMPTY_VEHICLE_FILTER), vehicles);
  assert.equal(filterVehicles(vehicles, { q: "  ", category: " " }), vehicles);
  assert.deepEqual(filterVehicles([], { q: "SUV", category: "SUV" }), []);
});
