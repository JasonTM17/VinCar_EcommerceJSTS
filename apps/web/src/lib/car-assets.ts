// Local media & editorial showcase metadata aligned with the Lạc Việt EV design.
// Database slugs remain stable across API/E2E contracts while storefront views render
// local .webp studio cards, transparent hero posters, dark 360 turntable views, and story frames.

export type VehicleAssetSlug = "vf-7" | "vf-5-plus" | "vf-3" | "vf-6" | "vf-9" | "vf-cargo";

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

export const EDITORIAL_VEHICLES: Record<VehicleAssetSlug, EditorialMeta> = {
  "vf-7": {
    slug: "vf-7",
    displayName: "Lạc Việt LV-Sport GT",
    posterTitle: "SPORT GT",
    posterCategoryLabel: "Sport Coupe",
    posterSummary: "Coupe điện thể thao, tăng tốc dữ dội.",
    bgColor: "#7A1519",
    bgColorDark: "#2A0A0C",
    passengerCapacity: 2,
    payloadKg: 220,
    accelerationSec: "3,1 s",
    powerHp: 450,
    rangeKm: 540,
    cardImage: "/assets/cars/lv-sport-gt.webp",
    heroTransparent: `${HERO_DIR}/vf-7.webp`,
    heroDarkBanner: "/assets/cars/vf-7-hero-dark.webp",
  },
  "vf-5-plus": {
    slug: "vf-5-plus",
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
    heroTransparent: `${HERO_DIR}/vf-5-plus.webp`,
    heroDarkBanner: `${SPIN_DIR}/vf-5-plus-34right.webp`,
  },
  "vf-3": {
    slug: "vf-3",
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
    heroTransparent: `${HERO_DIR}/vf-3.webp`,
    heroDarkBanner: `${SPIN_DIR}/vf-3-34right.webp`,
  },
  "vf-6": {
    slug: "vf-6",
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
    heroTransparent: `${HERO_DIR}/vf-6.webp`,
    heroDarkBanner: `${SPIN_DIR}/vf-6-34right.webp`,
  },
  "vf-9": {
    slug: "vf-9",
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
    heroTransparent: `${HERO_DIR}/vf-9.webp`,
    heroDarkBanner: `${SPIN_DIR}/vf-9-34right.webp`,
  },
  "vf-cargo": {
    slug: "vf-cargo",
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
    heroTransparent: `${HERO_DIR}/vf-cargo.webp`,
    heroDarkBanner: `${SPIN_DIR}/vf-cargo-34right.webp`,
  },
};

export const FLAGSHIP_SLUGS: VehicleAssetSlug[] = [
  "vf-7",
  "vf-5-plus",
  "vf-3",
  "vf-6",
  "vf-9",
  "vf-cargo",
];

export const HERO_IMAGES: Record<VehicleAssetSlug, HeroImage> = {
  "vf-3": { src: EDITORIAL_VEHICLES["vf-3"].heroTransparent, width: 1206, height: 548, alt: EDITORIAL_VEHICLES["vf-3"].displayName },
  "vf-5-plus": { src: EDITORIAL_VEHICLES["vf-5-plus"].heroTransparent, width: 1267, height: 473, alt: EDITORIAL_VEHICLES["vf-5-plus"].displayName },
  "vf-6": { src: EDITORIAL_VEHICLES["vf-6"].heroTransparent, width: 1248, height: 501, alt: EDITORIAL_VEHICLES["vf-6"].displayName },
  "vf-7": { src: EDITORIAL_VEHICLES["vf-7"].heroTransparent, width: 1280, height: 424, alt: EDITORIAL_VEHICLES["vf-7"].displayName },
  "vf-9": { src: EDITORIAL_VEHICLES["vf-9"].heroTransparent, width: 1261, height: 491, alt: EDITORIAL_VEHICLES["vf-9"].displayName },
  "vf-cargo": { src: EDITORIAL_VEHICLES["vf-cargo"].heroTransparent, width: 1280, height: 705, alt: EDITORIAL_VEHICLES["vf-cargo"].displayName },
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
  "vf-3": buildSpinViews("vf-3"),
  "vf-5-plus": buildSpinViews("vf-5-plus"),
  "vf-6": buildSpinViews("vf-6"),
  "vf-7": buildSpinViews("vf-7"),
  "vf-9": buildSpinViews("vf-9"),
  "vf-cargo": buildSpinViews("vf-cargo"),
};

