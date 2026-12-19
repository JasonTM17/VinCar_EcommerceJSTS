// Local media & editorial showcase metadata aligned with the Lạc Việt EV design.
// Database slugs remain stable across API/E2E contracts while storefront views render
// local .webp studio cards, transparent hero posters, dark 360 turntable views, and story frames.

export type VehicleAssetSlug = "lv-sport-gt" | "lv-urban-c5" | "lv-mini-m4" | "lv-5-suv" | "lv-7-mpv" | "lv-cargo-v9";

export type ImageAsset = {
  src: string;
  width: number;
  height: number;
};

export type HeroImage = ImageAsset & { alt: string };

export type SpinView = ImageAsset & { label: string; id: string };

export type RealPhotoView = ImageAsset & {
  id: string;
  label: string;
  category: string;
};

export type EditorialMeta = {
  slug: VehicleAssetSlug;
  displayName: string;
  posterTitle: string;
  posterCategoryLabel: string;
  posterSummary: string;
  bgColor: string;
  bgColorDark: string;
  passengerCapacity: number;
  payloadKg: number;
  accelerationSec: string;
  powerHp: number;
  rangeKm: number;
  cardImage: string;
  heroTransparent: string;
  heroDarkBanner: string;
};

const HERO_DIR = "/assets/cars/hero-transparent";
const SPIN_DIR = "/assets/cars/spin-dark";
const CAMPAIGN_DIR = "/assets/cars/campaign";
const REAL_DIR = "/assets/cars/real";

export const EDITORIAL_VEHICLES: Record<VehicleAssetSlug, EditorialMeta> = {
  "lv-sport-gt": {
    slug: "lv-sport-gt",
    displayName: "Lạc Việt LV-Sport GT",
    posterTitle: "SPORT GT",
    posterCategoryLabel: "Coupé thể thao",
    posterSummary: "Coupe điện thể thao, tăng tốc dữ dội.",
    bgColor: "#7A1519",
    bgColorDark: "#2A0A0C",
    passengerCapacity: 2,
    payloadKg: 220,
    accelerationSec: "3,1 s",
    powerHp: 450,
    rangeKm: 540,
    cardImage: "/assets/cars/lv-sport-gt.webp",
    heroTransparent: `${HERO_DIR}/lv-sport-gt.webp`,
    heroDarkBanner: `${REAL_DIR}/lv-sport-gt-showroom-1.jpg`,
  },
  "lv-urban-c5": {
    slug: "lv-urban-c5",
    displayName: "Lạc Việt LV-Urban C5",
    posterTitle: "URBAN C5",
    posterCategoryLabel: "Sedan đô thị",
    posterSummary: "Sedan điện thanh lịch cho nhịp sống thành phố.",
    bgColor: "#2F4A3A",
    bgColorDark: "#0F1C15",
    passengerCapacity: 5,
    payloadKg: 420,
    accelerationSec: "6,4 s",
    powerHp: 201,
    rangeKm: 410,
    cardImage: "/assets/cars/lv-urban-c5.webp",
    heroTransparent: `${HERO_DIR}/lv-urban-c5.webp`,
    heroDarkBanner: `${REAL_DIR}/lv-urban-c5-1.jpg`,
  },
  "lv-mini-m4": {
    slug: "lv-mini-m4",
    displayName: "Lạc Việt LV-Mini M4",
    posterTitle: "MINI M4",
    posterCategoryLabel: "Xe điện đô thị mini",
    posterSummary: "Nhỏ gọn, linh hoạt, dễ đỗ mọi ngóc phố.",
    bgColor: "#CDBFA6",
    bgColorDark: "#8F8068",
    passengerCapacity: 4,
    payloadKg: 300,
    accelerationSec: "8,9 s",
    powerHp: 68,
    rangeKm: 235,
    cardImage: "/assets/cars/lv-mini-m4.webp",
    heroTransparent: `${HERO_DIR}/lv-mini-m4.webp`,
    heroDarkBanner: `${REAL_DIR}/lv-mini-m4-1.jpg`,
  },
  "lv-5-suv": {
    slug: "lv-5-suv",
    displayName: "Lạc Việt LV-5 SUV",
    posterTitle: "5 SUV",
    posterCategoryLabel: "SUV điện 5 chỗ",
    posterSummary: "SUV điện rộng rãi, vững vàng mọi hành trình.",
    bgColor: "#1B2C4D",
    bgColorDark: "#0A1223",
    passengerCapacity: 5,
    payloadKg: 450,
    accelerationSec: "5,8 s",
    powerHp: 349,
    rangeKm: 440,
    cardImage: "/assets/cars/lv-5-suv.webp",
    heroTransparent: `${HERO_DIR}/lv-5-suv.webp`,
    heroDarkBanner: `${REAL_DIR}/lv-5-suv-1.jpg`,
  },
  "lv-7-mpv": {
    slug: "lv-7-mpv",
    displayName: "Lạc Việt LV-7 MPV",
    posterTitle: "7 MPV",
    posterCategoryLabel: "MPV điện 7 chỗ",
    posterSummary: "MPV điện cho cả gia đình, thoải mái từng chặng.",
    bgColor: "#3E5560",
    bgColorDark: "#18242A",
    passengerCapacity: 7,
    payloadKg: 650,
    accelerationSec: "6,2 s",
    powerHp: 402,
    rangeKm: 626,
    cardImage: "/assets/cars/lv-7-mpv.webp",
    heroTransparent: `${HERO_DIR}/lv-7-mpv.webp`,
    heroDarkBanner: `${REAL_DIR}/lv-7-mpv-1.jpg`,
  },
  "lv-cargo-v9": {
    slug: "lv-cargo-v9",
    displayName: "Lạc Việt LV-Cargo V9",
    posterTitle: "CARGO V9",
    posterCategoryLabel: "Xe tải điện nhẹ",
    posterSummary: "Tải điện bền bỉ, tối ưu chi phí vận hành.",
    bgColor: "#5A5D5E",
    bgColorDark: "#232526",
    passengerCapacity: 2,
    payloadKg: 900,
    accelerationSec: "9,5 s",
    powerHp: 134,
    rangeKm: 300,
    cardImage: "/assets/cars/lv-cargo-v9.webp",
    heroTransparent: `${HERO_DIR}/lv-cargo-v9.webp`,
    heroDarkBanner: `${REAL_DIR}/lv-cargo-v9-1.jpg`,
  },
};

