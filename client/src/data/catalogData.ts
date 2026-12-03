export type CatalogGroupId =
  | 'do-thi'
  | 'pho-thong'
  | 'gia-dinh'
  | 'hieu-nang'
  | 'doanh-nghiep';

export type SpecTabKey =
  | 'Tổng quan'
  | 'Động cơ & Pin'
  | 'Kích thước'
  | 'An toàn & ADAS'
  | 'Tiện nghi';

export const SPEC_TABS: SpecTabKey[] = [
  'Tổng quan',
  'Động cơ & Pin',
  'Kích thước',
  'An toàn & ADAS',
  'Tiện nghi',
];

export interface CatalogGroup {
  id: CatalogGroupId;
  label: string;
  description: string;
  priceRange: string;
  order: number;
  image: string;
}

export interface CatalogCarVersion {
  id: string;
  name: string;
  price: number;
  rangeKm: number;
  hp: number;
  batteryKwh: number;
  accel: string;
  recommended?: boolean;
}

export interface CatalogCarColor {
  id: string;
  name: string;
  hex: string;
  image: string;
  missingFront34?: boolean;
  extraPrice?: number;
}

export interface CatalogCar {
  id: string;
  slug: string;
  name: string;
  group: CatalogGroupId;
  bodyType: string;
  tag?: 'Bán chạy' | 'Mới' | 'Flagship';
  tagline: string;
  basePrice: number;
  priceNote: string;
  seats: number;
  payload: string;
  chargingTime: string;
  warranty: string;
  versions: CatalogCarVersion[];
  colors: CatalogCarColor[];
  gallery: {
    interior: string;
    detail: string;
  };
  specsByTab: Record<SpecTabKey, { label: string; value: string }[]>;
}

export const PROMO_BANNER_CONFIG = {
  eyebrow: 'ƯU ĐÃI ĐẶC QUYỀN LĂN BÁNH',
  headline: 'Ưu đãi lăn bánh cho LV-Sport GT',
  subtext:
    'Áp dụng ngay chính sách 0% lệ phí trước bạ, tặng 2 năm sạc miễn phí VIETCHARGE và hỗ trợ vay trả góp lãi suất ưu đãi.',
  ctaLabel: 'Nhận ưu đãi ngay',
  badgeValue: '50%',
  badgeNote: 'Giảm chi phí lăn bánh & Quà 20 triệu',
  carId: 'lv-sport-gt',
  image: '/assets/cars/catalog-32/lv-sport-gt-red.webp',
};

export const CATALOG_GROUPS: CatalogGroup[] = [
  {
    id: 'do-thi',
    label: 'Đô thị',
    description: 'Nhỏ gọn, linh hoạt, giá dễ tiếp cận',
    priceRange: 'Từ 189 triệu – 295 triệu',
    order: 1,
    image: '/assets/cars/catalog-32/lv-city-h3-yellow.webp',
  },
  {
    id: 'pho-thong',
    label: 'Phổ thông',
    description: 'Mẫu xe chủ lực cho di chuyển hàng ngày',
    priceRange: 'Từ 415 triệu – 479 triệu',
    order: 2,
    image: '/assets/cars/catalog-32/lv-urban-c5-red.webp',
  },
  {
    id: 'gia-dinh',
    label: 'Gia đình',
    description: 'SUV, MPV & Bán tải rộng rãi 5–7 chỗ',
    priceRange: 'Từ 549 triệu – 695 triệu',
    order: 3,
    image: '/assets/cars/catalog-32/lv-5-suv-sapphire.webp',
  },
  {
    id: 'hieu-nang',
    label: 'Hiệu năng',
    description: 'Thể thao bứt phá & Đỉnh cao Flagship',
    priceRange: 'Từ 690 triệu – 950 triệu',
    order: 4,
    image: '/assets/cars/catalog-32/lv-sport-gt-red.webp',
  },
  {
    id: 'doanh-nghiep',
    label: 'Doanh nghiệp',
    description: 'Tải điện bền bỉ, lưu thông nội đô 24/24',
    priceRange: 'Từ 245 triệu',
    order: 5,
    image: '/assets/cars/catalog-32/lv-cargo-v9-white.webp',
  },
];

