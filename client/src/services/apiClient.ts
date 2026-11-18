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

const LOCAL_IMAGE_MAP: Record<string, string> = {
  'lv-sport-gt': '/assets/cars/lv-sport-gt.jpg',
  'lv-urban-c5': '/assets/cars/lv-urban-c5.jpg',
  'lv-mini-m4': '/assets/cars/lv-mini-m4.jpg',
  'lv-5-suv': '/assets/cars/lv-5-suv.jpg',
  'lv-7-mpv': '/assets/cars/lv-7-mpv.jpg',
  'lv-cargo-v9': '/assets/cars/lv-cargo-v9.jpg',
};

export function resolveVehicleImage(slug: string, rawUrl?: string | null): string {
  if (rawUrl && rawUrl.startsWith('/assets/cars/lv-')) {
    return rawUrl;
  }
  return LOCAL_IMAGE_MAP[slug] || '/assets/cars/lv-sport-gt.jpg';
}

export function formatVnd(amount: number | string): string {
  return Number(amount).toLocaleString('vi-VN') + ' VNĐ';
}

function normalizeVehicle(v: VehicleModel): VehicleModel {
  const localImg = resolveVehicleImage(v.slug, v.thumbnailUrl);
  return {
    ...v,
    thumbnailUrl: localImg,
    colors: (v.colors || []).map((c) => ({
      ...c,
      imageUrl: resolveVehicleImage(v.slug, c.imageUrl),
    })),
  };
}

export const vehiclesApi = {
  async getAll(params?: {
    type?: VehicleType;
    category?: VehicleCategory;
    search?: string;
    isFeatured?: boolean;
  }): Promise<VehicleModel[]> {
    try {
      const { data } = await http.get<VehicleModel[]>('/vehicles', { params });
      const normalized = data.map(normalizeVehicle);
      // Merge any fallback EV models that haven't been seeded into DB yet
      const existingSlugs = new Set(normalized.map((v) => v.slug));
      const extras = FALLBACK_VEHICLES.filter((fb) => {
        if (existingSlugs.has(fb.slug)) return false;
        if (params?.type && fb.type !== params.type) return false;
        if (params?.category && fb.category !== params.category) return false;
        if (params?.search && !fb.name.toLowerCase().includes(params.search.toLowerCase())) return false;
        return true;
      });
      return [...normalized, ...extras].sort((a, b) => Number(a.basePrice) - Number(b.basePrice));
    } catch {
      return FALLBACK_VEHICLES.filter((v) => {
        if (params?.type && v.type !== params.type) return false;
        if (params?.category && v.category !== params.category) return false;
        if (params?.search && !v.name.toLowerCase().includes(params.search.toLowerCase())) return false;
        return true;
      });
    }
  },

  async getBySlug(slug: string): Promise<VehicleModel> {
    try {
      const { data } = await http.get<VehicleModel>(`/vehicles/${slug}`);
      return normalizeVehicle(data);
    } catch {
      const found = FALLBACK_VEHICLES.find((v) => v.slug === slug);
      return found || FALLBACK_VEHICLES[0];
    }
  },
};

export const locationsApi = {
  async getShowrooms(city?: string): Promise<Showroom[]> {
    try {
      const { data } = await http.get<Showroom[]>('/locations/showrooms', {
        params: city ? { city } : undefined,
      });
      return data;
    } catch {
      return city
        ? FALLBACK_SHOWROOMS.filter((s) => s.city.toLowerCase().includes(city.toLowerCase()))
        : FALLBACK_SHOWROOMS;
    }
  },

  async getChargingStations(city?: string): Promise<ChargingStation[]> {
    try {
      const { data } = await http.get<ChargingStation[]>('/locations/charging-stations', {
        params: city ? { city } : undefined,
      });
      return data;
    } catch {
      return city
        ? FALLBACK_CHARGING_STATIONS.filter((c) => c.city.toLowerCase().includes(city.toLowerCase()))
        : FALLBACK_CHARGING_STATIONS;
    }
  },

  async getNearby(lat: number, lng: number, radiusKm = 25): Promise<{
    showrooms: Showroom[];
    chargingStations: ChargingStation[];
  }> {
    try {
      const { data } = await http.get('/locations/nearby', {
        params: { lat, lng, radiusKm },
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
