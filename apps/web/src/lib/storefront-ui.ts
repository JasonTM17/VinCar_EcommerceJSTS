import { getCarImage, getHeroBannerImage, isShowroomVehicle } from "./car-assets.ts";
import { getShowcaseCardImage, getShowcaseColorImage } from "./showcase-images.ts";
import { formatVND } from "./formatters.ts";

export const THEME_STORAGE_KEY = "lv-theme-mode";

export const NAV_DESTINATIONS = [
  { id: "san-pham", label: "Sản phẩm" },
  { id: "cong-nghe", label: "Công nghệ" },
  { id: "dich-vu", label: "Dịch vụ" },
  { id: "tin-tuc", label: "Tin tức & Khuyến mãi" },
  { id: "ve-lac-viet", label: "Về Lạc Việt EV" },
] as const;

export type NavId = (typeof NAV_DESTINATIONS)[number]["id"];

/** Labels the homepage must contain, in this order. */
export const NAV_LABELS = ["Sản phẩm", "Công nghệ", "Dịch vụ", "Tin tức", "Về Lạc Việt"] as const;

export const HEADER_TOOLS = [
  { id: "intro-film", label: "Phim giới thiệu" },
  { id: "vr-showroom", label: "Showroom VR" },
  { id: "compare", label: "So sánh xe" },
  { id: "cost-estimator", label: "Ước tính chi phí" },
  { id: "showrooms", label: "Showroom" },
  { id: "test-drive", label: "Đăng ký lái thử" },
  { id: "search", label: "Tìm kiếm" },
  { id: "product-detail", label: "Chi tiết sản phẩm" },
  { id: "tech-detail", label: "Chi tiết công nghệ" },
] as const;

export type ToolId = (typeof HEADER_TOOLS)[number]["id"];

export const SHOWCASE_SEGMENTS = [
  { id: "do-thi", label: "Đô thị" },
  { id: "pho-thong", label: "Phổ thông" },
  { id: "gia-dinh", label: "Gia đình" },
  { id: "hieu-nang", label: "Hiệu năng" },
  { id: "doanh-nghiep", label: "Doanh nghiệp" },
] as const;

export type ShowcaseTab = "all" | "popular" | "fresh" | "offer";
export type ShowcaseSort = "featured" | "price-asc" | "price-desc" | "range";

const cover = (name: string) => ({
  image: `/assets/cars/covers/cover-${name}-1920w.webp`,
  srcSet: [
    `/assets/cars/covers/cover-${name}-960w.webp 960w`,
    `/assets/cars/covers/cover-${name}-1280w.webp 1280w`,
    `/assets/cars/covers/cover-${name}-1920w.webp 1920w`,
    `/assets/cars/covers/cover-${name}-2560w.webp 2560w`,
    `/assets/cars/covers/cover-${name}-3840w.webp 3840w`,
  ].join(", "),
});

export const HERO_CAMPAIGNS = [
  {
    id: "offer",
    tabLabel: "Ưu đãi năm mới",
    vehicleSlug: "lv-urban-c5",
    tone: "dark" as const,
    ...cover("offer"),
    alt: "Lạc Việt EV — Ưu đãi năm mới",
    eyebrow: "ƯU ĐÃI NĂM MỚI",
    headline: "Ưu Đãi Năm Mới",
    // Never state a discount percentage here: the live Promotion rows decide
    // the real value per model, and this slide ships in a public bundle.
    subtitle: "Ưu đãi năm mới theo từng mẫu xe Lạc Việt EV",
    primaryLabel: "Khám phá ưu đãi",
    primaryTool: "product-detail" as ToolId,
  },
  {
    id: "sedan-s3",
    tabLabel: "LV-Sedan S3",
    vehicleSlug: "lv-sedan-s3",
    tone: "light" as const,
    ...cover("sedan-s3"),
    alt: "Lạc Việt LV-Sedan S3 — Cabin thông minh với màn hình trung tâm 15,6 inch",
    eyebrow: "RA MẮT",
    headline: "LV-SEDAN S3",
    subtitle: "Màn hình trung tâm 15,6 inch · Trợ lý AI tiếng Việt · Sạc 10–80% trong 24 phút",
    primaryLabel: "Khám phá LV-Sedan S3",
    primaryTool: "product-detail" as ToolId,
  },
  {
    id: "prestige",
    tabLabel: "LV-7 Prestige",
    vehicleSlug: "lv-7-prestige",
    tone: "dark" as const,
    ...cover("prestige"),
    alt: "Lạc Việt LV-7 Prestige — Khoang thương gia 6 và 7 chỗ",
    eyebrow: "LV-7 PRESTIGE",
    headline: "Sáu chỗ hay bảy chỗ, đều sang trọng",
    subtitle: "Chuyên cơ mặt đất cho gia đình đa thế hệ — trần kính toàn cảnh, ghế da kem cao cấp.",
    primaryLabel: "Khám phá LV-7 Prestige",
    primaryTool: "product-detail" as ToolId,
  },
  {
    id: "trail-x7",
    tabLabel: "LV-Trail X7",
    vehicleSlug: "lv-trail-x7",
    tone: "dark" as const,
    ...cover("trail-x7"),
    alt: "Lạc Việt LV-Trail X7 — SUV điện 4x4",
    eyebrow: "LV-TRAIL X7 · 4X4 THUẦN ĐIỆN",
    headline: "LV-TRAIL X7",
    subtitle: "Ba khóa vi sai · Gầm cao 260 mm · Lội nước 800 mm",
    primaryLabel: "Khám phá LV-Trail X7",
    primaryTool: "product-detail" as ToolId,
  },
  {
    id: "warranty",
    tabLabel: "Bảo vệ hành trình",
    vehicleSlug: "lv-sport-gt",
    tone: "dark" as const,
    ...cover("warranty"),
    alt: "Lạc Việt LV-Sport GT — Bảo vệ mọi hành trình",
    eyebrow: "CAM KẾT AN TÂM TOÀN DIỆN",
    headline: "BẢO VỆ MỌI HÀNH TRÌNH",
    subtitle: "Bảo hành pin 10 năm · Cứu hộ 24/7 · Sạc VIETCHARGE toàn quốc",
    primaryLabel: "Xem chính sách bảo hành",
    primaryHref: "/cms/chinh-sach-bao-hanh",
  },
] as const;