export const CATALOG_CARS: CatalogCar[] = [
  // =========================================================================
  // NHÓM 1: ĐÔ THỊ (City)
  // =========================================================================
  {
    id: 'lv-mini-m4',
    slug: 'lv-mini-m4',
    name: 'LV-Mini M4',
    group: 'do-thi',
    bodyType: 'Mini 4 chỗ',
    tagline: 'Xe điện mini 4 chỗ gọn gàng, quay đầu hẹp trong phố đông.',
    basePrice: 189000000,
    priceNote: 'Giá đã gồm VAT, tùy chọn thuê pin linh hoạt hoặc kèm pin LFP',
    seats: 4,
    payload: '300 kg',
    chargingTime: '36 phút (10–70%)',
    warranty: '10 năm xe & pin LFP',
    versions: [
      { id: 'm4-std', name: 'Standard', price: 189000000, rangeKm: 215, hp: 43, batteryKwh: 26, accel: '5,3 giây (0–50)' },
      { id: 'm4-plus', name: 'Plus', price: 212000000, rangeKm: 255, hp: 54, batteryKwh: 31, accel: '4,8 giây (0–50)', recommended: true },
      { id: 'm4-max', name: 'Max', price: 236000000, rangeKm: 290, hp: 65, batteryKwh: 36, accel: '4,3 giây (0–50)' },
    ],
    colors: [
      { id: 'm4-champagne', name: 'Vàng Champagne Satin', hex: '#D6B88D', image: '/assets/cars/catalog-32/lv-mini-m4-champagne.webp' },
      { id: 'm4-white', name: 'Trắng Tinh Khôi', hex: '#F8FAFC', image: '', missingFront34: true },
      { id: 'm4-sage', name: 'Xanh Bạc Hà', hex: '#6EE7B7', image: '', missingFront34: true },
    ],
    gallery: {
      interior: '/assets/cars/editorial/lv-sport-gt-cockpit.webp',
      detail: '/assets/cars/editorial/lv-mini-m4-detail.webp',
    },
    specsByTab: {
      'Tổng quan': [
        { label: 'Phân khúc nhu cầu', value: 'Đô thị • Mini 4 chỗ' },
        { label: 'Số chỗ ngồi', value: '4 hành khách' },
        { label: 'Khối lượng thực tải', value: '300 kg' },
        { label: 'Bảo hành chính hãng', value: '10 năm / không giới hạn km' },
      ],
      'Động cơ & Pin': [
        { label: 'Công suất tối đa', value: '43 – 65 HP' },
        { label: 'Dung lượng pin LFP', value: '26 – 36 kWh' },
        { label: 'Quãng đường 1 lần sạc', value: '215 – 290 km' },
        { label: 'Sạc nhanh DC (10–70%)', value: '36 phút' },
      ],
      'Kích thước': [
        { label: 'Dài x Rộng x Cao', value: '3.190 x 1.679 x 1.622 mm' },
        { label: 'Chiều dài cơ sở', value: '2.075 mm' },
        { label: 'Khoảng sáng gầm', value: '155 mm' },
      ],
      'An toàn & ADAS': [
        { label: 'Hệ thống phanh', value: 'ABS, EBD & Hỗ trợ khởi hành ngang dốc' },
        { label: 'Camera & Cảm biến', value: 'Camera lùi sắc nét + Cảm biến sau' },
        { label: 'Chuẩn chống nước pin', value: 'IP67 an toàn mùa mưa' },
      ],
      'Tiện nghi': [
        { label: 'Màn hình trung tâm', value: '10 inch kết nối điện thoại thông minh' },
        { label: 'Điều hòa', value: 'Làm lạnh nhanh kèm lọc bụi mịn' },
        { label: 'Sạc tại nhà', value: 'Hỗ trợ ổ cắm 220V tiện lợi' },
      ],
    },
  },
  {
    id: 'lv-city-h3',
    slug: 'lv-city-h3',
    name: 'LV-City H3',
    group: 'do-thi',
    bodyType: 'Hatchback 5 chỗ',
    tag: 'Mới',
    tagline: 'Hatchback điện 5 chỗ trẻ trung, cơ động hàng ngày cho giới trẻ.',
    basePrice: 295000000,
    priceNote: 'Giá đã gồm VAT, tùy chọn thuê pin linh hoạt hoặc kèm pin LFP',
    seats: 5,
    payload: '380 kg',
    chargingTime: '30 phút (10–70%)',
    warranty: '10 năm xe & pin LFP',
    versions: [
      { id: 'h3-std', name: 'Standard', price: 295000000, rangeKm: 310, hp: 95, batteryKwh: 38, accel: '9,8 giây' },
      { id: 'h3-plus', name: 'Plus', price: 330000000, rangeKm: 355, hp: 122, batteryKwh: 45, accel: '8,4 giây', recommended: true },
      { id: 'h3-max', name: 'Max', price: 369000000, rangeKm: 400, hp: 150, batteryKwh: 52, accel: '7,4 giây' },
    ],
    colors: [
      { id: 'h3-yellow', name: 'Vàng Năng Động', hex: '#EAB308', image: '/assets/cars/catalog-32/lv-city-h3-yellow.webp' },
      { id: 'h3-blue', name: 'Xanh Cobalt Thành Thị', hex: '#0066CC', image: '/assets/cars/catalog-32/lv-city-h3-blue.webp' },
      { id: 'h3-white', name: 'Trắng Ngọc Sứ', hex: '#F8FAFC', image: '/assets/cars/catalog-32/lv-city-h3-white.webp' },
    ],
    gallery: {
      interior: '/assets/cars/editorial/lv-sport-gt-cockpit.webp',
      detail: '/assets/cars/campaign/story-detail.webp',
    },
    specsByTab: {
      'Tổng quan': [
        { label: 'Phân khúc nhu cầu', value: 'Đô thị • Hatchback 5 chỗ' },
        { label: 'Số chỗ ngồi', value: '5 hành khách' },
        { label: 'Khối lượng thực tải', value: '380 kg' },
        { label: 'Bảo hành chính hãng', value: '10 năm / 200.000 km' },
      ],
      'Động cơ & Pin': [
        { label: 'Công suất tối đa', value: '95 – 150 HP' },
        { label: 'Dung lượng pin LFP', value: '38 – 52 kWh' },
        { label: 'Quãng đường 1 lần sạc', value: '310 – 400 km' },
        { label: 'Sạc nhanh DC (10–70%)', value: '30 phút' },
      ],
      'Kích thước': [
        { label: 'Dài x Rộng x Cao', value: '3.780 x 1.740 x 1.590 mm' },
        { label: 'Bán kính quay vòng', value: '4,8 m' },
        { label: 'Khoang hành lý', value: '320 lít (gập ghế 950 lít)' },
      ],
      'An toàn & ADAS': [
        { label: 'Hệ thống an toàn', value: '6 túi khí + Cân bằng điện tử ESC' },
        { label: 'Cảnh báo va chạm', value: 'Phanh khẩn cấp tự động đô thị AEB' },
        { label: 'Camera', value: 'Camera 360° giả lập 3D' },
      ],
      'Tiện nghi': [
        { label: 'Giải trí', value: 'Màn hình cảm ứng 11 inch + Trợ lý giọng nói' },
        { label: 'Tiện ích thông minh', value: 'Khởi động từ xa qua ứng dụng Lạc Việt' },
        { label: 'Cổng sạc', value: 'Sạc không dây + 2 cổng USB-C' },
      ],
    },
  },

  // =========================================================================
  // NHÓM 2: PHỔ THÔNG (Everyday)
  // =========================================================================
  {
    id: 'lv-urban-c5',
    slug: 'lv-urban-c5',
    name: 'LV-Urban C5',
    group: 'pho-thong',
    bodyType: 'CUV 5 chỗ',
    tag: 'Bán chạy',
    tagline: 'CUV gầm cao 180 mm bán chạy nhất phân khúc phổ thông gia đình trẻ.',
    basePrice: 415000000,
    priceNote: 'Giá đã gồm VAT, tùy chọn thuê pin linh hoạt hoặc kèm pin LFP',
    seats: 5,
    payload: '420 kg',
    chargingTime: '26 phút (10–70%)',
    warranty: '10 năm xe & pin LFP',
    versions: [
      { id: 'c5-std', name: 'Standard', price: 415000000, rangeKm: 365, hp: 150, batteryKwh: 52, accel: '8,9 giây' },
      { id: 'c5-plus', name: 'Plus', price: 465000000, rangeKm: 410, hp: 174, batteryKwh: 62, accel: '7,9 giây', recommended: true },
      { id: 'c5-max', name: 'Max', price: 519000000, rangeKm: 455, hp: 204, batteryKwh: 68, accel: '7,1 giây' },
    ],
    colors: [
      { id: 'c5-red', name: 'Đỏ Ruby Sunset', hex: '#B91C1C', image: '/assets/cars/catalog-32/lv-urban-c5-red.webp' },
      { id: 'c5-emerald', name: 'Xanh Lục Bảo', hex: '#047857', image: '/assets/cars/catalog-32/lv-urban-c5-emerald.webp' },
      { id: 'c5-slate', name: 'Xám Đô Thị', hex: '#64748B', image: '/assets/cars/catalog-32/lv-urban-c5-slate.webp' },
      { id: 'c5-white', name: 'Trắng Ngọc Sứ', hex: '#F8FAFC', image: '/assets/cars/catalog-32/lv-urban-c5-white.webp' },
    ],
    gallery: {
      interior: '/assets/cars/editorial/lv-sport-gt-cockpit.webp',
      detail: '/assets/cars/editorial/lv-urban-c5-detail.webp',
    },
    specsByTab: {
      'Tổng quan': [
        { label: 'Phân khúc nhu cầu', value: 'Phổ thông • CUV 5 chỗ gầm cao' },
        { label: 'Số chỗ ngồi', value: '5 hành khách' },
        { label: 'Khối lượng thực tải', value: '420 kg' },
        { label: 'Dung tích cốp sau', value: '425 lít' },
      ],
      'Động cơ & Pin': [
        { label: 'Công suất tối đa', value: '150 – 204 HP' },
        { label: 'Dung lượng pin LFP', value: '52 – 68 kWh' },
        { label: 'Quãng đường 1 lần sạc', value: '365 – 455 km' },
        { label: 'Sạc nhanh DC (10–70%)', value: '26 phút' },
      ],
      'Kích thước': [
        { label: 'Dài x Rộng x Cao', value: '4.320 x 1.820 x 1.630 mm' },
        { label: 'Khoảng sáng gầm', value: '180 mm' },
        { label: 'Chiều dài cơ sở', value: '2.610 mm' },
      ],
      'An toàn & ADAS': [
        { label: 'Gói ADAS', value: 'Cấp độ 2: Giữ làn chủ động & Ga thích ứng' },
        { label: 'Cảnh báo điểm mù', value: 'Tích hợp gương chiếu hậu & âm thanh' },
        { label: 'Hỗ trợ đỗ xe', value: 'Camera 360° toàn cảnh' },
      ],
      'Tiện nghi': [
        { label: 'Màn hình lái & giải trí', value: 'Màn hình kép 12,3 inch hướng người lái' },
        { label: 'Điều hòa', value: '2 vùng độc lập + Cửa gió hàng ghế sau' },
        { label: 'Cửa cốp', value: 'Đóng/mở điện rảnh tay' },
      ],
    },
  },
  {
    id: 'lv-sedan-s3',
    slug: 'lv-sedan-s3',
    name: 'LV-Sedan S3',
    group: 'pho-thong',
    bodyType: 'Sedan 5 chỗ',
    tag: 'Mới',
    tagline: 'Sedan thuần điện thanh lịch, đầm chắc và tầm hoạt động ấn tượng.',
    basePrice: 479000000,
    priceNote: 'Giá đã gồm VAT, tùy chọn thuê pin linh hoạt hoặc kèm pin LFP',
    seats: 5,
    payload: '410 kg',
    chargingTime: '25 phút (10–80%)',
    warranty: '10 năm xe & pin LFP',
    versions: [
      { id: 's3-std', name: 'Standard', price: 479000000, rangeKm: 430, hp: 174, batteryKwh: 60, accel: '7,8 giây' },
      { id: 's3-plus', name: 'Plus', price: 536000000, rangeKm: 495, hp: 218, batteryKwh: 72, accel: '6,6 giây', recommended: true },
      { id: 's3-max', name: 'Max', price: 599000000, rangeKm: 560, hp: 285, batteryKwh: 82, accel: '5,2 giây' },
    ],
    colors: [
      { id: 's3-black', name: 'Đen Obsidian', hex: '#111827', image: '/assets/cars/catalog-32/lv-sedan-s3-black.webp' },
    ],
    gallery: {
      interior: '/assets/cars/editorial/lv-sport-gt-cockpit.webp',
      detail: '/assets/cars/catalog-32/lv-sedan-s3-black.webp',
    },
    specsByTab: {
      'Tổng quan': [
        { label: 'Phân khúc nhu cầu', value: 'Phổ thông • Sedan 5 chỗ' },
        { label: 'Số chỗ ngồi', value: '5 hành khách' },
        { label: 'Hệ số cản gió', value: '0,23 Cd tối ưu khí động học' },
        { label: 'Khoang hành lý', value: '485 lít' },
      ],
      'Động cơ & Pin': [
        { label: 'Công suất tối đa', value: '174 – 285 HP' },
        { label: 'Dung lượng pin LFP', value: '60 – 82 kWh' },
        { label: 'Quãng đường 1 lần sạc', value: '430 – 560 km' },
        { label: 'Sạc nhanh DC (10–80%)', value: '25 phút' },
      ],
      'Kích thước': [
        { label: 'Dài x Rộng x Cao', value: '4.680 x 1.840 x 1.460 mm' },
        { label: 'Chiều dài cơ sở', value: '2.780 mm' },
        { label: 'Khoảng sáng gầm', value: '145 mm' },
      ],
      'An toàn & ADAS': [
        { label: 'Hệ thống ADAS', value: 'ADAS Level 2 + Cảnh báo phương tiện cắt ngang' },
        { label: 'Túi khí', value: '7 túi khí tiêu chuẩn' },
        { label: 'Kiểm soát lực kéo', value: 'TCS + Cân bằng thân xe điện tử' },
      ],
      'Tiện nghi': [
        { label: 'Nội thất', value: 'Ghế da chỉnh điện 8 hướng có làm mát' },
        { label: 'Âm thanh', value: '10 loa hi-fi cách âm 2 lớp' },
        { label: 'Cửa sổ trời', value: 'Toàn cảnh chống tia UV (bản Plus/Max)' },
      ],
    },
  },

  // =========================================================================
  // NHÓM 3: GIA ĐÌNH (Family)
  // =========================================================================
  {
    id: 'lv-5-suv',
    slug: 'lv-5-suv',
    name: 'LV-5 SUV',
    group: 'gia-dinh',
    bodyType: 'SUV 5 chỗ',
    tagline: 'SUV điện gia đình hạng C rộng rãi, dẫn động AWD & an toàn ADAS Lv.2.',
    basePrice: 549000000,
    priceNote: 'Giá đã gồm VAT, tùy chọn thuê pin linh hoạt hoặc kèm pin LFP',
    seats: 5,
    payload: '450 kg',
    chargingTime: '28 phút (10–80%)',
    warranty: '10 năm xe & pin LFP',
    versions: [
      { id: 'lv5-std', name: 'Standard', price: 549000000, rangeKm: 375, hp: 174, batteryKwh: 64, accel: '9,5 giây' },
      { id: 'lv5-plus', name: 'Plus', price: 615000000, rangeKm: 431, hp: 245, batteryKwh: 75.3, accel: '6,8 giây', recommended: true },
      { id: 'lv5-max', name: 'Max', price: 686000000, rangeKm: 485, hp: 349, batteryKwh: 86, accel: '5,8 giây' },
    ],
    colors: [
      { id: 'lv5-sapphire', name: 'Xanh Sapphire Đậm', hex: '#1E3A8A', image: '/assets/cars/catalog-32/lv-5-suv-sapphire.webp' },
      { id: 'lv5-silver', name: 'Bạc Ánh Kim', hex: '#94A3B8', image: '/assets/cars/catalog-32/lv-5-suv-silver.webp' },
      { id: 'lv5-black', name: 'Đen Obsidian', hex: '#0F172A', image: '/assets/cars/catalog-32/lv-5-suv-black.webp' },
    ],
    gallery: {
      interior: '/assets/cars/editorial/lv-sport-gt-cockpit.webp',
      detail: '/assets/cars/editorial/lv-5-suv-detail.webp',
    },
    specsByTab: {
      'Tổng quan': [
        { label: 'Phân khúc nhu cầu', value: 'Gia đình • SUV hạng C 5 chỗ' },
        { label: 'Số chỗ ngồi', value: '5 hành khách' },
        { label: 'Khối lượng thực tải', value: '450 kg' },
        { label: 'Khoang hành lý', value: '560 lít' },
      ],
      'Động cơ & Pin': [
        { label: 'Dẫn động', value: 'FWD / Dual Motor AWD' },
        { label: 'Công suất tối đa', value: '174 – 349 HP' },
        { label: 'Dung lượng pin', value: '64 – 86 kWh' },
        { label: 'Quãng đường WLTP', value: '375 – 485 km' },
      ],
      'Kích thước': [
        { label: 'Dài x Rộng x Cao', value: '4.540 x 1.880 x 1.620 mm' },
        { label: 'Khoảng sáng gầm', value: '175 mm' },
        { label: 'Chiều dài cơ sở', value: '2.840 mm' },
      ],
      'An toàn & ADAS': [
        { label: 'Chứng nhận an toàn', value: 'Định hướng chuẩn 5 sao an toàn khu vực' },
        { label: 'Hỗ trợ lái', value: 'ADAS Lv.2 toàn diện + Tự động giữ làn' },
        { label: 'Số túi khí', value: '8 túi khí' },
      ],
      'Tiện nghi': [
        { label: 'Trần xe', value: 'Kính toàn cảnh cách nhiệt UV' },
        { label: 'Màn hình', value: '14,6 inch trung tâm + Cập nhật OTA' },
        { label: 'Lọc không khí', value: 'Lọc bụi mịn PM2.5 đa vùng' },
      ],
    },
  },
  {
    id: 'lv-pickup-p6',
    slug: 'lv-pickup-p6',
    name: 'LV-Pickup P6',
    group: 'gia-dinh',
    bodyType: 'Bán tải điện',
    tag: 'Mới',
    tagline: 'Bán tải điện cabin kép đa địa hình, thùng hàng rộng cho dã ngoại & gia đình.',
    basePrice: 620000000,
    priceNote: 'Giá đã gồm VAT, đã bao gồm bộ sạc nguồn V2L 3,5kW dã ngoại',
    seats: 5,
    payload: '750 kg',
    chargingTime: '28 phút (10–80%)',
    warranty: '10 năm xe & pin LFP',
    versions: [
      { id: 'p6-std', name: 'Standard', price: 620000000, rangeKm: 410, hp: 268, batteryKwh: 78, accel: '7,2 giây' },
      { id: 'p6-plus', name: 'Plus', price: 694000000, rangeKm: 480, hp: 365, batteryKwh: 92, accel: '5,5 giây', recommended: true },
      { id: 'p6-max', name: 'Max', price: 775000000, rangeKm: 530, hp: 460, batteryKwh: 105, accel: '4,4 giây' },
    ],
    colors: [
      { id: 'p6-titanium', name: 'Xám Titanium Matte', hex: '#6B7280', image: '/assets/cars/catalog-32/lv-pickup-p6-titanium.webp' },
      { id: 'p6-silver', name: 'Bạc Alpine Satin', hex: '#CBD5E1', image: '/assets/cars/catalog-32/lv-pickup-p6-silver.webp' },
      { id: 'p6-black', name: 'Đen Stealth Graphite', hex: '#18181B', image: '/assets/cars/catalog-32/lv-pickup-p6-black.webp' },
    ],
    gallery: {
      interior: '/assets/cars/editorial/lv-sport-gt-cockpit.webp',
      detail: '/assets/cars/catalog-32/lv-pickup-p6-titanium.webp',
    },
    specsByTab: {
      'Tổng quan': [
        { label: 'Phân khúc nhu cầu', value: 'Gia đình • Bán tải điện 5 chỗ' },
        { label: 'Số chỗ ngồi', value: '5 chỗ (Cabin kép rộng rãi)' },
        { label: 'Khả năng chở hàng', value: '750 kg (Thùng sau + Cốp trước 200L)' },
        { label: 'Khả năng lội nước', value: '800 mm tiêu chuẩn địa hình' },
      ],
      'Động cơ & Pin': [
        { label: 'Hệ dẫn động', value: 'RWD / Dual Motor AWD 4 bánh toàn thời gian' },
        { label: 'Công suất tối đa', value: '268 – 460 HP' },
        { label: 'Dung lượng pin LFP', value: '78 – 105 kWh' },
        { label: 'Quãng đường 1 lần sạc', value: '410 – 530 km' },
      ],
      'Kích thước': [
        { label: 'Dài x Rộng x Cao', value: '5.280 x 1.940 x 1.820 mm' },
        { label: 'Khoảng sáng gầm', value: '235 mm' },
        { label: 'Chiều dài thùng hàng', value: '1.520 mm' },
      ],
      'An toàn & ADAS': [
        { label: 'Hỗ trợ địa hình', value: 'Kiểm soát đổ đèo + Khóa vi sai điện tử' },
        { label: 'Camera gầm xe', value: 'Góc nhìn xuyên gầm 360° Clear View' },
        { label: 'Hỗ trợ kéo moóc', value: 'Sức kéo tối đa 2.800 kg' },
      ],
      'Tiện nghi': [
        { label: 'Nguồn điện dã ngoại V2L', value: '3,5 kW cấp điện trại & thiết bị ngoài trời' },
        { label: 'Cabin', value: 'Cách âm đa lớp, ghế bọc da chống thấm' },
        { label: 'Điều hòa', value: 'Tự động 2 vùng độc lập' },
      ],
    },
  },
  {
    id: 'lv-7-mpv',
    slug: 'lv-7-mpv',
    name: 'LV-7 MPV',
    group: 'gia-dinh',
    bodyType: 'MPV 7 chỗ',
    tagline: 'MPV thuần điện 3 hàng ghế chở đủ 7 người lớn, thực tải 650 kg.',
    basePrice: 695000000,
    priceNote: 'Giá đã gồm VAT, tùy chọn thuê pin linh hoạt hoặc kèm pin LFP',
    seats: 7,
    payload: '650 kg',
    chargingTime: '30 phút (10–80%)',
    warranty: '10 năm xe & pin LFP',
    versions: [
      { id: 'mpv-std', name: 'Standard', price: 695000000, rangeKm: 450, hp: 201, batteryKwh: 76, accel: '8,5 giây' },
      { id: 'mpv-plus', name: 'Plus', price: 778000000, rangeKm: 495, hp: 241, batteryKwh: 86, accel: '7,9 giây', recommended: true },
      { id: 'mpv-max', name: 'Max', price: 869000000, rangeKm: 540, hp: 310, batteryKwh: 96, accel: '6,8 giây' },
    ],
    colors: [
      { id: 'mpv7-ocean', name: 'Xanh Đại Dương Slate', hex: '#1E4E68', image: '/assets/cars/catalog-32/lv-7-mpv-ocean.webp' },
      { id: 'mpv7-black', name: 'Đen Huyền Bí', hex: '#111827', image: '', missingFront34: true },
    ],
    gallery: {
      interior: '/assets/cars/editorial/lv-sport-gt-cockpit.webp',
      detail: '/assets/cars/editorial/lv-7-mpv-detail.webp',
    },
    specsByTab: {
      'Tổng quan': [
        { label: 'Phân khúc nhu cầu', value: 'Gia đình • MPV 7 chỗ' },
        { label: 'Cấu hình ghế', value: '7 người (2-2-3 thương gia)' },
        { label: 'Khối lượng thực tải', value: '650 kg' },
        { label: 'Bảo hành chính hãng', value: '10 năm / không giới hạn km' },
      ],
      'Động cơ & Pin': [
        { label: 'Công suất tối đa', value: '201 – 310 HP' },
        { label: 'Dung lượng pin LFP', value: '76 – 96 kWh' },
        { label: 'Quãng đường 1 lần sạc', value: '450 – 540 km' },
        { label: 'Sạc nhanh DC', value: '30 phút (10–80%)' },
      ],
      'Kích thước': [
        { label: 'Dài x Rộng x Cao', value: '4.740 x 1.872 x 1.723 mm' },
        { label: 'Chiều dài cơ sở', value: '2.920 mm' },
        { label: 'Dung tích cốp khi gập hàng 3', value: '1.150 lít' },
      ],
      'An toàn & ADAS': [
        { label: 'Hệ thống ADAS', value: 'Ga thích ứng, cảnh báo lệch làn & cắt ngang' },
        { label: 'Túi khí', value: '8 túi khí dọc 3 hàng ghế' },
        { label: 'Hỗ trợ đỗ', value: 'Camera 360° toàn cảnh' },
      ],
      'Tiện nghi': [
        { label: 'Điều hòa', value: 'Đa vùng độc lập có cửa gió cho cả 3 hàng ghế' },
        { label: 'Cổng sạc', value: '6 cổng USB-C công suất cao' },
        { label: 'Hàng ghế 2', value: 'Trượt ngả thương gia kèm bệ tỳ tay' },
      ],
    },
  },

  // =========================================================================
  // NHÓM 4: HIỆU NĂNG (Performance & Flagship)
  // =========================================================================
  {
    id: 'lv-sport-gt',
    slug: 'lv-sport-gt',
    name: 'LV-Sport GT',
    group: 'hieu-nang',
    bodyType: 'Coupe 2 chỗ',
    tagline: 'Coupé thể thao thuần điện 2 chỗ tăng tốc 0–100 km/h trong 3,1 giây.',
    basePrice: 690000000,
    priceNote: 'Giá đã gồm VAT, tùy chọn thuê pin hoặc kèm pin LFP 82 kWh',
    seats: 2,
    payload: '220 kg',
    chargingTime: '22 phút (10–80%)',
    warranty: '10 năm xe & pin LFP',
    versions: [
      { id: 'lv-sport-base', name: 'Base', price: 690000000, rangeKm: 480, hp: 280, batteryKwh: 72, accel: '4,2 giây' },
      { id: 'lv-sport-s', name: 'Sport S', price: 749000000, rangeKm: 520, hp: 380, batteryKwh: 82, accel: '3,5 giây', recommended: true },
      { id: 'lv-sport-track', name: 'Track', price: 829000000, rangeKm: 540, hp: 450, batteryKwh: 82, accel: '3,1 giây' },
    ],
    colors: [
      { id: 'sport-red', name: 'Đỏ Đua Rosso Sport', hex: '#B91C1C', image: '/assets/cars/catalog-32/lv-sport-gt-red.webp' },
      { id: 'sport-cobalt', name: 'Xanh Cobalt Racing', hex: '#0055AA', image: '/assets/cars/catalog-32/lv-sport-gt-cobalt.webp', extraPrice: 8000000 },
      { id: 'sport-black', name: 'Đen Carbon Stealth', hex: '#111827', image: '/assets/cars/catalog-32/lv-sport-gt-black.webp' },
      { id: 'sport-silver', name: 'Bạc Bạch Kim', hex: '#CBD5E1', image: '/assets/cars/catalog-32/lv-sport-gt-silver.webp' },
    ],
    gallery: {
      interior: '/assets/cars/editorial/lv-sport-gt-cockpit.webp',
      detail: '/assets/cars/editorial/lv-sport-gt-detail.webp',
    },
    specsByTab: {
      'Tổng quan': [
        { label: 'Phân khúc nhu cầu', value: 'Hiệu năng • Coupé thể thao 2 chỗ' },
        { label: 'Số chỗ ngồi', value: '2 ghế Bucket Seat' },
        { label: 'Hệ số cản gió', value: '0,21 Cd siêu khí động học' },
        { label: 'Khoang hành lý trước & sau', value: '240 lít' },
      ],
      'Động cơ & Pin': [
        { label: 'Hệ truyền động', value: 'RWD / Dual Motor AWD' },
        { label: 'Công suất cực đại', value: '280 – 450 HP' },
        { label: 'Dung lượng pin LFP', value: '72 – 82 kWh làm mát lỏng' },
        { label: 'Sạc nhanh DC 250kW (10–80%)', value: '22 phút' },
      ],
      'Kích thước': [
        { label: 'Dài x Rộng x Cao', value: '4.490 x 1.910 x 1.340 mm' },
        { label: 'Trọng lượng không tải', value: '1.780 kg phân bổ 50:50' },
        { label: 'Bộ phanh', value: 'Phanh hiệu năng cao đa pít-tông / Đĩa gốm Carbon (bản Track)' },
      ],
      'An toàn & ADAS': [
        { label: 'Kiểm soát bám đường', value: 'Torque Vectoring 4 bánh độc lập' },
        { label: 'Gói ADAS', value: 'ADAS Lv.2 + Cảnh báo điểm mù tốc độ cao' },
        { label: 'Khung xe', value: 'Khung nhôm đúc nguyên khối' },
      ],
      'Tiện nghi': [
        { label: 'Buồng lái', value: 'Màn hình toàn cảnh cong 15,6 inch + AI Assistant' },
        { label: 'Nội thất', value: 'Da Alcantara + Ốp sợi Carbon thật' },
        { label: 'Âm thanh', value: 'Hệ thống 12 loa hiệu suất cao' },
      ],
    },
  },
  {
    id: 'lv-7-prestige',
    slug: 'lv-7-prestige',
    name: 'LV-7 Prestige',
    group: 'hieu-nang',
    bodyType: 'Flagship SUV 7 chỗ',
    tag: 'Flagship',
    tagline: 'SUV Flagship đầu bảng hội tụ treo khí nén, 580 HP AWD & nội thất thương gia.',
    basePrice: 950000000,
    priceNote: 'Giá đã gồm VAT & Pin dung lượng lớn kèm đặc quyền VIP Care',
    seats: 7,
    payload: '680 kg',
    chargingTime: '20 phút (10–80%)',
    warranty: '10 năm VIP toàn diện',
    versions: [
      { id: 'p7-std', name: 'Standard', price: 950000000, rangeKm: 540, hp: 360, batteryKwh: 98, accel: '5,4 giây' },
      { id: 'p7-plus', name: 'Plus', price: 1064000000, rangeKm: 600, hp: 460, batteryKwh: 112, accel: '4,5 giây', recommended: true },
      { id: 'p7-max', name: 'Max', price: 1188000000, rangeKm: 650, hp: 580, batteryKwh: 124, accel: '3,7 giây' },
    ],
    colors: [
      { id: 'p7-indigo', name: 'Xanh Indigo Flagship', hex: '#1D3557', image: '/assets/cars/catalog-32/lv-7-prestige-indigo.webp' },
      { id: 'p7-silver', name: 'Bạc Platinum Satin', hex: '#94A3B8', image: '/assets/cars/catalog-32/lv-7-prestige-silver.webp' },
      { id: 'p7-black', name: 'Đen Obsidian Executive', hex: '#0F172A', image: '/assets/cars/catalog-32/lv-7-prestige-black.webp' },
    ],
    gallery: {
      interior: '/assets/cars/editorial/lv-sport-gt-cockpit.webp',
      detail: '/assets/cars/campaign/story-charging.webp',
    },
    specsByTab: {
      'Tổng quan': [
        { label: 'Phân khúc nhu cầu', value: 'Hiệu năng • Flagship SUV 7 chỗ' },
        { label: 'Cấu hình nội thất', value: '6 ghế Captain / 7 chỗ hạng nhất' },
        { label: 'Khối lượng thực tải', value: '680 kg' },
        { label: 'Bảo hành VIP', value: '10 năm kèm xe thay thế khi bảo dưỡng' },
      ],
      'Động cơ & Pin': [
        { label: 'Kiến trúc điện áp', value: '800V thế hệ mới sạc 350kW' },
        { label: 'Công suất tối đa', value: '360 – 580 HP AWD' },
        { label: 'Dung lượng pin', value: '98 – 124 kWh' },
        { label: 'Quãng đường 1 lần sạc', value: '540 – 650 km' },
      ],
      'Kích thước': [
        { label: 'Dài x Rộng x Cao', value: '5.090 x 1.985 x 1.760 mm' },
        { label: 'Hệ thống treo', value: 'Treo khí nén thích ứng tự nâng hạ gầm' },
        { label: 'Chiều dài cơ sở', value: '3.080 mm' },
      ],
      'An toàn & ADAS': [
        { label: 'Hệ thống tự hành', value: 'LiDAR + ADAS Lv.2+ tự động chuyển làn cao tốc' },
        { label: 'Kính chắn gió', value: 'HUD thực tế ảo AR 3D trên kính lái' },
        { label: 'Túi khí', value: '11 túi khí toàn khoang' },
      ],
      'Tiện nghi': [
        { label: 'Ghế thương gia', value: 'Massage 10 điểm, sưởi, làm mát & bệ đỡ bắp chân' },
        { label: 'Âm thanh', value: 'Hệ thống 20 loa vòm Acoustic 3D' },
        { label: 'Cách âm', value: 'Kính 2 lớp chống ồn chủ động ANC' },
      ],
    },
  },

  // =========================================================================
  // NHÓM 5: DOANH NGHIỆP (Business - Tách riêng khối khách hàng doanh nghiệp)
  // =========================================================================
  {
    id: 'lv-cargo-v9',
    slug: 'lv-cargo-v9',
    name: 'LV-Cargo V9',
    group: 'doanh-nghiep',
    bodyType: 'Xe tải van điện',
    tagline: 'Xe tải van thuần điện chở hàng 900 kg (2.600L), chạy nội đô 24/24 không cấm giờ.',
    basePrice: 245000000,
    priceNote: 'Giá đã gồm VAT, ưu đãi chiết khấu theo lô cho doanh nghiệp vận tải',
    seats: 2,
    payload: '900 kg (2.600L)',
    chargingTime: '42 phút (10–70%)',
    warranty: '8 năm / 300.000 km thương mại',
    versions: [
      { id: 'v9-std', name: 'Standard (Thuê Pin)', price: 245000000, rangeKm: 220, hp: 45, batteryKwh: 38, accel: 'Leo dốc 20%', recommended: true },
      { id: 'v9-plus', name: 'Plus (Kèm Pin LFP)', price: 295000000, rangeKm: 240, hp: 54, batteryKwh: 45, accel: 'Leo dốc 24%' },
      { id: 'v9-max', name: 'Max (Thùng Lạnh 24/7)', price: 345000000, rangeKm: 270, hp: 68, batteryKwh: 52, accel: 'Leo dốc 26%' },
    ],
    colors: [
      { id: 'v9-white', name: 'Trắng Ngọc Trai', hex: '#F8FAFC', image: '/assets/cars/catalog-32/lv-cargo-v9-white.webp' },
      { id: 'v9-silver', name: 'Bạc Thương Mại', hex: '#CBD5E1', image: '', missingFront34: true },
    ],
    gallery: {
      interior: '/assets/cars/editorial/lv-cargo-v9-detail.webp',
      detail: '/assets/cars/editorial/lv-cargo-v9-rear34.webp',
    },
    specsByTab: {
      'Tổng quan': [
        { label: 'Phân khúc nhu cầu', value: 'Doanh nghiệp • Van điện chở hàng 2 chỗ' },
        { label: 'Khối lượng thực tải', value: '900 kg' },
        { label: 'Dung tích khoang hàng', value: '2.600 lít (sàn phẳng)' },
        { label: 'Quy chuẩn nội đô', value: 'Lưu thông 24/24 không vướng cấm giờ' },
      ],
      'Động cơ & Pin': [
        { label: 'Công suất tối đa', value: '45 – 54 HP tải nặng' },
        { label: 'Dung lượng pin LFP', value: '38 – 45 kWh' },
        { label: 'Quãng đường 1 lần sạc', value: '220 – 240 km' },
        { label: 'Sạc nhanh DC (10–70%)', value: '42 phút' },
      ],
      'Kích thước': [
        { label: 'Dài x Rộng x Cao', value: '4.480 x 1.680 x 1.920 mm' },
        { label: 'Kích thước lọt lòng thùng', value: '2.450 x 1.480 x 1.280 mm' },
        { label: 'Cửa xếp hàng', value: 'Cửa trượt 2 bên + Cửa đôi mở 180°' },
      ],
      'An toàn & ADAS': [
        { label: 'Hệ thống phanh', value: 'ABS, EBD + Phanh tái sinh thu hồi năng lượng' },
        { label: 'Hỗ trợ đỗ tải', value: 'Camera lùi & cảm biến cảnh báo sau' },
        { label: 'Khung gầm', value: 'Cầu sau nhíp lá chịu tải nặng 900 kg' },
      ],
      'Tiện nghi': [
        { label: 'Quản lý đội xe', value: 'GPS tracking, báo mức pin & bảo dưỡng từ xa' },
        { label: 'Cabin', value: 'Điều hòa mát sâu & 2 cổng sạc USB' },
        { label: 'Vách ngăn', value: 'Vách thép kín tách biệt khoang hàng & cabin' },
      ],
    },
  },
];

