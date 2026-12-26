/**
 * Curated color-forward card imagery for the storefront showcase.
 *
 * The catalog rows historically defaulted to white "pearl" studio frames, so
 * every card looked white even though the color swatches offered several
 * paints. These mappings pick an existing, same-model local asset for each
 * seeded slug and resolve per-color preview images for the interactive
 * swatches. Unknown/admin-defined slugs still fall back to catalog imagery.
 */

export type ShowcaseColorLike = {
  name: string;
  hex?: string;
  imageUrl?: string | null;
};

const COLOR_ILLUSTRATIONS = "/assets/cars/color-illustrations";
const CATALOG = "/assets/cars/catalog-32";
const EDITORIAL = "/assets/cars/editorial";
const STUDIO = "/assets/cars/studio-4k";
const COVERS = "/assets/cars/covers";

/** One colored default image per seeded model slug (all local same-model files). */
export const SHOWCASE_CARD_IMAGES: Readonly<Record<string, string>> = {
  "lv-5-suv": `${COLOR_ILLUSTRATIONS}/lv-5-suv-crimson-red.webp`,
  "lv-7-mpv": `${CATALOG}/lv-7-mpv-ocean.webp`,
  "lv-7-prestige": `${CATALOG}/lv-7-prestige-indigo.webp`,
  "lv-urban-c5": `${CATALOG}/lv-urban-c5-slate.webp`,
  "lv-mini-m4": `${EDITORIAL}/lv-mini-m4-cutout-sage.webp`,
  "lv-sport-gt": `${CATALOG}/lv-sport-gt-cobalt.webp`,
  "lv-city-h3": `${CATALOG}/lv-city-h3-yellow.webp`,
  "lv-sedan-s3": `${CATALOG}/lv-sedan-s3-black.webp`,
  "lv-pickup-p6": `${CATALOG}/lv-pickup-p6-titanium.webp`,
  "lv-cargo-v9": `${EDITORIAL}/lv-cargo-v9-cutout.webp`,
  "lv-trail-x7": `${COVERS}/cover-trail-x7-1920w.webp`,
  "lv-sedan-s8": `${COVERS}/cover-family.webp`,
};

function normalize(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .toLowerCase();
}

type ColorRule = { pattern: RegExp; imageUrl: string };

/** Same-model local color assets for interactive swatches (first match wins). */
const SHOWCASE_COLOR_RULES: Readonly<Record<string, ReadonlyArray<ColorRule>>> = {
  "lv-5-suv": [
    { pattern: /trang|brahminy|white/, imageUrl: `${STUDIO}/lv-5-suv-pearl.webp` },
    { pattern: /den|jet black|black/, imageUrl: `${COLOR_ILLUSTRATIONS}/lv-5-suv-jet-black.webp` },
    { pattern: /xam|neptune|grey|gray/, imageUrl: `${COLOR_ILLUSTRATIONS}/lv-5-suv-neptune-grey.webp` },
    { pattern: /xanh reu|deep ocean|ocean/, imageUrl: `${COLOR_ILLUSTRATIONS}/lv-5-suv-deep-ocean.webp` },
    { pattern: /do|crimson|red/, imageUrl: `${COLOR_ILLUSTRATIONS}/lv-5-suv-crimson-red.webp` },
  ],
  "lv-7-mpv": [
    { pattern: /den|black/, imageUrl: `${EDITORIAL}/lv-7-mpv-cutout-black.webp` },
    { pattern: /xanh|blue|ocean/, imageUrl: `${CATALOG}/lv-7-mpv-ocean.webp` },
  ],
  "lv-7-prestige": [
    { pattern: /indigo/, imageUrl: `${CATALOG}/lv-7-prestige-indigo.webp` },
    { pattern: /bac|platinum|silver/, imageUrl: `${CATALOG}/lv-7-prestige-silver.webp` },
    { pattern: /den|black|obsidian/, imageUrl: `${CATALOG}/lv-7-prestige-black.webp` },
    { pattern: /trang|pearl|ngoc trai|white/, imageUrl: `${STUDIO}/lv-7-prestige-pearl.webp` },
  ],
  "lv-urban-c5": [
    { pattern: /trang|brahminy|white/, imageUrl: `${STUDIO}/lv-urban-c5-pearl.webp` },
    { pattern: /bac|silver|desat/, imageUrl: `${CATALOG}/lv-urban-c5-slate.webp` },
    { pattern: /do|crimson|red/, imageUrl: `${CATALOG}/lv-urban-c5-red.webp` },
  ],
  "lv-mini-m4": [
    { pattern: /zen green|xanh la/, imageUrl: `${EDITORIAL}/lv-mini-m4-cutout-sage.webp` },
    { pattern: /trang|brahminy|white/, imageUrl: `${STUDIO}/lv-mini-m4-pearl.webp` },
  ],
  "lv-sport-gt": [
    { pattern: /trang|brahminy|white/, imageUrl: `${STUDIO}/lv-sport-gt-pearl.webp` },
    { pattern: /den|black/, imageUrl: `${CATALOG}/lv-sport-gt-black.webp` },
    { pattern: /xam|titan|silver/, imageUrl: `${CATALOG}/lv-sport-gt-silver.webp` },
    { pattern: /xanh|blue|cobalt/, imageUrl: `${CATALOG}/lv-sport-gt-cobalt.webp` },
    { pattern: /do|crimson|red/, imageUrl: `${CATALOG}/lv-sport-gt-red.webp` },
  ],
  "lv-city-h3": [
    { pattern: /vang|yellow/, imageUrl: `${CATALOG}/lv-city-h3-yellow.webp` },
    { pattern: /xanh|blue|cobalt/, imageUrl: `${CATALOG}/lv-city-h3-blue.webp` },
    { pattern: /trang|white|brahminy/, imageUrl: `${CATALOG}/lv-city-h3-white.webp` },
  ],
  "lv-sedan-s3": [
    { pattern: /den|black|obsidian/, imageUrl: `${CATALOG}/lv-sedan-s3-black.webp` },
    { pattern: /trang|pearl|white|ngoc trai/, imageUrl: `${STUDIO}/lv-sedan-s3-pearl.webp` },
  ],
  "lv-pickup-p6": [
    { pattern: /titanium/, imageUrl: `${CATALOG}/lv-pickup-p6-titanium.webp` },
    { pattern: /bac|silver|alpine/, imageUrl: `${CATALOG}/lv-pickup-p6-silver.webp` },
    { pattern: /den|black|stealth/, imageUrl: `${CATALOG}/lv-pickup-p6-black.webp` },
  ],
  "lv-cargo-v9": [
    { pattern: /xam|cong nghiep|gray|grey|silver/, imageUrl: `${EDITORIAL}/lv-cargo-v9-cutout.webp` },
    { pattern: /trang|white/, imageUrl: `${CATALOG}/lv-cargo-v9-white.webp` },
  ],
  "lv-trail-x7": [{ pattern: /trang|white|olive/, imageUrl: `${COVERS}/cover-trail-x7-1920w.webp` }],
};

export function getShowcaseCardImage(slug: string): string | null {
  return SHOWCASE_CARD_IMAGES[slug] ?? null;
}

/** Resolve a local/API color image for one swatch, or null when unavailable. */
export function getShowcaseColorImage(slug: string, color: ShowcaseColorLike): string | null {
  const provided = color.imageUrl?.trim();
  if (provided) return provided;
  const rules = SHOWCASE_COLOR_RULES[slug];
  if (!rules) return null;
  const normalized = normalize(color.name);
  return rules.find((rule) => rule.pattern.test(normalized))?.imageUrl ?? null;
}