export const HERO_CAMPAIGN_IDS = HERO_CAMPAIGNS.map((campaign) => campaign.id);

export const TECHNOLOGIES = [
  {
    id: "tech-lv-power",
    label: "Pin & sạc",
    summary: "Pin LFP/NMC theo phiên bản, sạc AC tại nhà và sạc nhanh DC trên mạng VIETCHARGE.",
    description:
      "Hệ thống pin được thiết kế theo phiên bản xe — bản Tiêu chuẩn cho nhu cầu đô thị, bản Mở rộng cho hành trình xa. Chủ xe có thể mua đứt pin hoặc thuê pin theo tháng để giảm giá xe ban đầu, đồng thời sạc tại nhà bằng AC hay sạc nhanh DC tại mạng VIETCHARGE toàn quốc.",
    highlights: [
      "Gói thuê pin Tiêu chuẩn 1,9 triệu đồng/tháng — giảm 120 triệu giá xe, tầm hoạt động đến 350 km",
      "Gói thuê pin Mở rộng 2,9 triệu đồng/tháng — giảm 180 triệu giá xe, tầm hoạt động 351–500 km",
      "Gói thuê pin Cao cấp 3,9 triệu đồng/tháng — giảm 240 triệu giá xe, tầm hoạt động trên 500 km",
      "Sạc AC tại nhà qua bộ sạc treo tường, sạc nhanh DC tại trạm VIETCHARGE",
      "Chi phí vận hành chỉ khoảng 8–21 kWh/100 km tùy mẫu — rẻ hơn nhiều so với xăng",
      "Bảo hành pin dài hạn theo chính sách hậu mãi của Lạc Việt EV",
    ],
  },
  {
    id: "tech-lv-safe-sense",
    label: "An toàn chủ động",
    summary: "Hỗ trợ phanh khẩn cấp, giữ làn và giám sát điểm mù trên các bản có gói ADAS.",
    description:
      "Các bản trang bị gói hỗ trợ người lái chủ động giúp giảm rủi ro va chạm trong đô thị lẫn đường trường. Hệ thống cảnh báo sớm và can thiệp khi cần thiết, đồng thời giữ trải nghiệm lái tự nhiên — người lái luôn là trung tâm kiểm soát.",
    highlights: [
      "Hỗ trợ phanh khẩn cấp khi phát hiện nguy cơ va chạm phía trước",
      "Cảnh báo và hỗ trợ giữ làn đường trên hành trình dài",
      "Giám sát điểm mù hai bên thân xe khi chuyển làn",
      "Trang bị theo phiên bản — kiểm tra trang chi tiết từng mẫu xe trước khi chốt cấu hình",
    ],
  },
  {
    id: "tech-lv-platform",
    label: "Nền tảng xe",
    summary: "Khung gầm thuần điện, trọng tâm thấp và khoang pin đặt giữa sàn.",
    description:
      "Toàn bộ dải xe được phát triển trên nền tảng thuần điện thay vì cải tiến từ khung gầm xe xăng. Pin đặt giữa sàn giúp trọng tâm thấp và phân bố đều hai trục, mang lại cảm giác lái đầm, cabin yên tĩnh và không gian nội thất tối ưu.",
    highlights: [
      "Trọng tâm thấp nhờ khoang pin giữa sàn — vào cua ổn định hơn",
      "Không gian cabin thoáng nhờ sàn phẳng, không hầm truyền động",
      "Kết cấu thuần điện tối ưu cho độ cứng khung xe và an toàn va chạm",
      "Vận hành êm — không rung tiếng ồn động cơ đốt trong",
    ],
  },
  {
    id: "tech-lv-assistant",
    label: "Trợ lý thông minh",
    summary: "Điều khiển bằng tiếng Việt cho điều hòa, dẫn đường và lịch lái thử.",
    description:
      "Trợ lý ảo của Lạc Việt EV hiểu tiếng Việt tự nhiên và được nối thẳng vào kho tri thức chính thức của hãng — câu trả lời luôn kèm nguồn tham chiếu. Trên showroom.lacviet-ev, trợ lý tư vấn mẫu xe phù hợp, giải thích thuê pin và trả góp, hướng dẫn đặt cọc và hỗ trợ đặt lịch lái thử.",
    highlights: [
      "Trả lời theo tri thức chính thức của hãng kèm trích dẫn nguồn — không phán đoán mò",
      "Tư vấn mẫu xe theo nhu cầu: gia đình, đô thị, doanh nghiệp hay hiệu năng",
      "Giải thích chi tiết gói thuê pin, trả góp và chính sách đổi xe cũ",
      "Hỗ trợ đặt lịch lái thử và tìm showroom gần nhất ngay trong khung chat",
      "Hoạt động 24/7 — thử ngay bằng nút chat ở góc màn hình",
    ],
  },
] as const;