export const FLAGSHIP_SLUGS: VehicleAssetSlug[] = [
  "lv-sport-gt",
  "lv-urban-c5",
  "lv-mini-m4",
  "lv-5-suv",
  "lv-7-mpv",
  "lv-cargo-v9",
];

export const HERO_IMAGES: Record<VehicleAssetSlug, HeroImage> = {
  "lv-mini-m4": { src: EDITORIAL_VEHICLES["lv-mini-m4"].heroTransparent, width: 1206, height: 548, alt: EDITORIAL_VEHICLES["lv-mini-m4"].displayName },
  "lv-urban-c5": { src: EDITORIAL_VEHICLES["lv-urban-c5"].heroTransparent, width: 1248, height: 501, alt: EDITORIAL_VEHICLES["lv-urban-c5"].displayName },
  "lv-5-suv": { src: EDITORIAL_VEHICLES["lv-5-suv"].heroTransparent, width: 1267, height: 473, alt: EDITORIAL_VEHICLES["lv-5-suv"].displayName },
  "lv-sport-gt": { src: EDITORIAL_VEHICLES["lv-sport-gt"].heroTransparent, width: 1280, height: 424, alt: EDITORIAL_VEHICLES["lv-sport-gt"].displayName },
  "lv-7-mpv": { src: EDITORIAL_VEHICLES["lv-7-mpv"].heroTransparent, width: 1261, height: 491, alt: EDITORIAL_VEHICLES["lv-7-mpv"].displayName },
  "lv-cargo-v9": { src: EDITORIAL_VEHICLES["lv-cargo-v9"].heroTransparent, width: 1280, height: 705, alt: EDITORIAL_VEHICLES["lv-cargo-v9"].displayName },
};

const SPIN_ANGLES = [
  { id: "side-left", suffix: "left", label: "Ngang trái 90°" },
  { id: "34-left", suffix: "34left", label: "Góc 3/4 trái" },
  { id: "34-right", suffix: "34right", label: "Góc 3/4 phải" },
  { id: "side-right", suffix: "right", label: "Ngang phải 90°" },
] as const;

