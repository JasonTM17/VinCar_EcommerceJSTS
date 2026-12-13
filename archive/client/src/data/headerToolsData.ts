import {
  CATALOG_CARS,
  CATALOG_GROUPS,
  CatalogCar,
  CatalogCarColor,
  CatalogGroupId,
} from './catalogData';
import { FALLBACK_SHOWROOMS, FALLBACK_VEHICLES } from './fallbackData';

export type MainNavId =
  | 'san-pham'
  | 'cong-nghe'
  | 'dich-vu'
  | 'tin-tuc'
  | 've-lac-viet';

export type ToolModalId =
  | 'vr-showroom'
  | 'compare'
  | 'cost-estimator'
  | 'showrooms'
  | 'test-drive'
  | 'search'
  | 'product-detail'
  | 'tech-detail';

export type CostEstimatorTab = 'finance' | 'insurance';

export type HeaderProductSegment =
  | 'Tất cả'
  | 'Đô thị'
  | 'Phổ thông'
  | 'Gia đình'
  | 'Hiệu năng'
  | 'Doanh nghiệp';

export interface HeaderCarModel {
  id: string;
  slug: string;
  name: string;
  segment: Exclude<HeaderProductSegment, 'Tất cả'>;
  segmentId: CatalogGroupId;
  bodyType: string;
  basePrice: number;
  basePriceMillion: number;
  /** null khi thông số đang cập nhật (VD: LV-Sedan S3) */
  rangeKm: number | null;
  /** null khi thông số đang cập nhật (VD: LV-Sedan S3) */
  powerHp: number | null;
  seats: number;
  chargingTime: string | null;
  tagline: string;
  image: string;
  colors: CatalogCarColor[];
  hasDetailPage: boolean;
}

export interface HeaderTechItem {
  id: string;
  label: string;
  title: string;
  description: string;
  gradientFrom: string;
  gradientTo: string;
  /** Tùy chọn: thay bằng URL ảnh thật khi sẵn sàng */
  image?: string;
}

export type ShowroomCityArea = 'Tất cả' | 'TP.HCM' | 'Hà Nội' | 'Đà Nẵng';

export interface HeaderShowroomItem {
  id: string;
  /** Ánh xạ ID Showroom trong backend/DB (nếu có) */
  backendId?: string;
  name: string;
  city: Exclude<ShowroomCityArea, 'Tất cả'>;
  address: string;
  hotline: string;
  openHours: string;
  /** URL nhúng 360° VR Tour; để trống sẽ hiển thị "Sắp ra mắt" */
  vrUrl: string;
}

export interface MegaLinkItem {
  id: string;
  badge: string;
  title: string;
  description: string;
  action:
    | { type: 'modal'; modal: ToolModalId; costTab?: CostEstimatorTab }
    | { type: 'route'; href: string };
}

export interface MegaLinkPanelData {
  eyebrow: string;
  heading: string;
  items: MegaLinkItem[];
}

export const MISSING_SPEC_TEXT = 'Đang cập nhật';

/**
 * Định dạng tiền tệ chuẩn vi-VN: "1.234.567 đ"
 */
export function formatVndCurrency(amount: number): string {
  return `${new Intl.NumberFormat('vi-VN').format(Math.round(amount))} đ`;
}

/**
 * Định dạng ngắn trên thẻ xe: "Từ 189 triệu"
 */
export function formatMillionLabel(amountVnd: number): string {
  const millions = Math.round(amountVnd / 1_000_000);
  return `Từ ${new Intl.NumberFormat('vi-VN').format(millions)} triệu`;
}

export const PRODUCT_FILTER_TABS: HeaderProductSegment[] = [
  'Tất cả',
  'Đô thị',
  'Phổ thông',
  'Gia đình',
  'Hiệu năng',
  'Doanh nghiệp',
];

const GROUP_LABEL_BY_ID: Record<CatalogGroupId, Exclude<HeaderProductSegment, 'Tất cả'>> =
  CATALOG_GROUPS.reduce(
    (acc, g) => {
      acc[g.id] = g.label as Exclude<HeaderProductSegment, 'Tất cả'>;
      return acc;
    },
    {
      'do-thi': 'Đô thị',
      'pho-thong': 'Phổ thông',
      'gia-dinh': 'Gia đình',
      'hieu-nang': 'Hiệu năng',
      'doanh-nghiep': 'Doanh nghiệp',
    } as Record<CatalogGroupId, Exclude<HeaderProductSegment, 'Tất cả'>>,
  );

