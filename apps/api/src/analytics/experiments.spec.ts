import { BadRequestException, NotFoundException } from '@nestjs/common';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsService } from './analytics.service';
import {
  DEFAULT_BASELINE_RATE,
  EXPERIMENT_DEFINITIONS,
  EXPERIMENT_NAMES,
  evaluateExperiment,
  getExperimentDefinition,
  isExperimentName,
  normalCdf,
  normalQuantile,
  requiredSampleSize,
  srmCheck,
  twoProportionTest,
} from './experiments';
import type { PrismaService } from '../prisma/prisma.service';

const DAY_MS = 86_400_000;
const arm = (visitors: number, conversions: number) => ({ visitors, conversions });

describe('normalCdf / normalQuantile', () => {
  it('matches known normal points and inverts each other', () => {
    expect(normalCdf(0)).toBeCloseTo(0.5, 7);
    expect(normalCdf(1.96)).toBeCloseTo(0.975, 5);
    expect(normalCdf(-1.96)).toBeCloseTo(0.025, 5);
    expect(normalCdf(Infinity)).toBe(1);
    expect(normalCdf(-Infinity)).toBe(0);
    expect(normalQuantile(0.975)).toBeCloseTo(1.959964, 5);
    expect(normalQuantile(0.841344746)).toBeCloseTo(1, 5);
    expect(normalQuantile(0.8)).toBeCloseTo(0.841621, 5);
    for (const p of [0.001, 0.05, 0.25, 0.5, 0.8, 0.975, 0.999]) {
      expect(normalCdf(normalQuantile(p))).toBeCloseTo(p, 5);
    }
    expect(() => normalQuantile(0)).toThrow(RangeError);
    expect(() => normalQuantile(1)).toThrow(RangeError);
    expect(() => normalQuantile(Number.NaN)).toThrow(RangeError);
  });
});

describe('requiredSampleSize', () => {
  it('computes the standard pooled two-proportion plan per arm and total', () => {
    const plan = requiredSampleSize({ baselineRate: 0.05, mdeRelative: 0.1 });
    // z_{0.975}=1.96, z_{0.8}=0.8416 on the pooled formula: ~31.2k per arm.
    expect(plan.perArm).toBe(31234);
    expect(plan.total).toBe(2 * plan.perArm);
    expect(Number.isInteger(plan.perArm)).toBe(true);
    expect(plan.perArm).toBeGreaterThanOrEqual(1);

    const largerLift = requiredSampleSize({ baselineRate: 0.05, mdeRelative: 0.2 });
    expect(largerLift.perArm).toBeLessThan(plan.perArm);
    const stricterAlpha = requiredSampleSize({ baselineRate: 0.05, mdeRelative: 0.1, alpha: 0.01 });
    expect(stricterAlpha.perArm).toBeGreaterThan(plan.perArm);
    const morePower = requiredSampleSize({ baselineRate: 0.05, mdeRelative: 0.1, power: 0.95 });
    expect(morePower.perArm).toBeGreaterThan(plan.perArm);
  });

  it('monotonic in MDE and in baseline variance at a fixed absolute lift', () => {
    const small = requiredSampleSize({ baselineRate: 0.05, mdeRelative: 0.1 }).perArm;
    const medium = requiredSampleSize({ baselineRate: 0.05, mdeRelative: 0.2 }).perArm;
    const large = requiredSampleSize({ baselineRate: 0.05, mdeRelative: 0.5 }).perArm;
    expect(small).toBeGreaterThan(medium);
    expect(medium).toBeGreaterThan(large);

    // Same +1 percentage point absolute lift, different baseline variance:
    // 9% -> 10% has more variance than 5% -> 6%, so it needs a larger sample.
    const lowVariance = requiredSampleSize({ baselineRate: 0.05, mdeRelative: 0.2 }).perArm;
    const highVariance = requiredSampleSize({ baselineRate: 0.09, mdeRelative: 0.01 / 0.09 }).perArm;
    expect(highVariance).toBeGreaterThan(lowVariance);
  });

  it('rejects invalid rates, MDE, alpha, power and impossible variant rates', () => {
    expect(() => requiredSampleSize({ baselineRate: 0, mdeRelative: 0.1 })).toThrow(RangeError);
    expect(() => requiredSampleSize({ baselineRate: 1, mdeRelative: 0.1 })).toThrow(RangeError);
    expect(() => requiredSampleSize({ baselineRate: -0.1, mdeRelative: 0.1 })).toThrow(RangeError);
    expect(() => requiredSampleSize({ baselineRate: 0.05, mdeRelative: 0 })).toThrow(RangeError);
    expect(() => requiredSampleSize({ baselineRate: 0.05, mdeRelative: -0.1 })).toThrow(RangeError);
    expect(() => requiredSampleSize({ baselineRate: 0.6, mdeRelative: 0.8 })).toThrow(RangeError);
    expect(() => requiredSampleSize({ baselineRate: 0.05, mdeRelative: 0.1, alpha: 0 })).toThrow(RangeError);
    expect(() => requiredSampleSize({ baselineRate: 0.05, mdeRelative: 0.1, alpha: 0.5 })).toThrow(RangeError);
    expect(() => requiredSampleSize({ baselineRate: 0.05, mdeRelative: 0.1, power: 0.5 })).toThrow(RangeError);
    expect(() => requiredSampleSize({ baselineRate: 0.05, mdeRelative: 0.1, power: 1 })).toThrow(RangeError);
    expect(() => requiredSampleSize({ baselineRate: Number.NaN, mdeRelative: 0.1 })).toThrow(RangeError);
  });
});