export type CatalogTrim = {
  id?: string;
  name: string;
  basePriceVnd: string;
  rangeKm: number;
  batteryKwh?: string | null;
  powerHp?: number | null;
  accelLabel?: string | null;
  colors: Array<{
    id?: string;
    name: string;
    hex: string;
    surchargeVnd: string;
    imageUrl?: string | null;
  }>;
};

export type CatalogVehicle = {
  id?: string;
  name: string;
  slug: string;
  status?: string;
  category?: string;
  seats?: number;
  powertrain?: string;
  segment?: string | null;
  bodyStyle?: string | null;
  cardImage?: string | null;
  heroImage?: string | null;
  gallery?: Array<{ src: string; label: string }> | null;
  specGroups?: Array<{ title: string; rows: Array<{ label: string; value: string }> }> | null;
  listing?: { popular?: boolean; fresh?: boolean; offer?: boolean } | null;
  trims: CatalogTrim[];
};

export type ShowcaseCard = {
  slug: string;
  name: string;
  segment: string;
  bodyStyle: string;
  image: string;
  priceVnd: string;
  priceLabel: string;
  rangeKm: number;
  seats: number;
  powerHp: number | null;
  popular: boolean;
  fresh: boolean;
  offer: boolean;
  colors: Array<{ name: string; hex: string; imageUrl?: string | null }>;
};

export type OverlayState = {
  menuId: NavId | null;
  dialogId: ToolId | null;
  narrowOpen: boolean;
  scrollLocked: boolean;
};

export type ToolContext = {
  modelSlug: string | null;
  techId: string | null;
  compareSlugs: string[];
  costTab: "finance";
};

/** vi-VN display label for stored powertrain machine values. Unknown values
 * pass through verbatim so future hybrid/range-extended entries stay readable. */
export function powertrainLabelVi(value: string | null | undefined): string {
  if (!value) return "—";
  const key = value.trim().toLowerCase();
  const map: Record<string, string> = {
    electric: "Điện",
    ev: "Điện",
    bev: "Điện thuần điện",
    hybrid: "Hybrid",
    "plug-in hybrid": "Hybrid cắm sạc",
    phev: "Hybrid cắm sạc",
  };
  return map[key] ?? value;
}

export function closedOverlay(): OverlayState {
  return { menuId: null, dialogId: null, narrowOpen: false, scrollLocked: false };
}

export function openMenu(state: OverlayState, menuId: NavId): OverlayState {
  const next = state.menuId === menuId ? null : menuId;
  // On mobile a mega panel replaces the narrow list instead of stacking under
  // it while body scroll is locked.
  return { menuId: next, dialogId: null, narrowOpen: false, scrollLocked: next !== null };
}