// Thứ tự 9 mẫu xe chủ lực cho Mega-Menu & Bộ công cụ khách hàng
const HEADER_MODEL_SLUGS = [
  'lv-mini-m4',
  'lv-city-h3',
  'lv-urban-c5',
  'lv-sedan-s3',
  'lv-5-suv',
  'lv-pickup-p6',
  'lv-7-mpv',
  'lv-sport-gt',
  'lv-cargo-v9',
] as const;

// Ràng buộc bảng màu đã chốt: không đưa lại các màu đã loại bỏ
const ALLOWED_COLOR_IDS_BY_SLUG: Record<string, readonly string[]> = {
  'lv-mini-m4': ['m4-champagne', 'm4-white'], // Be (Champagne) & Trắng
  'lv-city-h3': ['h3-yellow', 'h3-white'], // Vàng & Trắng
  'lv-urban-c5': ['c5-red', 'c5-slate', 'c5-white'], // Đỏ, Xanh xám (Slate) & Trắng
};

// TODO: replace with real data — LV-Sedan S3 hiện chưa công bố thông số vận hành chính thức (specs TBD)
const SPECS_TBD_SLUGS = new Set<string>(['lv-sedan-s3']);

const DETAIL_ROUTE_SLUGS = new Set<string>(FALLBACK_VEHICLES.map((v) => v.slug));

function mapCatalogCarToHeaderModel(car: CatalogCar): HeaderCarModel {
  const allowedIds = ALLOWED_COLOR_IDS_BY_SLUG[car.slug];
  const filteredColors = allowedIds
    ? car.colors.filter((c) => allowedIds.includes(c.id))
    : car.colors;

  const primaryImage =
    filteredColors.find((c) => Boolean(c.image))?.image ||
    car.colors.find((c) => Boolean(c.image))?.image ||
    '';

  const maxRangeKm = car.versions.reduce((max, v) => Math.max(max, v.rangeKm), 0);
  const maxPowerHp = car.versions.reduce((max, v) => Math.max(max, v.hp), 0);
  const isTbd = SPECS_TBD_SLUGS.has(car.slug);

  return {
    id: car.id,
    slug: car.slug,
    name: car.name,
    segment: GROUP_LABEL_BY_ID[car.group] ?? 'Phổ thông',
    segmentId: car.group,
    bodyType: car.bodyType,
    basePrice: car.basePrice,
    basePriceMillion: Math.round(car.basePrice / 1_000_000),
    rangeKm: isTbd ? null : maxRangeKm,
    powerHp: isTbd ? null : maxPowerHp,
    seats: car.seats,
    chargingTime: isTbd ? null : car.chargingTime,
    tagline: car.tagline,
    image: primaryImage,
    colors: filteredColors,
    hasDetailPage: DETAIL_ROUTE_SLUGS.has(car.slug),
  };
}

export const HEADER_MODELS: HeaderCarModel[] = HEADER_MODEL_SLUGS.map((slug) =>
  CATALOG_CARS.find((c) => c.slug === slug),
)
  .filter((car): car is CatalogCar => Boolean(car))
  .map(mapCatalogCarToHeaderModel);

export interface UtilityNavItem {
  id: Exclude<ToolModalId, 'search' | 'product-detail' | 'tech-detail'>;
  label: string;
  costTab?: CostEstimatorTab;
}

export const UTILITY_ITEMS: UtilityNavItem[] = [
  { id: 'vr-showroom', label: 'VR Showroom' },
  { id: 'compare', label: 'So sánh xe' },
  { id: 'cost-estimator', label: 'Dự toán chi phí', costTab: 'finance' },
  { id: 'showrooms', label: 'Liên hệ đại lý' },
  { id: 'test-drive', label: 'Đăng ký lái thử' },
];

export interface MainNavItemConfig {
  id: MainNavId;
  label: string;
}

export const MAIN_NAV_ITEMS: MainNavItemConfig[] = [
  { id: 'san-pham', label: 'Sản phẩm' },
  { id: 'cong-nghe', label: 'Công nghệ' },
  { id: 'dich-vu', label: 'Dịch vụ' },
  { id: 'tin-tuc', label: 'Tin tức & Khuyến mãi' },
  { id: 've-lac-viet', label: 'Về Lạc Việt EV' },
];

