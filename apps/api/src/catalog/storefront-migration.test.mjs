import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const sql = readFileSync(
  new URL("../../prisma/migrations/20261203150000_storefront_catalog_fields/migration.sql", import.meta.url),
  "utf8",
);

test("migrate deploy adds the storefront catalog and dealer columns", () => {
  const columns = [
    ["VehicleModel", "segment", "TEXT"],
    ["VehicleModel", "bodyStyle", "TEXT"],
    ["VehicleModel", "cardImage", "TEXT"],
    ["VehicleModel", "heroImage", "TEXT"],
    ["VehicleModel", "gallery", "JSONB"],
    ["VehicleModel", "specGroups", "JSONB"],
    ["VehicleModel", "listing", "JSONB"],
    ["VehicleTrim", "powerHp", "INTEGER"],
    ["VehicleTrim", "accelLabel", "TEXT"],
    ["ExteriorColor", "imageUrl", "TEXT"],
    ["Dealer", "vrUrl", "TEXT"],
  ];
  for (const [table, column, type] of columns) {
    assert.match(sql, new RegExp(`ALTER TABLE "${table}" ADD COLUMN "${column}" ${type};`));
  }
});
