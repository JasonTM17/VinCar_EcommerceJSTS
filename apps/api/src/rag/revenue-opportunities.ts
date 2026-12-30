/**
 * Deterministic revenue-opportunity engine for the admin assistant.
 *
 * The assistant is only useful to a shop operator if it names a lever, says
 * what it is worth and points at the screen that fixes it. An LLM given nothing
 * but totals can only restate the totals, and with no provider key there is no
 * LLM at all — so the money advice is computed here, from bounded aggregates,
 * with exact BigInt integer math and no provider dependency.
 *
 * Every rule is a pure function of its inputs: no clock, no randomness, no
 * floats on money. Estimates carry a documented assumption constant instead of
 * pretending to be measured revenue; `impactVnd` is always "money at stake",
 * never a guarantee.
 */

import { formatVndVi } from '../notifications/notification-copy';

/** Documented assumptions. Each estimate is one multiplication away from a
 * measured aggregate, so an operator can audit the arithmetic by hand. */
export const REVENUE_ASSUMPTIONS = {
  /** Share of open quote value a follow-up is assumed to recover. */
  quoteRecoveryRateBps: 2_500,
  /** Coupon discounts alert when they exceed this share of gross order value.
   * Matches the promotion analytics `PROMOTION_HIGH_DISCOUNT_SHARE` alert. */
  discountBurdenAlertBps: 1_000,
  /** Share of the discount budget assumed recoverable by tightening it. */
  discountRecoveryBps: 2_000,
  /** Price cut assumed necessary to liquidate stock with no demand. */
  deadStockLiquidationBps: 700,
  /** Target stock cover, in days of measured demand. */
  stockCoverTargetDays: 21,
  /** Revenue drop versus the previous equal-length window that counts as a decline. */
  revenueDeclineBps: 1_000,
  /** Upper bound on returned opportunities so the UI stays scannable. */
  maxOpportunities: 8,
} as const;

export type OpportunitySeverity = 'HIGH' | 'MEDIUM' | 'LOW';

export type RevenueOpportunityCode =
  | 'STOCK_OUT_DEMAND'
  | 'LOW_STOCK_COVER'
  | 'DEAD_STOCK'
  | 'ABANDONED_QUOTES'
  | 'DISCOUNT_BURDEN'
  | 'REVENUE_DECLINE'
  | 'MARKETING_WASTE';

export type RevenueOpportunity = {
  code: RevenueOpportunityCode;
  severity: OpportunitySeverity;
  /** Short Vietnamese headline naming the lever. */
  title: string;
  /** Quantified Vietnamese sentence: the measured facts behind the estimate. */
  detail: string;
  /** Money at stake, as an exact decimal string (never a float). */
  impactVnd: string;
  /** The concrete next action, in imperative Vietnamese. */
  action: string;
  /** Admin screen that resolves the opportunity. */
  href: string;
};

/** One published model plus its measured stock and demand. */
export type ModelSignal = {
  name: string;
  slug: string | null;
  /** Units currently IN_STOCK across all dealers. */
  inStock: number;
  /** Non-cancelled orders in the window attributed to this model. */
  orders: number;
  /** Reference price of the model's cheapest trim; 0n when unknown. */
  unitPriceVnd: bigint;
};

export type RevenueOpportunityInput = {
  windowDays: number;
  /** Non-cancelled order value in the window. */
  grossValueVnd: bigint;
  /** False when the current gross aggregate read failed (distinct from a genuine zero). */
  grossKnown?: boolean;
  /** Same-length window immediately before the current one. */
  previousGrossValueVnd: bigint | null;
  /** Quotes still ACTIVE and not yet expired. */
  openQuotes: { count: number; valueVnd: bigint };
  /** Coupon discounts actually redeemed inside the window. */
  discountVnd: bigint;
  marketing: { spendVnd: bigint; attributedVnd: bigint };
  models: ModelSignal[];
  /** False when the per-model demand read failed: stock rules would then read
   * "zero demand" for every model, so they are skipped instead of inventing
   * defunct stock and lost demand. */
  demandKnown: boolean;
};

/** Integer-only percentage helper: floor(value × bps / 10_000). */
function shareOf(value: bigint, bps: number): bigint {
  return (value * BigInt(bps)) / 10_000n;
}

function severityByImpact(impactVnd: bigint, grossValueVnd: bigint): OpportunitySeverity {
  if (grossValueVnd <= 0n) return impactVnd > 0n ? 'MEDIUM' : 'LOW';
  const shareBps = (impactVnd * 10_000n) / grossValueVnd;
  if (shareBps >= 500n) return 'HIGH';
  if (shareBps >= 100n) return 'MEDIUM';
  return 'LOW';
}