export interface ProductQuickLink {
  id: string;
  label: string;
  icon: 'calendar' | 'calculator' | 'shield' | 'map-pin';
  modal: ToolModalId;
  costTab?: CostEstimatorTab;
}

export const PRODUCT_QUICK_LINKS: ProductQuickLink[] = [
  {
    id: 'ql-test-drive',
    label: 'Đăng ký lái thử',
    icon: 'calendar',
    modal: 'test-drive',
  },
  {
    id: 'ql-finance',
    label: 'Dự toán tài chính',
    icon: 'calculator',
    modal: 'cost-estimator',
    costTab: 'finance',
  },
  {
    id: 'ql-insurance',
    label: 'Dự toán phí bảo hiểm',
    icon: 'shield',
    modal: 'cost-estimator',
    costTab: 'insurance',
  },
  {
    id: 'ql-showrooms',
    label: 'Liên hệ đại lý',
    icon: 'map-pin',
    modal: 'showrooms',
  },
];

// TODO: replace with real data — Thông tin mẫu cho 4 trụ cột công nghệ Lạc Việt EV
export const HEADER_TECHNOLOGIES: HeaderTechItem[] = [
  {
    id: 'tech-lv-power',
    label: 'PIN & SẠC', // TODO: replace with real data
    title: 'LV-Power', // TODO: replace with real data
    description:
      'Pin LFP thế hệ mới mật độ năng lượng cao, chuẩn kháng nước IP67/IP68 và khả năng sạc nhanh DC 10–80% trong khoảng 20–30 phút trên mạng lưới trạm sạc VIETCHARGE toàn quốc.', // TODO: replace with real data
    gradientFrom: '#0B63CE',
    gradientTo: '#0F294A',
    image: undefined, // TODO: replace with real data — gắn URL ảnh thật khi sẵn sàng
  },
  {
    id: 'tech-lv-safe-sense',
    label: 'AN TOÀN CHỦ ĐỘNG', // TODO: replace with real data
    title: 'LV-Safe Sense', // TODO: replace with real data
    description:
      'Gói hỗ trợ lái nâng cao ADAS cấp độ 2+ tích hợp phanh khẩn cấp tự động, giữ làn chủ động, ga thích ứng thông minh và camera toàn cảnh giúp làm chủ mọi tình huống giao thông.', // TODO: replace with real data
    gradientFrom: '#1D4ED8',
    gradientTo: '#0B172A',
    image: undefined, // TODO: replace with real data — gắn URL ảnh thật khi sẵn sàng
  },
  {
    id: 'tech-lv-platform',
    label: 'NỀN TẢNG XE', // TODO: replace with real data
    title: 'LV-Platform', // TODO: replace with real data
    description:
      'Khung gầm thuần điện thiết kế sàn phẳng phân bổ trọng lượng cân bằng 50:50, tối ưu không gian cabin cho 2 đến 7 hành khách và tăng độ ổn định khi vào cua.', // TODO: replace with real data
    gradientFrom: '#0369A1',
    gradientTo: '#0B2447',
    image: undefined, // TODO: replace with real data — gắn URL ảnh thật khi sẵn sàng
  },
  {
    id: 'tech-lv-assistant',
    label: 'TRỢ LÝ THÔNG MINH', // TODO: replace with real data
    title: 'LV-Assistant', // TODO: replace with real data
    description:
      'Trợ lý ảo giao tiếp tiếng Việt tự nhiên, điều khiển điều hòa, dẫn đường, tìm trạm sạc trống theo thời gian thực và cập nhật phần mềm từ xa qua OTA.', // TODO: replace with real data
    gradientFrom: '#0B63CE',
    gradientTo: '#1E293B',
    image: undefined, // TODO: replace with real data — gắn URL ảnh thật khi sẵn sàng
  },
];

export const SHOWROOM_AREAS: ShowroomCityArea[] = ['Tất cả', 'TP.HCM', 'Hà Nội', 'Đà Nẵng'];

