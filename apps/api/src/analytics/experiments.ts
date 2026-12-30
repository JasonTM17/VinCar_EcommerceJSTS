/**
 * Pure, deterministic statistics for disciplined A/B evaluation.
 *
 * Assumptions (stated so the admin surface can be honest about them):
 * - Two-proportion normal approximation with a two-sided alpha: the sample
 *   size uses z_{1 - alpha/2} and the test p-value is two-sided.
 * - `requiredSampleSize` uses the pooled-variance planning formula (Fleiss /
 *   Cohen style) for a two-arm equal-split test with a two-sided alpha and
 *   `power` = 1 - beta. It returns the number of sessions PER ARM before
 *   rounding up, with a floor of 1.
 * - `twoProportionTest` uses the pooled two-sided z-test and a Newcombe hybrid
 *   Wilson score interval for the difference (variant - control). Unlike a
 *   Wald interval it does not collapse to zero width when an arm has zero
 *   conversions, so small/empty samples stay visibly uncertain.
 * - `evaluateExperiment` never declares a winner before both arms reach the
 *   planned sample size and the allocation passes the SRM check. Everything
 *   here is observational: a significant result is evidence, not proof of
 *   causation, and peeking/early stopping inflates the false-positive rate.
 */

export const DEFAULT_BASELINE_RATE = 0.05;
export const DEFAULT_MDE_RELATIVE = 0.1;
export const DEFAULT_ALPHA = 0.05;
export const DEFAULT_POWER = 0.8;
export const SRM_P_VALUE_THRESHOLD = 0.001;

/** Growth-experiment groups. `home_resume` uses personal; CTA/voucher use variant. */
export type ExperimentGroup = 'control' | 'personal' | 'variant';

export const EXPERIMENT_NAMES = ['home_resume', 'pdp_cta', 'voucher_offer'] as const;
export type ExperimentName = (typeof EXPERIMENT_NAMES)[number];

export type ExperimentDefinition = {
  name: ExperimentName;
  label: string;
  impressionKind: string;
  clickKind: string;
  /** Ordered [control, treatment] arms used for evaluation and response order. */
  groups: readonly [ExperimentGroup, ExperimentGroup];
  armLabels: Record<ExperimentGroup, string>;
};

const DEFAULT_ARM_LABELS: Record<ExperimentGroup, string> = {
  control: 'Nhóm đối chứng (control)',
  personal: 'Nhóm cá nhân hóa (personal)',
  variant: 'Nhóm biến thể (variant)',
};

/**
 * Allowlisted experiment registry. SQL only ever interpolates values from this
 * table (parameterized), so an unknown experiment name can never reach a query.
 */
export const EXPERIMENT_DEFINITIONS: Record<ExperimentName, ExperimentDefinition> = {
  home_resume: {
    name: 'home_resume',
    label: 'Tiếp tục hành trình',
    impressionKind: 'resume_impression',
    clickKind: 'resume_click',
    groups: ['control', 'personal'],
    armLabels: DEFAULT_ARM_LABELS,
  },
  pdp_cta: {
    name: 'pdp_cta',
    label: 'CTA trang chi tiết xe',
    impressionKind: 'pdp_cta_impression',
    clickKind: 'pdp_cta_click',
    groups: ['control', 'variant'],
    armLabels: DEFAULT_ARM_LABELS,
  },
  voucher_offer: {
    name: 'voucher_offer',
    label: 'Ưu đãi mã giảm giá',
    impressionKind: 'voucher_offer_impression',
    clickKind: 'voucher_offer_click',
    groups: ['control', 'variant'],
    armLabels: DEFAULT_ARM_LABELS,
  },
};

export function isExperimentName(value: string): value is ExperimentName {
  return Object.prototype.hasOwnProperty.call(EXPERIMENT_DEFINITIONS, value);
}

export function getExperimentDefinition(value: string): ExperimentDefinition | null {
  return isExperimentName(value) ? EXPERIMENT_DEFINITIONS[value] : null;
}

export type ProportionArm = { visitors: number; conversions: number };
export type ExperimentStatus = 'invalid_srm' | 'collect_more' | 'ship' | 'stop' | 'no_winner';
export type BaselineSource = 'provided' | 'control_observed' | 'default';

export type RequiredSampleSizeInput = {
  baselineRate: number;
  mdeRelative: number;
  alpha?: number;
  power?: number;
};

export type RequiredSampleSizeResult = {
  /** Needed sessions per arm (integer, at least 1). */
  perArm: number;
  /** Both arms combined (2 * perArm). */
  total: number;
};

export type ArmSummary = ProportionArm & { rate: number };

