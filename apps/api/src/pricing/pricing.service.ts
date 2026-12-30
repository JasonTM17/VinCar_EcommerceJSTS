import { BadRequestException, Injectable } from '@nestjs/common';
import { calculateQuote, type QuoteBreakdown } from '@autonova/pricing';
import { TRIM_OPTION_CATEGORY_INSURANCE } from '../catalog/trim-option-categories';
import { PrismaService } from '../prisma/prisma.service';
import { PromotionsService } from '../promotions/promotions.service';
import { PRICING_ERRORS } from './pricing.constants';

export interface ResolvedConfiguration {
  trim: {
    id: string;
    name: string;
    basePriceVnd: bigint;
    model: { id: string; name: string; slug: string; category: string };
  };
  color: { id: string; name: string; surchargeVnd: bigint } | null;
  options: { id: string; name: string; priceVnd: bigint; category: string }[];
}

/**
 * vi-VN disclosure served with every estimated figure: the numbers are reference-only
 * and never a credit commitment. This is the single API-side source for the sentence —
 * the storefront renders it verbatim and only falls back to a client copy when the field
 * is absent from a response.
 */
import { ESTIMATION_DISCLAIMER_VI } from '@autonova/pricing';

export { ESTIMATION_DISCLAIMER_VI };

export type BatteryMode = 'PURCHASE' | 'RENTAL';

/**
 * Rental disclosure carried inside the on-road breakdown when the customer
 * rents the battery ("thuê pin") instead of buying it. `monthlyFeeVnd` is a
 * RECURRING subscription fee: it is disclosed here so the UI can explain it,
 * but it is never added to any one-time total. `deductedVnd` is the battery
 * value already subtracted from the vehicle price in this same breakdown.
 * Money is serialized to decimal strings, matching the rest of the breakdown.
 */
export type BatteryRentalBreakdown = {
  planCode: string;
  planName: string;
  monthlyFeeVnd: string;
  deductedVnd: string;
};

/**
 * One server-resolved priced option in the quote breakdown. `priceVnd` is the
 * exact integer amount that participated in `optionsTotalVnd`; labels and the
 * ACCESSORY/INSURANCE category are snapshots of catalog rows, never client input.
 */
export type OptionBreakdownLine = {
  id: string;
  name: string;
  category: string;
  priceVnd: string;
};

@Injectable()
export class PricingService {
  constructor(private readonly prisma: PrismaService, private readonly promotions: PromotionsService) {}

  /**
   * Resolves the battery-rental half of a configuration. Money semantics must
   * never be ambiguous, so mismatched mode/plan combinations fail closed with
   * a 400 whose message starts with a stable ASCII error code (safe for the
   * storefront to pattern-match) followed by a Vietnamese explanation.
   */
  private async resolveBatteryRental(
    input: { batteryMode?: BatteryMode; batteryRentalPlanId?: string },
    vehicleBeforeDiscount: bigint,
  ): Promise<{ deduction: bigint; rental: BatteryRentalBreakdown | null }> {
    const mode = input.batteryMode ?? 'PURCHASE';
    if (mode !== 'RENTAL') {
      if (input.batteryRentalPlanId) {
        throw new BadRequestException('BATTERY_RENTAL_MODE_MISMATCH: Gói thuê pin chỉ áp dụng khi chọn hình thức thuê pin.');
      }
      return { deduction: 0n, rental: null };
    }
    if (!input.batteryRentalPlanId) {
      throw new BadRequestException('BATTERY_RENTAL_PLAN_REQUIRED: Vui lòng chọn gói thuê pin.');
    }
    const plan = await this.prisma.batteryRentalPlan.findUnique({ where: { id: input.batteryRentalPlanId } });
    if (!plan || plan.status !== 'ACTIVE') {
      throw new BadRequestException('BATTERY_RENTAL_PLAN_INVALID: Gói thuê pin không tồn tại hoặc đã ngừng áp dụng.');
    }
    // The deduction can never exceed the vehicle price nor go negative — even a
    // mis-seeded plan value clamps the vehicle price at exactly 0, never below.
    const deduction = plan.batteryValueVnd < 0n ? 0n : plan.batteryValueVnd > vehicleBeforeDiscount ? vehicleBeforeDiscount : plan.batteryValueVnd;
    return {
      deduction,
      rental: {
        planCode: plan.code,
        planName: plan.name,
        monthlyFeeVnd: plan.monthlyFeeVnd.toString(),
        deductedVnd: deduction.toString(),
      },
    };
  }