function buildSpinViews(slug: VehicleAssetSlug): SpinView[] {
  return SPIN_ANGLES.map((angle) => ({
    id: angle.id,
    src: `${SPIN_DIR}/${slug}-${angle.suffix}.webp`,
    width: 1100,
    height: 613,
    label: angle.label,
  }));
}

export const SPIN_VIEWS: Record<VehicleAssetSlug, SpinView[]> = {
  "lv-mini-m4": buildSpinViews("lv-mini-m4"),
  "lv-urban-c5": buildSpinViews("lv-urban-c5"),
  "lv-5-suv": buildSpinViews("lv-5-suv"),
  "lv-sport-gt": buildSpinViews("lv-sport-gt"),
  "lv-7-mpv": buildSpinViews("lv-7-mpv"),
  "lv-cargo-v9": buildSpinViews("lv-cargo-v9"),
};

export const REAL_GALLERY_VIEWS: Record<VehicleAssetSlug, RealPhotoView[]> = {
  "lv-sport-gt": [
    { id: "exterior-34", src: `${REAL_DIR}/lv-sport-gt-showroom-1.jpg`, width: 1280, height: 853, label: "Showroom Đỏ Crimson", category: "Ảnh Lạc Việt" },
    { id: "exterior-blue", src: `${REAL_DIR}/lv-sport-gt-showroom-2.jpg`, width: 1280, height: 853, label: "Xanh Sapphire Đô Thị", category: "Ảnh Lạc Việt" },
    { id: "interior", src: `${REAL_DIR}/lv-sport-gt-interior.jpg`, width: 1280, height: 853, label: "Khoang lái Alcantara OLED", category: "Nội thất" },
  ],
  "lv-urban-c5": [
    { id: "exterior-fl", src: `${REAL_DIR}/lv-urban-c5-1.jpg`, width: 1280, height: 853, label: "Góc 3/4 Showroom Sáng", category: "Ảnh Lạc Việt" },
    { id: "exterior-rr", src: `${REAL_DIR}/lv-urban-c5-2.jpg`, width: 1280, height: 853, label: "Đuôi xe & Dải LED Hậu", category: "Ảnh Lạc Việt" },
    { id: "interior", src: `${REAL_DIR}/lv-urban-c5-4.jpg`, width: 1280, height: 853, label: "Khoang lái & Nội thất", category: "Nội thất" },
  ],
  "lv-mini-m4": [
    { id: "turntable", src: `${REAL_DIR}/lv-mini-m4-1.jpg`, width: 1280, height: 853, label: "Ngoại thất Vàng Cát", category: "Ảnh Lạc Việt" },
    { id: "rear-view", src: `${REAL_DIR}/lv-mini-m4-2.jpg`, width: 1280, height: 853, label: "Đuôi xe & Đèn Pixel LED", category: "Ảnh Lạc Việt" },
    { id: "interior", src: `${REAL_DIR}/lv-mini-m4-interior.jpg`, width: 1280, height: 853, label: "Khoang lái Tối Giản", category: "Nội thất" },
  ],
  "lv-5-suv": [
    { id: "show-front", src: `${REAL_DIR}/lv-5-suv-1.jpg`, width: 1280, height: 853, label: "Showroom Xanh Hải Quân", category: "Ảnh Lạc Việt" },
    { id: "show-side", src: `${REAL_DIR}/lv-5-suv-2.jpg`, width: 1280, height: 853, label: "Góc Nghiêng Đèn LED", category: "Ảnh Lạc Việt" },
  ],
  "lv-7-mpv": [
    { id: "showroom-side", src: `${REAL_DIR}/lv-7-mpv-1.jpg`, width: 1280, height: 853, label: "Showroom Xám Titan", category: "Ảnh Lạc Việt" },
    { id: "showroom-rear", src: `${REAL_DIR}/lv-7-mpv-2.jpg`, width: 1280, height: 853, label: "Góc Sau Cỡ Lớn 7 Chỗ", category: "Ảnh Lạc Việt" },
  ],
  "lv-cargo-v9": [
    { id: "silver-showroom", src: `${REAL_DIR}/lv-cargo-v9-1.jpg`, width: 1280, height: 853, label: "Van Điện Bạc Showroom", category: "Ảnh Lạc Việt" },
    { id: "white-panel", src: `${REAL_DIR}/lv-cargo-v9-2.jpg`, width: 1280, height: 853, label: "Khoang Hàng Thùng Kín", category: "Ảnh Lạc Việt" },
  ],
};