// TODO: replace with real data — Danh sách đại lý & URL VR Showroom mẫu (4 địa điểm theo 3 miền)
export const HEADER_SHOWROOMS: HeaderShowroomItem[] = [
  {
    id: 'sr-hcm-q7',
    backendId: FALLBACK_SHOWROOMS[0]?.id, // Liên kết tới bản ghi fallback TP.HCM khi gọi API
    name: 'TP.HCM – Quận 7', // TODO: replace with real data
    city: 'TP.HCM',
    address: 'Số 800 Nguyễn Văn Linh, P. Tân Phú, Quận 7, TP.HCM', // TODO: replace with real data
    hotline: '028 3800 7777', // TODO: replace with real data
    openHours: '08:00 – 21:00', // TODO: replace with real data
    vrUrl: '', // TODO: replace with real data — chèn URL tour VR 360° thật khi phát hành
  },
  {
    id: 'sr-hcm-thuduc',
    backendId: FALLBACK_SHOWROOMS[1]?.id,
    name: 'TP.HCM – Thủ Đức', // TODO: replace with real data
    city: 'TP.HCM',
    address: '159 Xa lộ Hà Nội, P. Thảo Điền, TP. Thủ Đức, TP.HCM', // TODO: replace with real data
    hotline: '028 7300 8888', // TODO: replace with real data
    openHours: '08:00 – 21:00', // TODO: replace with real data
    vrUrl: '', // TODO: replace with real data
  },
  {
    id: 'sr-hn-caugiay',
    backendId: FALLBACK_SHOWROOMS[2]?.id,
    name: 'Hà Nội – Cầu Giấy', // TODO: replace with real data
    city: 'Hà Nội',
    address: '68 Xuân Thủy, P. Dịch Vọng Hậu, Q. Cầu Giấy, Hà Nội', // TODO: replace with real data
    hotline: '024 3975 9999', // TODO: replace with real data
    openHours: '08:30 – 21:00', // TODO: replace with real data
    vrUrl: '', // TODO: replace with real data
  },
  {
    id: 'sr-dn-haichau',
    name: 'Đà Nẵng – Hải Châu', // TODO: replace with real data
    city: 'Đà Nẵng',
    address: '218 Nguyễn Văn Linh, Q. Hải Châu, TP. Đà Nẵng', // TODO: replace with real data
    hotline: '0236 388 6688', // TODO: replace with real data
    openHours: '08:00 – 20:30', // TODO: replace with real data
    vrUrl: '', // TODO: replace with real data
  },
];

// Cấu hình tập trung cho công cụ Dự toán Tài chính & Phí Bảo hiểm (dễ dàng chỉnh sửa tại một nơi)
export const CUSTOMER_TOOLS_CONFIG = {
  finance: {
    minDownPct: 10,
    maxDownPct: 80,
    stepDownPct: 5,
    defaultDownPct: 30,
    minTermMonths: 12,
    maxTermMonths: 96,
    stepTermMonths: 12,
    defaultTermMonths: 60,
    defaultAnnualRate: 8.5, // TODO: replace with real data — lãi suất ưu đãi tham khảo (%/năm)
    minRate: 0,
    maxRate: 25,
    rateStep: 0.1,
  },
  insurance: {
    // TODO: replace with real data — tỷ lệ bảo hiểm vật chất thân vỏ (%/giá xe)
    physicalRates: [1.3, 1.5, 1.8] as const,
    defaultPhysicalRate: 1.5,
    // TODO: replace with real data — phí TNDS bắt buộc/năm chưa VAT (đơn vị: VNĐ)
    tndsExclVat: {
      upTo5Seats: 480_700,
      from6To11Seats: 873_400,
    },
  },
} as const;

export const SIMPLE_MEGA_PANELS: Record<
  Exclude<MainNavId, 'san-pham' | 'cong-nghe'>,
  MegaLinkPanelData
