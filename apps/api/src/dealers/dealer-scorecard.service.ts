import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

const MS_PER_DAY = 86_400_000;

export const DEALER_SCORECARD_DEFAULT_WINDOW_DAYS = 30;
export const DEALER_SCORECARD_MAX_WINDOW_DAYS = 366;
export const DEALER_SCORECARD_DEFAULT_STALE_DAYS = 90;
export const DEALER_SCORECARD_MIN_STALE_DAYS = 30;
export const DEALER_SCORECARD_MAX_STALE_DAYS = 365;
export const DEALER_SCORECARD_MAX_DEALERS = 1000;
export const DEALER_SCORECARD_MAX_INVENTORY_UNITS = 5000;

/** Explicit max points per component (sum = 100). Mirrored in the response `weights`. */
export const DEALER_SCORECARD_WEIGHTS = {
  salesScore: 40,
  orderHealthScore: 15,
  leadScore: 15,
  serviceScore: 15,
  inventoryScore: 15,
} as const;

export const DEALER_SCORECARD_BANDS = {
  A: 80,
  B: 65,
  C: 50,
} as const;

const PAID_ORDER_STATUSES = new Set(['DEPOSIT_PAID', 'ALLOCATED', 'DELIVERED']);
const OVERDUE_SERVICE_STATUSES = ['BOOKED', 'CONFIRMED', 'IN_SERVICE'] as const;
const HIGH_CANCEL_RATE_MIN_ORDERS = 3;
const HIGH_CANCEL_RATE_BPS = 3000;
const OVERDUE_SERVICE_PENALTY_PER_ITEM = 2;

export type DealerScoreBand = 'A' | 'B' | 'C' | 'D';
export type DealerAlertCode = 'HIGH_ORDER_CANCEL_RATE' | 'OVERDUE_SERVICE' | 'STALE_INVENTORY' | 'NO_ACTIVITY';
export type DealerAlertSeverity = 'CRITICAL' | 'WARNING' | 'INFO';

export interface DealerScorecardQuery {
  from?: string;
  to?: string;
  dealerId?: string;
  staleDays?: string | number;
}

export interface DealerScorecardAlert {
  code: DealerAlertCode;
  severity: DealerAlertSeverity;
  message: string;
}

export interface DealerScorecardDealer {
  id: string;
  name: string;
  province: string;
  city: string;
  status: string;
  metrics: {
    sales: {
      orderCount: number;
      paidOrderCount: number;
      deliveredOrderCount: number;
      cancelledOrderCount: number;
      gmvVnd: string;
      deliveredGmvVnd: string;
      depositCollectedVnd: string;
      avgOrderValueVnd: string;
      cancelRateBps: number;
    };
    testDrives: {
      total: number;
      completed: number;
      cancelled: number;
      bookedActive: number;
      completionRateBps: number;
      cancelRateBps: number;
    };
    service: {
      total: number;
      completed: number;
      cancelled: number;
      inProgress: number;
      completionRateBps: number;
      overdueServiceCount: number;
    };
    inventory: {
      inStock: number;
      inTransit: number;
      preorder: number;
      reserved: number;
      allocated: number;
      staleCount: number;
      inStockValueVnd: string;
    };
  };
  scores: {
    salesScore: number;
    orderHealthScore: number;
    leadScore: number;
    serviceScore: number;
    inventoryScore: number;
    totalScore: number;
    band: DealerScoreBand;
    rank: number;
  };
  alerts: DealerScorecardAlert[];
}

export interface DealerScorecardResponse {
  generatedAt: string;
  window: { fromIso: string; toIso: string };
  staleDays: number;
  weights: { salesScore: number; orderHealthScore: number; leadScore: number; serviceScore: number; inventoryScore: number };
  definitions: Record<string, string>;
  summary: {
    dealerCount: number;
    avgScore: number;
    totalGmvVnd: string;
    totalOrders: number;
    bandCounts: Record<DealerScoreBand, number>;
    topDealerId: string | null;
    topDealerName: string | null;
  };
  truncated: boolean;
  dealers: DealerScorecardDealer[];
}