export type TwoProportionTestResult = {
  control: ArmSummary;
  variant: ArmSummary;
  /** variant rate - control rate (fractions, not percentage points). */
  absoluteLift: number;
  /** absoluteLift / control rate, or null when the control rate is 0. */
  relativeLift: number | null;
  /** Pooled two-sided z statistic (positive favours the variant). */
  z: number;
  /** Two-sided p-value from the pooled z-test; 1 when it is not defined. */
  pValue: number;
  /** Newcombe hybrid Wilson 95% interval for (variant - control). */
  ci95: { lower: number; upper: number };
};

export type SrmResult = {
  chiSquare: number;
  pValue: number;
  srm: boolean;
  total: number;
  expectedPerArm: number;
};

export type EvaluateExperimentInput = {
  control: ProportionArm;
  variant: ProportionArm;
  baselineRate?: number;
  mdeRelative?: number;
  alpha?: number;
  power?: number;
};

export type ExperimentEvaluation = {
  status: ExperimentStatus;
  baselineRate: number;
  baselineSource: BaselineSource;
  mdeRelative: number;
  alpha: number;
  power: number;
  requiredPerArm: number;
  totalRequired: number;
  observed: { control: number; variant: number; total: number };
  /**
   * Extra sessions still needed to reach `requiredPerArm` in BOTH arms,
   * summed across the two arms (0 once both arms are at or above the plan).
   */
  sampleRemaining: number;
  srm: SrmResult;
  controlRate: number;
  variantRate: number;
  absoluteLift: number;
  relativeLift: number | null;
  pValue: number;
  ci95: { lower: number; upper: number };
  significant: boolean;
};

function assertFinite(value: number, name: string) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new RangeError(`${name} must be a finite number`);
  }
}

function validateArm(arm: ProportionArm, name: string): ProportionArm {
  if (!arm || typeof arm !== 'object') throw new RangeError(`${name} must be an object`);
  const { visitors, conversions } = arm;
  if (!Number.isInteger(visitors) || visitors < 0) {
    throw new RangeError(`${name}.visitors must be a non-negative integer`);
  }
  if (!Number.isInteger(conversions) || conversions < 0) {
    throw new RangeError(`${name}.conversions must be a non-negative integer`);
  }
  if (conversions > visitors) {
    throw new RangeError(`${name}.conversions cannot exceed visitors`);
  }
  return { visitors, conversions };
}

function isCount(value: number): boolean {
  return Number.isInteger(value) && value >= 0;
}

/** Standard normal CDF via the Abramowitz & Stegun 7.1.26 erf approximation (|error| < 1.5e-7). */
export function normalCdf(x: number): number {
  if (!Number.isFinite(x)) {
    if (x === Infinity) return 1;
    if (x === -Infinity) return 0;
    throw new RangeError('x must be a finite number');
  }
  if (x === 0) return 0.5;
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * ax);
  const poly =
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t);
  const erf = sign * (1 - poly * Math.exp(-ax * ax));
  return Math.min(1, Math.max(0, 0.5 * (1 + erf)));
}

/** Inverse standard normal CDF (Acklam's rational approximation, relative error < 1.2e-9). */
export function normalQuantile(p: number): number {
  assertFinite(p, 'p');
  if (!(p > 0 && p < 1)) throw new RangeError('p must be strictly between 0 and 1');
  const a = [
    -3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1,
    2.506628277459239,
  ];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
  const c = [
    -7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968,
    2.938163982698783,
  ];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
  const pLow = 0.02425;
  const pHigh = 1 - pLow;

  if (p < pLow) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (
      (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    );
  }
  if (p <= pHigh) {
    const q = p - 0.5;
    const r = q * q;
    return (
      ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) /
      (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1)
    );
  }
  const q = Math.sqrt(-2 * Math.log(1 - p));
  return -(
    (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
    ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
  );
}

/**
 * Required sessions per arm for a two-sided two-proportion test.
 * - `baselineRate` is the control conversion rate as a fraction in (0, 1).
 * - `mdeRelative` is the minimum detectable RELATIVE lift, e.g. 0.1 = +10%.
 *   The implied variant rate baselineRate * (1 + mdeRelative) must stay < 1.
 * - `alpha` must be in (0, 0.5) (two-sided) and `power` in (0.5, 1).
 */
