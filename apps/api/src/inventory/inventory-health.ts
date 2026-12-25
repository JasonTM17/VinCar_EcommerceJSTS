export const INVENTORY_HEALTH_MAX_UNITS = 5000;
export const INVENTORY_DEFAULT_STALE_DAYS = 90;
export const INVENTORY_MIN_STALE_DAYS = 30;
export const INVENTORY_MAX_STALE_DAYS = 365;
export const EXPIRING_SOON_WINDOW_MS = 60 * 60 * 1000;

const KNOWN_STATUSES = ['IN_STOCK', 'IN_TRANSIT', 'PREORDER', 'RESERVED', 'ALLOCATED', 'SOLD'] as const;

export type HealthUnitRow = {
  id: string;
  dealerId: string;
  modelId: string;
  trimId: string | null;
  vin: string | null;
  status: string;
  createdAt: Date;
  dealer: { id: string; name: string; province: string };
  model: { id: string; name: string; slug: string };
  trim: { id: string; name: string; basePriceVnd: bigint } | null;
};

export type HealthReservationRow = {
  id: string;
  orderId: string;
  expiresAt: Date;
  createdAt: Date;
  order: { id: string; status: string; dealerId: string };
  vehicleUnit: { id: string; vin: string | null; modelId: string; model: { name: string } } | null;
};

export type BuildInventoryHealthInput = {
  now: Date;
  staleDays: number;
  units: HealthUnitRow[];
  statusCounts: Array<{ status: string; count: number }>;
  reservationCounts: { held: number; expired: number; expiringSoon: number };
  heldReservations: HealthReservationRow[];
  truncated: boolean;
};

const AGING_BUCKETS = [
  { key: '0_30', label: '0–30 ngày', minDays: 0, maxDays: 30 },
  { key: '31_60', label: '31–60 ngày', minDays: 31, maxDays: 60 },
  { key: '61_90', label: '61–90 ngày', minDays: 61, maxDays: 90 },
  { key: 'over_90', label: 'Trên 90 ngày', minDays: 91, maxDays: null },
] as const;

function ageDaysSince(now: Date, then: Date): number {
  return Math.max(0, Math.floor((now.getTime() - then.getTime()) / 86_400_000));
}

function averageRounded1(total: number, count: number): number {
  if (count === 0) return 0;
  return Math.round((total / count) * 10) / 10;
}

function bucketKeyFor(ageDays: number): (typeof AGING_BUCKETS)[number]['key'] {
  if (ageDays <= 30) return '0_30';
  if (ageDays <= 60) return '31_60';
  if (ageDays <= 90) return '61_90';
  return 'over_90';
}

function compareMoneyDesc(left: bigint, right: bigint): number {
  return left === right ? 0 : left > right ? -1 : 1;
}