export function toggleNarrow(state: OverlayState): OverlayState {
  const narrowOpen = !state.narrowOpen;
  return {
    menuId: null,
    dialogId: null,
    narrowOpen,
    scrollLocked: narrowOpen,
  };
}

export function openDialog(dialogId: ToolId): OverlayState {
  return { menuId: null, dialogId, narrowOpen: false, scrollLocked: true };
}

export function dismissOverlays(): OverlayState {
  return closedOverlay();
}

export function applyScrollLock(locked: boolean, target?: { style: { overflow: string }; dataset?: { scrollLock?: string } }) {
  const node = target ?? (typeof document !== "undefined" ? document.body : undefined);
  if (!node) return;
  node.style.overflow = locked ? "hidden" : "";
  if (node.dataset) {
    if (locked) node.dataset.scrollLock = "true";
    else delete node.dataset.scrollLock;
  }
}

export function themeFromStorage(value: string | null): "light" | "dark" {
  return value === "dark" ? "dark" : "light";
}

export function countUpValue(current: number, target: number, reducedMotion: boolean): number {
  if (!Number.isFinite(target) || target <= 0) return 0;
  if (reducedMotion) return target;
  if (current >= target) return target;
  const step = Math.max(1, Math.ceil((target - current) / 10));
  return Math.min(target, current + step);
}

export function lowestPriceVnd(trims: Array<{ basePriceVnd: string }>): string | null {
  const prices = trims.map((trim) => trim.basePriceVnd).filter((price) => /^\d+$/.test(price));
  if (prices.length === 0) return null;
  return prices.reduce((min, price) => (BigInt(price) < BigInt(min) ? price : min));
}

export function toShowcaseCard(vehicle: CatalogVehicle): ShowcaseCard | null {
  if (!isShowroomVehicle(vehicle.slug)) return null;
  if (vehicle.status && vehicle.status !== "PUBLISHED") return null;
  const priceVnd = lowestPriceVnd(vehicle.trims);
  if (!priceVnd) return null;
  const pricedTrim = vehicle.trims.find((trim) => trim.basePriceVnd === priceVnd);
  const rangeKm = vehicle.trims.reduce((max, trim) => Math.max(max, trim.rangeKm || 0), 0);
  return {
    slug: vehicle.slug,
    name: vehicle.name,
    segment: vehicle.segment || "khac",
    bodyStyle: vehicle.bodyStyle || vehicle.category || "",
    image: getShowcaseCardImage(vehicle.slug) ?? (vehicle.cardImage || vehicle.heroImage || ""),
    priceVnd,
    priceLabel: formatVND(priceVnd),
    rangeKm,
    seats: vehicle.seats ?? 0,
    powerHp: pricedTrim?.powerHp ?? null,
    popular: Boolean(vehicle.listing?.popular),
    fresh: Boolean(vehicle.listing?.fresh),
    offer: Boolean(vehicle.listing?.offer),
    colors: showcaseColors(vehicle.trims, vehicle.slug),
  };
}

function showcaseColors(trims: CatalogTrim[], slug: string): Array<{ name: string; hex: string; imageUrl?: string | null }> {
  const seen = new Set<string>();
  const colors: Array<{ name: string; hex: string; imageUrl?: string | null }> = [];
  for (const trim of trims) {
    for (const color of trim.colors ?? []) {
      const hex = color.hex?.trim();
      if (!hex || seen.has(hex.toLowerCase())) continue;
      seen.add(hex.toLowerCase());
      colors.push({
        name: color.name,
        hex,
        imageUrl: getShowcaseColorImage(slug, color),
      });
      if (colors.length === 5) return colors;
    }
  }
  return colors;
}

export const COMPARE_LIMIT = 3;

export function toggleComparePick(current: readonly string[], slug: string, limit = COMPARE_LIMIT): string[] {
  if (current.includes(slug)) return current.filter((item) => item !== slug);
  if (current.length >= limit) return [...current];
  return [...current, slug];
}

export type CompareFact = {
  id: string;
  label: string;
  values: string[];
  /** Index of the stronger catalog value. Null when the row is a tie or not comparable. */
  leadIndex: number | null;
};

export function compareFacts(cards: readonly ShowcaseCard[]): CompareFact[] {
  if (cards.length === 0) return [];
  const priceLead = leadIndex(cards.map((card) => card.priceVnd), "low");
  const rangeLead = leadIndex(cards.map((card) => String(card.rangeKm)), "high");
  const seatLead = leadIndex(cards.map((card) => String(card.seats)), "high");
  const powerValues = cards.map((card) => (card.powerHp != null ? String(card.powerHp) : ""));
  return [
    { id: "price", label: "Giá từ", values: cards.map((card) => card.priceLabel), leadIndex: priceLead },
    { id: "range", label: "Tầm hoạt động", values: cards.map((card) => `${card.rangeKm} km`), leadIndex: rangeLead },
    { id: "seats", label: "Số chỗ", values: cards.map((card) => `${card.seats} chỗ`), leadIndex: seatLead },
    {
      id: "power",
      label: "Công suất",
      values: powerValues.map((value) => (value ? `${value} HP` : "—")),
      leadIndex: leadIndex(powerValues, "high"),
    },
    { id: "body", label: "Kiểu dáng", values: cards.map((card) => card.bodyStyle || "—"), leadIndex: null },
  ];
}