describe('twoProportionTest', () => {
  it('matches a known pooled z-test and reports lift plus truthful CI', () => {
    const result = twoProportionTest(arm(1000, 100), arm(1000, 130));
    expect(result.control).toEqual({ visitors: 1000, conversions: 100, rate: 0.1 });
    expect(result.variant).toEqual({ visitors: 1000, conversions: 130, rate: 0.13 });
    expect(result.absoluteLift).toBeCloseTo(0.03, 10);
    expect(result.relativeLift).toBeCloseTo(0.3, 10);
    // Pooled p=0.115, SE=sqrt(0.115*0.885*0.002)=0.014267, z=2.1027, p=0.03549.
    expect(result.z).toBeCloseTo(2.10274, 4);
    expect(result.pValue).toBeCloseTo(0.03549, 4);
    expect(result.ci95.lower).toBeGreaterThan(0);
    expect(result.ci95.lower).toBeLessThan(result.absoluteLift);
    expect(result.ci95.upper).toBeGreaterThan(result.absoluteLift);
    expect(result.ci95.upper).toBeLessThan(0.07);
  });

  it('is deterministic and treats equal arms as no evidence', () => {
    const first = twoProportionTest(arm(500, 50), arm(500, 50));
    const second = twoProportionTest(arm(500, 50), arm(500, 50));
    expect(first).toEqual(second);
    expect(first.absoluteLift).toBe(0);
    expect(first.relativeLift).toBe(0);
    expect(first.pValue).toBe(1);
  });

  it('handles zero control rate and zero-visitor arms honestly without NaN', () => {
    const zeroControl = twoProportionTest(arm(100, 0), arm(100, 1));
    expect(zeroControl.relativeLift).toBeNull();
    expect(zeroControl.absoluteLift).toBeCloseTo(0.01, 10);
    expect(Number.isFinite(zeroControl.pValue)).toBe(true);
    expect(zeroControl.ci95.lower).toBeLessThan(0);
    expect(zeroControl.ci95.upper).toBeGreaterThan(0);

    // Unlike a Wald interval, zero conversions in both arms still leave a
    // nonzero uncertainty band around the difference.
    const zeroConversions = twoProportionTest(arm(100, 0), arm(100, 0));
    expect(zeroConversions.pValue).toBe(1);
    expect(zeroConversions.ci95.lower).toBeLessThan(0);
    expect(zeroConversions.ci95.upper).toBeGreaterThan(0);
    expect(zeroConversions.ci95.upper - zeroConversions.ci95.lower).toBeGreaterThan(0.05);

    const empty = twoProportionTest(arm(0, 0), arm(0, 0));
    expect(empty.pValue).toBe(1);
    expect(empty.ci95).toEqual({ lower: -1, upper: 1 });
    expect(empty.relativeLift).toBeNull();
  });

  it('treats a monotone outcome as strongly significant in the expected direction', () => {
    const positive = twoProportionTest(arm(1000, 100), arm(1000, 300));
    expect(positive.absoluteLift).toBeGreaterThan(0);
    expect(positive.pValue).toBeLessThan(0.0001);
    expect(positive.ci95.lower).toBeGreaterThan(0);
    const negative = twoProportionTest(arm(1000, 300), arm(1000, 100));
    expect(negative.absoluteLift).toBeLessThan(0);
    expect(negative.pValue).toBeCloseTo(positive.pValue, 10);
    expect(negative.ci95.upper).toBeLessThan(0);
  });

  it('rejects malformed counts', () => {
    expect(() => twoProportionTest(arm(-1, 0), arm(10, 1))).toThrow(RangeError);
    expect(() => twoProportionTest(arm(10, 11), arm(10, 1))).toThrow(RangeError);
    expect(() => twoProportionTest(arm(10.5, 1), arm(10, 1))).toThrow(RangeError);
    expect(() => twoProportionTest(arm(10, -1), arm(10, 1))).toThrow(RangeError);
    expect(() => twoProportionTest(arm(10, Number.NaN), arm(10, 1))).toThrow(RangeError);
    expect(() => twoProportionTest(null as never, arm(10, 1))).toThrow(RangeError);
  });
});

