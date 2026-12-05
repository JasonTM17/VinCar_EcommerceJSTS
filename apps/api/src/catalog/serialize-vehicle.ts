/**
 * Public catalog shape. Money leaves this function only as integer VND strings.
 * Brand identifiers stay server-side; callers see the display name.
 */
type GalleryImage = { src: string; label: string };
type SpecGroup = { title: string; rows: { label: string; value: string }[] };

export function serializeVehicle(v: any) {
  const { brand, ...rest } = v;
  const gallery: GalleryImage[] = Array.isArray(v.gallery) ? v.gallery : [];
  const specGroups: SpecGroup[] = Array.isArray(v.specGroups) ? v.specGroups : [];
  return {
    ...rest,
    brand: brand ? { name: brand.name } : brand,
    segment: v.segment ?? null,
    bodyStyle: v.bodyStyle ?? null,
    cardImage: v.cardImage ?? null,
    heroImage: v.heroImage ?? null,
    gallery,
    specGroups,
    listing:
      v.listing && typeof v.listing === 'object'
        ? v.listing
        : { popular: false, fresh: false, offer: false },
    trims: (v.trims ?? []).map((trim: any) => ({
      ...trim,
      basePriceVnd: trim.basePriceVnd.toString(),
      batteryKwh: trim.batteryKwh?.toString() ?? null,
      powerHp: trim.powerHp ?? null,
      accelLabel: trim.accelLabel ?? null,
      colors: (trim.colors ?? []).map((color: any) => ({
        ...color,
        surchargeVnd: color.surchargeVnd.toString(),
        imageUrl: color.imageUrl ?? null,
      })),
      options: (trim.options ?? []).map((option: any) => ({
        ...option,
        priceVnd: option.priceVnd.toString(),
        description: option.description ?? null,
        imageUrl: option.imageUrl ?? null,
      })),
    })),
  };
}
