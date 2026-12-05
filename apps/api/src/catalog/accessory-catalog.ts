import { TRIM_OPTION_CATEGORY_ACCESSORY } from './trim-option-categories';

/**
 * Public accessory catalog shape. Compatibility is deliberately trim-scoped:
 * an accessory is compatible exactly with the trim that owns its TrimOption
 * row. This serializer only shapes catalog rows and stringifies integer VND;
 * it never calculates totals, fees or discounts.
 */
type AccessoryOptionRow = {
  id: string;
  name: string;
  priceVnd: bigint | { toString(): string };
  description?: string | null;
  imageUrl?: string | null;
  category?: string | null;
};

type AccessoryTrimRow = {
  id: string;
  name: string;
  options?: AccessoryOptionRow[] | null;
};

type AccessoryModelRow = {
  slug: string;
  name: string;
  trims?: AccessoryTrimRow[] | null;
};

export function serializeAccessoryCatalog(models: readonly AccessoryModelRow[]) {
  return models
    .map((model) => ({
      model: { slug: model.slug, name: model.name },
      trims: (model.trims ?? [])
        .map((trim) => ({
          id: trim.id,
          name: trim.name,
          accessories: (trim.options ?? [])
            .filter((option) => (option.category ?? TRIM_OPTION_CATEGORY_ACCESSORY) === TRIM_OPTION_CATEGORY_ACCESSORY)
            .map((option) => ({
              id: option.id,
              name: option.name,
              description: option.description ?? null,
              imageUrl: option.imageUrl ?? null,
              priceVnd: option.priceVnd.toString(),
            })),
        }))
        .filter((trim) => trim.accessories.length > 0),
    }))
    .filter((model) => model.trims.length > 0);
}
