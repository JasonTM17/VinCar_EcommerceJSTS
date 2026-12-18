/**
 * Canonical catalog photo overrides for colors whose original seed rows predate
 * per-color imagery.
 *
 * The LV-5 non-white files are derived illustrations made from the repository's
 * own pearl catalog frame. They keep the same body, angle, glass, wheels and
 * background so the selector is useful, but they are not manufacturer paint
 * photography. The web UI labels this directory as an illustration.
 */
export const COLOR_IMAGE_OVERRIDES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  'lv-5-suv': {
    'Xanh Rêu (Deep Ocean)': '/assets/cars/color-illustrations/lv-5-suv-deep-ocean.webp',
    'Trắng Brahminy': '/assets/cars/studio-4k/lv-5-suv-pearl.webp',
    'Đen Jet Black': '/assets/cars/color-illustrations/lv-5-suv-jet-black.webp',
    'Xám Neptune Grey': '/assets/cars/color-illustrations/lv-5-suv-neptune-grey.webp',
    'Đỏ Crimson Red': '/assets/cars/color-illustrations/lv-5-suv-crimson-red.webp',
  },
};

export function colorImageOverride(slug: string, colorName: string): string | undefined {
  return COLOR_IMAGE_OVERRIDES[slug]?.[colorName];
}