  /** Loads a trim with its colors/options/model and rejects unknown selections. */
  async resolve(trimId: string, colorId?: string, optionIds: string[] = []): Promise<{ config: ResolvedConfiguration; errors: string[] }> {
    const trim = await this.prisma.vehicleTrim.findUnique({
      where: { id: trimId },
      include: { colors: true, options: true, model: true },
    });
    if (!trim) return { config: undefined as never, errors: ['Unknown trimId'] };

    const errors: string[] = [];
    // No implicit first color: a quote must never price in a surcharge the customer
    // never selected. Only an explicit colorId resolves a color (and its surcharge).
    const color = colorId ? trim.colors.find((c) => c.id === colorId) : null;
    if (colorId && !color) errors.push('Selected color is not available for this trim');

    const knownOptionIds = new Set(trim.options.map((o) => o.id));
    const unknown = optionIds.filter((id) => !knownOptionIds.has(id));
    if (unknown.length > 0) errors.push(`Options not available for this trim: ${unknown.join(', ')}`);
    const options = trim.options.filter((o) => optionIds.includes(o.id));

    // Insurance choices are alternatives, not add-ons that can be stacked. The
    // invariant is category-based (never the demo seed ids): one configuration
    // may contain at most one distinct INSURANCE option owned by this trim.
    const distinctInsuranceOptionIds = new Set(
      options.filter((option) => option.category === TRIM_OPTION_CATEGORY_INSURANCE).map((option) => option.id),
    );
    if (distinctInsuranceOptionIds.size > 1) errors.push(PRICING_ERRORS.insuranceOptionsMutuallyExclusive);

    return {
      errors,
      config: {
        trim: { id: trim.id, name: trim.name, basePriceVnd: trim.basePriceVnd, model: { id: trim.model.id, name: trim.model.name, slug: trim.model.slug, category: trim.model.category } },
        color: color ? { id: color.id, name: color.name, surchargeVnd: color.surchargeVnd } : null,
        options: options.map((o) => ({ id: o.id, name: o.name, priceVnd: o.priceVnd, category: o.category })),
      },
    };
  }