const REAL_DIR = "/assets/cars/real";

export const REAL_GALLERY_VIEWS: Record<VehicleAssetSlug, RealPhotoView[]> = {
  "vf-7": [
    { id: "exterior-34", src: `${REAL_DIR}/vf-7-showroom-1.jpg`, width: 1280, height: 960, label: "Ngoại thất Showroom", category: "Ảnh thực tế" },
    { id: "exterior-blue", src: `${REAL_DIR}/vf-7-showroom-2.jpg`, width: 1280, height: 823, label: "Góc 3/4 Phải", category: "Ảnh thực tế" },
    { id: "front-led", src: `${REAL_DIR}/vf-7-front.jpg`, width: 1280, height: 960, label: "Đầu xe & Dải LED V", category: "Ảnh thực tế" },
    { id: "interior", src: `${REAL_DIR}/vf-7-interior.jpg`, width: 1280, height: 853, label: "Khoang lái & Màn hình", category: "Nội thất" },
  ],
  "vf-5-plus": [
    { id: "exterior-fl", src: `${REAL_DIR}/vf-5-plus-1.jpg`, width: 1280, height: 823, label: "Góc 3/4 Trước Trái", category: "Ảnh thực tế" },
    { id: "exterior-rr", src: `${REAL_DIR}/vf-5-plus-2.jpg`, width: 1280, height: 823, label: "Đuôi xe & Đèn hậu", category: "Ảnh thực tế" },
    { id: "crimson-fl", src: `${REAL_DIR}/vf-5-plus-3.jpg`, width: 1280, height: 960, label: "Phiên bản Đỏ Crimson", category: "Ảnh thực tế" },
    { id: "crimson-rl", src: `${REAL_DIR}/vf-5-plus-4.jpg`, width: 1280, height: 960, label: "Góc Sau Crimson", category: "Ảnh thực tế" },
  ],
  "vf-3": [
    { id: "turntable", src: `${REAL_DIR}/vf-3-1.jpg`, width: 1280, height: 960, label: "Ngoại thất Showroom", category: "Ảnh thực tế" },
    { id: "rear-view", src: `${REAL_DIR}/vf-3-2.jpg`, width: 1280, height: 960, label: "Đuôi xe & Vòm bánh", category: "Ảnh thực tế" },
    { id: "yellow-edition", src: `${REAL_DIR}/vf-3-3.jpg`, width: 1280, height: 1102, label: "Bản Vàng Nóc Trắng", category: "Ảnh thực tế" },
    { id: "interior", src: `${REAL_DIR}/vf-3-interior.jpg`, width: 1280, height: 960, label: "Vô lăng & Bảng táp-lô", category: "Nội thất" },
  ],
  "vf-6": [
    { id: "show-front", src: `${REAL_DIR}/vf-6-1.jpg`, width: 1280, height: 823, label: "Sân khấu Triển lãm", category: "Ảnh thực tế" },
    { id: "show-side", src: `${REAL_DIR}/vf-6-2.jpg`, width: 1280, height: 823, label: "Góc Nghiêng Đèn LED", category: "Ảnh thực tế" },
    { id: "emerald", src: `${REAL_DIR}/vf-6-3.jpg`, width: 1280, height: 853, label: "Bản Xanh Emerald", category: "Ảnh thực tế" },
    { id: "interior", src: `${REAL_DIR}/vf-6-interior.jpg`, width: 1280, height: 960, label: "Nội thất Da Cao Cấp", category: "Nội thất" },
  ],
  "vf-9": [
    { id: "showroom-side", src: `${REAL_DIR}/vf-9-1.jpg`, width: 1280, height: 960, label: "Showroom Trưng bày", category: "Ảnh thực tế" },
    { id: "showroom-rear", src: `${REAL_DIR}/vf-9-2.jpg`, width: 1280, height: 960, label: "Cụm Đèn Hậu Full-LED", category: "Ảnh thực tế" },
    { id: "obsidian-34", src: `${REAL_DIR}/vf-9-3.jpg`, width: 1280, height: 800, label: "Bản Đen Bóng Đầu Xe", category: "Ảnh thực tế" },
    { id: "emerald-rear", src: `${REAL_DIR}/vf-9-4.jpg`, width: 1280, height: 880, label: "Góc Sau Cỡ Lớn 7 Chỗ", category: "Ảnh thực tế" },
  ],
  "vf-cargo": [
    { id: "silver-showroom", src: `${REAL_DIR}/vf-cargo-1.jpg`, width: 1280, height: 960, label: "Van Điện Bạc Showroom", category: "Ảnh thực tế" },
    { id: "white-panel", src: `${REAL_DIR}/vf-cargo-2.jpg`, width: 1280, height: 736, label: "Khoang Hàng Thùng Kín", category: "Ảnh thực tế" },
    { id: "expo-floor", src: `${REAL_DIR}/vf-cargo-3.jpg`, width: 1280, height: 960, label: "Đội Xe Vận Tải Đô Thị", category: "Ảnh thực tế" },
    { id: "commercial-ev", src: `${REAL_DIR}/vf-cargo-4.jpg`, width: 1280, height: 960, label: "Phiên Bản Thương Mại", category: "Ảnh thực tế" },
  ],
};