function leadIndex(values: readonly string[], direction: "low" | "high"): number | null {
  const numbers = values.map((value) => (/^\d+$/.test(value) ? BigInt(value) : null));
  const present = numbers.filter((value): value is bigint => value !== null);
  if (present.length < 2) return null;
  const best = present.reduce((winner, value) => (direction === "low" ? (value < winner ? value : winner) : value > winner ? value : winner));
  const winners = numbers.flatMap((value, index) => (value === best ? [index] : []));
  return winners.length === 1 ? winners[0] : null;
}

export function showcaseCards(vehicles: CatalogVehicle[]): ShowcaseCard[] {
  return vehicles.flatMap((vehicle) => {
    const card = toShowcaseCard(vehicle);
    return card ? [card] : [];
  });
}

export function filterShowcase(
  cards: ShowcaseCard[],
  input: {
    segment?: string | null;
    tab?: ShowcaseTab;
    query?: string;
    bodyStyle?: string | null;
    seats?: number | null;
    maxPriceVnd?: string | null;
  },
): ShowcaseCard[] {
  const query = input.query?.trim().toLocaleLowerCase("vi") ?? "";
  const maxPrice = input.maxPriceVnd && /^\d+$/.test(input.maxPriceVnd) ? BigInt(input.maxPriceVnd) : null;
  return cards.filter((card) => {
    if (input.segment && card.segment !== input.segment) return false;
    if (input.bodyStyle && card.bodyStyle !== input.bodyStyle) return false;
    if (input.seats != null && card.seats !== input.seats) return false;
    if (maxPrice !== null && /^\d+$/.test(card.priceVnd) && BigInt(card.priceVnd) > maxPrice) return false;
    if (input.tab === "popular" && !card.popular) return false;
    if (input.tab === "fresh" && !card.fresh) return false;
    if (input.tab === "offer" && !card.offer) return false;
    if (!query) return true;
    return `${card.name} ${card.bodyStyle} ${card.slug}`.toLocaleLowerCase("vi").includes(query);
  });
}

export function sortShowcase(cards: ShowcaseCard[], sort: ShowcaseSort): ShowcaseCard[] {
  const next = [...cards];
  if (sort === "price-asc") next.sort((a, b) => (BigInt(a.priceVnd) < BigInt(b.priceVnd) ? -1 : 1));
  else if (sort === "price-desc") next.sort((a, b) => (BigInt(a.priceVnd) > BigInt(b.priceVnd) ? -1 : 1));
  else if (sort === "range") next.sort((a, b) => b.rangeKm - a.rangeKm);
  else next.sort((a, b) => Number(b.popular) - Number(a.popular) || a.name.localeCompare(b.name, "vi"));
  return next;
}

export function heroPriceLabel(vehicles: CatalogVehicle[], slug: string): string | null {
  const vehicle = vehicles.find((item) => item.slug === slug && (!item.status || item.status === "PUBLISHED"));
  if (!vehicle) return null;
  const card = toShowcaseCard(vehicle);
  return card ? `Từ ${card.priceLabel}` : null;
}

export function catalogSearchPath(query: string): string {
  const params = new URLSearchParams();
  const text = query.trim();
  if (text) params.set("q", text);
  params.set("limit", "50");
  return `/vehicles?${params.toString()}`;
}

export function installmentLabel(simulation: { monthlyPaymentVnd?: string | null } | null | undefined): string | null {
  const value = simulation?.monthlyPaymentVnd;
  if (!value || !/^\d+$/.test(value)) return null;
  return formatVND(value);
}

/**
 * Only same-app paths (/vr/..., never protocol-relative //host) or absolute
 * https URLs may be embedded or linked — anything else (javascript:, data:)
 * is treated as unavailable so a bad vrUrl can never become an XSS vector.
 * The API validates the same shape server-side; this is the client-side guard.
 */
export function isSafeVrUrl(vrUrl: string | null | undefined): vrUrl is string {
  return typeof vrUrl === "string" && /^(\/(?!\/)[^\s]*|https:\/\/[^\s]+)$/.test(vrUrl.trim());
}