export const HERO_EXTRA_CARS: CatalogCar[] = [
  {
    id: 'lv-trail-x7',
    slug: 'lv-trail-x7',
    name: 'LV-Trail X7',
    group: 'gia-dinh',
    bodyType: 'SUV 4x4 Địa hình',
    tag: 'Mới',
    tagline: 'SUV điện 4x4 địa hình: Ba khóa vi sai · Gầm cao 260 mm · Lội nước 800 mm.',
    basePrice: 820000000,
    priceNote: 'Giá đã gồm VAT, kèm pin LFP chống nước IP68 và gói hỗ trợ off-road',
    seats: 5,
    payload: '750 kg',
    chargingTime: '26 phút (10–80%)',
    warranty: '10 năm xe & pin LFP',
    versions: [
      { id: 'x7-std', name: 'Standard 4x4', price: 820000000, rangeKm: 460, hp: 360, batteryKwh: 88, accel: '5,8 giây' },
      { id: 'x7-plus', name: 'Expedition', price: 910000000, rangeKm: 520, hp: 450, batteryKwh: 102, accel: '4,9 giây', recommended: true },
      { id: 'x7-max', name: 'Summit Max', price: 995000000, rangeKm: 580, hp: 540, batteryKwh: 115, accel: '4,2 giây' },
    ],
    colors: [
      {
        id: 'x7-olive-white',
        name: 'Trắng Olive Expedition',
        hex: '#556B4F',
        image: '/assets/cars/covers/cover-trail-x7-1920w.webp',
      },
    ],
    gallery: {
      interior: '/assets/cars/editorial/lv-sport-gt-cockpit.webp',
      detail: '/assets/cars/covers/cover-trail-x7-1920w.webp',
    },
    specsByTab: {
      'Tổng quan': [
        { label: 'Phân khúc nhu cầu', value: 'Địa hình • SUV 4x4 thuần điện' },
        { label: 'Số chỗ ngồi', value: '5 hành khách' },
        { label: 'Khả năng lội nước', value: '800 mm chuẩn IP68' },
        { label: 'Bảo hành chính hãng', value: '10 năm / không giới hạn km' },
      ],
      'Động cơ & Pin': [
        { label: 'Hệ dẫn động', value: 'Dual Motor 4x4 + Ba khóa vi sai' },
        { label: 'Công suất tối đa', value: '360 – 540 HP' },
        { label: 'Dung lượng pin LFP', value: '88 – 115 kWh' },
        { label: 'Quãng đường 1 lần sạc', value: '460 – 580 km' },
      ],
      'Kích thước': [
        { label: 'Dài x Rộng x Cao', value: '4.860 x 1.980 x 1.890 mm' },
        { label: 'Khoảng sáng gầm', value: '260 mm vượt địa hình' },
        { label: 'Góc tiếp cận / thoát', value: '34° / 31°' },
      ],
      'An toàn & ADAS': [
        { label: 'Kiểm soát địa hình', value: 'Ba khóa vi sai điện tử + Tank Turn' },
        { label: 'Camera gầm xe', value: 'Xuyên gầm 540° Clear Chassis View' },
        { label: 'Gói ADAS', value: 'ADAS Lv.2 + Hỗ trợ đổ đèo dốc gắt' },
      ],
      'Tiện nghi': [
        { label: 'Giá nóc & Đèn LED', value: 'Tích hợp thanh LED trợ sáng expedition' },
        { label: 'Nguồn điện ngoài V2L', value: '3,5 kW cấp điện cắm trại' },
        { label: 'Màn hình trung tâm', value: '15,6 inch chống chói + Bản đồ địa hình' },
      ],
    },
  },
];