export const CAMPAIGN_ASSETS = {
  stories: {
    charging: { src: `${CAMPAIGN_DIR}/story-charging.webp`, width: 1000, height: 746, alt: "Trạm sạc nhanh VIETCHARGE 250kW" },
    detail: { src: `${CAMPAIGN_DIR}/story-detail.webp`, width: 1000, height: 746, alt: "Chi tiết khí động học Lạc Việt EV" },
    motion: { src: `${CAMPAIGN_DIR}/story-motion.webp`, width: 1000, height: 746, alt: "Lạc Việt EV vận hành trên đường trường" },
  },
  video: { src: "/assets/videos/ev-intro.mp4", poster: `${CAMPAIGN_DIR}/story-motion.webp` },
};

export const HERO_VF7_IMAGE = "/assets/cars/vf-7-hero-dark.webp";
export const BRAND_MARK_IMAGE = "/assets/cars/ev-brand-mark.webp";
export const VGREEN_MAP_IMAGE = `${CAMPAIGN_DIR}/story-charging.webp`;

export function isVehicleAssetSlug(slug: string): slug is VehicleAssetSlug {
  return slug in EDITORIAL_VEHICLES;
}

/** Excludes test fixture / legacy aliases from showroom editorial listings while keeping routes usable. */
export function isShowroomVehicle(slug: string): boolean {
  return slug !== "nova-v8" && slug !== "vf-8";
}

export function getEditorialVehicle(slug: string): EditorialMeta | null {
  return isVehicleAssetSlug(slug) ? EDITORIAL_VEHICLES[slug] : null;
}

export function getDisplayVehicleName(slug: string, fallbackName: string): string {
  return getEditorialVehicle(slug)?.displayName ?? fallbackName;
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

export function getCarImage(slug: string): string {
  return getEditorialVehicle(slug)?.cardImage ?? EDITORIAL_VEHICLES["vf-7"].cardImage;
}

export function getHeroBannerImage(slug: string): string {
  return getEditorialVehicle(slug)?.heroDarkBanner ?? HERO_VF7_IMAGE;
}