describe('srmCheck', () => {
  it('flags only a p < 0.001 imbalance against the 50/50 expectation', () => {
    const balanced = srmCheck({ control: 500, variant: 500 });
    expect(balanced).toEqual({ chiSquare: 0, pValue: 1, srm: false, total: 1000, expectedPerArm: 500 });

    const mild = srmCheck({ control: 550, variant: 450 });
    expect(mild.chiSquare).toBeCloseTo(10, 10);
    expect(mild.pValue).toBeCloseTo(0.0015655, 5);
    expect(mild.srm).toBe(false);

    const bad = srmCheck({ control: 600, variant: 400 });
    expect(bad.chiSquare).toBeCloseTo(40, 10);
    expect(bad.pValue).toBeCloseTo(2.55088e-10, 12);
    expect(bad.srm).toBe(true);
  });

  it('handles zero observations and rejects invalid counts', () => {
    expect(srmCheck({ control: 0, variant: 0 })).toEqual({
      chiSquare: 0,
      pValue: 1,
      srm: false,
      total: 0,
      expectedPerArm: 0,
    });
    expect(srmCheck({ control: 100, variant: 0 }).srm).toBe(true);
    expect(() => srmCheck({ control: -1, variant: 1 })).toThrow(RangeError);
    expect(() => srmCheck({ control: 1.5, variant: 1 })).toThrow(RangeError);
  });
});