> = {
  'dich-vu': {
    eyebrow: 'Hậu mãi & Công cụ khách hàng',
    heading: 'Dịch vụ sở hữu xe điện Lạc Việt EV',
    items: [
      {
        id: 'svc-test-drive',
        badge: 'Trải nghiệm',
        title: 'Đăng ký lái thử xe tại Showroom',
        description: 'Đặt lịch hẹn trải nghiệm thực tế từng mẫu xe cùng chuyên viên 1:1.',
        action: { type: 'modal', modal: 'test-drive' },
      },
      {
        id: 'svc-finance',
        badge: 'Tài chính',
        title: 'Dự toán trả góp & vay mua xe',
        description: 'Tính nhanh khoản trả góp hàng tháng theo tỷ lệ trả trước và kỳ hạn vay.',
        action: { type: 'modal', modal: 'cost-estimator', costTab: 'finance' },
      },
      {
        id: 'svc-insurance',
        badge: 'Bảo hiểm',
        title: 'Dự toán phí bảo hiểm hàng năm',
        description: 'Ước tính phí bảo hiểm vật chất thân vỏ và TNDS bắt buộc theo số chỗ ngồi.',
        action: { type: 'modal', modal: 'cost-estimator', costTab: 'insurance' },
      },
      {
        id: 'svc-compare',
        badge: 'So sánh',
        title: 'So sánh thông số hai mẫu xe',
        description: 'Đối chiếu trực quan giá bán, tầm di chuyển, công suất và cấu hình ghế.',
        action: { type: 'modal', modal: 'compare' },
      },
      {
        id: 'svc-vr',
        badge: '360° VR',
        title: 'Tham quan VR Showroom trực tuyến',
        description: 'Khám phá không gian trưng bày số của từng đại lý trên toàn quốc.',
        action: { type: 'modal', modal: 'vr-showroom' },
      },
      {
        id: 'svc-locations',
        badge: 'Hạ tầng',
        title: 'Mạng lưới Showroom & Trạm sạc VIETCHARGE',
        description: 'Tra cứu địa điểm showroom gần nhất và trạm sạc nhanh 250kW.',
        action: { type: 'route', href: '/locations' },
      },
    ],
  },
  'tin-tuc': {
    eyebrow: 'Ưu đãi & Sự kiện',
    heading: 'Tin tức & Khuyến mãi Lạc Việt EV',
    items: [
      {
        id: 'news-promo',
        badge: 'Ưu đãi tháng', // TODO: replace with real data
        title: 'Chương trình “Ưu đãi năm mới” toàn bộ dòng xe',
        description: 'Khám phá gói hỗ trợ lãi suất và ưu đãi sạc VIETCHARGE tại trang chủ.',
        action: { type: 'route', href: '/#lineup' },
      },
      {
        id: 'news-sedan',
        badge: 'Sắp ra mắt', // TODO: replace with real data
        title: 'LV-Sedan S3 — Cabin thông minh thế hệ mới',
        description: 'Xem cấu hình dự kiến từ 479 triệu và đăng ký nhận thông tin sớm.',
        action: { type: 'modal', modal: 'test-drive' },
      },
      {
        id: 'news-calc',
        badge: 'Chính sách vay', // TODO: replace with real data
        title: 'Gói tài chính linh hoạt trả trước từ 10%',
        description: 'Ước tính phương án trả góp kỳ hạn 12–96 tháng ngay trực tuyến.',
        action: { type: 'modal', modal: 'cost-estimator', costTab: 'finance' },
      },
      {
        id: 'news-orders',
        badge: 'Khách hàng',
        title: 'Tra cứu đơn đặt cọc & lịch hẹn',
        description: 'Kiểm tra trạng thái hợp đồng đặt cọc và quyền lợi khách hàng thân thiết.',
        action: { type: 'route', href: '/track-order' },
      },
    ],
  },
  've-lac-viet': {
    eyebrow: 'Thương hiệu thuần Việt',
    heading: 'Về Lạc Việt EV',
    items: [
      {
        id: 'about-brand',
        badge: 'Sứ mệnh',
        title: 'Dải sản phẩm xe điện thuần Việt 100%',
        description: 'Từ xe đô thị nhỏ gọn đến Flagship SUV và giải pháp vận tải xanh.',
        action: { type: 'route', href: '/#lineup' },
      },
      {
        id: 'about-dealers',
        badge: 'Hệ thống',
        title: 'Liên hệ hệ thống đại lý chính hãng',
        description: 'Kết nối trực tiếp hotline và địa chỉ showroom tại TP.HCM, Hà Nội, Đà Nẵng.',
        action: { type: 'modal', modal: 'showrooms' },
      },
      {
        id: 'about-vr',
        badge: 'Trải nghiệm số',
        title: 'Không gian trải nghiệm VR Showroom',
        description: 'Tham quan các phòng trưng bày hiện đại của Lạc Việt EV mọi lúc, mọi nơi.',
        action: { type: 'modal', modal: 'vr-showroom' },
      },
      {
        id: 'about-account',
        badge: 'Thành viên',
        title: 'Tài khoản & đơn hàng của tôi',
        description: 'Đăng nhập để quản lý đặt cọc, lịch lái thử và theo dõi giao xe.',
        action: { type: 'route', href: '/auth' },
      },
    ],
  },
};
