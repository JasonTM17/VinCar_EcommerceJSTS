import type { AccessoryCatalogItem, AccessoryModelGroup, AccessoryTrimGroup } from "./api.ts";
import { buildConfiguratorQuery } from "./configurator-share.ts";

/** Integer-VND decimal string required by the public accessories contract. */
const MONEY_PATTERN = /^\d+$/;

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function nullableText(value: unknown): string | null {
  const normalized = text(value);
  return normalized || null;
}

function normalizeAccessoryItem(input: unknown): AccessoryCatalogItem | null {
  if (!input || typeof input !== "object") return null;
  const row = input as Record<string, unknown>;
  const id = text(row.id);
  const name = text(row.name);
  const priceVnd = text(row.priceVnd);
  if (!id || !name || !MONEY_PATTERN.test(priceVnd)) return null;
  return {
    id,
    name,
    description: nullableText(row.description),
    imageUrl: nullableText(row.imageUrl),
    priceVnd,
  };
}

function normalizeTrimGroup(input: unknown): AccessoryTrimGroup | null {
  if (!input || typeof input !== "object") return null;
  const row = input as Record<string, unknown>;
  const id = text(row.id);
  const name = text(row.name);
  if (!id || !name || !Array.isArray(row.accessories)) return null;
  const seenOptionIds = new Set<string>();
  const accessories = row.accessories
    .map(normalizeAccessoryItem)
    .filter((item): item is AccessoryCatalogItem => {
      if (!item || seenOptionIds.has(item.id)) return false;
      seenOptionIds.add(item.id);
      return true;
    });
  if (accessories.length === 0) return null;
  return { id, name, accessories };
}

/**
 * Validates the public aggregate before rendering. Malformed rows are dropped
 * rather than repaired because a guessed accessory name, fitment or price would
 * be worse than omitting the card.
 */
export function normalizeAccessoryCatalog(payload: unknown): AccessoryModelGroup[] {
  if (!payload || typeof payload !== "object") return [];
  const data = (payload as { data?: unknown }).data;
  if (!Array.isArray(data)) return [];
  const groups: AccessoryModelGroup[] = [];
  const seenModels = new Set<string>();
  for (const entry of data) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as Record<string, unknown>;
    const modelInput = row.model;
    if (!modelInput || typeof modelInput !== "object" || !Array.isArray(row.trims)) continue;
    const slug = text((modelInput as Record<string, unknown>).slug);
    const name = text((modelInput as Record<string, unknown>).name);
    if (!slug || !name || seenModels.has(slug)) continue;
    const seenTrimIds = new Set<string>();
    const trims = row.trims
      .map(normalizeTrimGroup)
      .filter((trim): trim is AccessoryTrimGroup => {
        if (!trim || seenTrimIds.has(trim.id)) return false;
        seenTrimIds.add(trim.id);
        return true;
      });
    if (trims.length === 0) continue;
    seenModels.add(slug);
    groups.push({ model: { slug, name }, trims });
  }
  return groups;
}

/** Returns the requested model only when it exists in the catalog; invalid filters fall back to “all”. */
export function chooseAccessoryModelFilter(groups: readonly AccessoryModelGroup[], requested: string | null | undefined): string | null {
  const slug = text(requested);
  return slug && groups.some((group) => group.model.slug === slug) ? slug : null;
}

export function filterAccessoryGroups(
  groups: readonly AccessoryModelGroup[],
  modelSlug: string | null | undefined,
): AccessoryModelGroup[] {
  return modelSlug ? groups.filter((group) => group.model.slug === modelSlug) : [...groups];
}

export function countAccessories(groups: readonly AccessoryModelGroup[]): number {
  return groups.reduce(
    (total, group) => total + group.trims.reduce((trimTotal, trim) => trimTotal + trim.accessories.length, 0),
    0,
  );
}

/** Deep link into the existing configurator share encoding: ids only, never prices. */
export function accessoryConfiguratorHref(modelSlug: string, trimId: string, optionId: string): string {
  const query = buildConfiguratorQuery({ model: modelSlug, trimId, optionIds: [optionId] });
  return query ? `/configurator?${query}` : "/configurator";
}
