import axios from 'axios';
import {
  FALLBACK_CHARGING_STATIONS,
  FALLBACK_SHOWROOMS,
  FALLBACK_VEHICLES,
} from '../data/fallbackData';
import {
  ChargingStation,
  ChatMessage,
  ChatResponse,
  ChatStatus,
  DepositOrder,
  Showroom,
  User,
  VehicleCategory,
  VehicleModel,
  VehicleType,
} from '../types/api';

const API_BASE_URL = '/api/v1';

export const http = axios.create({
  baseURL: API_BASE_URL,
  timeout: 6000,
});

http.interceptors.request.use((config) => {
  const token = localStorage.getItem('vf_access_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

const SYNCED_STUDIO_IMAGE_MAP: Record<string, string> = {
  'lv-sport-gt': '/assets/cars/catalog-32/lv-sport-gt-pearl.webp',
  'lv-urban-c5': '/assets/cars/catalog-32/lv-urban-c5-pearl.webp',
  'lv-mini-m4': '/assets/cars/catalog-32/lv-mini-m4-pearl.webp',
  'lv-5-suv': '/assets/cars/catalog-32/lv-5-suv-pearl.webp',
  'lv-cargo-v9': '/assets/cars/catalog-32/lv-cargo-v9-pearl.webp',
};

const LOCAL_IMAGE_MAP: Record<string, string> = {
  ...SYNCED_STUDIO_IMAGE_MAP,
  'lv-7-mpv': '/assets/cars/catalog-32/lv-7-mpv-ocean.webp',
};

export function resolveVehicleImage(slug: string, rawUrl?: string | null): string {
  if (rawUrl && rawUrl.startsWith('/assets/cars/catalog-32/')) {
    return rawUrl;
  }
  if (rawUrl && rawUrl.startsWith('/assets/cars/lv-') && !(slug in SYNCED_STUDIO_IMAGE_MAP)) {
    return rawUrl.replace(/\.jpg$/i, '.webp');
  }
  return LOCAL_IMAGE_MAP[slug] || '/assets/cars/catalog-32/lv-sport-gt-pearl.webp';
}

export function formatVnd(amount: number | string): string {
  return Number(amount).toLocaleString('vi-VN') + ' VNĐ';
}

const LOCAL_HERO_TRANSPARENT_MAP: Record<string, { heroImage: string; bgColor: string; bgColorDark: string; posterTitle: string; posterCategoryLabel: string; posterSummary: string }> = {
  'lv-sport-gt': {
    heroImage: '/assets/cars/hero-transparent/lv-sport-gt.webp',
    bgColor: '#7A1519',
    bgColorDark: '#2A0A0C',
    posterTitle: 'SPORT GT',
    posterCategoryLabel: 'Coupe thể thao cá nhân',
    posterSummary: 'Hiệu năng thuần điện hai cầu dẫn đầu phân khúc.',
  },
  'lv-urban-c5': {
    heroImage: '/assets/cars/hero-transparent/lv-urban-c5.webp',
    bgColor: '#1F3B33',
    bgColorDark: '#0B1613',
    posterTitle: 'URBAN C5',
    posterCategoryLabel: 'CUV đô thị cá nhân',
    posterSummary: 'Linh hoạt trong phố đông với năm chỗ ngồi rộng rãi.',
  },
  'lv-mini-m4': {
    heroImage: '/assets/cars/hero-transparent/lv-mini-m4.webp',
    bgColor: '#CDBFA6',
    bgColorDark: '#9D8E75',
    posterTitle: 'MINI M4',
    posterCategoryLabel: 'Ô tô mini đô thị',
    posterSummary: 'Gọn nhẹ tối ưu bốn hành khách cho mọi tuyến phố.',
  },
  'lv-5-suv': {
    heroImage: '/assets/cars/hero-transparent/lv-5-suv.webp',
    bgColor: '#162C46',
    bgColorDark: '#09121E',
    posterTitle: 'LV-5 SUV',
    posterCategoryLabel: 'SUV điện hạng C',
    posterSummary: 'Tiện nghi gia đình năm chỗ và trợ lái thông minh.',
  },
  'lv-7-mpv': {
    heroImage: '/assets/cars/hero-transparent/lv-7-mpv.webp',
    bgColor: '#2E3D4B',
    bgColorDark: '#121920',
    posterTitle: 'LV-7 MPV',
    posterCategoryLabel: 'MPV điện gia đình',
    posterSummary: 'Không gian ba hàng ghế thực thụ cho bảy hành khách.',
  },
  'lv-cargo-v9': {
    heroImage: '/assets/cars/hero-transparent/lv-cargo-v9.webp',
    bgColor: '#3B3F45',
    bgColorDark: '#17191C',
    posterTitle: 'CARGO V9',
    posterCategoryLabel: 'Van điện thương mại',
    posterSummary: 'Vận tải nội đô sạch với sức chứa 2.600 lít.',
  },
};

function normalizeVehicle(v: VehicleModel): VehicleModel {
  const localImg = SYNCED_STUDIO_IMAGE_MAP[v.slug] ?? resolveVehicleImage(v.slug, v.thumbnailUrl);
  const posterMeta = LOCAL_HERO_TRANSPARENT_MAP[v.slug];
  const rawHero = v.heroImage?.startsWith('/assets/cars/hero-transparent/')
    ? v.heroImage.replace(/\.png$/i, '.webp')
    : v.heroImage;
  return {
    ...v,
    thumbnailUrl: localImg,
    heroImage: rawHero || posterMeta?.heroImage || localImg,
    bgColor: v.bgColor || posterMeta?.bgColor || '#27272A',
    bgColorDark: v.bgColorDark || posterMeta?.bgColorDark || '#0F0F12',
    posterTitle: v.posterTitle || posterMeta?.posterTitle || v.name.toUpperCase(),
    posterCategoryLabel: v.posterCategoryLabel || posterMeta?.posterCategoryLabel || 'Ô tô thuần điện',
    posterSummary: v.posterSummary || posterMeta?.posterSummary || v.tagline || '',
    colors: (v.colors || []).map((c) => ({
      ...c,
      imageUrl: resolveVehicleImage(v.slug, c.imageUrl),
    })),
  };
}

const NORMALIZED_FALLBACK_VEHICLES: VehicleModel[] = FALLBACK_VEHICLES.map(normalizeVehicle);

const CACHE_TTL_MS = 60_000;
const FAST_READ_TIMEOUT_MS = 1800;

let vehiclesCache: { data: VehicleModel[]; ts: number } | null = null;
let vehiclesInFlight: Promise<VehicleModel[]> | null = null;

let showroomsCache: { data: Showroom[]; ts: number } | null = null;
let showroomsInFlight: Promise<Showroom[]> | null = null;

let stationsCache: { data: ChargingStation[]; ts: number } | null = null;
let stationsInFlight: Promise<ChargingStation[]> | null = null;

export function getInitialVehicles(): VehicleModel[] {
  return vehiclesCache?.data ?? NORMALIZED_FALLBACK_VEHICLES;
}

export function getInitialShowrooms(): Showroom[] {
  return showroomsCache?.data ?? FALLBACK_SHOWROOMS;
}

function filterVehicles(
  list: VehicleModel[],
  params?: {
    type?: VehicleType;
    category?: VehicleCategory;
    search?: string;
    isFeatured?: boolean;
  },
): VehicleModel[] {
  if (!params) return list;
  return list.filter((v) => {
    if (params.type && v.type !== params.type) return false;
    if (params.category && v.category !== params.category) return false;
    if (params.isFeatured !== undefined && v.isFeatured !== params.isFeatured) return false;
    if (params.search && !v.name.toLowerCase().includes(params.search.toLowerCase())) return false;
    return true;
  });
}

export const vehiclesApi = {
  async getAll(params?: {
    type?: VehicleType;
    category?: VehicleCategory;
    search?: string;
    isFeatured?: boolean;
  }): Promise<VehicleModel[]> {
    const now = Date.now();
    if (vehiclesCache && now - vehiclesCache.ts < CACHE_TTL_MS) {
      return filterVehicles(vehiclesCache.data, params);
    }

    if (!vehiclesInFlight) {
      vehiclesInFlight = http
        .get<VehicleModel[]>('/vehicles', { timeout: FAST_READ_TIMEOUT_MS })
        .then(({ data }) => {
          const normalized = data.map(normalizeVehicle);
          const existingSlugs = new Set(normalized.map((v) => v.slug));
          const extras = NORMALIZED_FALLBACK_VEHICLES.filter((fb) => !existingSlugs.has(fb.slug));
          const merged = [...normalized, ...extras].sort(
            (a, b) => Number(a.basePrice) - Number(b.basePrice),
          );
          vehiclesCache = { data: merged, ts: Date.now() };
          return merged;
        })
        .catch(() => {
          vehiclesCache = { data: NORMALIZED_FALLBACK_VEHICLES, ts: Date.now() };
          return NORMALIZED_FALLBACK_VEHICLES;
        })
        .finally(() => {
          vehiclesInFlight = null;
        });
    }

    const all = await vehiclesInFlight;
    return filterVehicles(all, params);
  },

  getCachedBySlug(slug: string): VehicleModel | undefined {
    const source = vehiclesCache?.data ?? NORMALIZED_FALLBACK_VEHICLES;
    return source.find((v) => v.slug === slug);
  },

  async getBySlug(slug: string): Promise<VehicleModel> {
    const now = Date.now();
    if (vehiclesCache && now - vehiclesCache.ts < CACHE_TTL_MS) {
      const hit = vehiclesCache.data.find((v) => v.slug === slug);
      if (hit) return hit;
    }
    try {
      const { data } = await http.get<VehicleModel>(`/vehicles/${slug}`, {
        timeout: FAST_READ_TIMEOUT_MS,
      });
      return normalizeVehicle(data);
    } catch {
      const found = NORMALIZED_FALLBACK_VEHICLES.find((v) => v.slug === slug);
      return found || NORMALIZED_FALLBACK_VEHICLES[0];
    }
  },
};

export const locationsApi = {
  async getShowrooms(city?: string): Promise<Showroom[]> {
    const filterByCity = (list: Showroom[]) =>
      city ? list.filter((s) => s.city.toLowerCase().includes(city.toLowerCase())) : list;

    const now = Date.now();
    if (showroomsCache && now - showroomsCache.ts < CACHE_TTL_MS) {
      return filterByCity(showroomsCache.data);
    }

    if (!showroomsInFlight) {
      showroomsInFlight = http
        .get<Showroom[]>('/locations/showrooms', { timeout: FAST_READ_TIMEOUT_MS })
        .then(({ data }) => {
          showroomsCache = { data, ts: Date.now() };
          return data;
        })
        .catch(() => {
          showroomsCache = { data: FALLBACK_SHOWROOMS, ts: Date.now() };
          return FALLBACK_SHOWROOMS;
        })
        .finally(() => {
          showroomsInFlight = null;
        });
    }

    const all = await showroomsInFlight;
    return filterByCity(all);
  },

  async getChargingStations(city?: string): Promise<ChargingStation[]> {
    const filterByCity = (list: ChargingStation[]) =>
      city ? list.filter((c) => c.city.toLowerCase().includes(city.toLowerCase())) : list;

    const now = Date.now();
    if (stationsCache && now - stationsCache.ts < CACHE_TTL_MS) {
      return filterByCity(stationsCache.data);
    }

    if (!stationsInFlight) {
      stationsInFlight = http
        .get<ChargingStation[]>('/locations/charging-stations', { timeout: FAST_READ_TIMEOUT_MS })
        .then(({ data }) => {
          stationsCache = { data, ts: Date.now() };
          return data;
        })
        .catch(() => {
          stationsCache = { data: FALLBACK_CHARGING_STATIONS, ts: Date.now() };
          return FALLBACK_CHARGING_STATIONS;
        })
        .finally(() => {
          stationsInFlight = null;
        });
    }

    const all = await stationsInFlight;
    return filterByCity(all);
  },

  async getNearby(lat: number, lng: number, radiusKm = 25): Promise<{
    showrooms: Showroom[];
    chargingStations: ChargingStation[];
  }> {
    try {
      const { data } = await http.get('/locations/nearby', {
        params: { lat, lng, radiusKm },
        timeout: FAST_READ_TIMEOUT_MS,
      });
      return data;
    } catch {
      return {
        showrooms: FALLBACK_SHOWROOMS.map((s, idx) => ({ ...s, distanceKm: (idx + 1) * 2.4 })),
        chargingStations: FALLBACK_CHARGING_STATIONS.map((c, idx) => ({ ...c, distanceKm: (idx + 1) * 1.8 })),
      };
    }
  },
};

export const testDrivesApi = {
  async create(payload: {
    customerName: string;
    customerPhone: string;
    customerEmail: string;
    driverLicense?: string;
    modelId: string;
    showroomId: string;
    preferredDate: string;
    notes?: string;
  }) {
    try {
      const { data } = await http.post('/test-drives', payload);
      return data;
    } catch (err: any) {
      // Demo fallback if DB is offline
      if (!err.response) {
        return {
          message: 'Đăng ký lái thử thành công (Chế độ Preview). Chuyên viên Lạc Việt EV sẽ liên hệ xác nhận lịch hẹn tại Showroom!',
          offlineDemo: true,
        };
      }
      throw err;
    }
  },
};

export const ordersApi = {
  async createDeposit(payload: {
    customerName: string;
    customerPhone: string;
    customerEmail: string;
    citizenId?: string;
    modelId: string;
    variantId: string;
    colorId: string;
    showroomId: string;
    depositAmount: number;
    paymentMethod: string;
  }): Promise<{ message: string; orderNumber: string; paymentUrl: string | null; offlineDemo?: boolean }> {
    try {
      const { data } = await http.post('/orders/deposit', payload);
      return data;
    } catch (err: any) {
      if (!err.response) {
        const suffix = Math.floor(1000 + Math.random() * 9000);
        const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
        return {
          message: 'Tạo đơn đặt cọc thành công (Demo Preview)',
          orderNumber: `VF-${dateStr}-${suffix}`,
          paymentUrl: null,
          offlineDemo: true,
        };
      }
      throw err;
    }
  },

  async verifyPaymentReturn(queryString: string) {
    const { data } = await http.get(`/orders/payment-return${queryString}`);
    return data;
  },

  async trackByNumber(orderNumber: string): Promise<DepositOrder> {
    const { data } = await http.get<DepositOrder>(`/orders/${orderNumber}`);
    return data;
  },

  async getMyOrders(): Promise<DepositOrder[]> {
    const { data } = await http.get<DepositOrder[]>('/orders/my-orders');
    return data;
  },
};

export const authApi = {
  async login(payload: { email: string; password: string }): Promise<{ accessToken: string; user: User }> {
    const { data } = await http.post('/auth/login', payload);
    localStorage.setItem('vf_access_token', data.accessToken);
    localStorage.setItem('vf_user', JSON.stringify(data.user));
    return data;
  },

  async register(payload: {
    email: string;
    password: string;
    fullName: string;
    phoneNumber?: string;
    address?: string;
  }): Promise<{ accessToken: string; user: User }> {
    const { data } = await http.post('/auth/register', payload);
    localStorage.setItem('vf_access_token', data.accessToken);
    localStorage.setItem('vf_user', JSON.stringify(data.user));
    return data;
  },

  async me(): Promise<User> {
    const { data } = await http.get<User>('/auth/me');
    return data;
  },

  logout() {
    localStorage.removeItem('vf_access_token');
    localStorage.removeItem('vf_user');
  },

  getStoredUser(): User | null {
    const raw = localStorage.getItem('vf_user');
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  },
};

export const chatApi = {
  async sendMessage(
    message: string,
    history?: ChatMessage[],
    vehicleSlug?: string,
  ): Promise<ChatResponse> {
    const cleanHistory = (history || [])
      .filter((h) => !h.isError && h.content?.trim())
      .map((h) => ({
        role: h.role,
        content: h.content,
      }));

    const { data } = await http.post<ChatResponse>(
      '/chat',
      {
        message,
        history: cleanHistory,
        vehicleSlug,
      },
      {
        timeout: 20000,
      },
    );
    return data;
  },

  async getStatus(): Promise<ChatStatus> {
    try {
      const { data } = await http.get<ChatStatus>('/chat/status');
      return data;
    } catch {
      return {
        configured: false,
        provider: 'mock',
        model: 'mock-consultant-v1',
      };
    }
  },
};