describe('evaluateExperiment', () => {
  // baseline 50%, +20% relative MDE => 388 per arm, easy to clear in fixtures.
  const fast = { baselineRate: 0.5, mdeRelative: 0.2, alpha: 0.05, power: 0.8 } as const;

  it('never declares a winner before the sample gate even when p < alpha', () => {
    const result = evaluateExperiment({
      control: arm(1000, 100),
      variant: arm(1000, 300),
      baselineRate: 0.05,
      mdeRelative: 0.1,
    });
    expect(result.requiredPerArm).toBeGreaterThan(1000);
    expect(result.pValue).toBeLessThan(0.05);
    expect(result.absoluteLift).toBeGreaterThan(0);
    expect(result.status).toBe('collect_more');
    expect(result.sampleRemaining).toBe(2 * (result.requiredPerArm - 1000));
  });

  it('returns collect_more for significant negative results before the sample gate', () => {
    const result = evaluateExperiment({ control: arm(300, 250), variant: arm(300, 50), ...fast });
    expect(result.requiredPerArm).toBe(388);
    expect(result.absoluteLift).toBeLessThan(0);
    expect(result.pValue).toBeLessThan(result.alpha);
    expect(result.status).toBe('collect_more');
    expect(result.sampleRemaining).toBe(2 * (388 - 300));
  });

  it('ships only with enough sample, p < alpha and a positive lift', () => {
    const result = evaluateExperiment({ control: arm(1000, 500), variant: arm(1000, 620), ...fast });
    expect(result.status).toBe('ship');
    expect(result.srm.srm).toBe(false);
    expect(result.pValue).toBeLessThan(result.alpha);
    expect(result.absoluteLift).toBeCloseTo(0.12, 10);
    expect(result.ci95.lower).toBeGreaterThan(0);
    expect(result.observed).toEqual({ control: 1000, variant: 1000, total: 2000 });
    expect(result.sampleRemaining).toBe(0);
  });

  it('stops a significant negative variant once the sample gate is met', () => {
    const result = evaluateExperiment({ control: arm(1000, 500), variant: arm(1000, 380), ...fast });
    expect(result.status).toBe('stop');
    expect(result.pValue).toBeLessThan(result.alpha);
    expect(result.absoluteLift).toBeLessThan(0);
    expect(result.ci95.upper).toBeLessThan(0);
  });

  it('returns no_winner when enough sample has no significant difference', () => {
    const result = evaluateExperiment({ control: arm(1000, 500), variant: arm(1000, 510), ...fast });
    expect(result.status).toBe('no_winner');
    expect(result.pValue).toBeGreaterThan(result.alpha);
    expect(result.srm.srm).toBe(false);
  });

  it('marks a significant but severely imbalanced allocation as invalid_srm first', () => {
    const result = evaluateExperiment({ control: arm(2000, 1000), variant: arm(1000, 620), ...fast });
    expect(result.requiredPerArm).toBe(388);
    expect(result.pValue).toBeLessThan(result.alpha);
    expect(result.absoluteLift).toBeGreaterThan(0);
    expect(result.srm.srm).toBe(true);
    expect(result.status).toBe('invalid_srm');
  });

  it('uses the provided baseline, else observed control rate, else default 0.05', () => {
    const provided = evaluateExperiment({
      control: arm(1000, 100),
      variant: arm(1000, 150),
      baselineRate: 0.16,
      mdeRelative: 0.1,
    });
    expect(provided.baselineRate).toBe(0.16);
    expect(provided.baselineSource).toBe('provided');
    expect(provided.requiredPerArm).toBe(requiredSampleSize({ baselineRate: 0.16, mdeRelative: 0.1 }).perArm);

    const observed = evaluateExperiment({ control: arm(1000, 100), variant: arm(1000, 150) });
    expect(observed.baselineRate).toBeCloseTo(0.1, 12);
    expect(observed.baselineSource).toBe('control_observed');
    expect(observed.requiredPerArm).toBe(requiredSampleSize({ baselineRate: 0.1, mdeRelative: 0.1 }).perArm);

    const empty = evaluateExperiment({ control: arm(0, 0), variant: arm(0, 0) });
    expect(empty.baselineRate).toBe(DEFAULT_BASELINE_RATE);
    expect(empty.baselineSource).toBe('default');
    expect(empty.status).toBe('collect_more');
    expect(empty.requiredPerArm).toBe(requiredSampleSize({ baselineRate: 0.05, mdeRelative: 0.1 }).perArm);
    expect(empty.sampleRemaining).toBe(2 * empty.requiredPerArm);
    expect(empty.pValue).toBe(1);
    expect(empty.absoluteLift).toBe(0);
    expect(empty.relativeLift).toBeNull();
    expect(empty.ci95).toEqual({ lower: -1, upper: 1 });
    expect(empty.srm.srm).toBe(false);
  });

  it('falls back to the default baseline when the observed control rate is 0 or 1', () => {
    const zero = evaluateExperiment({ control: arm(100, 0), variant: arm(100, 5) });
    expect(zero.baselineSource).toBe('default');
    expect(zero.baselineRate).toBe(DEFAULT_BASELINE_RATE);
    expect(zero.status).toBe('collect_more');

    const all = evaluateExperiment({ control: arm(100, 100), variant: arm(100, 90) });
    expect(all.baselineSource).toBe('default');
    expect(all.baselineRate).toBe(DEFAULT_BASELINE_RATE);
    expect(all.status).toBe('collect_more');
  });

  it('falls back to the default baseline when the observed control rate implies variant >= 1', () => {
    // control 95% with MDE +10% would imply 104.5% for the variant; valid
    // observed data must still produce a finite plan and honest status.
    const result = evaluateExperiment({
      control: arm(100, 95),
      variant: arm(100, 50),
      mdeRelative: 0.1,
    });
    expect(result.controlRate).toBe(0.95);
    expect(result.baselineRate).toBe(DEFAULT_BASELINE_RATE);
    expect(result.baselineSource).toBe('default');
    expect(result.requiredPerArm).toBe(requiredSampleSize({ baselineRate: 0.05, mdeRelative: 0.1 }).perArm);
    expect(Number.isFinite(result.requiredPerArm)).toBe(true);
    expect(result.requiredPerArm).toBeGreaterThan(1);
    expect(result.status).toBe('collect_more');
    expect(result.pValue).toBeLessThan(0.05);
    expect(result.absoluteLift).toBeLessThan(0);
    expect(result.sampleRemaining).toBe(2 * (result.requiredPerArm - 100));

    // An observed rate just below 1 with a tiny MDE keeps the observed baseline
    // when the implied variant rate stays below 1.
    const nearOne = evaluateExperiment({
      control: arm(100, 95),
      variant: arm(100, 95),
      mdeRelative: 0.01,
    });
    expect(nearOne.baselineSource).toBe('control_observed');
    expect(nearOne.baselineRate).toBe(0.95);
    expect(Number.isFinite(nearOne.requiredPerArm)).toBe(true);
  });

  it('applies defaults for mdeRelative, alpha and power', () => {
    const result = evaluateExperiment({ control: arm(100, 10), variant: arm(100, 12) });
    expect(result.mdeRelative).toBe(0.1);
    expect(result.alpha).toBe(0.05);
    expect(result.power).toBe(0.8);
  });

  it('throws on invalid inputs instead of fabricating a decision', () => {
    expect(() => evaluateExperiment({ control: arm(10, 11), variant: arm(10, 1) })).toThrow(RangeError);
    expect(() => evaluateExperiment({ control: arm(10, 1), variant: arm(-1, 0) })).toThrow(RangeError);
    expect(() =>
      evaluateExperiment({ control: arm(100, 10), variant: arm(100, 12), baselineRate: 0 }),
    ).toThrow(RangeError);
    expect(() =>
      evaluateExperiment({ control: arm(100, 10), variant: arm(100, 12), baselineRate: 1 }),
    ).toThrow(RangeError);
    expect(() =>
      evaluateExperiment({ control: arm(100, 10), variant: arm(100, 12), baselineRate: 0.9, mdeRelative: 0.2 }),
    ).toThrow(RangeError);
    expect(() =>
      evaluateExperiment({ control: arm(100, 10), variant: arm(100, 12), mdeRelative: 0 }),
    ).toThrow(RangeError);
    expect(() =>
      evaluateExperiment({ control: arm(100, 10), variant: arm(100, 12), alpha: 0.5 }),
    ).toThrow(RangeError);
    expect(() =>
      evaluateExperiment({ control: arm(100, 10), variant: arm(100, 12), power: 1 }),
    ).toThrow(RangeError);
  });
});