export const CAMPAIGN_ASSETS = {
  // `stories` was removed: no component read it since the video got its own poster.
  video: { src: "/assets/videos/ev-intro.mp4", poster: "/assets/videos/ev-intro-poster.webp" },
};

export const HERO_SPORT_GT_IMAGE = `${REAL_DIR}/lv-sport-gt-showroom-1.jpg`;
export const BRAND_MARK_IMAGE = "/assets/cars/ev-brand-mark.webp";
export const CHARGING_MAP_IMAGE = `${CAMPAIGN_DIR}/story-charging.webp`;

export function isVehicleAssetSlug(slug: string): slug is VehicleAssetSlug {
  return slug in EDITORIAL_VEHICLES;
}

/** Excludes the legacy-alias sedan from showroom editorial listings while keeping its route usable. */
export function isShowroomVehicle(slug: string): boolean {
  return slug !== "lv-sedan-s8";
}

export function getEditorialVehicle(slug: string): EditorialMeta | null {
  return isVehicleAssetSlug(slug) ? EDITORIAL_VEHICLES[slug] : null;
}

export function getDisplayVehicleName(slug: string, fallbackName: string): string {
  return getEditorialVehicle(slug)?.displayName ?? fallbackName;
}

export function getDisplayColorName(name?: string | null): string {
  if (!name) return "Mặc định";
  return name.replace(/VinFast/gi, "Lạc Việt");
}

export function getHeroImage(slug: string): HeroImage | null {
  return isVehicleAssetSlug(slug) ? HERO_IMAGES[slug] : null;
}

export function getSpinViews(slug: string): SpinView[] | null {
  return isVehicleAssetSlug(slug) ? SPIN_VIEWS[slug] : null;
}

export function getRealGalleryViews(slug: string): RealPhotoView[] | null {
  return isVehicleAssetSlug(slug) ? REAL_GALLERY_VIEWS[slug] : null;
}

/** Slug-only surfaces (recommendations, CMS grids) do not receive the API's
 * Vehicle.cardImage. Keep these non-editorial entries aligned with the catalog
 * presentation seed so they never fall back to another model or the brand mark. */
const CATALOG_CARD_IMAGES: Record<string, string> = {
  "lv-city-h3": "/assets/cars/studio-4k/lv-city-h3-pearl.webp",
  "lv-sedan-s3": "/assets/cars/studio-4k/lv-sedan-s3-pearl.webp",
  "lv-pickup-p6": "/assets/cars/catalog-32/lv-pickup-p6-titanium.webp",
  "lv-7-prestige": "/assets/cars/studio-4k/lv-7-prestige-pearl.webp",
  "lv-trail-x7": "/assets/cars/covers/cover-trail-x7-1920w.webp",
  "lv-sedan-s8": "/assets/cars/covers/cover-family.webp",
};

export function getCarImage(slug: string): string {
  return getEditorialVehicle(slug)?.cardImage ?? CATALOG_CARD_IMAGES[slug] ?? BRAND_MARK_IMAGE;
}

// Same-model/same-color smaller renditions already shipped in the catalog.
// Keeping these as srcSet candidates lets small screens avoid decoding a 4K
// image without changing the vehicle, paint, or art direction.
const STUDIO_CARD_EQUIVALENTS: Readonly<Record<string, string>> = {
  "/assets/cars/studio-4k/lv-5-suv-pearl.webp": "/assets/cars/catalog-32/lv-5-suv-pearl.webp",
  "/assets/cars/studio-4k/lv-7-prestige-pearl.webp": "/assets/cars/catalog-32/lv-7-prestige-pearl.webp",
  "/assets/cars/studio-4k/lv-cargo-v9-pearl.webp": "/assets/cars/catalog-32/lv-cargo-v9-pearl.webp",
  "/assets/cars/studio-4k/lv-city-h3-pearl.webp": "/assets/cars/catalog-32/lv-city-h3-pearl.webp",
  "/assets/cars/studio-4k/lv-mini-m4-pearl.webp": "/assets/cars/catalog-32/lv-mini-m4-pearl.webp",
  "/assets/cars/studio-4k/lv-sedan-s3-pearl.webp": "/assets/cars/catalog-32/lv-sedan-s3-pearl.webp",
  "/assets/cars/studio-4k/lv-sport-gt-pearl.webp": "/assets/cars/catalog-32/lv-sport-gt-pearl.webp",
  "/assets/cars/studio-4k/lv-urban-c5-pearl.webp": "/assets/cars/catalog-32/lv-urban-c5-pearl.webp",
};