export type DetailAccordionKey =
  | 'Ngoại thất'
  | 'Nội thất'
  | 'An toàn'
  | 'Công nghệ'
  | 'Cấu tạo & cơ chế';

export interface DetailAccordionItem {
  key: DetailAccordionKey;
  title: string;
  description: string;
  image: string;
}

export interface DetailSpecGroup {
  groupTitle: 'Kích thước' | 'Động cơ & Pin' | 'Sạc' | 'An toàn';
  rows: { label: string; value: string }[];
}

export function getBodyStyleCategory(bodyType: string): string {
  const b = bodyType.toLowerCase();
  if (b.includes('mini')) return 'Mini';
  if (b.includes('hatchback')) return 'Hatchback';
  if (b.includes('cuv')) return 'CUV';
  if (b.includes('sedan')) return 'Sedan';
  if (b.includes('bán tải')) return 'Bán tải';
  if (b.includes('mpv')) return 'MPV';
  if (b.includes('coupe')) return 'Coupe';
  if (b.includes('van')) return 'Xe tải van';
  if (b.includes('suv')) return 'SUV';
  return bodyType;
}

export function getDetailSpecGroups(car: CatalogCar, ver: CatalogCarVersion): DetailSpecGroup[] {
  return [
    {
      groupTitle: 'Kích thước',
      rows: [
        ...(car.specsByTab['Kích thước'] || []),
        { label: 'Số chỗ ngồi', value: `${car.seats} chỗ` },
        { label: 'Khối lượng thực tải', value: car.payload },
      ],
    },
    {
      groupTitle: 'Động cơ & Pin',
      rows: [
        { label: `Phiên bản đang chọn (${ver.name})`, value: `${ver.hp} HP • Pin ${ver.batteryKwh} kWh` },
        { label: 'Quãng đường phiên bản', value: `${ver.rangeKm} km / lần sạc` },
        { label: 'Khả năng tăng tốc', value: ver.accel },
        ...(car.specsByTab['Động cơ & Pin'] || []),
      ],
    },
    {
      groupTitle: 'Sạc',
      rows: [
        { label: 'Thời gian sạc nhanh DC', value: car.chargingTime },
        { label: 'Hệ thống trạm sạc công cộng', value: 'Hơn 150.000 cổng sạc VIETCHARGE toàn quốc' },
        { label: 'Bảo hành pin LFP', value: car.warranty },
      ],
    },
    {
      groupTitle: 'An toàn',
      rows: [
        ...(car.specsByTab['An toàn & ADAS'] || []),
      ],
    },
  ];
}