type DealerRow = { id: string; name: string; province: string; city: string; status: string };
type SalesAcc = {
  orderCount: number;
  paidOrderCount: number;
  deliveredOrderCount: number;
  cancelledOrderCount: number;
  gmv: bigint;
  deliveredGmv: bigint;
  depositCollected: bigint;
};
type TestDriveAcc = { total: number; completed: number; cancelled: number; bookedActive: number };
type ServiceAcc = { total: number; completed: number; cancelled: number; inProgress: number; overdueServiceCount: number };
type InventoryAcc = {
  inStock: number;
  inTransit: number;
  preorder: number;
  reserved: number;
  allocated: number;
  staleCount: number;
  inStockValue: bigint;
};

function toBigInt(value: bigint | number | null | undefined): bigint {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return BigInt(Math.trunc(value));
  return 0n;
}

function bps(numerator: number, denominator: number): number {
  if (denominator <= 0) return 0;
  return Math.round((numerator * 10_000) / denominator);
}

/** Exact half-up rounding of weight * numerator / denominator using BigInt (no float drift). */
function roundRatio(weight: number, numerator: bigint, denominator: bigint): number {
  if (denominator <= 0n) return 0;
  const safeNumerator = numerator < 0n ? 0n : numerator;
  const bigWeight = BigInt(weight);
  return Number((2n * bigWeight * safeNumerator + denominator) / (2n * denominator));
}

export function dealerScoreBand(totalScore: number): DealerScoreBand {
  if (totalScore >= DEALER_SCORECARD_BANDS.A) return 'A';
  if (totalScore >= DEALER_SCORECARD_BANDS.B) return 'B';
  if (totalScore >= DEALER_SCORECARD_BANDS.C) return 'C';
  return 'D';
}

function parseDateBound(value: string | undefined, field: 'from' | 'to'): Date | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') {
    throw new BadRequestException(`${field} must be a valid ISO date (YYYY-MM-DD or ISO-8601 with timezone)`);
  }
  const trimmed = value.trim();
  if (trimmed === '') return undefined;
  if (trimmed.length > 40) {
    throw new BadRequestException(`${field} must be a valid ISO date (YYYY-MM-DD or ISO-8601 with timezone)`);
  }
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (dateOnly) {
    const year = Number(dateOnly[1]);
    const month = Number(dateOnly[2]);
    const day = Number(dateOnly[3]);
    const check = new Date(Date.UTC(year, month - 1, day));
    if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
      throw new BadRequestException(`${field} must be a valid ISO date (YYYY-MM-DD or ISO-8601 with timezone)`);
    }
    if (field === 'from') return new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
    return new Date(Date.UTC(year, month - 1, day, 23, 59, 59, 999));
  }
  const iso = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.exec(trimmed);
  if (!iso) {
    throw new BadRequestException(`${field} must be a valid ISO date (YYYY-MM-DD or ISO-8601 with timezone)`);
  }
  const year = Number(iso[1]);
  const month = Number(iso[2]);
  const day = Number(iso[3]);
  const hour = Number(iso[4]);
  const minute = Number(iso[5]);
  const second = iso[6] === undefined ? 0 : Number(iso[6]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  ) {
    throw new BadRequestException(`${field} must be a valid ISO date (YYYY-MM-DD or ISO-8601 with timezone)`);
  }
  const tz = iso[7];
  if (tz !== 'Z') {
    const offsetHour = Number(tz.slice(1, 3));
    const offsetMinute = Number(tz.slice(4, 6));
    if (offsetHour > 23 || offsetMinute > 59) {
      throw new BadRequestException(`${field} must be a valid ISO date (YYYY-MM-DD or ISO-8601 with timezone)`);
    }
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new BadRequestException(`${field} must be a valid ISO date (YYYY-MM-DD or ISO-8601 with timezone)`);
  }
  return parsed;
}

function parseStaleDays(value: string | number | undefined): number {
  if (value === undefined) return DEALER_SCORECARD_DEFAULT_STALE_DAYS;
  if (typeof value !== 'string' && typeof value !== 'number') {
    throw new BadRequestException(
      `staleDays must be an integer between ${DEALER_SCORECARD_MIN_STALE_DAYS} and ${DEALER_SCORECARD_MAX_STALE_DAYS}`,
    );
  }
  const raw = String(value).trim();
  if (raw === '') return DEALER_SCORECARD_DEFAULT_STALE_DAYS;
  if (!/^\d+$/.test(raw)) {
    throw new BadRequestException(
      `staleDays must be an integer between ${DEALER_SCORECARD_MIN_STALE_DAYS} and ${DEALER_SCORECARD_MAX_STALE_DAYS}`,
    );
  }
  const parsed = Number(raw);
  if (
    !Number.isSafeInteger(parsed) ||
    parsed < DEALER_SCORECARD_MIN_STALE_DAYS ||
    parsed > DEALER_SCORECARD_MAX_STALE_DAYS
  ) {
    throw new BadRequestException(
      `staleDays must be an integer between ${DEALER_SCORECARD_MIN_STALE_DAYS} and ${DEALER_SCORECARD_MAX_STALE_DAYS}`,
    );
  }
  return parsed;
}

