// Local storefront media for the VinFast lineup. The six mapped models ship
// with full local assets; other slugs fall back to VF 7 art. No remote URLs
// are used for the mapped models.

export type VehicleAssetSlug = "vf-3" | "vf-5-plus" | "vf-6" | "vf-7" | "vf-9" | "vf-cargo";

export type ImageAsset = {
  src: string;
  width: number;
  height: number;
};

export type HeroImage = ImageAsset & { alt: string };

export type SpinView = ImageAsset & { label: string };

const HERO_DIR = "/assets/cars/hero-transparent";
const SPIN_DIR = "/assets/cars/spin-dark";
const CAMPAIGN_DIR = "/assets/cars/campaign";

export const HERO_IMAGES: Record<VehicleAssetSlug, HeroImage> = {
  "vf-3": { src: `${HERO_DIR}/vf-3.webp`, width: 1206, height: 548, alt: "VinFast VF 3" },
  "vf-5-plus": { src: `${HERO_DIR}/vf-5-plus.webp`, width: 1267, height: 473, alt: "VinFast VF 5 Plus" },
  "vf-6": { src: `${HERO_DIR}/vf-6.webp`, width: 1248, height: 501, alt: "VinFast VF 6" },
  "vf-7": { src: `${HERO_DIR}/vf-7.webp`, width: 1280, height: 424, alt: "VinFast VF 7" },
  "vf-9": { src: `${HERO_DIR}/vf-9.webp`, width: 1261, height: 491, alt: "VinFast VF 9" },
  "vf-cargo": { src: `${HERO_DIR}/vf-cargo.webp`, width: 1280, height: 705, alt: "VinFast VF Cargo" },
};

const SPIN_ANGLES = [
  { suffix: "left", label: "Bên trái" },
  { suffix: "34left", label: "3/4 trái" },
  { suffix: "34right", label: "3/4 phải" },
  { suffix: "right", label: "Bên phải" },
] as const;

function buildSpinViews(slug: VehicleAssetSlug): SpinView[] {
  return SPIN_ANGLES.map((angle) => ({
    src: `${SPIN_DIR}/${slug}-${angle.suffix}.webp`,
    width: 1100,
    height: 613,
    label: `Góc nhìn ${angle.label}`,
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

export type CampaignStoryImage = ImageAsset & { alt: string };

export type CampaignAssets = {
  stories: {
    charging: CampaignStoryImage;
    detail: CampaignStoryImage;
    motion: CampaignStoryImage;
  };
  video: { src: string; poster: string };
};

export const CAMPAIGN_ASSETS: CampaignAssets = {
  stories: {
    charging: { src: `${CAMPAIGN_DIR}/story-charging.webp`, width: 1000, height: 746, alt: "Trạm sạc VinFast cho xe điện" },
    detail: { src: `${CAMPAIGN_DIR}/story-detail.webp`, width: 1000, height: 746, alt: "Chi tiết thiết kế xe điện VinFast" },
    motion: { src: `${CAMPAIGN_DIR}/story-motion.webp`, width: 1000, height: 746, alt: "Xe điện VinFast đang lăn bánh" },
  },
  video: { src: "/assets/videos/ev-intro.mp4", poster: `${CAMPAIGN_DIR}/story-motion.webp` },
};

const FALLBACK_IMAGE = HERO_IMAGES["vf-7"];

// Backward-compatible card image map. vf-8 / nova-v8 have no local art yet, so
// they resolve to the VF 7 cutout instead of a remote URL.
export const CAR_IMAGES: Record<string, string> = {
  "vf-3": HERO_IMAGES["vf-3"].src,
  "vf-5-plus": HERO_IMAGES["vf-5-plus"].src,
  "vf-6": HERO_IMAGES["vf-6"].src,
  "vf-7": HERO_IMAGES["vf-7"].src,
  "vf-8": FALLBACK_IMAGE.src,
  "vf-9": HERO_IMAGES["vf-9"].src,
  "nova-v8": FALLBACK_IMAGE.src,
  "vf-cargo": HERO_IMAGES["vf-cargo"].src,
};

export const HERO_VF7_IMAGE = "/assets/cars/vf-7-hero-dark.webp";

// Charging network map only: no local replacement exists yet, and this asset is
// not one of the six mapped model images.
export const VGREEN_MAP_IMAGE =
  "https://lh3.googleusercontent.com/aida-public/AB6AXuDJfK84haKqRL67MGdR1tVcnaWpgy82gc--RJu9Cx2v66Inqv4BKQFYoD4ZmjVyrfw-ojSqjvP7x5uk65Rv06ymBKfao-RN_EQjFjnKtroFoal-RqoyKNPRoUVjt_ODrBl8R48-ArCo-CgkVLt6X8VN8zHXg5-SiSyxDoziIpju-Fo-GTYSC8HL9I74Bb3hwnJ0POmzbNwgueCtwvB-3sh7VgT4jG-DYiSAmC1nh5nwkLLrDTzxkT4px1hopoLwq3wFm894taUBRFM";

export function isVehicleAssetSlug(slug: string): slug is VehicleAssetSlug {
  return slug in HERO_IMAGES;
}

export function getHeroImage(slug: string): HeroImage | null {
  return isVehicleAssetSlug(slug) ? HERO_IMAGES[slug] : null;
}

export function getSpinViews(slug: string): SpinView[] | null {
  return isVehicleAssetSlug(slug) ? SPIN_VIEWS[slug] : null;
}

export function getCarImage(slug: string): string {
  return CAR_IMAGES[slug] || FALLBACK_IMAGE.src;
}