export function vrAvailability(vrUrl: string | null | undefined): "embed" | "unavailable" {
  return isSafeVrUrl(vrUrl) && vrUrl.trim().length > 0 ? "embed" : "unavailable";
}

export const AI_FALLBACK_REPLY =
  "Mình chưa kết nối được bộ tư vấn lúc này. Anh/chị xem thông số và giá niêm yết trên trang, hoặc đăng ký lái thử để được gọi lại.";

export function consultReply(
  result: { message?: { content?: string | null } | null } | null | undefined,
  failed: boolean,
): string {
  if (!failed) {
    const content = result?.message?.content?.trim();
    if (content) return content;
  }
  return AI_FALLBACK_REPLY;
}

function firstUrl(...values: Array<string | null | undefined>): string | null {
  for (const value of values) {
    const text = value?.trim();
    if (text) return text;
  }
  return null;
}

/** Hero on the detail page. Catalog art wins over the VF7 banner fallback. */
export function detailHeroImage(vehicle: Pick<CatalogVehicle, "slug" | "heroImage" | "cardImage">): string {
  return firstUrl(vehicle.heroImage, vehicle.cardImage) ?? getHeroBannerImage(vehicle.slug);
}

/** Turntable still. The selected color's file wins, then a same-model color fallback, then the catalog card, then the slug fallback. */
export function detailTurntableImage(
  vehicle: Pick<CatalogVehicle, "slug" | "heroImage" | "cardImage">,
  color?: { name?: string | null; hex?: string | null; imageUrl?: string | null } | null,
): string {
  const colorImage = color
    ? color.imageUrl?.trim() ||
      (color.name
        ? getShowcaseColorImage(vehicle.slug, {
            name: color.name,
            hex: color.hex ?? undefined,
            imageUrl: color.imageUrl,
          })
        : null)
    : null;
  return firstUrl(colorImage, vehicle.cardImage, vehicle.heroImage) ?? getCarImage(vehicle.slug);
}

/** Compare still. The picked color's file wins, then a same-model color fallback, then catalog card/hero, then the slug fallback. */
export function colorAwareCarImage(
  vehicle: Pick<CatalogVehicle, "slug" | "heroImage" | "cardImage">,
  color?: { name?: string | null; hex?: string | null; imageUrl?: string | null } | null,
): string {
  return detailTurntableImage(vehicle, color);
}

/** Photo mode when this slug has no spin or gallery frames of its own. */
export function detailTurntableMode(input: {
  posterImage?: string | null;
  hasSpin: boolean;
  hasReal: boolean;
}): "studio" | "3d" {
  if (input.posterImage?.trim() && !input.hasSpin && !input.hasReal) return "studio";
  return "3d";
}

export type DetailReadout = {
  accelLabel: string | null;
  powerLabel: string | null;
  seats: number | null;
  payloadKg: number | null;
};

/**
 * Telemetry for the detail hero. Editorial copy is only for slugs that have it.
 * Otherwise the numbers are the serialized trim and the model seat count.
 * Payload is omitted when the catalog did not supply one.
 */
/** Story copy. The horsepower number is included only when the catalog returned one. */
export function detailStoryPower(powerLabel: string | null): { body: string; caption: string } {
  if (!powerLabel) {
    return {
      body: "Động cơ điện với độ bám đường cân bằng và phản hồi chân ga tức thì trên xa lộ lẫn nội đô.",
      caption: "ĐỘNG CƠ ĐIỆN",
    };
  }
  return {
    body: `Động cơ điện đạt công suất tối đa ${powerLabel} với độ bám đường cân bằng và phản hồi chân ga tức thì trên xa lộ lẫn nội đô.`,
    caption: `ĐỘNG CƠ ĐIỆN · ${powerLabel}`,
  };
}

export function detailHeroStats(input: {
  powerLabel: string | null;
  accelLabel: string | null;
  rangeKm: number;
  seats: number | null;
}): Array<{ label: string; value: string }> {
  const stats: Array<{ label: string; value: string }> = [];
  if (input.powerLabel) stats.push({ label: "Công suất", value: input.powerLabel });
  if (input.rangeKm > 0) stats.push({ label: "Tầm hoạt động", value: `${input.rangeKm} km` });
  if (input.accelLabel) stats.push({ label: "0–100 km/h", value: input.accelLabel });
  if (input.seats) stats.push({ label: "Chỗ ngồi", value: `${input.seats} chỗ` });
  return stats;
}

/** Power phrase for the detail panel. Only a catalog power label or the serialized powertrain string. */
export function detailPowerNote(input: {
  powerLabel: string | null;
  powertrain?: string | null;
}): string | null {
  if (input.powerLabel) return input.powerLabel;
  const powertrain = input.powertrain?.trim();
  return powertrain || null;
}