describe('experiment registry', () => {
  it('defines the three supported experiments with their kinds and arm groups', () => {
    expect(EXPERIMENT_NAMES).toEqual(['home_resume', 'pdp_cta', 'voucher_offer']);
    expect(EXPERIMENT_DEFINITIONS.home_resume).toEqual(
      expect.objectContaining({
        impressionKind: 'resume_impression',
        clickKind: 'resume_click',
        groups: ['control', 'personal'],
      }),
    );
    expect(EXPERIMENT_DEFINITIONS.pdp_cta).toEqual(
      expect.objectContaining({
        impressionKind: 'pdp_cta_impression',
        clickKind: 'pdp_cta_click',
        groups: ['control', 'variant'],
      }),
    );
    expect(EXPERIMENT_DEFINITIONS.voucher_offer).toEqual(
      expect.objectContaining({
        impressionKind: 'voucher_offer_impression',
        clickKind: 'voucher_offer_click',
        groups: ['control', 'variant'],
      }),
    );
    expect(isExperimentName('pdp_cta')).toBe(true);
    expect(isExperimentName('pricing')).toBe(false);
    expect(getExperimentDefinition('voucher_offer')?.name).toBe('voucher_offer');
    expect(getExperimentDefinition('unknown')).toBeNull();
  });
});