function parseDealerId(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw new BadRequestException('dealerId must be a string of at most 64 characters');
  const trimmed = value.trim();
  if (trimmed === '') return undefined;
  if (trimmed.length > 64) throw new BadRequestException('dealerId must be at most 64 characters');
  return trimmed;
}

function emptySales(): SalesAcc {
  return {
    orderCount: 0,
    paidOrderCount: 0,
    deliveredOrderCount: 0,
    cancelledOrderCount: 0,
    gmv: 0n,
    deliveredGmv: 0n,
    depositCollected: 0n,
  };
}

function emptyTestDrives(): TestDriveAcc {
  return { total: 0, completed: 0, cancelled: 0, bookedActive: 0 };
}

function emptyService(): ServiceAcc {
  return { total: 0, completed: 0, cancelled: 0, inProgress: 0, overdueServiceCount: 0 };
}

function emptyInventory(): InventoryAcc {
  return { inStock: 0, inTransit: 0, preorder: 0, reserved: 0, allocated: 0, staleCount: 0, inStockValue: 0n };
}

function definitions(): Record<string, string> {
  return {
    window:
      'from/to nhận YYYY-MM-DD (trọn ngày UTC, bao gồm cả hai đầu) hoặc ISO-8601 có múi giờ; mặc định 30 ngày gần nhất; tối đa 366 ngày. Chỉ số kỳ báo cáo lọc theo createdAt trong [from, to].',
    sales:
      'Đơn tạo trong kỳ theo dealerId. GMV = tổng amountVnd của đơn không CANCELLED; deliveredGmvVnd = tổng amountVnd của đơn DELIVERED; depositCollectedVnd = tổng depositVnd của đơn DEPOSIT_PAID/ALLOCATED/DELIVERED; avgOrderValueVnd = GMV / số đơn không hủy (chia nguyên BigInt); cancelRateBps = round(10000 × hủy / tổng đơn).',
    testDrives:
      'Lái thử tạo trong kỳ theo dealerId. bookedActive = BOOKED/CONFIRMED; completionRateBps và cancelRateBps tính trên tổng lái thử trong kỳ.',
    service:
      'Bảo dưỡng tạo trong kỳ theo dealerId: tổng, COMPLETED, CANCELLED, IN_SERVICE. overdueServiceCount là trạng thái hiện tại (không giới hạn theo kỳ): toàn bộ lịch BOOKED/CONFIRMED/IN_SERVICE có scheduledAt < thời điểm tạo báo cáo.',
    inventory:
      'Tồn kho hiện tại của đại lý (không gồm SOLD), đọc tối đa 5.000 xe mỗi lần; staleCount = xe IN_STOCK có tuổi lớn hơn staleDays; inStockValueVnd = tổng VehicleTrim.basePriceVnd của xe IN_STOCK (0 nếu thiếu trim).',
    scoring:
      'salesScore = round(40 × GMV / GMV lớn nhất trong nhóm, 0 nếu nhóm không có GMV); orderHealthScore = round(15 × (tổng đơn − hủy) / tổng đơn); leadScore = round(15 × lái thử hoàn tất / tổng lái thử); serviceScore = max(0, round(15 × bảo dưỡng hoàn tất / tổng bảo dưỡng) − min(round(...), 2 × overdueServiceCount)); inventoryScore = inStock = 0 ? 0 : clamp(round(15 × (1 − staleCount / inStock)), 0, 15). totalScore = tổng 5 thành phần (0–100).',
    bands: 'A ≥ 80, B ≥ 65, C ≥ 50, D < 50.',
    ranking: 'Xếp hạng theo totalScore giảm dần, sau đó GMV giảm dần, rồi tên đại lý tăng dần (và id để ổn định).',
    alerts:
      'HIGH_ORDER_CANCEL_RATE khi có ≥ 3 đơn và cancelRateBps ≥ 3000; OVERDUE_SERVICE khi overdueServiceCount > 0; STALE_INVENTORY khi staleCount > 0; NO_ACTIVITY khi không có đơn hàng, lái thử hoặc bảo dưỡng trong kỳ.',
  };
}