const RESPONSIVE_COVER_BASES = new Set([
  "/assets/cars/covers/cover-offer",
  "/assets/cars/covers/cover-sedan-s3",
  "/assets/cars/covers/cover-prestige",
  "/assets/cars/covers/cover-trail-x7",
  "/assets/cars/covers/cover-warranty",
]);

/** Responsive candidates for local catalog art; remote/unknown URLs stay untouched. */
export function getResponsiveImageSrcSet(src: string): string | undefined {
  const studioSmall = STUDIO_CARD_EQUIVALENTS[src];
  if (studioSmall) return `${studioSmall} 1920w, ${src} 3840w`;

  const suffix = "-1920w.webp";
  if (!src.startsWith("/assets/cars/covers/cover-") || !src.endsWith(suffix)) return undefined;
  const base = src.slice(0, -suffix.length);
  if (!RESPONSIVE_COVER_BASES.has(base)) return undefined;
  return [
    `${base}-960w.webp 960w`,
    `${base}-1280w.webp 1280w`,
    `${src} 1920w`,
    `${base}-2560w.webp 2560w`,
    `${base}-3840w.webp 3840w`,
  ].join(", ");
}

/** Prefer the catalog-owned image when the full Vehicle payload is available;
 * retain the slug mapping for older/partial responses and slug-only surfaces. */
export function getVehicleCardImage(vehicle: {
  slug: string;
  cardImage?: string | null;
  heroImage?: string | null;
  gallery?: ReadonlyArray<{ src: string }> | null;
}): string {
  const candidates = [vehicle.cardImage, vehicle.gallery?.[0]?.src, vehicle.heroImage];
  const catalogImage = candidates.find((value) => Boolean(value?.trim()));
  return catalogImage?.trim() || getCarImage(vehicle.slug);
}

/**
 * Homepage-only art direction: give each model a distinct catalog color while
 * leaving the API, detail pages and configurator untouched. Files under
 * color-illustrations are derived from the same model's pearl catalog frame;
 * the storefront labels them as illustrations rather than official paint photos.
 * Models without an override retain the catalog-owned image and its fallback.
 */
const SHOWCASE_CARD_IMAGES: Readonly<Record<string, string>> = {
  "lv-7-prestige": "/assets/cars/color-illustrations/lv-7-prestige-indigo.webp",
  "lv-pickup-p6": "/assets/cars/catalog-32/lv-pickup-p6-black.webp",
  "lv-sedan-s3": "/assets/cars/color-illustrations/lv-sedan-s3-obsidian.webp",
  "lv-city-h3": "/assets/cars/color-illustrations/lv-city-h3-yellow.webp",
  "lv-cargo-v9": "/assets/cars/color-illustrations/lv-cargo-v9-industrial-gray.webp",
  "lv-sport-gt": "/assets/cars/color-illustrations/lv-sport-gt-crimson-red.webp",
  "lv-5-suv": "/assets/cars/color-illustrations/lv-5-suv-crimson-red.webp",
  "lv-urban-c5": "/assets/cars/color-illustrations/lv-urban-c5-emerald.webp",
  "lv-mini-m4": "/assets/cars/color-illustrations/lv-mini-m4-champagne.webp",
};

export function getShowcaseCarImage(vehicle: {
  slug: string;
  cardImage?: string | null;
  heroImage?: string | null;
  gallery?: ReadonlyArray<{ src: string }> | null;
}): string {
  const catalogImage = vehicle.cardImage || vehicle.heroImage || "";
  return SHOWCASE_CARD_IMAGES[vehicle.slug] ?? catalogImage;
}

export function getHeroBannerImage(slug: string): string {
  return getEditorialVehicle(slug)?.heroDarkBanner ?? HERO_SPORT_GT_IMAGE;
}