export function getDetailAccordions(car: CatalogCar): DetailAccordionItem[] {
  const extImg = car.colors[0]?.image || car.gallery.detail;
  const intImg = car.gallery.interior || '/assets/cars/editorial/lv-sport-gt-cockpit.webp';
  const detImg = car.gallery.detail || '/assets/cars/campaign/story-detail.webp';
  return [
    {
      key: 'Ngoại thất',
      title: `Thiết kế khí động học & nhận diện ánh sáng ${car.name}`,
      description: `${car.tagline} Thân vỏ dập liền khối tối ưu lực cản gió, đi kèm dải đèn định vị LED toàn chiều rộng và mâm hợp kim đa chấu cắt CNC cân bằng khí động học.`,
      image: extImg,
    },
    {
      key: 'Nội thất',
      title: `Khoang lái ${car.seats} chỗ công thái học & vật liệu thân thiện`,
      description: `Bố trí không gian phẳng tối ưu cho cả hành khách lẫn khoang chứa đồ. Ghế ngồi ôm sát cơ thể, cách âm đa lớp tĩnh lặng đặc trưng xe thuần điện và lọc bụi mịn PM2.5.`,
      image: intImg,
    },
    {
      key: 'An toàn',
      title: 'Khung gầm hấp thụ xung lực & gói bảo vệ chủ động',
      description: `Cấu trúc khung thép cường lực kết hợp hộp pin bảo vệ đa lớp đạt chuẩn chống nước cao. Trang bị cân bằng điện tử ESC, phanh tái sinh thông minh và camera toàn cảnh.`,
      image: '/assets/cars/campaign/story-detail.webp',
    },
    {
      key: 'Công nghệ',
      title: 'Trợ lý thông minh Tiếng Việt & kết nối OTA từ xa',
      description: `Màn hình điều khiển trung tâm độ phân giải cao hỗ trợ điều khiển giọng nói tự nhiên, định vị trạm sạc trống theo thời gian thực và nâng cấp phần mềm qua mạng.`,
      image: detImg,
    },
    {
      key: 'Cấu tạo & cơ chế',
      title: 'Hệ truyền động thuần điện LFP hiệu suất cao',
      description: `Pin LFP dung lượng tối ưu (sạc nhanh DC chỉ ${car.chargingTime}) tích hợp làm mát dung dịch tuần hoàn, cấp mô-men xoắn tức thì cho phản hồi chân ga mượt mà trên mọi cung đường.`,
      image: '/assets/cars/campaign/story-charging.webp',
    },
  ];
}
