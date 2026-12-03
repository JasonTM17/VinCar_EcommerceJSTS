export type HeroSlideId = 'offer' | 'sedan-s3' | 'prestige' | 'trail-x7' | 'warranty';

export interface HeroSlideData {
  id: HeroSlideId;
  tabLabel: string;
  carId: string;
  tone: 'dark' | 'light';
  image: string;
  srcSet: string;
  alt: string;
  objectPosition: string;
  eyebrow: string;
  headline: string;
  subtitle: string;
  price: string;
  badge?: string;
  tagline?: string;
  features?: string[];
  offerPercent?: { flat: string; value: string; suffix: string };
  contactLine?: string;
  bottomBar?: { hotline: string; website: string };
  primaryCta: { label: string; openDetail?: boolean };
  secondaryCta?: { label: string };
}

const buildSrcSet = (base: string) =>
  `${base}-1920w.webp 1920w, ${base}-2560w.webp 2560w, ${base}-3840w.webp 3840w`;

export const HERO_SLIDES: HeroSlideData[] = [
  {
    id: 'offer',
    tabLabel: 'Ưu đãi năm mới',
    carId: 'lv-urban-c5',
    tone: 'dark',
    image: '/assets/cars/covers/cover-offer-1920w.webp',
    srcSet: buildSrcSet('/assets/cars/covers/cover-offer'),
    alt: 'Lạc Việt EV — Ưu đãi năm mới giảm thẳng 10%',
    objectPosition: 'center 60%',
    eyebrow: 'ƯU ĐÃI NĂM MỚI',
    headline: 'Ưu Đãi Năm Mới',
    offerPercent: { flat: 'Flat', value: '10%', suffix: 'OFF' },
    subtitle: 'Giảm thẳng 10% — Áp dụng toàn bộ dòng xe Lạc Việt EV',
    price: 'Từ 189.000.000 VNĐ',
    contactLine: 'lacvietev.vn · 1900 26 02 88',
    primaryCta: { label: 'Khám phá ưu đãi →', openDetail: false },
    secondaryCta: { label: 'Đăng ký lái thử' },
  },
  {
    id: 'sedan-s3',
    tabLabel: 'LV-Sedan S3',
    carId: 'lv-sedan-s3',
    tone: 'light',
    image: '/assets/cars/covers/cover-sedan-s3-1920w.webp',
    srcSet: buildSrcSet('/assets/cars/covers/cover-sedan-s3'),
    alt: 'Lạc Việt LV-Sedan S3 — Cabin thông minh với màn hình trung tâm 15,6 inch',
    objectPosition: 'center center',
    eyebrow: 'RA MẮT',
    headline: 'LV-SEDAN S3',
    subtitle: 'Màn hình trung tâm 15,6 inch · Trợ lý AI tiếng Việt · Sạc 10–80% trong 24 phút',
    badge: 'Đã có xe lái thử tại showroom',
    price: 'Từ 479.000.000 VNĐ',
    primaryCta: { label: 'Khám phá LV-Sedan S3 →', openDetail: true },
    secondaryCta: { label: 'Đăng ký lái thử' },
  },
  {
    id: 'prestige',
    tabLabel: 'LV-7 Prestige',
    carId: 'lv-7-prestige',
    tone: 'dark',
    image: '/assets/cars/covers/cover-prestige-1920w.webp',
    srcSet: buildSrcSet('/assets/cars/covers/cover-prestige'),
    alt: 'Lạc Việt LV-7 Prestige — Khoang thương gia 6 và 7 chỗ dành cho gia đình ba thế hệ',
    objectPosition: 'center 52%',
    eyebrow: 'LV-7 PRESTIGE',
    headline: 'Sáu chỗ hay bảy chỗ, đều sang trọng',
    subtitle: 'Chuyên cơ mặt đất cho gia đình đa thế hệ — trần kính toàn cảnh, ghế da kem cao cấp.',
    features: [
      'Sáu chỗ · Ghế thương gia ngả 135°',
      'Bảy chỗ · Lối đi giữa rộng nhất phân khúc',
    ],
    price: 'Từ 950.000.000 VNĐ',
    primaryCta: { label: 'Khám phá LV-7 Prestige →', openDetail: true },
    secondaryCta: { label: 'Đăng ký lái thử' },
  },
  {
    id: 'trail-x7',
    tabLabel: 'LV-Trail X7',
    carId: 'lv-trail-x7',
    tone: 'dark',
    image: '/assets/cars/covers/cover-trail-x7-1920w.webp',
    srcSet: buildSrcSet('/assets/cars/covers/cover-trail-x7'),
    alt: 'Lạc Việt LV-Trail X7 — SUV điện 4x4 chinh phục mọi địa hình trên đỉnh núi',
    objectPosition: 'center 55%',
    eyebrow: 'LV-TRAIL X7 · 4X4 THUẦN ĐIỆN',
    badge: 'ĐỐI TÁC CỦA MỌI CUNG ĐƯỜNG',
    headline: 'LV-TRAIL X7',
    tagline: 'CHINH PHỤC ĐỈNH CAO',
    subtitle: 'Ba khóa vi sai · Gầm cao 260 mm · Lội nước 800 mm',
    price: 'Từ 820.000.000 VNĐ',
    primaryCta: { label: 'Khám phá LV-Trail X7 →', openDetail: true },
    secondaryCta: { label: 'Đăng ký lái thử' },
  },
  {
    id: 'warranty',
    tabLabel: 'Bảo vệ hành trình',
    carId: 'lv-sport-gt',
    tone: 'dark',
    image: '/assets/cars/covers/cover-warranty-1920w.webp',
    srcSet: buildSrcSet('/assets/cars/covers/cover-warranty'),
    alt: 'Lạc Việt LV-Sport GT — Bảo vệ mọi hành trình cùng biểu tượng chim Lạc vàng',
    objectPosition: 'center 55%',
    eyebrow: 'CAM KẾT AN TÂM TOÀN DIỆN',
    headline: 'BẢO VỆ MỌI HÀNH TRÌNH',
    subtitle: 'Bảo hành pin 10 năm · Cứu hộ 24/7 · Sạc VIETCHARGE toàn quốc',
    price: 'Từ 690.000.000 VNĐ',
    bottomBar: {
      hotline: 'Hotline 1900 26 02 88',
      website: 'lacvietev.vn',
    },
    primaryCta: { label: 'Xem chính sách bảo hành →', openDetail: true },
  },
];