export function requiredSampleSize({
  baselineRate,
  mdeRelative,
  alpha = DEFAULT_ALPHA,
  power = DEFAULT_POWER,
}: RequiredSampleSizeInput): RequiredSampleSizeResult {
  assertFinite(baselineRate, 'baselineRate');
  if (!(baselineRate > 0 && baselineRate < 1)) {
    throw new RangeError('baselineRate must be strictly between 0 and 1');
  }
  assertFinite(mdeRelative, 'mdeRelative');
  if (!(mdeRelative > 0)) throw new RangeError('mdeRelative must be greater than 0');
  assertFinite(alpha, 'alpha');
  if (!(alpha > 0 && alpha < 0.5)) throw new RangeError('alpha must be strictly between 0 and 0.5');
  assertFinite(power, 'power');
  if (!(power > 0.5 && power < 1)) throw new RangeError('power must be strictly between 0.5 and 1');

  const variantRate = baselineRate * (1 + mdeRelative);
  if (!(variantRate < 1)) throw new RangeError('implied variant rate must stay below 1');

  const zAlpha = normalQuantile(1 - alpha / 2);
  const zPower = normalQuantile(power);
  const pooledRate = (baselineRate + variantRate) / 2;
  const diff = variantRate - baselineRate;
  const numerator =
    zAlpha * Math.sqrt(2 * pooledRate * (1 - pooledRate)) +
    zPower * Math.sqrt(baselineRate * (1 - baselineRate) + variantRate * (1 - variantRate));
  const n = (numerator * numerator) / (diff * diff);
  const perArm = Math.max(1, Math.ceil(n));
  return { perArm, total: 2 * perArm };
}

function wilsonInterval(conversions: number, visitors: number, z: number): { lower: number; upper: number } {
  if (visitors <= 0) return { lower: 0, upper: 1 };
  const rate = conversions / visitors;
  const z2 = z * z;
  const denominator = 1 + z2 / visitors;
  const center = (rate + z2 / (2 * visitors)) / denominator;
  const half = (z * Math.sqrt((rate * (1 - rate)) / visitors + z2 / (4 * visitors * visitors))) / denominator;
  return { lower: Math.max(0, center - half), upper: Math.min(1, center + half) };
}

/**
 * Two-proportion evaluation (variant - control):
 * - rates as fractions
 * - absolute and relative lift
 * - pooled two-sided z-test p-value
 * - 95% Newcombe hybrid Wilson score interval for the difference
 *
 * Zero-visitor arms or a pooled rate of 0/1 make the z statistic undefined;
 * those cases report z = 0, pValue = 1 and the wide Newcombe interval.
 */
export function twoProportionTest(controlInput: ProportionArm, variantInput: ProportionArm): TwoProportionTestResult {
  const control = validateArm(controlInput, 'control');
  const variant = validateArm(variantInput, 'variant');
  const controlRate = control.visitors === 0 ? 0 : control.conversions / control.visitors;
  const variantRate = variant.visitors === 0 ? 0 : variant.conversions / variant.visitors;
  const absoluteLift = variantRate - controlRate;
  const relativeLift = controlRate > 0 ? absoluteLift / controlRate : null;

  const totalVisitors = control.visitors + variant.visitors;
  const totalConversions = control.conversions + variant.conversions;
  const pooledRate = totalVisitors === 0 ? 0 : totalConversions / totalVisitors;
  const standardError =
    totalVisitors === 0 || control.visitors === 0 || variant.visitors === 0
      ? 0
      : Math.sqrt(pooledRate * (1 - pooledRate) * (1 / control.visitors + 1 / variant.visitors));
  const z = standardError > 0 ? absoluteLift / standardError : 0;
  const pValue =
    standardError > 0 && z !== 0 ? Math.min(1, Math.max(0, 2 * (1 - normalCdf(Math.abs(z))))) : 1;

  const zCritical = normalQuantile(0.975);
  const controlWilson = wilsonInterval(control.conversions, control.visitors, zCritical);
  const variantWilson = wilsonInterval(variant.conversions, variant.visitors, zCritical);
  const lower =
    absoluteLift -
    Math.sqrt(
      Math.max(0, variantRate - variantWilson.lower) ** 2 +
        Math.max(0, controlWilson.upper - controlRate) ** 2,
    );
  const upper =
    absoluteLift +
    Math.sqrt(
      Math.max(0, variantWilson.upper - variantRate) ** 2 +
        Math.max(0, controlRate - controlWilson.lower) ** 2,
    );

  return {
    control: { visitors: control.visitors, conversions: control.conversions, rate: controlRate },
    variant: { visitors: variant.visitors, conversions: variant.conversions, rate: variantRate },
    absoluteLift,
    relativeLift,
    z,
    pValue,
    ci95: { lower: Math.max(-1, lower), upper: Math.min(1, upper) },
  };
}

/**
 * Sample-ratio-mismatch check for an expected 50/50 split.
 * Chi-square with 1 degree of freedom: chi2 = (control - variant)^2 / total.
 * Its survival function equals 2 * (1 - Phi(sqrt(chi2))). Flag when p < 0.001.
 * Zero total observations are treated as "not enough information" (p = 1).
 */