function joinNames(names: readonly string[], limit = 3): string {
  const shown = names.slice(0, limit);
  const rest = names.length - shown.length;
  return rest > 0 ? `${shown.join(', ')} (+${rest})` : shown.join(', ');
}

/**
 * Ranked opportunities, highest money-at-stake first. Equal impacts keep a
 * stable code order so the output is deterministic across runs.
 */
export function buildRevenueOpportunities(input: RevenueOpportunityInput): RevenueOpportunity[] {
  const list: RevenueOpportunity[] = [];
  const gross = input.grossValueVnd;
  const windowDays = Math.max(1, input.windowDays);

  // 1. Demand proven by real orders on a model with no stock to serve it.
  if (input.demandKnown) {
    const outOfStock = input.models.filter((model) => model.inStock === 0 && model.orders > 0 && model.unitPriceVnd > 0n);
    for (const model of outOfStock) {
      const lost = BigInt(model.orders) * model.unitPriceVnd;
      list.push({
        code: 'STOCK_OUT_DEMAND',
        severity: severityByImpact(lost, gross),
        title: `Hết tồn nhưng vẫn có nhu cầu: ${model.name}`,
        detail: `${model.name} nhận ${model.orders} đơn trong ${windowDays} ngày nhưng hiện có 0 xe IN_STOCK, tương đương ${formatVndVi(lost)} doanh thu không phục vụ được.`,
        impactVnd: lost.toString(),
        action: `Mở pre-order hoặc bổ sung tồn kho ${model.name} trước khi chạy thêm quảng cáo cho dòng xe này.`,
        href: '/admin/inventory',
      });
    }

    // 2. Stock cover below the target number of demand days.
    const targetDays = REVENUE_ASSUMPTIONS.stockCoverTargetDays;
    for (const model of input.models) {
      if (model.inStock <= 0 || model.orders <= 0 || model.unitPriceVnd <= 0n) continue;
      // Integer cover test: inStock/windowDays < orders/targetDays
      //   ⇔ inStock × targetDays < orders × windowDays
      if (BigInt(model.inStock) * BigInt(targetDays) >= BigInt(model.orders) * BigInt(windowDays)) continue;
      const neededUnits = Math.ceil((model.orders * targetDays) / windowDays);
      const missingUnits = neededUnits - model.inStock;
      if (missingUnits <= 0) continue;
      const gap = BigInt(missingUnits) * model.unitPriceVnd;
      list.push({
        code: 'LOW_STOCK_COVER',
        severity: severityByImpact(gap, gross),
        title: `Tồn kho dưới ${targetDays} ngày bán: ${model.name}`,
        detail: `${model.name} còn ${model.inStock} xe nhưng bán ${model.orders} xe trong ${windowDays} ngày; cần thêm ${missingUnits} xe để giữ ${targetDays} ngày tồn (${formatVndVi(gap)}).`,
        impactVnd: gap.toString(),
        action: `Điều chuyển ${missingUnits} xe ${model.name} từ showroom còn tồn sang showroom đang bán chạy.`,
        href: '/admin/inventory',
      });
    }

    // 3. Capital parked in models with no demand at all in the window.
    const deadStock = input.models.filter((model) => model.inStock > 0 && model.orders === 0 && model.unitPriceVnd > 0n);
    if (deadStock.length > 0) {
      const tiedValue = deadStock.reduce((total, model) => total + BigInt(model.inStock) * model.unitPriceVnd, 0n);
      if (tiedValue > 0n) {
        const impact = shareOf(tiedValue, REVENUE_ASSUMPTIONS.deadStockLiquidationBps);
        list.push({
          code: 'DEAD_STOCK',
          severity: severityByImpact(tiedValue, gross),
          title: 'Vốn kẹt ở dòng xe không phát sinh đơn',
          detail: `${deadStock.length} dòng xe còn tồn nhưng 0 đơn trong ${windowDays} ngày, giữ ${formatVndVi(tiedValue)} vốn; một đợt giảm giá ${(REVENUE_ASSUMPTIONS.deadStockLiquidationBps / 100).toLocaleString('vi-VN')}% ước tính tốn ${formatVndVi(impact)} để giải phóng tồn.`,
          impactVnd: tiedValue.toString(),
          action: `Chạy ưu đãi ngắn hạn cho ${joinNames(deadStock.map((model) => model.name))} hoặc ngừng nhập thêm dòng này.`,
          href: '/admin/inventory',
        });
      }
    }
  }

  // 4. Quotes that are still open: the cheapest revenue in any storefront.
  if (input.openQuotes.count > 0 && input.openQuotes.valueVnd > 0n) {
    const recoverable = shareOf(input.openQuotes.valueVnd, REVENUE_ASSUMPTIONS.quoteRecoveryRateBps);
    list.push({
      code: 'ABANDONED_QUOTES',
      severity: severityByImpact(recoverable, gross),
      title: 'Báo giá còn mở chưa chốt đơn',
      detail: `${input.openQuotes.count} báo giá đang hiệu lực với tổng ${formatVndVi(input.openQuotes.valueVnd)}; theo dõi lại ước tính thu về ${formatVndVi(recoverable)} (giả định ${(REVENUE_ASSUMPTIONS.quoteRecoveryRateBps / 100).toLocaleString('vi-VN')}%).`,
      impactVnd: recoverable.toString(),
      action: 'Gọi lại hoặc nhắc báo giá sắp hết hạn cho các báo giá đang mở, ưu tiên giá trị lớn nhất.',
      href: '/admin/analytics',
    });
  }

  // 5. Discount budget eating into net revenue.
  if (gross > 0n && input.discountVnd > 0n) {
    const burdenBps = (input.discountVnd * 10_000n) / gross;
    if (burdenBps >= BigInt(REVENUE_ASSUMPTIONS.discountBurdenAlertBps)) {
      const recoverable = shareOf(input.discountVnd, REVENUE_ASSUMPTIONS.discountRecoveryBps);
      list.push({
        code: 'DISCOUNT_BURDEN',
        severity: burdenBps >= 2_000n ? 'HIGH' : 'MEDIUM',
        title: 'Ưu đãi đang ăn vào doanh thu thuần',
        detail: `Mã giảm giá đã trừ ${formatVndVi(input.discountVnd)}, bằng ${(Number(burdenBps) / 100).toLocaleString('vi-VN')}% giá trị đơn trong ${windowDays} ngày; siết lại ước tính giữ thêm ${formatVndVi(recoverable)}.`,
        impactVnd: recoverable.toString(),
        action: 'Rà lại các mã giảm giá có tỷ lệ đổi thưởng thấp và hạ mức giảm, đừng chỉ tăng ngân sách quảng cáo.',
        href: '/admin/promotion-analytics',
      });
    }
  }

  // 6. Revenue shrink versus the previous equal-length window. A complete
  // collapse to 0 is still a decline; only a failed current aggregate is skipped.
  const previous = input.previousGrossValueVnd;
  if (input.grossKnown !== false && previous != null && previous > 0n) {
    const floor = previous - shareOf(previous, REVENUE_ASSUMPTIONS.revenueDeclineBps);
    if (gross < floor) {
      const gap = previous - gross;
      const dropBps = Number((gap * 10_000n) / previous);
      list.push({
        code: 'REVENUE_DECLINE',
        severity: dropBps >= 3_000 ? 'HIGH' : 'MEDIUM',
        title: 'Doanh thu giảm so với kỳ trước',
        detail: `Giá trị đơn ${windowDays} ngày là ${formatVndVi(gross)}, giảm ${formatVndVi(gap)} (${(dropBps / 100).toLocaleString('vi-VN')}%) so với ${windowDays} ngày liền trước (${formatVndVi(previous)}).`,
        impactVnd: gap.toString(),
        action: 'Xác định bước funnel nào rơi (báo giá, lái thử, đặt cọc) trước khi tăng ngân sách tiếp thị.',
        href: '/admin/finance/owner',
      });
    }
  }

  // 7. Marketing spend that returned less attributed value than it cost.
  if (input.marketing.spendVnd > 0n && input.marketing.attributedVnd < input.marketing.spendVnd) {
    const waste = input.marketing.spendVnd - input.marketing.attributedVnd;
    list.push({
      code: 'MARKETING_WASTE',
      severity: input.marketing.attributedVnd * 2n < input.marketing.spendVnd ? 'HIGH' : 'MEDIUM',
      title: 'Chi tiếp thị chưa thu hồi được',
      detail: `Chi ${formatVndVi(input.marketing.spendVnd)} nhưng chỉ quy đổi ${formatVndVi(input.marketing.attributedVnd)} trong ${windowDays} ngày, chênh ${formatVndVi(waste)}.`,
      impactVnd: waste.toString(),
      action: 'Dừng hoặc giảm ngân sách chiến dịch có ROAS dưới 1 và dồn sang chiến dịch đang có lãi.',
      href: '/admin/marketing-pacing',
    });
  }

  return list
    .sort((a, b) => {
      const left = BigInt(a.impactVnd);
      const right = BigInt(b.impactVnd);
      if (left !== right) return left > right ? -1 : 1;
      return a.code.localeCompare(b.code);
    })
    .slice(0, REVENUE_ASSUMPTIONS.maxOpportunities);
}