export function detailReadout(input: {
  seats?: number | null;
  trim?: Pick<CatalogTrim, "accelLabel" | "powerHp"> | null;
  editorial?: { accelerationSec?: string | null; powerHp?: number | null; payloadKg?: number | null } | null;
}): DetailReadout {
  const accelLabel = input.editorial?.accelerationSec?.trim() || input.trim?.accelLabel?.trim() || null;
  const powerHp = input.editorial?.powerHp ?? input.trim?.powerHp ?? null;
  const seats = input.seats != null && input.seats > 0 ? input.seats : null;
  const payloadKg = input.editorial?.payloadKg != null && input.editorial.payloadKg > 0 ? input.editorial.payloadKg : null;
  return {
    accelLabel,
    powerLabel: powerHp != null && Number.isFinite(powerHp) ? `${powerHp} HP` : null,
    seats,
    payloadKg,
  };
}

export function findVehicle(vehicles: CatalogVehicle[], slug: string | null | undefined): CatalogVehicle | null {
  if (!slug) return null;
  return vehicles.find((vehicle) => vehicle.slug === slug && (!vehicle.status || vehicle.status === "PUBLISHED")) ?? null;
}

export type SpecGroupRow = { label: string; value: string };
export type SpecGroup = { title: string; rows: SpecGroupRow[] };

export type CompareSpecSection = {
  title: string;
  rows: { label: string; values: [string, string] }[];
};

export type CompareSpecSectionMany = {
  title: string;
  rows: { label: string; values: string[] }[];
};

/**
 * Aligns any number of vehicles' spec groups for the comparison table: the
 * union of group titles in first-seen order (first column first), and inside
 * each group the union of row labels in first-seen order. A row one vehicle
 * does not have renders as "—" for that column, never blank.
 */
export function alignSpecGroupsMany(groupsList: readonly (readonly SpecGroup[])[]): CompareSpecSectionMany[] {
  const titles: string[] = [];
  for (const groups of groupsList) {
    for (const group of groups) {
      if (group && typeof group.title === "string" && !titles.includes(group.title)) titles.push(group.title);
    }
  }
  const sections: CompareSpecSectionMany[] = [];
  for (const title of titles) {
    const perColumn = groupsList.map((groups) => groups.find((group) => group.title === title));
    const labels: string[] = [];
    for (const group of perColumn) {
      for (const row of group?.rows ?? []) {
        if (row && typeof row.label === "string" && !labels.includes(row.label)) labels.push(row.label);
      }
    }
    const rows = labels.map((label) => ({
      label,
      values: perColumn.map((group) => group?.rows.find((row) => row.label === label)?.value || "—"),
    }));
    if (rows.length > 0) sections.push({ title, rows });
  }
  return sections;
}

/**
 * Aligns two vehicles' spec groups for the comparison table: the union of
 * group titles in first-seen order (car A first), and inside each group the
 * union of row labels in first-seen order. A row one vehicle does not have
 * renders as "—" for that column, never blank.
 */
export function alignSpecGroups(aGroups: readonly SpecGroup[], bGroups: readonly SpecGroup[]): CompareSpecSection[] {
  return alignSpecGroupsMany([aGroups, bGroups]).map((section) => ({
    title: section.title,
    rows: section.rows.map((row) => ({
      label: row.label,
      values: [row.values[0] ?? "—", row.values[1] ?? "—"] as [string, string],
    })),
  }));
}

/** Numeric stats one compare column can honestly rank, all straight from the live catalog. */
export type CompareColumnStats = {
  /** Lowest trim price as a digit string; null when the trim prices are unusable. */
  priceLowVnd: string | null;
  /** Longest trim range in km; null when no trim carries a positive range. */
  maxRangeKm: number | null;
  seats: number | null;
  /** Highest trim power in HP; null when no trim carries one. */
  maxPowerHp: number | null;
};

export type CompareHighlightRow = {
  id: "price" | "range" | "seats" | "power";
  label: string;
  values: string[];
  /** Index of the stronger catalog value. Null when the row is a tie or not comparable. */
  leadIndex: number | null;
};

/**
 * Highlight rows for the compare page: price-from, max range, seats and max
 * power per column, each with the index of the strictly-better column when
 * the catalog numbers support one (lower price wins; longer range, more
 * seats and more power win). Columns without live data render "—" and are
 * excluded from the comparison — a missing or tied value never produces a
 * highlight, so the table never crowns a subjective winner.
 */
