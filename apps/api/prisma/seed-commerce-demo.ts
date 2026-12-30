import type { Prisma, PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { seedEngagementDemo } from './seed-engagement-demo';

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const ORDER_COUNT = 420;
const CUSTOMER_COUNT = 180;
const STANDALONE_TRADE_IN_COUNT = 54;
const NEWSLETTER_COUNT = 240;
const REFERRAL_REWARD_VND = 5_000_000n;

export type DemoDealer = { id: string; name: string; province: string; city: string; address: string };
export type DemoColor = { id: string; name: string; surchargeVnd: bigint };
export type DemoOption = { id: string; name: string; priceVnd: bigint; category: string };
export type DemoTrim = {
  id: string;
  name: string;
  basePriceVnd: bigint;
  rangeKm: number;
  model: { id: string; name: string; category: string; slug: string; seats: number; powertrain: string };
  colors: DemoColor[];
  options: DemoOption[];
};
type DemoRentalPlan = {
  id: string;
  code: string;
  name: string;
  monthlyFeeVnd: bigint;
  batteryValueVnd: bigint;
  minRangeKm: number | null;
  maxRangeKm: number | null;
};
export type DemoCoupon = {
  id: string;
  code: string;
  discountType: string;
  discountValue: bigint;
  maxDiscountVnd: bigint | null;
  minOrderVnd: bigint;
  startsAt: Date;
  endsAt: Date;
  usageLimit: number | null;
  perUserLimit: number;
};
export type DemoCampaign = {
  id: string;
  code: string;
  name: string;
  channel: string;
  objective: string;
  budgetVnd: bigint;
  status: string;
  startsAt: Date;
  endsAt: Date;
};
export type DemoUser = { id: string; email: string; name: string; referralCode: string | null };
type RefundStatus = 'REQUESTED' | 'PROCESSED' | 'REJECTED';
type OrderStatus = 'PENDING_DEPOSIT' | 'DEPOSIT_PAID' | 'ALLOCATED' | 'DELIVERED' | 'CANCELLED';

export type OrderPlan = {
  index: number;
  orderId: string;
  quoteId: string;
  paymentId: string;
  reservationId: string;
  unitId: string;
  user: DemoUser;
  dealer: DemoDealer;
  trim: DemoTrim;
  color: DemoColor | null;
  options: DemoOption[];
  province: string;
  batteryMode: 'PURCHASE' | 'RENTAL';
  rentalPlan: DemoRentalPlan | null;
  quoteTotalVnd: bigint;
  amountVnd: bigint;
  discountVnd: bigint;
  tradeInCreditVnd: bigint;
  tradeInRequestId: string | null;
  depositVnd: bigint;
  netAmountVnd: bigint;
  commissionRateBps: number;
  commissionVnd: bigint;
  dealerEarningVnd: bigint;
  status: OrderStatus;
  paymentStatus: 'CREATED' | 'SUCCEEDED' | 'REFUND_PENDING' | 'REFUNDED';
  provider: 'mock' | 'vnpay' | 'vietqr';
  paid: boolean;
  paidCancellation: boolean;
  refundStatus: RefundStatus | null;
  refundCreatedAt: Date | null;
  coupon: DemoCoupon | null;
  campaign: Pick<DemoCampaign, 'code'> | null;
  referral: { referrer: DemoUser; code: string } | null;
  createdAt: Date;
  quoteCreatedAt: Date;
  paymentCreatedAt: Date;
  paymentOpenedAt: Date;
  reservationExpiresAt: Date;
  unitCreatedAt: Date;
};

function pad(value: number, width = 3): string {
  return String(value).padStart(width, '0');
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function daysAgo(now: Date, days: number, extraHours = 0): Date {
  return new Date(now.getTime() - days * DAY_MS - extraHours * HOUR_MS);
}

function daysAhead(now: Date, days: number): Date {
  return new Date(now.getTime() + days * DAY_MS);
}

function clampNotAfter(date: Date, latest: Date): Date {
  return date.getTime() > latest.getTime() ? new Date(latest.getTime()) : date;
}

function addMs(date: Date, ms: number): Date {
  return new Date(date.getTime() + ms);
}

function bigIntMax(left: bigint, right: bigint): bigint {
  return left > right ? left : right;
}

function weightedPick<T>(random: () => number, entries: Array<{ value: T; weight: number }>): T {
  const total = entries.reduce((sum, entry) => sum + entry.weight, 0);
  let cursor = random() * total;
  for (const entry of entries) {
    cursor -= entry.weight;
    if (cursor <= 0) return entry.value;
  }
  return entries[entries.length - 1].value;
}

function sortTrims(trims: DemoTrim[]): DemoTrim[] {
  for (const trim of trims) {
    trim.colors.sort((left, right) => left.name.localeCompare(right.name, 'vi') || left.id.localeCompare(right.id));
    trim.options.sort((left, right) => left.name.localeCompare(right.name, 'vi') || left.id.localeCompare(right.id));
  }
  return trims.sort(
    (left, right) =>
      left.model.slug.localeCompare(right.model.slug) ||
      left.name.localeCompare(right.name, 'vi') ||
      left.id.localeCompare(right.id),
  );
}

function feeTotalForProvince(province: string): { registration: bigint; plate: bigint; other: bigint } {
  if (province === 'Ho Chi Minh') return { registration: 10_000_000n, plate: 500_000n, other: 1_000_000n };
  if (province === 'Ha Noi') return { registration: 0n, plate: 20_000_000n, other: 2_380_000n };
  return { registration: 0n, plate: 1_000_000n, other: 2_380_000n };
}

function statusForOrder(random: () => number, ageDays: number): OrderStatus {
  const roll = random();
  if (ageDays <= 2) {
    if (roll < 0.34) return 'PENDING_DEPOSIT';
    if (roll < 0.70) return 'DEPOSIT_PAID';
    if (roll < 0.86) return 'ALLOCATED';
    return 'CANCELLED';
  }
  if (ageDays <= 21) {
    if (roll < 0.18) return 'DELIVERED';
    if (roll < 0.52) return 'DEPOSIT_PAID';
    if (roll < 0.76) return 'ALLOCATED';
    return 'CANCELLED';
  }
  if (ageDays <= 90) {
    if (roll < 0.48) return 'DELIVERED';
    if (roll < 0.66) return 'DEPOSIT_PAID';
    if (roll < 0.80) return 'ALLOCATED';
    return 'CANCELLED';
  }
  if (roll < 0.68) return 'DELIVERED';
  if (roll < 0.78) return 'DEPOSIT_PAID';
  if (roll < 0.84) return 'ALLOCATED';
  return 'CANCELLED';
}

function ageForOrder(random: () => number, index: number): number {
  const bucket = index % 20;
  if (index < 24) return random() * 2;
  if (bucket < 4) return random() * 30;
  if (bucket < 9) return 30 + random() * 60;
  if (bucket < 15) return 90 + random() * 90;
  if (bucket < 18) return 180 + random() * 90;
  return 270 + random() * 94;
}

function computeCouponDiscount(coupon: DemoCoupon, grossAmountVnd: bigint): bigint {
  if (grossAmountVnd < coupon.minOrderVnd) return 0n;
  const raw = coupon.discountType === 'PERCENTAGE' ? (grossAmountVnd * coupon.discountValue) / 10_000n : coupon.discountValue;
  const capped = coupon.maxDiscountVnd !== null && raw > coupon.maxDiscountVnd ? coupon.maxDiscountVnd : raw;
  return capped > grossAmountVnd ? grossAmountVnd : capped;
}

function resolveCommissionRateBps(dealerId: string, category: string): number {
  if (dealerId === 'dealer-hcm') return 250;
  if (category === 'SUV') return 500;
  return 300;
}

function campaignWindowSpec(now: Date) {
  return [
    {
      code: 'EV-SOCIAL-ALWAYS-ON',
      name: 'Social always-on xe điện đô thị',
      channel: 'SOCIAL',
      objective: 'SALES',
      budgetVnd: 420_000_000n,
      status: 'RUNNING',
      startsAt: daysAgo(now, 360),
      endsAt: daysAhead(now, 180),
      startOffsetDays: 360,
      endOffsetDays: -180,
      weight: 22,
    },
    {
      code: 'TET-2026',
      name: 'Chiến dịch Tết 2026',
      channel: 'BANNER',
      objective: 'SALES',
      budgetVnd: 260_000_000n,
      status: 'RUNNING',
      startsAt: daysAgo(now, 150),
      endsAt: daysAhead(now, 60),
      startOffsetDays: 150,
      endOffsetDays: -60,
      weight: 20,
    },
    {
      code: 'MPV-EMAIL-LAUNCH',
      name: 'Email ra mắt LV-7 MPV',
      channel: 'EMAIL',
      objective: 'SALES',
      budgetVnd: 140_000_000n,
      status: 'RUNNING',
      startsAt: daysAgo(now, 120),
      endsAt: daysAhead(now, 45),
      startOffsetDays: 120,
      endOffsetDays: -45,
      weight: 15,
    },
    {
      code: 'BATTERY-RENTAL-PUSH',
      name: 'Push ưu đãi thuê pin',
      channel: 'PUSH',
      objective: 'SALES',
      budgetVnd: 110_000_000n,
      status: 'COMPLETED',
      startsAt: daysAgo(now, 210),
      endsAt: daysAgo(now, 30),
      startOffsetDays: 210,
      endOffsetDays: 30,
      weight: 14,
    },
    {
      code: 'DEALER-AFFILIATE-H1',
      name: 'Affiliate đại lý nửa đầu năm',
      channel: 'AFFILIATE',
      objective: 'SALES',
      budgetVnd: 180_000_000n,
      status: 'COMPLETED',
      startsAt: daysAgo(now, 300),
      endsAt: daysAgo(now, 90),
      startOffsetDays: 300,
      endOffsetDays: 90,
      weight: 11,
    },
    {
      code: 'TESTDRIVE-SMS',
      name: 'SMS mời lái thử cuối tuần',
      channel: 'SMS',
      objective: 'LEADS',
      budgetVnd: 70_000_000n,
      status: 'RUNNING',
      startsAt: daysAgo(now, 90),
      endsAt: daysAhead(now, 30),
      startOffsetDays: 90,
      endOffsetDays: -30,
      weight: 8,
    },
  ];
}

function chooseCampaign(
  random: () => number,
  campaigns: typeof campaignWindowSpec extends (now: Date) => infer T ? T : never,
  ageDays: number,
): (typeof campaigns)[number] | null {
  if (random() < 0.22) return null;
  const eligible = campaigns.filter((campaign) => {
    const endOffset = campaign.endOffsetDays;
    const isActiveAtOrderTime = ageDays <= campaign.startOffsetDays && (endOffset < 0 || ageDays >= endOffset);
    return isActiveAtOrderTime;
  });
  if (eligible.length === 0) return null;
  return weightedPick(random, eligible.map((campaign) => ({ value: campaign, weight: campaign.weight })));
}

function viName(index: number): string {
  const family = ['Nguyễn', 'Trần', 'Lê', 'Phạm', 'Hoàng', 'Đỗ', 'Vũ', 'Bùi', 'Đặng', 'Phan', 'Võ', 'Đinh'];
  const middle = ['Văn', 'Thị', 'Minh', 'Thu', 'Quốc', 'Hải', 'Thanh', 'Ngọc', 'Gia', 'Anh'];
  const given = ['An', 'Bình', 'Chi', 'Dũng', 'Hà', 'Hưng', 'Khánh', 'Lan', 'Linh', 'Mai', 'Nam', 'Phúc', 'Quân', 'Trang', 'Tuấn', 'Vy'];
  return `${family[index % family.length]} ${middle[(index * 5 + 3) % middle.length]} ${given[(index * 7 + 1) % given.length]}`;
}

function tradeInVehicle(index: number): { brand: string; model: string; year: number; mileageKm: number } {
  const vehicles = [
    { brand: 'Toyota', model: 'Vios G', year: 2019, mileageKm: 62_000 },
    { brand: 'Honda', model: 'City RS', year: 2020, mileageKm: 48_000 },
    { brand: 'Hyundai', model: 'Accent Đặc biệt', year: 2018, mileageKm: 76_000 },
    { brand: 'Kia', model: 'Seltos Premium', year: 2021, mileageKm: 39_000 },
    { brand: 'Mazda', model: 'CX-5 Luxury', year: 2019, mileageKm: 68_000 },
    { brand: 'Toyota', model: 'Corolla Cross HEV', year: 2021, mileageKm: 35_000 },
    { brand: 'Honda', model: 'CR-V G', year: 2020, mileageKm: 57_000 },
    { brand: 'VinFast', model: 'Fadil Plus', year: 2020, mileageKm: 52_000 },
  ];
  return vehicles[index % vehicles.length];
}

function couponWindowSpecs(now: Date) {
  return [
    {
      code: 'WELCOME500',
      name: 'Giảm 5 triệu cho đơn đầu tiên',
      description: 'Áp dụng cho đơn hàng từ 100 triệu VND.',
      discountType: 'FIXED',
      discountValue: 5_000_000n,
      maxDiscountVnd: null,
      minOrderVnd: 100_000_000n,
      startsAt: daysAgo(now, 300),
      endsAt: daysAhead(now, 90),
      usageLimit: 1000,
      perUserLimit: 1,
    },
    {
      code: 'TET5PERCENT',
      name: 'Tết giảm 5%',
      description: 'Giảm 5% giá trị đơn, tối đa 30 triệu VND.',
      discountType: 'PERCENTAGE',
      discountValue: 500n,
      maxDiscountVnd: 30_000_000n,
      minOrderVnd: 200_000_000n,
      startsAt: daysAgo(now, 150),
      endsAt: daysAhead(now, 45),
      usageLimit: 500,
      perUserLimit: 2,
    },
    {
      code: 'FLEET3PERCENT',
      name: 'Đội xe doanh nghiệp giảm 3%',
      description: 'Ưu đãi đơn hàng doanh nghiệp và xe thương mại, tối đa 40 triệu VND.',
      discountType: 'PERCENTAGE',
      discountValue: 300n,
      maxDiscountVnd: 40_000_000n,
      minOrderVnd: 800_000_000n,
      startsAt: daysAgo(now, 365),
      endsAt: daysAhead(now, 120),
      usageLimit: 300,
      perUserLimit: 2,
    },
    {
      code: 'BATTERY10M',
      name: 'Thuê pin giảm 10 triệu',
      description: 'Ưu đãi chuyển đổi sang hình thức thuê pin cho đơn từ 250 triệu VND.',
      discountType: 'FIXED',
      discountValue: 10_000_000n,
      maxDiscountVnd: null,
      minOrderVnd: 250_000_000n,
      startsAt: daysAgo(now, 210),
      endsAt: daysAhead(now, 30),
      usageLimit: 240,
      perUserLimit: 1,
    },
    {
      code: 'MPVLAUNCH7',
      name: 'Ra mắt LV-7 MPV giảm 7%',
      description: 'Ưu đãi ra mắt mẫu xe gia đình 7 chỗ, tối đa 70 triệu VND.',
      discountType: 'PERCENTAGE',
      discountValue: 700n,
      maxDiscountVnd: 70_000_000n,
      minOrderVnd: 900_000_000n,
      startsAt: daysAgo(now, 120),
      endsAt: daysAhead(now, 30),
      usageLimit: 160,
      perUserLimit: 1,
    },
    {
      code: 'TESTDRIVE2M',
      name: 'Lái thử cuối tuần giảm 2 triệu',
      description: 'Ưu đãi cho khách đặt cọc sau buổi lái thử, áp dụng đơn từ 150 triệu VND.',
      discountType: 'FIXED',
      discountValue: 2_000_000n,
      maxDiscountVnd: null,
      minOrderVnd: 150_000_000n,
      startsAt: daysAgo(now, 90),
      endsAt: daysAhead(now, 30),
      usageLimit: 400,
      perUserLimit: 1,
    },
  ];
}

async function upsertCampaigns(prisma: PrismaClient, now: Date): Promise<DemoCampaign[]> {
  const rows: DemoCampaign[] = [];
  for (const spec of campaignWindowSpec(now)) {
    const data = {
      code: spec.code,
      name: spec.name,
      channel: spec.channel,
      objective: spec.objective,
      budgetVnd: spec.budgetVnd,
      status: spec.status,
      startsAt: spec.startsAt,
      endsAt: spec.endsAt,
    };
    const row = await prisma.marketingCampaign.upsert({
      where: { code: spec.code },
      update: data,
      create: data,
    });
    rows.push(row);
  }
  return rows;
}

async function upsertCoupons(prisma: PrismaClient, now: Date, createdById: string): Promise<DemoCoupon[]> {
  const rows: DemoCoupon[] = [];
  for (const spec of couponWindowSpecs(now)) {
    const data = {
      ...spec,
      status: 'ACTIVE',
      createdById,
    };
    const row = await prisma.coupon.upsert({
      where: { code: spec.code },
      update: data,
      create: data,
    });
    rows.push(row);
  }
  return rows;
}

function pickRentalPlan(random: () => number, plans: DemoRentalPlan[], trim: DemoTrim): DemoRentalPlan | null {
  const matching = plans.filter((plan) => {
    if (plan.minRangeKm !== null && trim.rangeKm < plan.minRangeKm) return false;
    if (plan.maxRangeKm !== null && trim.rangeKm > plan.maxRangeKm) return false;
    return true;
  });
  if (matching.length === 0) return null;
  return matching[Math.floor(random() * matching.length)] ?? matching[0];
}

function chooseRegistrationProvince(random: () => number, dealer: DemoDealer): string {
  if (dealer.province !== 'Da Nang' && random() < 0.72) return dealer.province;
  return weightedPick(random, [
    { value: 'Ho Chi Minh', weight: 42 },
    { value: 'Ha Noi', weight: 34 },
    { value: 'Hai Phong', weight: 12 },
    { value: 'Can Tho', weight: 12 },
  ]);
}

function buildOrderPlans(input: {
  users: DemoUser[];
  dealers: DemoDealer[];
  trims: DemoTrim[];
  rentalPlans: DemoRentalPlan[];
  coupons: DemoCoupon[];
  campaigns: ReturnType<typeof campaignWindowSpec>;
  now: Date;
}): OrderPlan[] {
  const random = mulberry32(20_261_130);
  const plans: OrderPlan[] = [];
  const modelWeights = [
    { value: 'lv-mini-m4', weight: 18 },
    { value: 'lv-urban-c5', weight: 20 },
    { value: 'lv-5-suv', weight: 20 },
    { value: 'lv-sedan-s8', weight: 15 },
    { value: 'lv-7-mpv', weight: 12 },
    { value: 'lv-sport-gt', weight: 8 },
    { value: 'lv-cargo-v9', weight: 7 },
  ];
  const dealerWeights = [
    { value: 'dealer-hcm', weight: 20 },
    { value: 'dealer-timescity', weight: 17 },
    { value: 'dealer-smartcity', weight: 13 },
    { value: 'dealer-thaodien', weight: 15 },
    { value: 'dealer-danang', weight: 11 },
    { value: 'dealer-haiphong', weight: 12 },
    { value: 'dealer-cantho', weight: 12 },
  ];
  const trimsBySlug = new Map<string, DemoTrim[]>();
  for (const trim of input.trims) {
    const rows = trimsBySlug.get(trim.model.slug) ?? [];
    rows.push(trim);
    trimsBySlug.set(trim.model.slug, rows);
  }
  const dealersById = new Map(input.dealers.map((dealer) => [dealer.id, dealer]));
  const couponUseByUser = new Map<string, number>();
  const couponUseTotal = new Map<string, number>();
  const refereesUsed = new Set<string>();
  const referrers = input.users.filter((user) => user.referralCode);

  for (let index = 1; index <= ORDER_COUNT; index += 1) {
    const key = pad(index);
    const ageDays = ageForOrder(random, index);
    const createdAt = clampNotAfter(daysAgo(input.now, ageDays, Math.floor(random() * 18)), input.now);
    const actualAgeDays = Math.max(0, (input.now.getTime() - createdAt.getTime()) / DAY_MS);
    const status = statusForOrder(random, actualAgeDays);
    const user = input.users[(index * 11 + Math.floor(random() * 5)) % input.users.length];
    const dealerId = weightedPick(random, dealerWeights);
    const dealer = dealersById.get(dealerId);
    if (!dealer) throw new Error(`Seed dealer ${dealerId} is missing`);
    const modelSlug = weightedPick(random, modelWeights);
    const trimRows = trimsBySlug.get(modelSlug);
    if (!trimRows || trimRows.length === 0) throw new Error(`Seed trims for ${modelSlug} are missing`);
    const trim = trimRows[(index + Math.floor(random() * 3)) % trimRows.length];
    const color = trim.colors.length > 0 ? trim.colors[(index + Math.floor(random() * trim.colors.length)) % trim.colors.length] : null;
    const accessories = trim.options.filter((option) => option.category !== 'INSURANCE');
    const insurance = trim.options.filter((option) => option.category === 'INSURANCE');
    const options: DemoOption[] = [];
    if (accessories.length > 0 && random() < 0.72) options.push(accessories[Math.floor(random() * accessories.length)]);
    if (insurance.length > 0 && random() < 0.28) options.push(insurance[Math.floor(random() * insurance.length)]);
    const province = chooseRegistrationProvince(random, dealer);
    const batteryMode = trim.name === 'Thuê pin' ? 'RENTAL' : trim.name === 'Kèm pin' ? 'PURCHASE' : random() < 0.34 ? 'RENTAL' : 'PURCHASE';
    const rentalPlan = batteryMode === 'RENTAL' ? pickRentalPlan(random, input.rentalPlans, trim) : null;
    const optionsTotal = options.reduce((sum, option) => sum + option.priceVnd, 0n);
    const vehicleBeforeDeduction = trim.basePriceVnd + (color?.surchargeVnd ?? 0n) + optionsTotal;
    const deduction = rentalPlan ? (rentalPlan.batteryValueVnd > vehicleBeforeDeduction ? vehicleBeforeDeduction : rentalPlan.batteryValueVnd) : 0n;
    const fees = feeTotalForProvince(province);
    const quoteTotalVnd = vehicleBeforeDeduction - deduction + fees.registration + fees.plate + fees.other;

    const usesTradeIn = index % 9 === 0 && quoteTotalVnd > 320_000_000n;
    const tradeInCreditVnd = usesTradeIn ? 45_000_000n + BigInt((index % 5) * 15_000_000) : 0n;
    const tradeInRequestId = usesTradeIn ? `seed-demo-order-trade-in-${key}` : null;

    const eligibleCoupons = input.coupons.filter((coupon) => {
      if (createdAt < coupon.startsAt || createdAt > coupon.endsAt) return false;
      if (quoteTotalVnd < coupon.minOrderVnd) return false;
      if (coupon.usageLimit !== null && (couponUseTotal.get(coupon.code) ?? 0) >= coupon.usageLimit) return false;
      if ((couponUseByUser.get(`${coupon.code}:${user.id}`) ?? 0) >= coupon.perUserLimit) return false;
      return true;
    });
    let coupon: DemoCoupon | null = null;
    if (eligibleCoupons.length > 0 && random() < 0.62) {
      coupon = eligibleCoupons[Math.floor(random() * eligibleCoupons.length)];
      couponUseByUser.set(`${coupon.code}:${user.id}`, (couponUseByUser.get(`${coupon.code}:${user.id}`) ?? 0) + 1);
      couponUseTotal.set(coupon.code, (couponUseTotal.get(coupon.code) ?? 0) + 1);
    }
    const discountVnd = coupon ? computeCouponDiscount(coupon, quoteTotalVnd) : 0n;
    const amountVnd = quoteTotalVnd - tradeInCreditVnd;
    const netAmountVnd = amountVnd - discountVnd;
    const depositVnd = (netAmountVnd * 10n) / 100n;

    const paidCancellation = status === 'CANCELLED' && random() < 0.68;
    const paid = status !== 'PENDING_DEPOSIT' && (status !== 'CANCELLED' || paidCancellation);
    let refundStatus: RefundStatus | null = null;
    if (status === 'CANCELLED' && paidCancellation) {
      const refundRoll = random();
      refundStatus = refundRoll < 0.42 ? 'PROCESSED' : refundRoll < 0.78 ? 'REQUESTED' : 'REJECTED';
    }
    const paymentStatus: OrderPlan['paymentStatus'] = status === 'CANCELLED'
      ? paidCancellation
        ? refundStatus === 'PROCESSED'
          ? 'REFUNDED'
          : refundStatus === 'REQUESTED'
            ? 'REFUND_PENDING'
            : 'SUCCEEDED'
        : 'CREATED'
      : status === 'PENDING_DEPOSIT'
        ? 'CREATED'
        : 'SUCCEEDED';
    const paymentOpenedAt = clampNotAfter(addMs(createdAt, (2 + (index % 7)) * 60_000), input.now);
    const paymentCreatedAt = clampNotAfter(addMs(paymentOpenedAt, (8 + ((index * 7) % 103)) * 60_000), input.now);
    const refundCreatedAt = refundStatus ? clampNotAfter(addMs(paymentCreatedAt, (18 + Math.floor(random() * 54)) * HOUR_MS), input.now) : null;
    const commissionRateBps = paid ? resolveCommissionRateBps(dealer.id, trim.model.category) : 0;
    const commissionVnd = paid ? (netAmountVnd * BigInt(commissionRateBps)) / 10_000n : 0n;
    const dealerEarningVnd = paid ? netAmountVnd - commissionVnd : 0n;

    const campaign = chooseCampaign(random, input.campaigns, actualAgeDays);
    let referral: OrderPlan['referral'] = null;
    if ((index % 8 === 0 || (status === 'PENDING_DEPOSIT' && index % 3 === 0)) && referrers.length > 1 && !refereesUsed.has(user.id)) {
      const referrer = referrers[(index + user.name.length) % referrers.length];
      if (referrer.id !== user.id && referrer.referralCode) {
        referral = { referrer, code: referrer.referralCode };
        refereesUsed.add(user.id);
      }
    }

    plans.push({
      index,
      orderId: `seed-demo-order-${key}`,
      quoteId: `seed-demo-quote-${key}`,
      paymentId: `seed-demo-payment-${key}`,
      reservationId: `seed-demo-reservation-${key}`,
      unitId: `seed-demo-unit-${key}`,
      user,
      dealer,
      trim,
      color,
      options,
      province,
      batteryMode,
      rentalPlan,
      quoteTotalVnd,
      amountVnd,
      discountVnd,
      tradeInCreditVnd,
      tradeInRequestId,
      depositVnd,
      netAmountVnd,
      commissionRateBps,
      commissionVnd,
      dealerEarningVnd,
      status,
      paymentStatus,
      provider: index % 11 < 7 ? 'mock' : index % 11 < 9 ? 'vnpay' : 'vietqr',
      paid,
      paidCancellation,
      refundStatus,
      refundCreatedAt,
      coupon,
      campaign,
      referral,
      createdAt,
      quoteCreatedAt: addMs(createdAt, -(2 + Math.floor(random() * 44)) * HOUR_MS),
      paymentCreatedAt,
      paymentOpenedAt,
      reservationExpiresAt: addMs(createdAt, 30 * 60_000),
      unitCreatedAt: addMs(createdAt, -12 * DAY_MS),
    });
  }
  return plans;
}

async function upsertDemoUsers(prisma: PrismaClient): Promise<DemoUser[]> {
  const passwordHash = await bcrypt.hash('Customer123!', 12);
  const users: DemoUser[] = [];
  for (let index = 1; index <= CUSTOMER_COUNT; index += 1) {
    const suffix = pad(index);
    const email = `demo.customer${suffix}@autonova.local`;
    const name = viName(index);
    const referralCode = index <= 24 ? `LV-DM${pad(index, 4)}` : null;
    const row = await prisma.user.upsert({
      where: { email },
      update: { name, role: 'CUSTOMER', referralCode },
      create: { id: `seed-demo-user-${suffix}`, email, passwordHash, name, role: 'CUSTOMER', referralCode },
    });
    users.push({ id: row.id, email: row.email, name: row.name, referralCode: row.referralCode });
  }
  return users;
}

async function upsertNewsletter(prisma: PrismaClient, campaigns: DemoCampaign[], now: Date): Promise<void> {
  for (let index = 1; index <= NEWSLETTER_COUNT; index += 1) {
    const suffix = pad(index);
    const campaign = index % 4 === 0 ? campaigns[index % campaigns.length] : null;
    await prisma.newsletterSubscriber.upsert({
      where: { email: `demo.subscriber${suffix}@autonova.local` },
      update: {
        status: index % 11 === 0 ? 'UNSUBSCRIBED' : 'SUBSCRIBED',
        source: campaign ? 'campaign' : 'storefront',
        campaignId: campaign?.id ?? null,
        createdAt: daysAgo(now, (index * 7) % 210),
      },
      create: {
        email: `demo.subscriber${suffix}@autonova.local`,
        status: index % 11 === 0 ? 'UNSUBSCRIBED' : 'SUBSCRIBED',
        source: campaign ? 'campaign' : 'storefront',
        campaignId: campaign?.id ?? null,
        createdAt: daysAgo(now, (index * 7) % 210),
      },
    });
  }
}

async function upsertQuotesAndOrders(prisma: PrismaClient, plans: OrderPlan[]): Promise<void> {
  for (const plan of plans) {
    const optionsTotalVnd = plan.options.reduce((sum, option) => sum + option.priceVnd, 0n);
    const vehicleBeforeDeductionVnd = plan.trim.basePriceVnd + (plan.color?.surchargeVnd ?? 0n) + optionsTotalVnd;
    const batteryDeductionVnd = plan.rentalPlan
      ? plan.rentalPlan.batteryValueVnd > vehicleBeforeDeductionVnd
        ? vehicleBeforeDeductionVnd
        : plan.rentalPlan.batteryValueVnd
      : 0n;
    const vehicleBeforeDiscountVnd = vehicleBeforeDeductionVnd - batteryDeductionVnd;
    const snapshot = {
      configuration: {
        trimId: plan.trim.id,
        trimName: plan.trim.name,
        modelSlug: plan.trim.model.slug,
        modelName: plan.trim.model.name,
        colorId: plan.color?.id ?? null,
        colorName: plan.color?.name ?? null,
        optionIds: plan.options.map((option) => option.id),
      },
      promotions: [],
      fees: {
        registrationFeeVnd: feeTotalForProvince(plan.province).registration.toString(),
        plateFeeVnd: feeTotalForProvince(plan.province).plate.toString(),
        otherFeesVnd: feeTotalForProvince(plan.province).other.toString(),
        ruleCount: 3,
      },
      breakdown: {
        vehicleBeforeDiscountVnd: vehicleBeforeDiscountVnd.toString(),
        discountVnd: '0',
        vehicleAfterDiscountVnd: vehicleBeforeDiscountVnd.toString(),
        registrationFeeVnd: feeTotalForProvince(plan.province).registration.toString(),
        plateFeeVnd: feeTotalForProvince(plan.province).plate.toString(),
        otherFeesVnd: feeTotalForProvince(plan.province).other.toString(),
        onRoadTotalVnd: plan.quoteTotalVnd.toString(),
        options: plan.options.map((option) => ({ id: option.id, name: option.name, category: option.category, priceVnd: option.priceVnd.toString() })),
        optionsTotalVnd: optionsTotalVnd.toString(),
        ...(plan.rentalPlan
          ? {
              batteryRental: {
                planCode: plan.rentalPlan.code,
                planName: plan.rentalPlan.name,
                monthlyFeeVnd: plan.rentalPlan.monthlyFeeVnd.toString(),
                deductedVnd: batteryDeductionVnd.toString(),
              },
            }
          : {}),
      },
    } satisfies Prisma.InputJsonValue;
    const config = {
      trimId: plan.trim.id,
      colorId: plan.color?.id ?? null,
      optionIds: plan.options.map((option) => option.id),
      province: plan.province,
      promotionCode: null,
      batteryMode: plan.batteryMode,
      batteryRentalPlanId: plan.rentalPlan?.id ?? null,
    } satisfies Prisma.InputJsonValue;
    const quoteData: Prisma.QuoteUncheckedCreateInput = {
      id: plan.quoteId,
      userId: plan.user.id,
      config,
      snapshot,
      totalVnd: plan.quoteTotalVnd,
      expiresAt: addMs(plan.createdAt, 7 * DAY_MS),
      status: 'ACTIVE',
      createdAt: plan.quoteCreatedAt,
    };
    await prisma.quote.upsert({
      where: { id: plan.quoteId },
      update: quoteData as Prisma.QuoteUncheckedUpdateInput,
      create: quoteData,
    });

    const orderData: Prisma.OrderUncheckedCreateInput = {
      id: plan.orderId,
      userId: plan.user.id,
      quoteId: plan.quoteId,
      dealerId: plan.dealer.id,
      amountVnd: plan.amountVnd,
      discountVnd: plan.discountVnd,
      tradeInCreditVnd: plan.tradeInRequestId ? plan.tradeInCreditVnd : null,
      tradeInRequestId: plan.tradeInRequestId,
      depositVnd: plan.depositVnd,
      campaignCode: plan.campaign?.code ?? null,
      referralCode: plan.referral?.code ?? null,
      commissionRateBps: plan.commissionRateBps,
      commissionVnd: plan.commissionVnd,
      status: plan.status,
      idempotencyKey: `seed-demo-${pad(plan.index)}`,
      createdAt: plan.createdAt,
    };
    await prisma.order.upsert({
      where: { id: plan.orderId },
      update: orderData as Prisma.OrderUncheckedUpdateInput,
      create: orderData,
    });
  }
}

async function upsertInventory(prisma: PrismaClient, plans: OrderPlan[]): Promise<void> {
  for (const plan of plans) {
    const hasPhysicalUnit = plan.status === 'ALLOCATED' || plan.status === 'DELIVERED' || plan.index % 6 !== 0;
    if (hasPhysicalUnit) {
      const unitStatus = plan.status === 'DELIVERED' ? 'SOLD' : plan.status === 'ALLOCATED' ? 'ALLOCATED' : plan.status === 'CANCELLED' ? 'IN_STOCK' : 'RESERVED';
      const unitData: Prisma.VehicleUnitUncheckedCreateInput = {
        id: plan.unitId,
        dealerId: plan.dealer.id,
        modelId: plan.trim.model.id,
        trimId: plan.trim.id,
        vin: `LVDEM${pad(plan.index, 6)}`,
        status: unitStatus,
        createdAt: plan.unitCreatedAt,
      };
      await prisma.vehicleUnit.upsert({
        where: { id: plan.unitId },
        update: unitData as Prisma.VehicleUnitUncheckedUpdateInput,
        create: unitData,
      });
    }
    const reservationStatus = plan.status === 'CANCELLED' ? 'RELEASED' : plan.status === 'ALLOCATED' || plan.status === 'DELIVERED' ? 'CONVERTED' : 'HELD';
    const reservationData: Prisma.InventoryReservationUncheckedCreateInput = {
      id: plan.reservationId,
      orderId: plan.orderId,
      vehicleUnitId: hasPhysicalUnit ? plan.unitId : null,
      status: reservationStatus,
      expiresAt: plan.reservationExpiresAt,
      createdAt: plan.createdAt,
    };
    await prisma.inventoryReservation.upsert({
      where: { id: plan.reservationId },
      update: reservationData as Prisma.InventoryReservationUncheckedUpdateInput,
      create: reservationData,
    });
    if (!hasPhysicalUnit) {
      // Status drift can move an order out of ALLOCATED/DELIVERED on reseed;
      // its unit must not linger as phantom inventory. The reservation above
      // already released the reference, so the delete is constraint-safe.
      await prisma.vehicleUnit.deleteMany({ where: { id: plan.unitId } });
    }
  }
}

function interpolateBetween(start: Date, end: Date, ratio: number): Date {
  const spanMs = end.getTime() - start.getTime();
  if (spanMs <= 0) return new Date(end.getTime());
  return new Date(start.getTime() + Math.max(1, Math.floor(spanMs * ratio)));
}

function paymentAttemptCount(plan: OrderPlan): number {
  if (plan.paid) {
    const bucket = plan.index % 10;
    return bucket < 3 ? 1 : bucket < 5 ? 2 : 0;
  }
  if (plan.status === 'PENDING_DEPOSIT') return plan.index % 2 === 0 ? 1 : 0;
  return plan.index % 3 === 0 ? 1 : 0;
}

function paymentAttemptProvider(plan: OrderPlan, attemptIndex: number): string {
  const alternatives = ['mock', 'vnpay', 'vietqr'].filter((provider) => provider !== plan.provider);
  return alternatives[(plan.index + attemptIndex) % alternatives.length] ?? 'mock';
}

function paymentFailureCode(index: number, status: 'FAILED' | 'EXPIRED'): string {
  if (status === 'EXPIRED') return 'checkout_session_expired';
  return ['insufficient_funds', 'otp_timeout', 'issuer_declined'][index % 3] ?? 'issuer_declined';
}

async function upsertPaymentsRefundsAndEvents(prisma: PrismaClient, plans: OrderPlan[], now: Date): Promise<void> {
  const auxiliaryPayments: Prisma.PaymentUncheckedCreateInput[] = [];
  const auxiliaryEvents: Prisma.PaymentEventUncheckedCreateInput[] = [];

  for (const plan of plans) {
    const key = pad(plan.index);
    const paymentData: Prisma.PaymentUncheckedCreateInput = {
      id: plan.paymentId,
      orderId: plan.orderId,
      provider: plan.provider,
      amountVnd: plan.depositVnd,
      status: plan.paymentStatus,
      providerRef: `seed-demo-payref-${key}`,
      createdAt: plan.paymentOpenedAt,
    };
    await prisma.payment.upsert({
      where: { id: plan.paymentId },
      update: paymentData as Prisma.PaymentUncheckedUpdateInput,
      create: paymentData,
    });

    auxiliaryEvents.push({
      id: `seed-demo-payment-event-${key}-created`,
      paymentId: plan.paymentId,
      providerEventId: `seed-demo-provider-event-${key}-created`,
      type: 'payment.created',
      raw: {
        id: `seed-demo-provider-event-${key}-created`,
        type: 'payment.created',
        paymentId: plan.paymentId,
        amountVnd: plan.depositVnd.toString(),
        provider: plan.provider,
        source: 'seed-commerce-demo',
      },
      createdAt: plan.paymentOpenedAt,
    });

    const attemptCount = paymentAttemptCount(plan);
    for (let attemptIndex = 0; attemptIndex < attemptCount; attemptIndex += 1) {
      const attemptNumber = attemptIndex + 1;
      const attemptId = `seed-demo-payment-${key}-attempt-${attemptNumber}`;
      const status: 'FAILED' | 'EXPIRED' = attemptNumber === 1 && plan.index % 3 === 0 ? 'EXPIRED' : 'FAILED';
      const provider = paymentAttemptProvider(plan, attemptIndex);
      const attemptedAt = interpolateBetween(plan.createdAt, plan.paymentOpenedAt, attemptNumber === 1 ? 0.28 : 0.62);
      const failureCode = paymentFailureCode(plan.index + attemptNumber, status);
      auxiliaryPayments.push({
        id: attemptId,
        orderId: plan.orderId,
        provider,
        amountVnd: plan.depositVnd,
        status,
        providerRef: `seed-demo-payref-${key}-attempt-${attemptNumber}`,
        createdAt: attemptedAt,
      });
      auxiliaryEvents.push({
        id: `seed-demo-payment-event-${key}-attempt-${attemptNumber}`,
        paymentId: attemptId,
        providerEventId: `seed-demo-provider-event-${key}-attempt-${attemptNumber}`,
        type: status === 'EXPIRED' ? 'payment.expired' : 'payment.failed',
        raw: {
          id: `seed-demo-provider-event-${key}-attempt-${attemptNumber}`,
          type: status === 'EXPIRED' ? 'payment.expired' : 'payment.failed',
          paymentId: attemptId,
          amountVnd: plan.depositVnd.toString(),
          provider,
          failureCode,
          retryOfOrderId: plan.orderId,
          source: 'seed-commerce-demo',
        },
        createdAt: attemptedAt,
      });
    }

    if (plan.paid) {
      if (plan.index % 5 < 2) {
        auxiliaryEvents.push({
          id: `seed-demo-payment-event-${key}-authorized`,
          paymentId: plan.paymentId,
          providerEventId: `seed-demo-provider-event-${key}-authorized`,
          type: 'payment.authorized',
          raw: {
            id: `seed-demo-provider-event-${key}-authorized`,
            type: 'payment.authorized',
            paymentId: plan.paymentId,
            amountVnd: plan.depositVnd.toString(),
            provider: plan.provider,
            source: 'seed-commerce-demo',
          },
          createdAt: interpolateBetween(plan.paymentOpenedAt, plan.paymentCreatedAt, 0.55),
        });
      }
      const eventData: Prisma.PaymentEventUncheckedCreateInput = {
        id: `seed-demo-payment-event-${pad(plan.index)}`,
        paymentId: plan.paymentId,
        providerEventId: `seed-demo-provider-event-${pad(plan.index)}`,
        type: 'payment.succeeded',
        raw: {
          id: `seed-demo-provider-event-${pad(plan.index)}`,
          type: 'payment.succeeded',
          paymentId: plan.paymentId,
          amountVnd: plan.depositVnd.toString(),
          source: 'seed-commerce-demo',
        },
        createdAt: plan.paymentCreatedAt,
      };
      await prisma.paymentEvent.upsert({
        where: { id: eventData.id },
        update: eventData as Prisma.PaymentEventUncheckedUpdateInput,
        create: eventData,
      });
      if (plan.index % 8 === 0) {
        auxiliaryEvents.push({
          id: `seed-demo-payment-event-${key}-success-replay`,
          paymentId: plan.paymentId,
          providerEventId: `seed-demo-provider-event-${key}-success-replay`,
          type: 'payment.succeeded',
          raw: {
            id: `seed-demo-provider-event-${key}-success-replay`,
            type: 'payment.succeeded',
            paymentId: plan.paymentId,
            amountVnd: plan.depositVnd.toString(),
            provider: plan.provider,
            replay: true,
            source: 'seed-commerce-demo',
          },
          createdAt: plan.paymentCreatedAt,
        });
      }
    }

    if (plan.refundStatus && plan.refundCreatedAt) {
      const refundId = `seed-demo-refund-${pad(plan.index)}`;
      const refundData: Prisma.RefundUncheckedCreateInput = {
        id: refundId,
        orderId: plan.orderId,
        amountVnd: plan.depositVnd,
        reason: 'Khách hủy đơn trong dữ liệu demo',
        status: plan.refundStatus,
        createdAt: plan.refundCreatedAt,
      };
      await prisma.refund.upsert({
        where: { id: refundData.id },
        update: refundData as Prisma.RefundUncheckedUpdateInput,
        create: refundData,
      });
      auxiliaryEvents.push({
        id: `seed-demo-payment-event-${key}-refund-requested`,
        paymentId: plan.paymentId,
        providerEventId: `seed-demo-provider-event-${key}-refund-requested`,
        type: 'refund.requested',
        raw: {
          id: `seed-demo-provider-event-${key}-refund-requested`,
          type: 'refund.requested',
          paymentId: plan.paymentId,
          refundId,
          amountVnd: plan.depositVnd.toString(),
          source: 'seed-commerce-demo',
        },
        createdAt: plan.refundCreatedAt,
      });
      if (plan.refundStatus === 'PROCESSED' || plan.refundStatus === 'REJECTED') {
        const reviewType = plan.refundStatus === 'PROCESSED' ? 'refund.processed' : 'refund.rejected';
        auxiliaryEvents.push({
          id: `seed-demo-payment-event-${key}-refund-reviewed`,
          paymentId: plan.paymentId,
          providerEventId: `seed-demo-provider-event-${key}-refund-reviewed`,
          type: reviewType,
          raw: {
            id: `seed-demo-provider-event-${key}-refund-reviewed`,
            type: reviewType,
            paymentId: plan.paymentId,
            refundId,
            amountVnd: plan.depositVnd.toString(),
            source: 'seed-commerce-demo',
          },
          createdAt: clampNotAfter(addMs(plan.refundCreatedAt, (8 + (plan.index % 20)) * HOUR_MS), now),
        });
      }
    }
  }

  if (auxiliaryPayments.length > 0) await prisma.payment.createMany({ data: auxiliaryPayments, skipDuplicates: true });
  if (auxiliaryEvents.length > 0) await prisma.paymentEvent.createMany({ data: auxiliaryEvents, skipDuplicates: true });
}

async function upsertCouponRedemptionsAndReferrals(prisma: PrismaClient, plans: OrderPlan[]): Promise<void> {
  for (const plan of plans) {
    if (plan.coupon && plan.status !== 'CANCELLED') {
      const redemptionData: Prisma.CouponRedemptionUncheckedCreateInput = {
        id: `seed-demo-coupon-redemption-${pad(plan.index)}`,
        couponId: plan.coupon.id,
        orderId: plan.orderId,
        userId: plan.user.id,
        discountVnd: plan.discountVnd,
        createdAt: addMs(plan.createdAt, 60_000),
      };
      await prisma.couponRedemption.upsert({
        where: { id: redemptionData.id },
        update: redemptionData as Prisma.CouponRedemptionUncheckedUpdateInput,
        create: redemptionData,
      });
    }
    if (plan.referral) {
      const qualified = plan.paid;
      const rewarded = plan.status === 'DELIVERED' && plan.index % 3 !== 0;
      const cancelled = plan.status === 'CANCELLED';
      const status = cancelled ? 'CANCELLED' : rewarded ? 'REWARDED' : qualified ? 'QUALIFIED' : 'PENDING';
      const rewardVnd = qualified || rewarded ? REFERRAL_REWARD_VND : 0n;
      const referralData: Prisma.ReferralUncheckedCreateInput = {
        id: `seed-demo-referral-${pad(plan.index)}`,
        referrerUserId: plan.referral.referrer.id,
        refereeUserId: plan.user.id,
        orderId: plan.orderId,
        code: plan.referral.code,
        status,
        rewardType: 'CREDIT',
        rewardVnd,
        qualifiedAt: qualified ? plan.paymentCreatedAt : null,
        rewardedAt: rewarded && plan.refundCreatedAt === null ? clampNotAfter(addMs(plan.paymentCreatedAt, 7 * DAY_MS), new Date()) : null,
        cancelledAt: cancelled ? plan.refundCreatedAt ?? addMs(plan.createdAt, 4 * HOUR_MS) : null,
        createdAt: addMs(plan.createdAt, 30_000),
      };
      await prisma.referral.upsert({
        where: { id: referralData.id },
        update: referralData as Prisma.ReferralUncheckedUpdateInput,
        create: referralData,
      });
    }
  }
}

async function upsertTradeIns(prisma: PrismaClient, plans: OrderPlan[]): Promise<void> {
  for (const plan of plans.filter((row) => row.tradeInRequestId)) {
    const vehicle = tradeInVehicle(plan.index);
    const id = plan.tradeInRequestId!;
    const data: Prisma.TradeInRequestUncheckedCreateInput = {
      id,
      userId: plan.user.id,
      dealerId: plan.dealer.id,
      brand: vehicle.brand,
      model: vehicle.model,
      year: vehicle.year,
      mileageKm: vehicle.mileageKm,
      plate: `${30 + (plan.index % 40)}H-${pad(10_000 + plan.index, 5)}`,
      conditionNotes: 'Xe một chủ, bảo dưỡng định kỳ; dữ liệu trưng bày cho luồng đổi xe.',
      photos: [],
      status: 'ACCEPTED',
      offerVnd: plan.tradeInCreditVnd,
      offerNote: 'Báo giá demo đã được khách chấp nhận.',
      appliedOrderId: null,
      appliedAt: null,
      createdAt: addMs(plan.quoteCreatedAt, -3 * DAY_MS),
    };
    await prisma.tradeInRequest.upsert({
      where: { id },
      update: data as Prisma.TradeInRequestUncheckedUpdateInput,
      create: data,
    });
  }

  for (let index = 1; index <= STANDALONE_TRADE_IN_COUNT; index += 1) {
    const key = pad(index);
    const planUserIndex = (index * 13) % CUSTOMER_COUNT;
    const userId = `seed-demo-user-${pad(planUserIndex + 1)}`;
    const status = index % 6 === 0 ? 'SUBMITTED' : index % 6 === 1 ? 'REVIEWING' : index % 6 === 2 ? 'OFFERED' : index % 6 === 3 ? 'ACCEPTED' : index % 6 === 4 ? 'REJECTED' : 'CANCELLED';
    const offered = status === 'OFFERED' || status === 'ACCEPTED';
    const vehicle = tradeInVehicle(index + 3);
    const data: Prisma.TradeInRequestUncheckedCreateInput = {
      id: `seed-demo-trade-in-queue-${key}`,
      userId,
      dealerId: index % 2 === 0 ? 'dealer-hcm' : index % 3 === 0 ? 'dealer-timescity' : 'dealer-thaodien',
      brand: vehicle.brand,
      model: vehicle.model,
      year: vehicle.year,
      mileageKm: vehicle.mileageKm + index * 370,
      plate: `${30 + (index % 40)}H-${pad(20_000 + index, 5)}`,
      conditionNotes: 'Hồ sơ xe cũ trong hàng đợi định giá demo.',
      photos: [],
      status,
      offerVnd: offered ? 55_000_000n + BigInt((index % 6) * 12_000_000) : null,
      offerNote: offered ? 'Báo giá demo theo tình trạng khai báo.' : null,
      rejectionReason: status === 'REJECTED' ? 'Hồ sơ xe chưa đủ điều kiện định giá trong dữ liệu demo.' : null,
      createdAt: daysAgo(new Date(), (index * 5) % 150),
    };
    await prisma.tradeInRequest.upsert({
      where: { id: data.id },
      update: data as Prisma.TradeInRequestUncheckedUpdateInput,
      create: data,
    });
  }
}

async function applyTradeInConsumptionMarkers(prisma: PrismaClient, plans: OrderPlan[]): Promise<void> {
  for (const plan of plans.filter((row) => row.tradeInRequestId)) {
    await prisma.tradeInRequest.update({
      where: { id: plan.tradeInRequestId! },
      data: {
        appliedOrderId: plan.status === 'CANCELLED' ? null : plan.orderId,
        appliedAt: plan.status === 'CANCELLED' ? null : plan.createdAt,
      },
    });
  }
}

async function upsertMarketingEvents(prisma: PrismaClient, plans: OrderPlan[], campaigns: DemoCampaign[], now: Date): Promise<void> {
  await prisma.marketingEvent.deleteMany({ where: { id: { startsWith: 'seed-demo-event-converted-' } } });
  const campaignByCode = new Map(campaigns.map((campaign) => [campaign.code, campaign]));
  for (const plan of plans) {
    if (!plan.campaign || plan.status === 'CANCELLED') continue;
    const campaign = campaignByCode.get(plan.campaign.code);
    if (!campaign) continue;
    const data: Prisma.MarketingEventUncheckedCreateInput = {
      id: `seed-demo-event-converted-${pad(plan.index)}`,
      campaignId: campaign.id,
      type: 'CONVERTED',
      userId: plan.user.id,
      orderId: plan.orderId,
      valueVnd: plan.netAmountVnd,
      createdAt: plan.createdAt,
    };
    await prisma.marketingEvent.create({ data });
  }

  for (const [campaignIndex, campaign] of campaigns.entries()) {
    const effectiveEnd = campaign.endsAt.getTime() > now.getTime() ? now : campaign.endsAt;
    const spanMs = Math.max(DAY_MS, effectiveEnd.getTime() - campaign.startsAt.getTime());
    const baseSent = 2_600 + campaignIndex * 520;
    for (let batch = 0; batch < 10; batch += 1) {
      const createdAt = new Date(campaign.startsAt.getTime() + ((batch + 1) / 11) * spanMs);
      const sent = baseSent + ((batch * 733 + campaignIndex * 971) % 2_200);
      const opened = Math.floor((sent * (34 + ((campaignIndex + batch) % 9))) / 100);
      const clicked = Math.floor((opened * (26 + ((campaignIndex * 2 + batch) % 8))) / 100);
      const subscribed = campaign.channel === 'EMAIL' || campaign.channel === 'SMS' || campaign.channel === 'PUSH' ? Math.floor((clicked * 22) / 100) : 0;
      const funnelRows: Array<{ type: 'SENT' | 'OPENED' | 'CLICKED' | 'SUBSCRIBED'; count: number }> = [
        { type: 'SENT', count: sent },
        { type: 'OPENED', count: opened },
        { type: 'CLICKED', count: clicked },
        { type: 'SUBSCRIBED', count: subscribed },
      ];
      for (const row of funnelRows) {
        if (row.count <= 0) continue;
        const data: Prisma.MarketingEventUncheckedCreateInput = {
          id: `seed-demo-event-funnel-${campaign.code.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${row.type.toLowerCase()}-${batch}`,
          campaignId: campaign.id,
          type: row.type,
          valueVnd: 0n,
          metadata: { batchCount: row.count, source: 'seed-commerce-demo' },
          createdAt: addMs(createdAt, batch * 17 * 60_000),
        };
        await prisma.marketingEvent.upsert({
          where: { id: data.id },
          update: data as Prisma.MarketingEventUncheckedUpdateInput,
          create: data,
        });
      }
    }
    const spendEvents = campaign.status === 'COMPLETED' ? 8 : 6;
    for (let spendIndex = 0; spendIndex < spendEvents; spendIndex += 1) {
      const createdAt = new Date(campaign.startsAt.getTime() + ((spendIndex + 1) / (spendEvents + 1)) * spanMs);
      const amountVnd = (campaign.budgetVnd * (campaign.status === 'COMPLETED' ? 11n : 9n)) / 100n + BigInt((spendIndex % 3) * 2_000_000);
      const data: Prisma.MarketingEventUncheckedCreateInput = {
        id: `seed-demo-event-spend-${campaign.code.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${spendIndex}`,
        campaignId: campaign.id,
        type: 'SPEND',
        valueVnd: amountVnd,
        createdAt,
      };
      await prisma.marketingEvent.upsert({
        where: { id: data.id },
        update: data as Prisma.MarketingEventUncheckedUpdateInput,
        create: data,
      });
    }
  }
}

async function upsertPayoutsAndLedger(prisma: PrismaClient, plans: OrderPlan[], dealers: DemoDealer[], adminId: string, now: Date): Promise<void> {
  const earningsByDealer = new Map<string, bigint>();
  const netEventsByDealer = new Map<string, Array<{ at: Date; amountVnd: bigint }>>();
  const addNetEvent = (dealerId: string, at: Date, amountVnd: bigint) => {
    const rows = netEventsByDealer.get(dealerId) ?? [];
    rows.push({ at, amountVnd });
    netEventsByDealer.set(dealerId, rows);
  };
  for (const plan of plans) {
    if (!plan.paid) continue;
    addNetEvent(plan.dealer.id, plan.paymentCreatedAt, plan.dealerEarningVnd);
    if (plan.status !== 'CANCELLED') {
      earningsByDealer.set(plan.dealer.id, (earningsByDealer.get(plan.dealer.id) ?? 0n) + plan.dealerEarningVnd);
    } else {
      addNetEvent(plan.dealer.id, plan.refundCreatedAt ?? addMs(plan.paymentCreatedAt, 2 * HOUR_MS), -plan.dealerEarningVnd);
    }
  }
  for (const rows of netEventsByDealer.values()) rows.sort((left, right) => left.at.getTime() - right.at.getTime());
  const netAccruedBefore = (dealerId: string, at: Date) =>
    (netEventsByDealer.get(dealerId) ?? []).reduce((sum, event) => (event.at.getTime() <= at.getTime() ? sum + event.amountVnd : sum), 0n);

  for (const [dealerIndex, dealer] of dealers.entries()) {
    const earnings = bigIntMax(earningsByDealer.get(dealer.id) ?? 600_000_000n, 600_000_000n);
    const payoutShares = [45n, 42n, 38n, 34n];
    let paidOutBeforeVnd = 0n;
    for (let payoutIndex = 0; payoutIndex < 4; payoutIndex += 1) {
      const key = `${pad(dealerIndex, 2)}-${payoutIndex}`;
      const createdAt = daysAgo(now, 280 - payoutIndex * 90 - dealerIndex);
      const reviewedAt = addMs(createdAt, (20 + dealerIndex + payoutIndex) * HOUR_MS);
      const availableAtPayTimeVnd = netAccruedBefore(dealer.id, reviewedAt) - paidOutBeforeVnd;
      const proportionalVnd = availableAtPayTimeVnd > 0n ? (availableAtPayTimeVnd * payoutShares[payoutIndex]) / 100n : 0n;
      const amountVnd = availableAtPayTimeVnd <= 0n
        ? 0n
        : proportionalVnd < 1_000_000n
          ? availableAtPayTimeVnd < 1_000_000n
            ? availableAtPayTimeVnd
            : 1_000_000n
          : proportionalVnd;
      paidOutBeforeVnd += amountVnd;
      const payoutId = `seed-demo-payout-${key}`;
      const payoutData: Prisma.PayoutUncheckedCreateInput = {
        id: payoutId,
        dealerId: dealer.id,
        periodStart: addMs(createdAt, -35 * DAY_MS),
        periodEnd: createdAt,
        amountVnd,
        status: 'PAID',
        note: 'Đối soát định kỳ trong dữ liệu demo.',
        reviewedById: adminId,
        reviewedAt,
        createdAt,
      };
      await prisma.payout.upsert({
        where: { id: payoutId },
        update: payoutData as Prisma.PayoutUncheckedUpdateInput,
        create: payoutData,
      });
      const ledgerData: Prisma.LedgerEntryUncheckedCreateInput = {
        id: `seed-demo-ledger-payout-${key}`,
        dealerId: dealer.id,
        type: 'PAYOUT',
        direction: 'DEBIT',
        amountVnd,
        marker: `PAYOUT:${payoutId}`,
        payoutId,
        note: `Payout ${payoutId}`,
        createdAt: reviewedAt,
      };
      await prisma.ledgerEntry.upsert({
        where: { id: ledgerData.id },
        update: ledgerData as Prisma.LedgerEntryUncheckedUpdateInput,
        create: ledgerData,
      });
    }

    const queueStatus = dealerIndex % 2 === 0 ? 'PENDING' : 'APPROVED';
    const queueCreatedAt = daysAgo(now, 2 + dealerIndex);
    const queuePayoutId = `seed-demo-payout-queue-${pad(dealerIndex, 2)}`;
    const queueAmount = bigIntMax((earnings * BigInt(4 + (dealerIndex % 3))) / 100n, 70_000_000n);
    const queuePayoutData: Prisma.PayoutUncheckedCreateInput = {
      id: queuePayoutId,
      dealerId: dealer.id,
      periodStart: addMs(queueCreatedAt, -31 * DAY_MS),
      periodEnd: queueCreatedAt,
      amountVnd: queueAmount,
      status: queueStatus,
      note: 'Payout đang chờ xử lý trong dữ liệu demo.',
      reviewedById: queueStatus === 'APPROVED' ? adminId : null,
      reviewedAt: queueStatus === 'APPROVED' ? addMs(queueCreatedAt, 8 * HOUR_MS) : null,
      createdAt: queueCreatedAt,
    };
    await prisma.payout.upsert({
      where: { id: queuePayoutId },
      update: queuePayoutData as Prisma.PayoutUncheckedUpdateInput,
      create: queuePayoutData,
    });

    if (dealerIndex % 3 === 0) {
      const rejectedCreatedAt = daysAgo(now, 45 + dealerIndex * 3);
      const rejectedId = `seed-demo-payout-rejected-${pad(dealerIndex, 2)}`;
      const rejectedData: Prisma.PayoutUncheckedCreateInput = {
        id: rejectedId,
        dealerId: dealer.id,
        periodStart: addMs(rejectedCreatedAt, -30 * DAY_MS),
        periodEnd: rejectedCreatedAt,
        amountVnd: bigIntMax((earnings * 3n) / 100n, 50_000_000n),
        status: 'REJECTED',
        note: 'Từ chối demo: cần bổ sung chứng từ ngân hàng.',
        reviewedById: adminId,
        reviewedAt: addMs(rejectedCreatedAt, 9 * HOUR_MS),
        createdAt: rejectedCreatedAt,
      };
      await prisma.payout.upsert({
        where: { id: rejectedId },
        update: rejectedData as Prisma.PayoutUncheckedUpdateInput,
        create: rejectedData,
      });
    }
  }

  for (const plan of plans) {
    if (!plan.paid) continue;
    const accrualData: Prisma.LedgerEntryUncheckedCreateInput = {
      id: `seed-demo-ledger-accrual-${pad(plan.index)}`,
      dealerId: plan.dealer.id,
      orderId: plan.orderId,
      type: 'COMMISSION_ACCRUAL',
      direction: 'CREDIT',
      amountVnd: plan.dealerEarningVnd,
      marker: `ACCRUAL:${plan.orderId}`,
      note: `Commission accrual for order ${plan.orderId}`,
      createdAt: plan.paymentCreatedAt,
    };
    await prisma.ledgerEntry.upsert({
      where: { id: accrualData.id },
      update: accrualData as Prisma.LedgerEntryUncheckedUpdateInput,
      create: accrualData,
    });
    if (plan.status === 'CANCELLED') {
      const reversalData: Prisma.LedgerEntryUncheckedCreateInput = {
        id: `seed-demo-ledger-reversal-${pad(plan.index)}`,
        dealerId: plan.dealer.id,
        orderId: plan.orderId,
        type: 'ADJUSTMENT',
        direction: 'DEBIT',
        amountVnd: plan.dealerEarningVnd,
        marker: `REVERSAL:${plan.orderId}`,
        note: `Reversal for order ${plan.orderId}`,
        createdAt: plan.refundCreatedAt ?? addMs(plan.paymentCreatedAt, 2 * HOUR_MS),
      };
      await prisma.ledgerEntry.upsert({
        where: { id: reversalData.id },
        update: reversalData as Prisma.LedgerEntryUncheckedUpdateInput,
        create: reversalData,
      });
    }
  }

  for (const [index, dealer] of dealers.entries()) {
    const direction = index % 2 === 0 ? 'CREDIT' : 'DEBIT';
    const adjustmentData: Prisma.LedgerEntryUncheckedCreateInput = {
      id: `seed-demo-ledger-adjustment-${pad(index, 2)}`,
      dealerId: dealer.id,
      type: 'ADJUSTMENT',
      direction,
      amountVnd: 18_000_000n + BigInt(index * 4_000_000),
      note: direction === 'CREDIT' ? 'Điều chỉnh demo: hỗ trợ chi phí trưng bày.' : 'Điều chỉnh demo: phí xử lý chứng từ.',
      createdAt: daysAgo(now, 18 + index * 4),
    };
    await prisma.ledgerEntry.upsert({
      where: { id: adjustmentData.id },
      update: adjustmentData as Prisma.LedgerEntryUncheckedUpdateInput,
      create: adjustmentData,
    });
  }
}

/**
 * Rich deterministic commerce fixture for the finance and marketing admin
 * surfaces. Every row is namespaced (`seed-demo-*`) and upserted, so reseeding
 * converges instead of multiplying demo history; customer emails use the
 * non-routable autonova.local demo domain and no real personal data.
 */
export async function seedCommerceDemo(prisma: PrismaClient, input: { adminId: string }): Promise<void> {
  const now = new Date();
  const dealers = await prisma.dealer.findMany({
    where: { status: 'ACTIVE' },
    select: { id: true, name: true, province: true, city: true, address: true },
  });
  const dealerOrder = ['dealer-hcm', 'dealer-timescity', 'dealer-smartcity', 'dealer-thaodien', 'dealer-danang', 'dealer-haiphong', 'dealer-cantho'];
  dealers.sort((left, right) => dealerOrder.indexOf(left.id) - dealerOrder.indexOf(right.id));
  if (dealers.length < 7) throw new Error('Commerce demo seed requires the seven base dealers');

  const trims = sortTrims(
    (await prisma.vehicleTrim.findMany({
      where: { model: { slug: { startsWith: 'lv-' }, status: 'PUBLISHED' } },
      include: { model: true, colors: true, options: true },
    })) as DemoTrim[],
  );
  if (trims.length < 10) throw new Error('Commerce demo seed requires the seeded Lạc Việt EV trim catalog');

  const rentalPlans = (await prisma.batteryRentalPlan.findMany({ where: { status: 'ACTIVE' } })) as DemoRentalPlan[];
  if (rentalPlans.length === 0) throw new Error('Commerce demo seed requires active battery rental plans');

  const campaigns = await upsertCampaigns(prisma, now);
  const coupons = await upsertCoupons(prisma, now, input.adminId);
  const users = await upsertDemoUsers(prisma);
  await upsertNewsletter(prisma, campaigns, now);

  const campaignSpecs = campaignWindowSpec(now);
  const plans = buildOrderPlans({ users, dealers, trims, rentalPlans, coupons, campaigns: campaignSpecs, now });

  await upsertTradeIns(prisma, plans);
  await upsertQuotesAndOrders(prisma, plans);
  await upsertInventory(prisma, plans);
  // Reseed convergence: order statuses drift as wall-clock time crosses the
  // seed's age buckets, so membership of these child tables is not stable
  // across runs. The seed owns the seed-demo-* namespace outright — pruning
  // it before rewriting makes every reseed an exact rebuild instead of an
  // accumulation of stale rows (and, for Referral.refereeUserId, a unique
  // constraint crash). Rows created by real users never carry the prefix.
  await prisma.paymentEvent.deleteMany({ where: { id: { startsWith: 'seed-demo-payment-event-' } } });
  await prisma.refund.deleteMany({ where: { id: { startsWith: 'seed-demo-refund-' } } });
  await prisma.payment.deleteMany({ where: { id: { startsWith: 'seed-demo-payment-' } } });
  await prisma.couponRedemption.deleteMany({ where: { id: { startsWith: 'seed-demo-coupon-redemption-' } } });
  await prisma.referral.deleteMany({ where: { id: { startsWith: 'seed-demo-referral-' } } });
  await prisma.marketingEvent.deleteMany({ where: { id: { startsWith: 'seed-demo-event-' } } });
  await prisma.ledgerEntry.deleteMany({ where: { id: { startsWith: 'seed-demo-ledger-' } } });
  await upsertPaymentsRefundsAndEvents(prisma, plans, now);
  await upsertCouponRedemptionsAndReferrals(prisma, plans);
  await upsertMarketingEvents(prisma, plans, campaigns, now);
  await upsertPayoutsAndLedger(prisma, plans, dealers, input.adminId, now);
  await applyTradeInConsumptionMarkers(prisma, plans);
  const engagement = await seedEngagementDemo(prisma, { users, dealers, trims, plans, coupons, campaigns, adminId: input.adminId, now });

  const statusCounts = plans.reduce<Record<string, number>>((acc, plan) => {
    acc[plan.status] = (acc[plan.status] ?? 0) + 1;
    return acc;
  }, {});
  console.log(
    `Commerce demo seed converged: ${ORDER_COUNT} orders (${Object.entries(statusCounts)
      .map(([status, count]) => `${status}=${count}`)
      .join(', ')}), ${CUSTOMER_COUNT} customers, ${campaigns.length} campaigns, ${coupons.length} active coupons, ${engagement.staffSellers} demo sellers, ${engagement.reviews} reviews, ${engagement.testDrives} test drives, ${engagement.serviceAppointments} service appointments, ${engagement.notifications} notifications, ${engagement.chatMessages} chat messages.`,
  );
}
