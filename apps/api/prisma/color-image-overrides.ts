/**
 * Canonical catalog photo overrides for colors whose original seed rows predate
 * per-color imagery.
 *
 * Files under /assets/cars/color-illustrations/ are derived illustrations made
 * from the repository's own same-model catalog frames. They keep the same body,
 * angle, glass, wheels and background so every color picker visibly changes the
 * vehicle, while the web UI labels that directory honestly as an illustration.
 */
export const COLOR_IMAGE_OVERRIDES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  'lv-mini-m4': {
    'Vàng Solar (Solar Yellow)': '/assets/cars/color-illustrations/lv-mini-m4-solar-yellow.webp',
    'Trắng Brahminy (Brahminy White)': '/assets/cars/editorial/lv-mini-m4-cutout-white.webp',
    'Hồng Iris (Iris Pink)': '/assets/cars/color-illustrations/lv-mini-m4-iris-pink.webp',
    'Xanh Lá Zen (Zen Green)': '/assets/cars/editorial/lv-mini-m4-cutout-sage.webp',
  },
  'lv-urban-c5': {
    'Trắng Brahminy': '/assets/cars/catalog-32/lv-urban-c5-white.webp',
    'Xanh Lạc Việt Blue': '/assets/cars/color-illustrations/lv-urban-c5-blue.webp',
    'Bạc Desat Silver': '/assets/cars/catalog-32/lv-urban-c5-slate.webp',
    'Đỏ Crimson Red': '/assets/cars/catalog-32/lv-urban-c5-red.webp',
  },
  'lv-5-suv': {
    'Xanh Rêu (Deep Ocean)': '/assets/cars/color-illustrations/lv-5-suv-deep-ocean.webp',
    'Trắng Brahminy': '/assets/cars/studio-4k/lv-5-suv-pearl.webp',
    'Đen Jet Black': '/assets/cars/color-illustrations/lv-5-suv-jet-black.webp',
    'Xám Neptune Grey': '/assets/cars/color-illustrations/lv-5-suv-neptune-grey.webp',
    'Đỏ Crimson Red': '/assets/cars/color-illustrations/lv-5-suv-crimson-red.webp',
  },
  'lv-sport-gt': {
    'Xanh Lạc Việt Blue': '/assets/cars/catalog-32/lv-sport-gt-cobalt.webp',
    'Trắng Brahminy': '/assets/cars/color-illustrations/lv-sport-gt-white.webp',
    'Đen Jet Black': '/assets/cars/catalog-32/lv-sport-gt-black.webp',
    'Xám Titan': '/assets/cars/catalog-32/lv-sport-gt-silver.webp',
    'Đỏ Crimson Red': '/assets/cars/catalog-32/lv-sport-gt-red.webp',
  },
  'lv-7-mpv': {
    'Đen Jet Black': '/assets/cars/color-illustrations/lv-7-mpv-jet-black.webp',
    'Trắng Brahminy': '/assets/cars/color-illustrations/lv-7-mpv-white.webp',
    'Xám Neptune Grey': '/assets/cars/color-illustrations/lv-7-mpv-neptune-grey.webp',
    'Xanh Lạc Việt Blue': '/assets/cars/catalog-32/lv-7-mpv-ocean.webp',
    'Đỏ Crimson Red': '/assets/cars/color-illustrations/lv-7-mpv-crimson-red.webp',
  },
  'lv-cargo-v9': {
    'Xám Công nghiệp': '/assets/cars/color-illustrations/lv-cargo-v9-industrial-gray.webp',
    'Trắng Tiêu chuẩn': '/assets/cars/catalog-32/lv-cargo-v9-white.webp',
  },
  'lv-sedan-s8': {
    'Trắng Brahminy': '/assets/cars/color-illustrations/lv-sedan-s8-white.webp',
    'Đen Jet Black': '/assets/cars/color-illustrations/lv-sedan-s8-black.webp',
    'Bạc Desat Silver': '/assets/cars/color-illustrations/lv-sedan-s8-silver.webp',
    'Đỏ Crimson Red': '/assets/cars/color-illustrations/lv-sedan-s8-red.webp',
    'Xám Neptune Grey': '/assets/cars/color-illustrations/lv-sedan-s8-neptune-grey.webp',
    'Xanh Lạc Việt Blue': '/assets/cars/color-illustrations/lv-sedan-s8-blue.webp',
  },
  'lv-trail-x7': {
    'Trắng Olive Expedition': '/assets/cars/covers/cover-trail-x7-1920w.webp',
    'Xanh Rêu Quân Đội': '/assets/cars/color-illustrations/lv-trail-x7-forest-green.webp',
    'Vàng Cát Sa Mạc': '/assets/cars/color-illustrations/lv-trail-x7-desert-sand.webp',
    'Đen Obsidian Matte': '/assets/cars/color-illustrations/lv-trail-x7-obsidian-black.webp',
  },
};

export function colorImageOverride(slug: string, colorName: string): string | undefined {
  return COLOR_IMAGE_OVERRIDES[slug]?.[colorName];
}