function buildAlerts(input: {
  orderCount: number;
  cancelledOrderCount: number;
  cancelRateBps: number;
  overdueServiceCount: number;
  staleCount: number;
  staleDays: number;
  testDriveTotal: number;
  serviceTotal: number;
}): DealerScorecardAlert[] {
  const alerts: DealerScorecardAlert[] = [];
  if (input.orderCount >= HIGH_CANCEL_RATE_MIN_ORDERS && input.cancelRateBps >= HIGH_CANCEL_RATE_BPS) {
    alerts.push({
      code: 'HIGH_ORDER_CANCEL_RATE',
      severity: input.cancelRateBps >= 5000 ? 'CRITICAL' : 'WARNING',
      message: `Tỷ lệ hủy đơn ${(input.cancelRateBps / 100).toFixed(1)}% (${input.cancelledOrderCount}/${input.orderCount} đơn).`,
    });
  }
  if (input.overdueServiceCount > 0) {
    alerts.push({
      code: 'OVERDUE_SERVICE',
      severity: 'WARNING',
      message: `${input.overdueServiceCount} lịch bảo dưỡng quá hạn chưa hoàn tất.`,
    });
  }
  if (input.staleCount > 0) {
    alerts.push({
      code: 'STALE_INVENTORY',
      severity: 'WARNING',
      message: `${input.staleCount} xe tồn kho quá ${input.staleDays} ngày.`,
    });
  }
  if (input.orderCount + input.testDriveTotal + input.serviceTotal === 0) {
    alerts.push({
      code: 'NO_ACTIVITY',
      severity: 'INFO',
      message: 'Không có đơn hàng, lái thử hay bảo dưỡng trong kỳ.',
    });
  }
  return alerts;
}

/** RFC-4180-style cell escaping; every value is a scalar and spreadsheet formulas are neutralized. */
function csvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function csvLine(values: Array<string | number | null | undefined>): string {
  return values.map(csvCell).join(',');
}

export const DEALER_SCORECARD_CSV_HEADER =
  'rank,dealer_id,dealer_name,province,score,band,gmv_vnd,orders,cancelled,test_drives,service_total,service_overdue,in_stock,stale_stock,alerts';

/** Flat CSV of the ranked scorecard, ordered by rank; no customer personal data. */
export function dealerScorecardCsv(scorecard: DealerScorecardResponse): string {
  const lines = [DEALER_SCORECARD_CSV_HEADER];
  for (const dealer of scorecard.dealers) {
    lines.push(
      csvLine([
        dealer.scores.rank,
        dealer.id,
        dealer.name,
        dealer.province,
        dealer.scores.totalScore,
        dealer.scores.band,
        dealer.metrics.sales.gmvVnd,
        dealer.metrics.sales.orderCount,
        dealer.metrics.sales.cancelledOrderCount,
        dealer.metrics.testDrives.total,
        dealer.metrics.service.total,
        dealer.metrics.service.overdueServiceCount,
        dealer.metrics.inventory.inStock,
        dealer.metrics.inventory.staleCount,
        dealer.alerts.map((alert) => alert.code).join(';'),
      ]),
    );
  }
  return lines.join('\n');
}