export function buildInventoryHealth(input: BuildInventoryHealthInput) {
  const { now, staleDays, units, reservationCounts, heldReservations, truncated } = input;
  const byStatus: Record<string, number> = Object.fromEntries(KNOWN_STATUSES.map((status) => [status, 0]));
  for (const row of input.statusCounts) {
    byStatus[row.status] = (byStatus[row.status] ?? 0) + row.count;
  }
  const totalUnits = Object.values(byStatus).reduce((sum, count) => sum + count, 0);
  const activeUnits = Math.max(0, totalUnits - (byStatus.SOLD ?? 0));

  const bucketAcc = new Map<string, { count: number; value: bigint }>(
    AGING_BUCKETS.map((bucket) => [bucket.key, { count: 0, value: 0n }]),
  );
  let inStockCount = 0;
  let inStockValue = 0n;
  let inStockAgeSum = 0;
  let oldestAgeDays = 0;
  let staleCount = 0;
  let staleValue = 0n;

  type DealerAcc = {
    dealerId: string;
    dealerName: string;
    province: string;
    inStock: number;
    inTransit: number;
    preorder: number;
    reserved: number;
    allocated: number;
    staleCount: number;
    inStockValue: bigint;
    inStockAgeSum: number;
    oldestInStockAgeDays: number;
  };
  type ModelAcc = {
    modelId: string;
    modelName: string;
    slug: string;
    inStock: number;
    inTransit: number;
    preorder: number;
    reserved: number;
    allocated: number;
    staleCount: number;
    inStockValue: bigint;
    oldestInStockAgeDays: number;
  };
  const dealerAcc = new Map<string, DealerAcc>();
  const modelAcc = new Map<string, ModelAcc>();
  const agingUnits: Array<{
    id: string;
    vin: string | null;
    dealerId: string;
    dealerName: string;
    modelId: string;
    modelName: string;
    trimName: string | null;
    status: string;
    createdAt: Date;
    ageDays: number;
    valueVnd: bigint;
  }> = [];

  for (const unit of units) {
    const ageDays = ageDaysSince(now, unit.createdAt);
    const value = unit.trim?.basePriceVnd ?? 0n;
    let dealer = dealerAcc.get(unit.dealerId);
    if (!dealer) {
      dealer = {
        dealerId: unit.dealer.id,
        dealerName: unit.dealer.name,
        province: unit.dealer.province,
        inStock: 0,
        inTransit: 0,
        preorder: 0,
        reserved: 0,
        allocated: 0,
        staleCount: 0,
        inStockValue: 0n,
        inStockAgeSum: 0,
        oldestInStockAgeDays: 0,
      };
      dealerAcc.set(unit.dealerId, dealer);
    }
    let model = modelAcc.get(unit.modelId);
    if (!model) {
      model = {
        modelId: unit.model.id,
        modelName: unit.model.name,
        slug: unit.model.slug,
        inStock: 0,
        inTransit: 0,
        preorder: 0,
        reserved: 0,
        allocated: 0,
        staleCount: 0,
        inStockValue: 0n,
        oldestInStockAgeDays: 0,
      };
      modelAcc.set(unit.modelId, model);
    }

    if (unit.status === 'IN_STOCK') {
      const bucket = bucketAcc.get(bucketKeyFor(ageDays));
      if (bucket) {
        bucket.count += 1;
        bucket.value += value;
      }
      inStockCount += 1;
      inStockValue += value;
      inStockAgeSum += ageDays;
      oldestAgeDays = Math.max(oldestAgeDays, ageDays);
      dealer.inStock += 1;
      dealer.inStockValue += value;
      dealer.inStockAgeSum += ageDays;
      dealer.oldestInStockAgeDays = Math.max(dealer.oldestInStockAgeDays, ageDays);
      model.inStock += 1;
      model.inStockValue += value;
      model.oldestInStockAgeDays = Math.max(model.oldestInStockAgeDays, ageDays);
      if (ageDays >= staleDays) {
        staleCount += 1;
        staleValue += value;
        dealer.staleCount += 1;
        model.staleCount += 1;
      }
      agingUnits.push({
        id: unit.id,
        vin: unit.vin,
        dealerId: unit.dealerId,
        dealerName: unit.dealer.name,
        modelId: unit.modelId,
        modelName: unit.model.name,
        trimName: unit.trim?.name ?? null,
        status: unit.status,
        createdAt: unit.createdAt,
        ageDays,
        valueVnd: value,
      });
    } else if (unit.status === 'IN_TRANSIT') {
      dealer.inTransit += 1;
      model.inTransit += 1;
    } else if (unit.status === 'PREORDER') {
      dealer.preorder += 1;
      model.preorder += 1;
    } else if (unit.status === 'RESERVED') {
      dealer.reserved += 1;
      model.reserved += 1;
    } else if (unit.status === 'ALLOCATED') {
      dealer.allocated += 1;
      model.allocated += 1;
    }
  }

  const byDealer = [...dealerAcc.values()]
    .sort(
      (left, right) =>
        compareMoneyDesc(left.inStockValue, right.inStockValue) ||
        right.staleCount - left.staleCount ||
        left.dealerName.localeCompare(right.dealerName),
    )
    .map((dealer) => ({
      dealerId: dealer.dealerId,
      dealerName: dealer.dealerName,
      province: dealer.province,
      inStock: dealer.inStock,
      inTransit: dealer.inTransit,
      preorder: dealer.preorder,
      reserved: dealer.reserved,
      allocated: dealer.allocated,
      staleCount: dealer.staleCount,
      inStockValueVnd: dealer.inStockValue.toString(),
      oldestInStockAgeDays: dealer.oldestInStockAgeDays,
      avgInStockAgeDays: averageRounded1(dealer.inStockAgeSum, dealer.inStock),
    }));

  const byModel = [...modelAcc.values()]
    .sort(
      (left, right) =>
        compareMoneyDesc(left.inStockValue, right.inStockValue) ||
        right.inStock - left.inStock ||
        left.modelName.localeCompare(right.modelName),
    )
    .map((model) => ({
      modelId: model.modelId,
      modelName: model.modelName,
      slug: model.slug,
      inStock: model.inStock,
      inTransit: model.inTransit,
      preorder: model.preorder,
      reserved: model.reserved,
      allocated: model.allocated,
      staleCount: model.staleCount,
      inStockValueVnd: model.inStockValue.toString(),
      oldestInStockAgeDays: model.oldestInStockAgeDays,
    }));

  const oldestUnits = agingUnits
    .sort(
      (left, right) =>
        right.ageDays - left.ageDays ||
        left.createdAt.getTime() - right.createdAt.getTime() ||
        left.id.localeCompare(right.id),
    )
    .slice(0, 20)
    .map((unit) => ({
      id: unit.id,
      vin: unit.vin,
      dealerId: unit.dealerId,
      dealerName: unit.dealerName,
      modelId: unit.modelId,
      modelName: unit.modelName,
      trimName: unit.trimName,
      status: unit.status,
      createdAt: unit.createdAt,
      ageDays: unit.ageDays,
      valueVnd: unit.valueVnd.toString(),
    }));

  const alerts: Array<{
    code: string;
    severity: 'INFO' | 'WARNING' | 'CRITICAL';
    count: number;
    valueVnd?: string;
    message: string;
  }> = [];
  if (reservationCounts.expired > 0) {
    alerts.push({
      code: 'EXPIRED_HOLDS',
      severity: 'CRITICAL',
      count: reservationCounts.expired,
      message: `${reservationCounts.expired} lượt giữ chỗ đã hết hạn nhưng chưa được giải phóng.`,
    });
  }
  if (reservationCounts.expiringSoon > 0) {
    alerts.push({
      code: 'EXPIRING_HOLDS',
      severity: 'WARNING',
      count: reservationCounts.expiringSoon,
      message: `${reservationCounts.expiringSoon} lượt giữ chỗ sẽ hết hạn trong 60 phút tới.`,
    });
  }
  if (staleCount > 0) {
    alerts.push({
      code: 'STALE_STOCK',
      severity: staleCount >= 5 ? 'CRITICAL' : 'WARNING',
      count: staleCount,
      valueVnd: staleValue.toString(),
      message: `${staleCount} xe tồn kho từ ${staleDays} ngày trở lên cần xem xét điều chuyển hoặc xả hàng.`,
    });
  }
  if (truncated) {
    alerts.push({
      code: 'TRUNCATED',
      severity: 'INFO',
      count: units.length,
      message: `Tồn kho vượt ${INVENTORY_HEALTH_MAX_UNITS.toLocaleString('vi-VN')} xe; thống kê chỉ tính trên các xe cũ nhất.`,
    });
  }

  const reservationRows = [...heldReservations]
    .sort((left, right) => left.expiresAt.getTime() - right.expiresAt.getTime() || left.id.localeCompare(right.id))
    .slice(0, 50)
    .map((row) => {
      const diffMs = row.expiresAt.getTime() - now.getTime();
      const state = diffMs <= 0 ? 'EXPIRED' : diffMs <= EXPIRING_SOON_WINDOW_MS ? 'EXPIRING_SOON' : 'ACTIVE';
      return {
        id: row.id,
        orderId: row.orderId,
        orderStatus: row.order.status,
        dealerId: row.order.dealerId,
        expiresAt: row.expiresAt,
        createdAt: row.createdAt,
        state,
        minutesUntilExpiry: Math.floor(diffMs / 60_000),
        unitVin: row.vehicleUnit?.vin ?? null,
        unitModelName: row.vehicleUnit?.model.name ?? null,
      };
    });
  const earliestExpiryAt =
    reservationRows.length > 0
      ? new Date(Math.min(...reservationRows.map((row) => row.expiresAt.getTime()))).toISOString()
      : null;

  return {
    generatedAt: now.toISOString(),
    staleDays,
    truncated,
    summary: {
      totalUnits,
      activeUnits,
      byStatus,
      inStock: byStatus.IN_STOCK ?? 0,
      inTransit: byStatus.IN_TRANSIT ?? 0,
      preorder: byStatus.PREORDER ?? 0,
      reserved: byStatus.RESERVED ?? 0,
      allocated: byStatus.ALLOCATED ?? 0,
      inStockValueVnd: inStockValue.toString(),
      aging: {
        avgInStockAgeDays: averageRounded1(inStockAgeSum, inStockCount),
        oldestAgeDays,
        staleCount,
        staleValueVnd: staleValue.toString(),
        buckets: AGING_BUCKETS.map((bucket) => {
          const entry = bucketAcc.get(bucket.key) ?? { count: 0, value: 0n };
          return {
            key: bucket.key,
            label: bucket.label,
            minDays: bucket.minDays,
            maxDays: bucket.maxDays,
            count: entry.count,
            valueVnd: entry.value.toString(),
          };
        }),
      },
      reservations: {
        ...reservationCounts,
        earliestExpiryAt,
      },
    },
    byDealer,
    byModel,
    agingUnits: oldestUnits,
    heldReservations: reservationRows,
    alerts,
    thresholds: {
      staleDays,
      expiringSoonMinutes: 60,
      maxUnitsAnalyzed: INVENTORY_HEALTH_MAX_UNITS,
    },
  };
}
