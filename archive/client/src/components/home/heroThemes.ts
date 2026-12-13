import { VehicleModel } from '../../types/api';

export interface HeroMetric {
  value: string;
  label: string;
}

export interface HeroModelTheme {
  edition: string;
  categoryTag: string;
  bgColor: string;
  bgColorDark: string;
  accentGlow: string;
  floorTint: string;
  isLight?: boolean;
  headlineOverride?: string;
  summaryOverride?: string;
  buildMetrics: (v: VehicleModel) => HeroMetric[];
}

const NB = '\u00A0';

const maxRange = (v: VehicleModel) =>
  Math.max(...(v.variants || []).map((x) => x.rangePerCharge || 0), 0);

const maxHp = (v: VehicleModel) =>
  Math.max(...(v.variants || []).map((x) => x.powerHp || 0), 0);

export const HERO_THEMES: Record<string, HeroModelTheme> = {
  'lv-sport-gt': {
    edition: '01',
    categoryTag: 'PERFORMANCE COUPE · DUAL MOTOR AWD',
    bgColor: '#6E1117',
    bgColorDark: '#160406',
    accentGlow: '#FF4B4B',
    floorTint: 'rgba(138, 22, 30, 0.28)',
    summaryOverride: 'Coupe thuần điện khí động học, tăng tốc bứt phá từ hai mô-tơ AWD.',
    buildMetrics: (v) => [
      { value: `3,1${NB}s`, label: '0–100 km/h' },
      { value: `${maxHp(v) || 450}${NB}HP`, label: 'Công suất' },
      { value: `${maxRange(v) || 540}${NB}km`, label: 'Chuẩn WLTP' },
      { value: `22${NB}phút`, label: 'Sạc 10–80%' },
    ],
  },
  'lv-urban-c5': {
    edition: '02',
    categoryTag: 'URBAN CUV · ADAS CẤP ĐỘ 2',
    bgColor: '#163D32',
    bgColorDark: '#06130F',
    accentGlow: '#34D399',
    floorTint: 'rgba(26, 98, 76, 0.28)',
    summaryOverride: 'CUV đô thị gầm cao 180 mm, thiết kế thanh lịch cho nhịp sống hiện đại.',
    buildMetrics: (v) => [
      { value: `${maxRange(v) || 410}${NB}km`, label: 'Quãng đường' },
      { value: `${maxHp(v) || 174}${NB}HP`, label: 'Công suất' },
      { value: `${v.passengerCapacity || 5}${NB}chỗ`, label: 'Hành khách' },
      { value: `${v.payloadKg || 420}${NB}kg`, label: 'Thực tải' },
    ],
  },
  'lv-mini-m4': {
    edition: '03',
    categoryTag: 'ATELIER CITY MICRO EV · COMPACT ICON',
    bgColor: '#DDD0BA',
    bgColorDark: '#A6967A',
    accentGlow: '#9A7542',
    floorTint: 'rgba(116, 96, 66, 0.20)',
    isLight: true,
    summaryOverride: 'Nhỏ gọn tinh tế, linh hoạt xoay trở và đỗ xe dễ dàng mọi tuyến phố.',
    buildMetrics: (v) => [
      { value: `${maxRange(v) || 215}${NB}km`, label: 'Di chuyển phố' },
      { value: `${v.passengerCapacity || 4}${NB}chỗ`, label: 'Hành khách' },
      { value: `${v.payloadKg || 300}${NB}kg`, label: 'Thực tải' },
      { value: `36${NB}phút`, label: 'Sạc 10–70%' },
    ],
  },
  'lv-5-suv': {
    edition: '04',
    categoryTag: 'C-SUV ELECTRIC · AWD & ADAS LV.2',
    bgColor: '#132B52',
    bgColorDark: '#060D1C',
    accentGlow: '#38BDF8',
    floorTint: 'rgba(28, 76, 148, 0.28)',
    summaryOverride: 'SUV điện gia đình năm chỗ rộng rãi, vận hành vững vàng trên mọi cung đường.',
    buildMetrics: (v) => [
      { value: `5,8${NB}s`, label: '0–100 km/h' },
      { value: `${maxHp(v) || 349}${NB}HP`, label: 'AWD 2 cầu' },
      { value: `${maxRange(v) || 431}${NB}km`, label: 'Chuẩn WLTP' },
      { value: `${v.payloadKg || 450}${NB}kg`, label: 'Thực tải' },
    ],
  },
  'lv-7-mpv': {
    edition: '05',
    categoryTag: 'EXECUTIVE 7-SEAT MPV · LOUNGE CLASS',
    bgColor: '#1E3C4A',
    bgColorDark: '#09141A',
    accentGlow: '#7DD3FC',
    floorTint: 'rgba(42, 102, 128, 0.28)',
    summaryOverride: 'Không gian 3 hàng ghế hạng thương gia rộng rãi cho gia đình & doanh nghiệp.',
    buildMetrics: (v) => [
      { value: `${v.passengerCapacity || 7}${NB}chỗ`, label: '3 hàng ghế' },
      { value: `${v.payloadKg || 650}${NB}kg`, label: 'Thực tải' },
      { value: `${maxRange(v) || 470}${NB}km`, label: 'Quãng đường' },
      { value: `${maxHp(v) || 241}${NB}HP`, label: 'Công suất' },
    ],
  },
  'lv-cargo-v9': {
    edition: '06',
    categoryTag: 'COMMERCIAL EV VAN · KHÔNG CẤM GIỜ NỘI ĐÔ',
    bgColor: '#2B3340',
    bgColorDark: '#0D1016',
    accentGlow: '#60A5FA',
    floorTint: 'rgba(72, 112, 168, 0.24)',
    summaryOverride: 'Van điện vận tải nội đô bền bỉ, khoang hàng siêu rộng 2.600L & chi phí tối ưu.',
    buildMetrics: (v) => [
      { value: `${v.payloadKg || 900}${NB}kg`, label: 'Thực tải' },
      { value: `2.600${NB}L`, label: 'Khoang hàng' },
      { value: `${maxRange(v) || 240}${NB}km`, label: '1 lần sạc' },
      { value: `24/7`, label: 'Vào phố tự do' },
    ],
  },
};

export function getHeroTheme(vehicle: VehicleModel, index: number): HeroModelTheme {
  const found = HERO_THEMES[vehicle.slug];
  if (found) return found;
  return {
    edition: String(index + 1).padStart(2, '0'),
    categoryTag: (vehicle.posterCategoryLabel || 'Ô TÔ THUẦN ĐIỆN').toUpperCase(),
    bgColor: vehicle.bgColor || '#262A32',
    bgColorDark: vehicle.bgColorDark || '#0D0F14',
    accentGlow: '#60A5FA',
    floorTint: 'rgba(100, 116, 139, 0.22)',
    buildMetrics: (v) => [
      { value: `${maxHp(v) || 200}${NB}HP`, label: 'Công suất' },
      { value: `${maxRange(v) || 400}${NB}km`, label: 'Quãng đường' },
      { value: `${v.passengerCapacity || 5}${NB}chỗ`, label: 'Hành khách' },
      { value: `${v.payloadKg || 400}${NB}kg`, label: 'Thực tải' },
    ],
  };
}