describe('AnalyticsService.experiments', () => {
  function makeDb(
    rows: Array<{ groupKey: string; visitors: number; conversions: number }> = [],
    enabled = true,
  ) {
    return {
      featureFlag: { findUnique: jest.fn().mockResolvedValue({ enabled }) },
      $queryRaw: jest.fn().mockResolvedValue(rows),
    };
  }

  it('fails closed when funnelDashboard is disabled without querying events', async () => {
    const db = makeDb([], false);
    const service = new AnalyticsService(db as unknown as PrismaService);
    await expect(service.experiments(30)).rejects.toThrow(NotFoundException);
    expect(db.$queryRaw).not.toHaveBeenCalled();
  });

  it('validates the experiment name and Vietnam-day end before querying', async () => {
    const db = makeDb();
    const service = new AnalyticsService(db as unknown as PrismaService);
    await expect(service.experiments(30, { experiment: 'other' as never })).rejects.toThrow(BadRequestException);
    await expect(service.experiments(30, { end: '2026-02-30' })).rejects.toThrow(BadRequestException);
    expect(db.$queryRaw).not.toHaveBeenCalled();
  });

  it('maps the single aggregate query into fixed control/personal arms in a bounded window', async () => {
    const db = makeDb([
      { groupKey: 'personal', visitors: 300, conversions: 45 },
      { groupKey: 'control', visitors: 300, conversions: 20 },
    ]);
    const service = new AnalyticsService(db as unknown as PrismaService);

    const result = await service.experiments(7, {
      baselineRate: 0.1,
      mdeRelative: 0.2,
      alpha: 0.05,
      power: 0.8,
      end: '2026-12-30',
    });

    expect(db.$queryRaw).toHaveBeenCalledTimes(1);
    const [strings, ...args] = db.$queryRaw.mock.calls[0] as [TemplateStringsArray, ...unknown[]];
    const sql = strings.join('?');
    expect(sql).toContain('FROM "GrowthEvent"');
    expect(sql).toContain('JOIN "GrowthSession"');
    expect(sql).toContain('GROUP BY "groupKey"');
    expect(args).toEqual(
      expect.arrayContaining(['resume_impression', 'resume_click', 'control', 'personal']),
    );
    expect(
      args.some(
        (arg) => arg instanceof Date && arg.getTime() === new Date('2026-12-23T17:00:00.000Z').getTime(),
      ),
    ).toBe(true);
    expect(
      args.some(
        (arg) => arg instanceof Date && arg.getTime() === new Date('2026-12-30T17:00:00.000Z').getTime(),
      ),
    ).toBe(true);

    expect(result.experiment).toBe('home_resume');
    expect(result.days).toBe(7);
    expect(result.from).toEqual(new Date('2026-12-23T17:00:00.000Z'));
    expect(result.toExclusive).toEqual(new Date('2026-12-30T17:00:00.000Z'));
    expect(result.arms).toEqual([
      { group: 'control', visitors: 300, conversions: 20, rate: 20 / 300 },
      { group: 'personal', visitors: 300, conversions: 45, rate: 45 / 300 },
    ]);
    const plan = requiredSampleSize({ baselineRate: 0.1, mdeRelative: 0.2, alpha: 0.05, power: 0.8 });
    expect(result.requiredPerArm).toBe(plan.perArm);
    expect(result.totalRequired).toBe(plan.total);
    expect(result.baselineRate).toBe(0.1);
    expect(result.mdeRelative).toBe(0.2);
    expect(result.alpha).toBe(0.05);
    expect(result.power).toBe(0.8);
    expect(result.evaluation.status).toBe('collect_more');
    expect(result.evaluation.baselineSource).toBe('provided');
  });

  it('fills a missing arm with zeros and defaults the window to 30 days', async () => {
    const db = makeDb([{ groupKey: 'control', visitors: 50, conversions: 5 }]);
    const service = new AnalyticsService(db as unknown as PrismaService);

    const result = await service.experiments(30, {});

    expect(result.experiment).toBe('home_resume');
    expect(result.arms).toEqual([
      { group: 'control', visitors: 50, conversions: 5, rate: 0.1 },
      { group: 'personal', visitors: 0, conversions: 0, rate: 0 },
    ]);
    // A completely empty control/personal split is itself an SRM failure
    // (50 observed vs 0 expected 25/25); the missing arm is still honest.
    expect(result.evaluation.srm.srm).toBe(true);
    expect(result.evaluation.status).toBe('invalid_srm');
    const [, ...args] = db.$queryRaw.mock.calls[0] as [TemplateStringsArray, ...unknown[]];
    const dates = args.filter((arg): arg is Date => arg instanceof Date).map((arg) => arg.getTime());
    // Default end is today in Vietnam (UTC+7): the window is exactly 30 days.
    expect(dates[1] - dates[0]).toBe(30 * DAY_MS);
  });

  it.each([
    {
      experiment: 'pdp_cta',
      rows: [
        { groupKey: 'variant', visitors: 120, conversions: 18 },
        { groupKey: 'control', visitors: 120, conversions: 9 },
      ],
      kinds: ['pdp_cta_impression', 'pdp_cta_click'],
      groups: ['control', 'variant'],
      arms: [
        { group: 'control', visitors: 120, conversions: 9, rate: 9 / 120 },
        { group: 'variant', visitors: 120, conversions: 18, rate: 18 / 120 },
      ],
    },
    {
      experiment: 'voucher_offer',
      rows: [
        { groupKey: 'control', visitors: 80, conversions: 4 },
        { groupKey: 'variant', visitors: 80, conversions: 8 },
      ],
      kinds: ['voucher_offer_impression', 'voucher_offer_click'],
      groups: ['control', 'variant'],
      arms: [
        { group: 'control', visitors: 80, conversions: 4, rate: 4 / 80 },
        { group: 'variant', visitors: 80, conversions: 8, rate: 8 / 80 },
      ],
    },
  ])(
    'evaluates $experiment through one bounded query with its own kinds and groups',
    async ({ experiment, rows, kinds, groups, arms }) => {
      const db = makeDb(rows);
      const service = new AnalyticsService(db as unknown as PrismaService);

      const result = await service.experiments(7, { experiment: experiment as never });

      expect(db.$queryRaw).toHaveBeenCalledTimes(1);
      const [strings, ...args] = db.$queryRaw.mock.calls[0] as [TemplateStringsArray, ...unknown[]];
      const sql = strings.join('?');
      expect(sql).toContain('FROM "GrowthEvent"');
      expect(sql).toContain('JOIN "GrowthSession"');
      expect(sql).toContain('GROUP BY "groupKey"');
      expect(args).toEqual(expect.arrayContaining([...kinds, ...groups]));
      expect(result.experiment).toBe(experiment);
      expect(result.arms).toEqual(arms);
      expect(result.evaluation.status).toBe('collect_more');
      expect(result.evaluation.baselineSource).toBe('control_observed');
    },
  );

  it('fills a missing variant arm with zeros for pdp_cta/voucher_offer', async () => {
    const db = makeDb([{ groupKey: 'variant', visitors: 40, conversions: 2 }]);
    const service = new AnalyticsService(db as unknown as PrismaService);

    const result = await service.experiments(30, { experiment: 'voucher_offer' });

    expect(result.experiment).toBe('voucher_offer');
    expect(result.arms).toEqual([
      { group: 'control', visitors: 0, conversions: 0, rate: 0 },
      { group: 'variant', visitors: 40, conversions: 2, rate: 2 / 40 },
    ]);
    expect(result.evaluation.srm.srm).toBe(true);
    expect(result.evaluation.status).toBe('invalid_srm');
    expect(result.evaluation.baselineSource).toBe('default');
  });

  it('returns collect_more with the safe default baseline when there are no sessions yet', async () => {
    const db = makeDb([]);
    const service = new AnalyticsService(db as unknown as PrismaService);

    const result = await service.experiments(30);

    expect(result.arms).toEqual([
      { group: 'control', visitors: 0, conversions: 0, rate: 0 },
      { group: 'personal', visitors: 0, conversions: 0, rate: 0 },
    ]);
    expect(result.baselineRate).toBe(DEFAULT_BASELINE_RATE);
    expect(result.mdeRelative).toBe(0.1);
    expect(result.alpha).toBe(0.05);
    expect(result.power).toBe(0.8);
    expect(result.requiredPerArm).toBe(requiredSampleSize({ baselineRate: 0.05, mdeRelative: 0.1 }).perArm);
    expect(result.evaluation.status).toBe('collect_more');
    expect(result.evaluation.baselineSource).toBe('default');
    expect(result.evaluation.sampleRemaining).toBe(2 * result.requiredPerArm);
    expect(result.evaluation.pValue).toBe(1);
    expect(result.evaluation.absoluteLift).toBe(0);
    expect(result.evaluation.relativeLift).toBeNull();
  });

  it('evaluates extreme valid observed control rates through controller + service without a 500', async () => {
    const db = makeDb([
      { groupKey: 'control', visitors: 100, conversions: 95 },
      { groupKey: 'personal', visitors: 100, conversions: 50 },
    ]);
    const controller = new AnalyticsController(new AnalyticsService(db as unknown as PrismaService));

    const result = await controller.experiments({ role: 'ADMIN' }, { days: '30' });

    expect(result.baselineRate).toBe(DEFAULT_BASELINE_RATE);
    expect(result.baselineSource).toBe('default');
    expect(result.requiredPerArm).toBe(requiredSampleSize({ baselineRate: 0.05, mdeRelative: 0.1 }).perArm);
    expect(result.totalRequired).toBe(2 * result.requiredPerArm);
    expect(result.evaluation.status).toBe('collect_more');
    expect(result.evaluation.baselineSource).toBe('default');
    expect(result.evaluation.controlRate).toBe(0.95);
    expect(result.evaluation.variantRate).toBe(0.5);
    expect(result.evaluation.pValue).toBeLessThan(0.05);
    expect(Number.isFinite(result.evaluation.requiredPerArm)).toBe(true);
  });
});
