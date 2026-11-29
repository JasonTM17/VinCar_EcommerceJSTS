export type VehicleType = 'CAR';
export type VehicleCategory =
  | 'SPORT_2P'
  | 'PERSONAL_CUV'
  | 'MINI_4P'
  | 'EV_5P'
  | 'MPV_7P'
  | 'CARGO_VAN';
export type Role = 'CUSTOMER' | 'STAFF' | 'ADMIN';
export type BookingStatus = 'PENDING' | 'CONFIRMED' | 'COMPLETED' | 'CANCELLED';
export type OrderStatus = 'AWAITING_PAYMENT' | 'PAID' | 'CANCELLED' | 'REFUNDED';

export interface VehicleVariant {
  id: string;
  modelId: string;
  name: string;
  price: number | string;
  batteryOption: string;
  rangePerCharge: number;
  powerHp?: number | null;
  acceleration?: string | null;
}

export interface VehicleColor {
  id: string;
  modelId: string;
  colorName: string;
  colorHex: string;
  imageUrl: string;
  extraPrice: number | string;
}

export interface VehicleSpec {
  id?: string;
  category: string;
  specKey: string;
  specValue: string;
}

export interface VehicleModel {
  id: string;
  name: string;
  slug: string;
  type: VehicleType;
  category: VehicleCategory;
  passengerCapacity: number;
  payloadKg: number;
  tagline?: string | null;
  description?: string | null;
  basePrice: number | string;
  thumbnailUrl: string;
  heroImage?: string;
  bgColor?: string;
  bgColorDark?: string;
  posterTitle?: string;
  posterCategoryLabel?: string;
  posterSummary?: string;
  isFeatured: boolean;
  variants: VehicleVariant[];
  colors: VehicleColor[];
  specs?: VehicleSpec[];
  specificationsGrouped?: Record<string, { key: string; value: string }[]>;
}

export interface Showroom {
  id: string;
  name: string;
  address: string;
  city: string;
  district: string;
  phoneNumber: string;
  latitude: number;
  longitude: number;
  openHours: string;
  distanceKm?: number;
}

export interface ChargingStation {
  id: string;
  name: string;
  address: string;
  city: string;
  latitude: number;
  longitude: number;
  totalPorts: number;
  availablePorts: number;
  powerType: string;
  is247: boolean;
  distanceKm?: number;
}

export interface User {
  id: string;
  email: string;
  fullName: string;
  phoneNumber?: string | null;
  address?: string | null;
  role: Role;
}

export interface DepositOrder {
  id: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  citizenId?: string | null;
  depositAmount: number | string;
  totalCarPrice: number | string;
  status: OrderStatus;
  paymentMethod: string;
  transactionId?: string | null;
  paidAt?: string | null;
  createdAt: string;
  model: VehicleModel;
  variant: VehicleVariant;
  color: VehicleColor;
  showroom: Showroom;
}

export type ChatRole = 'user' | 'assistant' | 'system';

export interface ChatMessage {
  id?: string;
  role: ChatRole;
  content: string;
  source?: 'openai' | 'mock';
  suggestedQuestions?: string[];
  timestamp?: string;
  isError?: boolean;
}

export interface ChatResponse {
  reply: string;
  source: 'openai' | 'mock';
  model: string;
  suggestedQuestions: string[];
  timestamp: string;
}

export interface ChatStatus {
  configured: boolean;
  provider: 'openai' | 'mock';
  model: string;
}