export function compareHighlightRows(columns: readonly (CompareColumnStats | null)[]): CompareHighlightRow[] {
  const priceInputs = columns.map((col) => (col?.priceLowVnd && /^\d+$/.test(col.priceLowVnd) ? col.priceLowVnd : ""));
  const rangeInputs = columns.map((col) =>
    typeof col?.maxRangeKm === "number" && Number.isFinite(col.maxRangeKm) && col.maxRangeKm > 0 ? String(Math.round(col.maxRangeKm)) : "",
  );
  const seatInputs = columns.map((col) =>
    typeof col?.seats === "number" && Number.isFinite(col.seats) && col.seats > 0 ? String(Math.round(col.seats)) : "",
  );
  const powerInputs = columns.map((col) =>
    typeof col?.maxPowerHp === "number" && Number.isFinite(col.maxPowerHp) && col.maxPowerHp > 0 ? String(Math.round(col.maxPowerHp)) : "",
  );
  return [
    {
      id: "price",
      label: "Giá niêm yết từ",
      values: priceInputs.map((input) => (input ? formatVND(input) : "—")),
      leadIndex: leadIndex(priceInputs, "low"),
    },
    {
      id: "range",
      label: "Tầm hoạt động tối đa",
      values: rangeInputs.map((input) => (input ? `${input} km` : "—")),
      leadIndex: leadIndex(rangeInputs, "high"),
    },
    {
      id: "seats",
      label: "Số chỗ",
      values: seatInputs.map((input) => (input ? `${input} chỗ` : "—")),
      leadIndex: leadIndex(seatInputs, "high"),
    },
    {
      id: "power",
      label: "Công suất tối đa",
      values: powerInputs.map((input) => (input ? `${input} HP` : "—")),
      leadIndex: leadIndex(powerInputs, "high"),
    },
  ];
}

/**
 * Parses the compare page's `?models=a,b,c` deep-link param. Returns null
 * when the param is absent (the caller then applies its default pair) and
 * otherwise the validated pick list — deduplicated, capped at `limit`, with
 * unknown slugs silently dropped. An empty or fully-invalid param yields an
 * empty list so the page shows its empty state instead of crashing.
 */
export function parseCompareModelSlugs(
  raw: string | null | undefined,
  allowed: readonly string[],
  limit = COMPARE_LIMIT,
): string[] | null {
  if (raw == null) return null;
  const picked: string[] = [];
  for (const part of raw.split(",")) {
    const slug = part.trim();
    if (!slug || !allowed.includes(slug) || picked.includes(slug)) continue;
    picked.push(slug);
    if (picked.length >= limit) break;
  }
  return picked;
}

/**
 * Spec groups for one catalog vehicle: the API payload when it carries real
 * groups, otherwise a synthesized set built from vehicle-level fields (the
 * same fallback shape the vehicle detail page uses) so the comparison table
 * never renders empty when specGroups are missing.
 */
export function vehicleSpecGroups(vehicle: CatalogVehicle): SpecGroup[] {
  const apiGroups = (Array.isArray(vehicle.specGroups) ? vehicle.specGroups : []).filter(
    (group): group is { title: string; rows: SpecGroupRow[] } =>
      Boolean(group) && typeof group.title === "string" && Array.isArray(group.rows) && group.rows.length > 0,
  );
  if (apiGroups.length > 0) {
    return apiGroups.map((group) => ({
      title: group.title,
      rows: group.rows
        .filter((row) => row && typeof row.label === "string" && row.label.length > 0)
        .map((row) => ({ label: row.label, value: row.value || "—" })),
    }));
  }

  const groups: SpecGroup[] = [];
  const trimRows = (vehicle.trims ?? [])
    .filter((trim) => trim && trim.name)
    .map((trim) => ({
      label: trim.name,
      value:
        [
          trim.rangeKm ? `${trim.rangeKm} km` : null,
          trim.batteryKwh ? `${trim.batteryKwh} kWh` : null,
          trim.powerHp ? `${trim.powerHp} HP` : null,
          trim.accelLabel || null,
        ]
          .filter((part): part is string => Boolean(part))
          .join(" · ") || "—",
    }));
  if (trimRows.length > 0) groups.push({ title: "Phiên bản", rows: trimRows });

  const chassisRows: SpecGroupRow[] = [];
  if (vehicle.seats) chassisRows.push({ label: "Số chỗ", value: String(vehicle.seats) });
  if (vehicle.powertrain) chassisRows.push({ label: "Dẫn động", value: vehicle.powertrain });
  if (vehicle.bodyStyle) chassisRows.push({ label: "Kiểu dáng", value: vehicle.bodyStyle });
  if (chassisRows.length > 0) groups.push({ title: "Khung gầm", rows: chassisRows });
  return groups;
}