export function srmCheck(observed: { control: number; variant: number }): SrmResult {
  if (!observed || typeof observed !== 'object') throw new RangeError('observed must be an object');
  if (!isCount(observed.control)) throw new RangeError('control must be a non-negative integer');
  if (!isCount(observed.variant)) throw new RangeError('variant must be a non-negative integer');
  const total = observed.control + observed.variant;
  if (total === 0) {
    return { chiSquare: 0, pValue: 1, srm: false, total: 0, expectedPerArm: 0 };
  }
  const chiSquare = (observed.control - observed.variant) ** 2 / total;
  const pValue =
    chiSquare === 0 ? 1 : Math.min(1, Math.max(0, 2 * (1 - normalCdf(Math.sqrt(chiSquare)))));
  return {
    chiSquare,
    pValue,
    srm: pValue < SRM_P_VALUE_THRESHOLD,
    total,
    expectedPerArm: total / 2,
  };
}

/**
 * Evaluate an experiment honestly:
 * - `invalid_srm`: allocation failed the 50/50 SRM check (result not usable).
 * - `collect_more`: either arm has fewer sessions than the planned per-arm
 *   sample size. Never returns `ship`/`stop`/`no_winner` before the sample gate.
 * - `ship`: enough sample, p < alpha and variant rate > control rate.
 * - `stop`: enough sample, p < alpha and variant rate < control rate.
 * - `no_winner`: enough sample and no significant difference.
 *
 * Baseline used for the sample-size plan:
 * 1. `baselineRate` when provided (validated 0 < rate < 1, throws otherwise),
 * 2. else the observed control rate when it is strictly inside (0, 1) AND
 *    its implied variant rate controlRate * (1 + mdeRelative) stays below 1,
 * 3. else `DEFAULT_BASELINE_RATE` (0.05) — recorded as `baselineSource: 'default'`,
 *    so empty, all/none-observed, or very-high-control-rate data (e.g. 95%
 *    control with a +10% MDE would imply 104.5%) still gets a finite safe plan
 *    instead of throwing on valid observed data.
 */
export function evaluateExperiment(input: EvaluateExperimentInput): ExperimentEvaluation {
  if (!input || typeof input !== 'object') throw new RangeError('input must be an object');
  const control = validateArm(input.control, 'control');
  const variant = validateArm(input.variant, 'variant');
  const mdeRelative = input.mdeRelative ?? DEFAULT_MDE_RELATIVE;
  const alpha = input.alpha ?? DEFAULT_ALPHA;
  const power = input.power ?? DEFAULT_POWER;

  const test = twoProportionTest(control, variant);

  let baselineRate: number;
  let baselineSource: BaselineSource;
  if (input.baselineRate !== undefined) {
    baselineRate = input.baselineRate;
    baselineSource = 'provided';
  } else {
    const observedRate = test.control.rate;
    const observedVariantRate = observedRate * (1 + mdeRelative);
    if (observedRate > 0 && observedRate < 1 && observedVariantRate < 1) {
      baselineRate = observedRate;
      baselineSource = 'control_observed';
    } else {
      baselineRate = DEFAULT_BASELINE_RATE;
      baselineSource = 'default';
    }
  }

  const plan = requiredSampleSize({ baselineRate, mdeRelative, alpha, power });
  const srm = srmCheck({ control: control.visitors, variant: variant.visitors });
  const observed = {
    control: control.visitors,
    variant: variant.visitors,
    total: control.visitors + variant.visitors,
  };
  const sampleRemaining =
    Math.max(0, plan.perArm - control.visitors) + Math.max(0, plan.perArm - variant.visitors);
  const enoughSample = control.visitors >= plan.perArm && variant.visitors >= plan.perArm;
  const significant = test.pValue < alpha;

  let status: ExperimentStatus;
  if (srm.srm) {
    status = 'invalid_srm';
  } else if (!enoughSample) {
    status = 'collect_more';
  } else if (significant && test.absoluteLift > 0) {
    status = 'ship';
  } else if (significant && test.absoluteLift < 0) {
    status = 'stop';
  } else {
    status = 'no_winner';
  }

  return {
    status,
    baselineRate,
    baselineSource,
    mdeRelative,
    alpha,
    power,
    requiredPerArm: plan.perArm,
    totalRequired: plan.total,
    observed,
    sampleRemaining,
    srm,
    controlRate: test.control.rate,
    variantRate: test.variant.rate,
    absoluteLift: test.absoluteLift,
    relativeLift: test.relativeLift,
    pValue: test.pValue,
    ci95: test.ci95,
    significant,
  };
}