  /** Fee rules come from OnRoadFeeRule rows with an effective-dated window, never from code. */
  async onRoad(input: {
    trimId: string;
    colorId?: string;
    optionIds?: string[];
    province: string;
    promotionCode?: string;
    batteryMode?: BatteryMode;
    batteryRentalPlanId?: string;
  }) {
    const { config, errors } = await this.resolve(input.trimId, input.colorId, input.optionIds ?? []);
    if (errors.length > 0 || !config) throw new BadRequestException(errors.join('; '));

    const now = new Date();
    const modelCategory = config.trim.model.category;
    const rules = await this.prisma.onRoadFeeRule.findMany({
      where: {
        province: input.province,
        AND: [
          // Category rules are stored upper-cased by the admin API while model
          // categories keep the catalog's own casing, so compare insensitively.
          {
            OR: [
              { category: { equals: modelCategory, mode: 'insensitive' } },
              { category: { equals: 'ALL', mode: 'insensitive' } },
            ],
          },
          { effectiveFrom: { lte: now } },
          { OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }] },
        ],
      },
    });
    if (rules.length === 0) throw new BadRequestException(`No fee rules configured for province "${input.province}"`);

    // One winner per feeType: a model-specific rule replaces the province-wide
    // ALL rule instead of stacking on top of it (10M + 12M would overcharge).
    const specificByType = new Map<string, (typeof rules)[number]>();
    const allByType = new Map<string, (typeof rules)[number]>();
    for (const rule of rules) {
      const bucket = (rule.category ?? 'ALL').toUpperCase() === 'ALL' ? allByType : specificByType;
      const current = bucket.get(rule.feeType);
      const from = rule.effectiveFrom ? rule.effectiveFrom.getTime() : -Infinity;
      if (!current || from > current.effectiveFrom.getTime()) bucket.set(rule.feeType, rule);
    }
    const winnerRules = [
      ...specificByType.values(),
      ...[...allByType.values()].filter((rule) => !specificByType.has(rule.feeType)),
    ];

    const fees = winnerRules.reduce<Record<string, bigint>>((acc, rule) => {
      acc[rule.feeType] = rule.amountVnd;
      return acc;
    }, {});
    const feeLines = winnerRules
      .map((rule) => ({
        feeType: rule.feeType,
        category: rule.category ?? 'ALL',
        amountVnd: rule.amountVnd.toString(),
      }))
      .sort((left, right) => left.feeType.localeCompare(right.feeType) || left.category.localeCompare(right.category));
    const totalFeeVnd = (fees.REGISTRATION ?? 0n) + (fees.PLATE ?? 0n) + (fees.OTHER ?? 0n);

    const optionsTotal = config.options.reduce((sum, option) => sum + option.priceVnd, 0n);
    const optionLines: OptionBreakdownLine[] = config.options.map((option) => ({
      id: option.id,
      name: option.name,
      category: option.category,
      priceVnd: option.priceVnd.toString(),
    }));
    const vehicleBeforeDeduction = config.trim.basePriceVnd + (config.color?.surchargeVnd ?? 0n) + optionsTotal;

    // Battery rental ("thuê pin"): the customer buys the car WITHOUT its battery,
    // so the vehicle price drops by the plan's battery value and a recurring
    // monthly fee is disclosed instead — never added to the one-time total.
    const { deduction, rental } = await this.resolveBatteryRental(input, vehicleBeforeDeduction);

    // The deduction is not a discount: the batteryless vehicle genuinely costs
    // less, so promotions (percentage values AND min-price thresholds) resolve
    // against the reduced price the customer actually pays for the vehicle.
    const vehiclePriceVnd = vehicleBeforeDeduction - deduction;
    const promotionSet = await this.promotions.resolveDiscounts({
      modelId: config.trim.model.id,
      trimId: config.trim.id,
      vehiclePriceVnd,
      code: input.promotionCode,
    });

    // calculateQuote only ever sums basePrice + colorSurcharge + optionsTotal,
    // so folding the deduction into basePrice keeps every derived figure and the
    // internal discount clamp consistent with the reduced price. The deduction
    // itself is clamped against the full vehicle price, so the summed total can
    // never go below zero even if the intermediate basePrice input would.
    const breakdown = calculateQuote({
      basePrice: config.trim.basePriceVnd - deduction,
      colorSurcharge: config.color?.surchargeVnd ?? 0n,
      optionsTotal,
      discount: promotionSet.discountVnd,
      registrationFee: fees.REGISTRATION ?? 0n,
      plateFee: fees.PLATE ?? 0n,
      otherFees: fees.OTHER ?? 0n,
    });

    return {
      configuration: {
        trimId: config.trim.id,
        trimName: config.trim.name,
        modelSlug: config.trim.model.slug,
        modelName: config.trim.model.name,
        colorId: config.color?.id ?? null,
        colorName: config.color?.name ?? null,
        optionIds: config.options.map((o) => o.id),
      },
      promotions: promotionSet.promotions,
      fees: {
        registrationFeeVnd: (fees.REGISTRATION ?? 0n).toString(),
        plateFeeVnd: (fees.PLATE ?? 0n).toString(),
        otherFeesVnd: (fees.OTHER ?? 0n).toString(),
        totalFeeVnd: totalFeeVnd.toString(),
        ruleCount: winnerRules.length,
        lines: feeLines,
      },
      // Every selected option is an explicit invoice-style line in the breakdown,
      // with the exact BigInt sum exposed next to it. Quotes persist this object
      // as their snapshot, so later catalog edits cannot rewrite what a customer
      // saw. batteryRental likewise rides inside the breakdown and is absent in
      // PURCHASE mode.
      breakdown: {
        ...this.serialize(breakdown),
        options: optionLines,
        optionsTotalVnd: optionsTotal.toString(),
        ...(rental ? { batteryRental: rental } : {}),
      },
      estimated: true,
      disclaimer: ESTIMATION_DISCLAIMER_VI,
    };
  }

  /**
   * Public active fee schedule per configured province (effective-dated
   * OnRoadFeeRule rows). Powers the storefront province picker and tax/fee
   * transparency preview without exposing internal rule ids.
   */
  async listProvinces() {
    const now = new Date();
    const rules = await this.prisma.onRoadFeeRule.findMany({
      where: {
        category: 'ALL',
        effectiveFrom: { lte: now },
        OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }],
      },
      orderBy: [{ province: 'asc' }, { feeType: 'asc' }],
    });
    const totals = new Map<string, { registration: bigint; plate: bigint; other: bigint; ruleCount: number }>();
    for (const rule of rules) {
      const entry = totals.get(rule.province) ?? { registration: 0n, plate: 0n, other: 0n, ruleCount: 0 };
      entry.ruleCount += 1;
      if (rule.feeType === 'REGISTRATION') entry.registration += rule.amountVnd;
      else if (rule.feeType === 'PLATE') entry.plate += rule.amountVnd;
      else if (rule.feeType === 'OTHER') entry.other += rule.amountVnd;
      totals.set(rule.province, entry);
    }
    return [...totals.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([province, entry]) => ({
        province,
        registrationFeeVnd: entry.registration.toString(),
        plateFeeVnd: entry.plate.toString(),
        otherFeesVnd: entry.other.toString(),
        totalFeeVnd: (entry.registration + entry.plate + entry.other).toString(),
        ruleCount: entry.ruleCount,
      }));
  }

  serialize(breakdown: QuoteBreakdown) {
    return {
      vehicleBeforeDiscountVnd: breakdown.vehicleBeforeDiscount.toString(),
      discountVnd: breakdown.discount.toString(),
      vehicleAfterDiscountVnd: breakdown.vehicleAfterDiscount.toString(),
      registrationFeeVnd: breakdown.registrationFee.toString(),
      plateFeeVnd: breakdown.plateFee.toString(),
      otherFeesVnd: breakdown.otherFees.toString(),
      onRoadTotalVnd: breakdown.onRoadTotal.toString(),
    };
  }
}