@Injectable()
export class DealerScorecardService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Cross-dealer scorecard over Orders, TestDrive, ServiceAppointment, VehicleUnit
   * and Dealer rows. All money is aggregated with BigInt and serialized as decimal
   * strings; `now` is injectable for deterministic window/aging math.
   */
  async scorecard(query: DealerScorecardQuery = {}, now: Date = new Date()): Promise<DealerScorecardResponse> {
    const { from, to, staleDays, dealerId } = this.resolveQuery(query, now);

    const dealerRowsRaw = (await this.prisma.dealer.findMany({
      where: dealerId ? { id: dealerId } : { status: 'ACTIVE' },
      select: { id: true, name: true, province: true, city: true, status: true },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      take: DEALER_SCORECARD_MAX_DEALERS + 1,
    })) as DealerRow[];
    const dealerTruncated = dealerRowsRaw.length > DEALER_SCORECARD_MAX_DEALERS;
    const dealerRows = dealerRowsRaw.slice(0, DEALER_SCORECARD_MAX_DEALERS);
    const dealerIds = dealerRows.map((dealer) => dealer.id);

    const salesByDealer = new Map<string, SalesAcc>();
    const testDrivesByDealer = new Map<string, TestDriveAcc>();
    const serviceByDealer = new Map<string, ServiceAcc>();
    const inventoryByDealer = new Map<string, InventoryAcc>();
    for (const id of dealerIds) {
      salesByDealer.set(id, emptySales());
      testDrivesByDealer.set(id, emptyTestDrives());
      serviceByDealer.set(id, emptyService());
      inventoryByDealer.set(id, emptyInventory());
    }

    let inventoryTruncated = false;
    if (dealerIds.length > 0) {
      const createdAt = { gte: from, lte: to };
      const dealerIn = { in: dealerIds };
      const [orderGroups, testDriveGroups, serviceGroups, overdueGroups, unitRows] = await Promise.all([
        this.prisma.order.groupBy({
          by: ['dealerId', 'status'],
          where: { dealerId: dealerIn, createdAt },
          _count: { _all: true },
          _sum: { amountVnd: true, depositVnd: true },
        }),
        this.prisma.testDrive.groupBy({
          by: ['dealerId', 'status'],
          where: { dealerId: dealerIn, createdAt },
          _count: { _all: true },
        }),
        this.prisma.serviceAppointment.groupBy({
          by: ['dealerId', 'status'],
          where: { dealerId: dealerIn, createdAt },
          _count: { _all: true },
        }),
        this.prisma.serviceAppointment.groupBy({
          by: ['dealerId'],
          where: {
            dealerId: dealerIn,
            scheduledAt: { lt: now },
            status: { in: [...OVERDUE_SERVICE_STATUSES] },
          },
          _count: { _all: true },
        }),
        this.prisma.vehicleUnit.findMany({
          where: { dealerId: dealerIn, status: { not: 'SOLD' } },
          orderBy: [{ dealerId: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
          take: DEALER_SCORECARD_MAX_INVENTORY_UNITS + 1,
          select: {
            dealerId: true,
            status: true,
            createdAt: true,
            trim: { select: { basePriceVnd: true } },
          },
        }),
      ]);

      for (const group of orderGroups) {
        const acc = salesByDealer.get(group.dealerId);
        if (!acc) continue;
        const count = group._count?._all ?? 0;
        const amount = toBigInt(group._sum?.amountVnd);
        const deposit = toBigInt(group._sum?.depositVnd);
        acc.orderCount += count;
        if (group.status === 'CANCELLED') {
          acc.cancelledOrderCount += count;
        } else {
          acc.gmv += amount;
        }
        if (group.status === 'DELIVERED') {
          acc.deliveredOrderCount += count;
          acc.deliveredGmv += amount;
        }
        if (PAID_ORDER_STATUSES.has(group.status)) {
          acc.paidOrderCount += count;
          acc.depositCollected += deposit;
        }
      }

      for (const group of testDriveGroups) {
        const acc = testDrivesByDealer.get(group.dealerId);
        if (!acc) continue;
        const count = group._count?._all ?? 0;
        acc.total += count;
        if (group.status === 'COMPLETED') acc.completed += count;
        else if (group.status === 'CANCELLED') acc.cancelled += count;
        else if (group.status === 'BOOKED' || group.status === 'CONFIRMED') acc.bookedActive += count;
      }

      for (const group of serviceGroups) {
        const acc = serviceByDealer.get(group.dealerId);
        if (!acc) continue;
        const count = group._count?._all ?? 0;
        acc.total += count;
        if (group.status === 'COMPLETED') acc.completed += count;
        else if (group.status === 'CANCELLED') acc.cancelled += count;
        else if (group.status === 'IN_SERVICE') acc.inProgress += count;
      }

      for (const group of overdueGroups) {
        const acc = serviceByDealer.get(group.dealerId);
        if (!acc) continue;
        acc.overdueServiceCount += group._count?._all ?? 0;
      }

      inventoryTruncated = unitRows.length > DEALER_SCORECARD_MAX_INVENTORY_UNITS;
      const boundedUnits = inventoryTruncated
        ? unitRows.slice(0, DEALER_SCORECARD_MAX_INVENTORY_UNITS)
        : unitRows;
      const staleThresholdMs = staleDays * MS_PER_DAY;
      for (const unit of boundedUnits) {
        const acc = inventoryByDealer.get(unit.dealerId);
        if (!acc) continue;
        if (unit.status === 'IN_STOCK') {
          acc.inStock += 1;
          const value = toBigInt(unit.trim?.basePriceVnd);
          acc.inStockValue += value;
          if (now.getTime() - unit.createdAt.getTime() > staleThresholdMs) acc.staleCount += 1;
        } else if (unit.status === 'IN_TRANSIT') {
          acc.inTransit += 1;
        } else if (unit.status === 'PREORDER') {
          acc.preorder += 1;
        } else if (unit.status === 'RESERVED') {
          acc.reserved += 1;
        } else if (unit.status === 'ALLOCATED') {
          acc.allocated += 1;
        }
      }
    }

    let maxGmv = 0n;
    for (const acc of salesByDealer.values()) {
      if (acc.gmv > maxGmv) maxGmv = acc.gmv;
    }

    type Scored = { dealer: DealerRow; response: Omit<DealerScorecardDealer, 'scores'> & { scores: Omit<DealerScorecardDealer['scores'], 'rank'> }; gmv: bigint };
    const scored: Scored[] = dealerRows.map((dealer) => {
      const sales = salesByDealer.get(dealer.id) ?? emptySales();
      const drives = testDrivesByDealer.get(dealer.id) ?? emptyTestDrives();
      const service = serviceByDealer.get(dealer.id) ?? emptyService();
      const inventory = inventoryByDealer.get(dealer.id) ?? emptyInventory();

      const nonCancelledOrders = sales.orderCount - sales.cancelledOrderCount;
      const avgOrderValue = nonCancelledOrders > 0 ? sales.gmv / BigInt(nonCancelledOrders) : 0n;
      const cancelRateBps = bps(sales.cancelledOrderCount, sales.orderCount);
      const testDriveCompletionRateBps = bps(drives.completed, drives.total);
      const testDriveCancelRateBps = bps(drives.cancelled, drives.total);
      const serviceCompletionRateBps = bps(service.completed, service.total);

      const salesScore = maxGmv > 0n ? roundRatio(DEALER_SCORECARD_WEIGHTS.salesScore, sales.gmv, maxGmv) : 0;
      const orderHealthScore =
        sales.orderCount > 0 ? roundRatio(DEALER_SCORECARD_WEIGHTS.orderHealthScore, BigInt(nonCancelledOrders), BigInt(sales.orderCount)) : 0;
      const leadScore = drives.total > 0 ? roundRatio(DEALER_SCORECARD_WEIGHTS.leadScore, BigInt(drives.completed), BigInt(drives.total)) : 0;
      const serviceBase = service.total > 0 ? roundRatio(DEALER_SCORECARD_WEIGHTS.serviceScore, BigInt(service.completed), BigInt(service.total)) : 0;
      const servicePenalty = Math.min(serviceBase, service.overdueServiceCount * OVERDUE_SERVICE_PENALTY_PER_ITEM);
      const serviceScore = Math.max(0, serviceBase - servicePenalty);
      const inventoryScore =
        inventory.inStock > 0
          ? Math.min(
              DEALER_SCORECARD_WEIGHTS.inventoryScore,
              Math.max(
                0,
                roundRatio(
                  DEALER_SCORECARD_WEIGHTS.inventoryScore,
                  BigInt(inventory.inStock - inventory.staleCount),
                  BigInt(inventory.inStock),
                ),
              ),
            )
          : 0;
      const totalScore = salesScore + orderHealthScore + leadScore + serviceScore + inventoryScore;
      const band = dealerScoreBand(totalScore);
      const alerts = buildAlerts({
        orderCount: sales.orderCount,
        cancelledOrderCount: sales.cancelledOrderCount,
        cancelRateBps,
        overdueServiceCount: service.overdueServiceCount,
        staleCount: inventory.staleCount,
        staleDays,
        testDriveTotal: drives.total,
        serviceTotal: service.total,
      });

      return {
        dealer,
        gmv: sales.gmv,
        response: {
          id: dealer.id,
          name: dealer.name,
          province: dealer.province,
          city: dealer.city,
          status: dealer.status,
          metrics: {
            sales: {
              orderCount: sales.orderCount,
              paidOrderCount: sales.paidOrderCount,
              deliveredOrderCount: sales.deliveredOrderCount,
              cancelledOrderCount: sales.cancelledOrderCount,
              gmvVnd: sales.gmv.toString(),
              deliveredGmvVnd: sales.deliveredGmv.toString(),
              depositCollectedVnd: sales.depositCollected.toString(),
              avgOrderValueVnd: avgOrderValue.toString(),
              cancelRateBps,
            },
            testDrives: {
              total: drives.total,
              completed: drives.completed,
              cancelled: drives.cancelled,
              bookedActive: drives.bookedActive,
              completionRateBps: testDriveCompletionRateBps,
              cancelRateBps: testDriveCancelRateBps,
            },
            service: {
              total: service.total,
              completed: service.completed,
              cancelled: service.cancelled,
              inProgress: service.inProgress,
              completionRateBps: serviceCompletionRateBps,
              overdueServiceCount: service.overdueServiceCount,
            },
            inventory: {
              inStock: inventory.inStock,
              inTransit: inventory.inTransit,
              preorder: inventory.preorder,
              reserved: inventory.reserved,
              allocated: inventory.allocated,
              staleCount: inventory.staleCount,
              inStockValueVnd: inventory.inStockValue.toString(),
            },
          },
          scores: {
            salesScore,
            orderHealthScore,
            leadScore,
            serviceScore,
            inventoryScore,
            totalScore,
            band,
          },
          alerts,
        },
      };
    });

    scored.sort((left, right) => {
      if (right.response.scores.totalScore !== left.response.scores.totalScore) {
        return right.response.scores.totalScore - left.response.scores.totalScore;
      }
      if (left.gmv !== right.gmv) return left.gmv > right.gmv ? -1 : 1;
      const byName = left.dealer.name.localeCompare(right.dealer.name);
      if (byName !== 0) return byName;
      return left.dealer.id.localeCompare(right.dealer.id);
    });

    const bandCounts: Record<DealerScoreBand, number> = { A: 0, B: 0, C: 0, D: 0 };
    let totalGmv = 0n;
    let totalOrders = 0;
    let totalScoreSum = 0;
    const dealers: DealerScorecardDealer[] = scored.map((entry, index) => {
      const rank = index + 1;
      bandCounts[entry.response.scores.band] += 1;
      totalGmv += entry.gmv;
      totalOrders += entry.response.metrics.sales.orderCount;
      totalScoreSum += entry.response.scores.totalScore;
      return {
        ...entry.response,
        scores: { ...entry.response.scores, rank },
      };
    });
    const avgScore = dealers.length > 0 ? Math.round((totalScoreSum / dealers.length) * 10) / 10 : 0;
    const top = dealers[0];

    return {
      generatedAt: now.toISOString(),
      window: { fromIso: from.toISOString(), toIso: to.toISOString() },
      staleDays,
      weights: { ...DEALER_SCORECARD_WEIGHTS },
      definitions: definitions(),
      summary: {
        dealerCount: dealers.length,
        avgScore,
        totalGmvVnd: totalGmv.toString(),
        totalOrders,
        bandCounts,
        topDealerId: top?.id ?? null,
        topDealerName: top?.name ?? null,
      },
      truncated: dealerTruncated || inventoryTruncated,
      dealers,
    };
  }

  private resolveQuery(query: DealerScorecardQuery, now: Date) {
    const parsedFrom = parseDateBound(query.from, 'from');
    const parsedTo = parseDateBound(query.to, 'to');
    let from: Date;
    let to: Date;
    if (!parsedFrom && !parsedTo) {
      to = now;
      from = new Date(now.getTime() - DEALER_SCORECARD_DEFAULT_WINDOW_DAYS * MS_PER_DAY);
    } else if (!parsedFrom && parsedTo) {
      to = parsedTo;
      from = new Date(to.getTime() - DEALER_SCORECARD_DEFAULT_WINDOW_DAYS * MS_PER_DAY);
    } else if (parsedFrom && !parsedTo) {
      from = parsedFrom;
      to = now;
    } else {
      from = parsedFrom as Date;
      to = parsedTo as Date;
    }
    if (from.getTime() > to.getTime()) {
      throw new BadRequestException('from must not be after to');
    }
    if (to.getTime() - from.getTime() > DEALER_SCORECARD_MAX_WINDOW_DAYS * MS_PER_DAY) {
      throw new BadRequestException(`window must be at most ${DEALER_SCORECARD_MAX_WINDOW_DAYS} days`);
    }
    return {
      from,
      to,
      staleDays: parseStaleDays(query.staleDays),
      dealerId: parseDealerId(query.dealerId),
    };
  }
}
