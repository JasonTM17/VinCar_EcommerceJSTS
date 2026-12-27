import { BadRequestException, ForbiddenException } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';
import { MarketingPacingController } from './marketing-pacing.controller';
import {
  buildMarketingPacingCsv,
  computeMarketingPacing,
  csvCell,
  MarketingPacingReport,
  MarketingPacingService,
  PacingCampaignInput,
  PacingComputationInput,
  PacingGroupInput,
  PACING_CAMPAIGN_CAP,
  PACING_STATUSES,
  resolveAsOf,
} from './marketing-pacing.service';
import { MarketingService } from './marketing.service';

const DAY_MS = 86_400_000;
const AS_OF = new Date('2026-06-15T12:00:00.000Z');
const RUN_START = new Date('2026-06-10T12:00:00.000Z');
const RUN_END = new Date('2026-06-20T12:00:00.000Z');

function campaign(overrides: Partial<PacingCampaignInput> = {}): PacingCampaignInput {
  return {
    id: 'c1',
    code: 'C1',
    name: 'Campaign 1',
    channel: 'EMAIL',
    objective: 'SALES',
    status: 'RUNNING',
    budgetVnd: 10_000_000n,
    startsAt: RUN_START,
    endsAt: RUN_END,
    ...overrides,
  };
}

function g(campaignId: string, type: string, count: number, valueVnd = 0n): PacingGroupInput {
  return { campaignId, type, count, valueVnd };
}

function run(input: Partial<PacingComputationInput> = {}) {
  return computeMarketingPacing({
    asOf: AS_OF,
    campaigns: [],
    groups: [],
    batchRows: [],
    dailyEvents: [],
    ...input,
  });
}

function single(overrides: Partial<PacingCampaignInput> = {}, input: Partial<PacingComputationInput> = {}) {
  const report = run({ campaigns: [campaign(overrides)], ...input });
  return { report, row: report.campaigns[0] };
}

describe('resolveAsOf', () => {
  it('defaults to the current instant and accepts strict ISO-8601 datetimes with timezone', () => {
    const now = new Date('2026-06-15T12:00:00.000Z');
    expect(resolveAsOf(undefined, now).toISOString()).toBe('2026-06-15T12:00:00.000Z');
    expect(resolveAsOf('2026-06-15T12:00:00Z').toISOString()).toBe('2026-06-15T12:00:00.000Z');
    expect(resolveAsOf('2026-06-15T19:00:00+07:00').toISOString()).toBe('2026-06-15T12:00:00.000Z');
    expect(resolveAsOf('2026-06-15T12:00:00.123456Z').toISOString()).toBe('2026-06-15T12:00:00.123Z');
  });

  it.each([
    '',
    '   ',
    '2026-06-15',
    '2026-06-15T12:00:00',
    '2026-06-15T12:00:00.123',
    '2026-02-30T00:00:00Z',
    '2026-13-01T00:00:00Z',
    '2026-06-15T24:00:00Z',
    '2026-06-15T12:00:00+24:00',
    'not-a-date',
  ])('rejects invalid at %p with 400', (raw) => {
    expect(() => resolveAsOf(raw)).toThrow(BadRequestException);
  });
});

describe('MarketingPacingController', () => {
  const emptyReport = run();
  const pacingService = { pacing: jest.fn() };
  const controller = new MarketingPacingController(pacingService as unknown as MarketingPacingService);

  const admin = { sub: 'admin-1', role: 'ADMIN' };
  const nonAdmins = [
    { sub: 'u1', role: 'CUSTOMER' },
    { sub: 's1', role: 'SELLER' },
    { sub: 'm1', role: 'DEALER_MANAGER' },
    { sub: 'x1', role: 'UNKNOWN' },
    {},
    undefined,
  ];
  const queryAt = '2026-06-15T12:00:00Z';

  beforeEach(() => {
    jest.clearAllMocks();
    pacingService.pacing.mockResolvedValue(emptyReport);
  });

  it.each(nonAdmins)('denies non-admin %p on JSON and CSV before touching the service', (user) => {
    expect(() => controller.pacing(user as never, queryAt)).toThrow(ForbiddenException);
    expect(() => controller.pacing(user as never)).toThrow(ForbiddenException);
    return expect(controller.pacingCsv(user as never, queryAt)).rejects.toThrow(ForbiddenException);
  });

  it('never calls the service for forbidden callers', async () => {
    expect(() => controller.pacing({ role: 'CUSTOMER' }, queryAt)).toThrow(ForbiddenException);
    await expect(controller.pacingCsv({ role: 'DEALER_MANAGER' }, queryAt)).rejects.toThrow(ForbiddenException);
    expect(pacingService.pacing).not.toHaveBeenCalled();
  });

  it('forwards asOf as a parsed Date to the service for ADMIN', async () => {
    const result = await controller.pacing(admin, queryAt);
    expect(pacingService.pacing).toHaveBeenCalledTimes(1);
    expect(pacingService.pacing).toHaveBeenCalledWith(new Date('2026-06-15T12:00:00.000Z'));
    expect(result).toBe(emptyReport);
  });

  it('defaults asOf to now for ADMIN when at is omitted', async () => {
    jest.useFakeTimers();
    try {
      jest.setSystemTime(new Date('2026-06-16T08:30:00.000Z'));
      await controller.pacing(admin);
      expect(pacingService.pacing).toHaveBeenCalledWith(new Date('2026-06-16T08:30:00.000Z'));
    } finally {
      jest.useRealTimers();
    }
  });

  it.each(['2026-06-15', '2026-06-15T12:00:00', '2026-02-30T00:00:00Z', 'nope'])(
    'rejects invalid at %p with 400 before querying on both endpoints',
    async (bad) => {
      expect(() => controller.pacing(admin, bad)).toThrow(BadRequestException);
      await expect(controller.pacingCsv(admin, bad)).rejects.toThrow(BadRequestException);
      expect(pacingService.pacing).not.toHaveBeenCalled();
    },
  );

  it('returns a sectioned CSV for ADMIN and forwards the parsed asOf', async () => {
    const csv = await controller.pacingCsv(admin, queryAt);
    expect(pacingService.pacing).toHaveBeenCalledWith(new Date('2026-06-15T12:00:00.000Z'));
    expect(typeof csv).toBe('string');
    expect(csv).toContain('section:summary');
    expect(csv).toContain('section:campaigns');
    expect(csv).toContain('section:alerts');
    expect(csv).toContain('section:suggestions');
  });
});

describe('computeMarketingPacing — lifecycle and pacing statuses', () => {
  it('classifies SCHEDULED before start with zero projection and expected spend', () => {
    const { report, row } = single({
      startsAt: new Date('2026-06-20T12:00:00.000Z'),
      endsAt: new Date('2026-06-25T12:00:00.000Z'),
    });
    expect(row.lifecycle).toBe('SCHEDULED');
    expect(row.pacingStatus).toBe('SCHEDULED');
    expect(row.totalDays).toBe(5);
    expect(row.daysRemaining).toBe(10);
    expect(row.timeProgressBps).toBe(0);
    expect(row.spendProgressBps).toBe(0);
    expect(row.expectedSpendVnd).toBe('0');
    expect(row.pacingDeltaVnd).toBe('0');
    expect(row.pacingGapBps).toBe(0);
    expect(row.projectedSpendVnd).toBe('0');
    expect(row.projectedOverrunVnd).toBe('0');
    expect(row.projectedRoas).toBeNull();
    expect(row.projectedRemainingVnd).toBe('10000000');
    expect(row.roas).toBeNull();
    expect(report.summary.pacingCounts.SCHEDULED).toBe(1);
    expect(report.summary.activeRunningCount).toBe(0);
    expect(report.alerts).toEqual([]);
    expect(Object.keys(report.summary.pacingCounts).sort()).toEqual([...PACING_STATUSES].sort());
  });

  it('computes ON_TRACK with exact half-flight BigInt projection and batchCount funnel counts', () => {
    const { report, row } = single(
      {},
      {
        groups: [
          g('c1', 'SPEND', 1, 5_000_000n),
          g('c1', 'SENT', 4),
          g('c1', 'OPENED', 2),
          g('c1', 'CLICKED', 10),
          g('c1', 'SUBSCRIBED', 3),
          g('c1', 'CONVERTED', 2, 12_000_000n),
        ],
        batchRows: [
          { campaignId: 'c1', type: 'SENT', metadata: { batchCount: 100 } },
          { campaignId: 'c1', type: 'SENT', metadata: { batchCount: 'many' } },
          { campaignId: 'c1', type: 'SENT', metadata: [1, 2] },
          { campaignId: 'c1', type: 'SENT', metadata: { batchCount: 0 } },
          { campaignId: 'c1', type: 'OPENED', metadata: { batchCount: 40 } },
          // CONVERTED batchCount is intentionally ignored, matching buildCampaignStats.
          { campaignId: 'c1', type: 'CONVERTED', metadata: { batchCount: 5 } },
          { campaignId: 'other', type: 'SENT', metadata: { batchCount: 999 } },
        ],
      },
    );
    expect(row.lifecycle).toBe('RUNNING');
    expect(row.pacingStatus).toBe('ON_TRACK');
    expect(row.totalDays).toBe(10);
    expect(row.daysRemaining).toBe(5);
    expect(row.timeProgressBps).toBe(5000);
    expect(row.spendProgressBps).toBe(5000);
    expect(row.expectedSpendVnd).toBe('5000000');
    expect(row.pacingDeltaVnd).toBe('0');
    expect(row.pacingGapBps).toBe(0);
    expect(row.spendVnd).toBe('5000000');
    expect(row.remainingBudgetVnd).toBe('5000000');
    expect(row.projectedRemainingVnd).toBe('5000000');
    expect(row.attributedValueVnd).toBe('12000000');
    expect(row.roas).toBe(2.4);
    expect(row.projectedSpendVnd).toBe('10000000');
    expect(row.projectedOverrunVnd).toBe('0');
    expect(row.projectedRoas).toBe(1.2);
    expect(row.funnel).toEqual({ sent: 103, opened: 41, clicked: 10, subscribed: 3, converted: 2 });
    expect(row.ctr).toBe(9.71);
    expect(row.cvr).toBe(1.94);
    expect(report.alerts).toEqual([]);
    expect(report.summary.blendedRoas).toBe(2.4);
    expect(report.summary.activeRunningCount).toBe(1);
  });

  it('matches MarketingService.buildCampaignStats for funnel counts, money and ROAS rounding', () => {
    const marketing = new MarketingService({} as PrismaService, {} as never);
    const events = [
      { type: 'SPEND', valueVnd: 5_000_000n, metadata: null },
      { type: 'SENT', valueVnd: 0n, metadata: { batchCount: 100 } },
      { type: 'SENT', valueVnd: 0n, metadata: { batchCount: 'many' } },
      { type: 'SENT', valueVnd: 0n, metadata: [1, 2] },
      { type: 'SENT', valueVnd: 0n, metadata: { batchCount: 0 } },
      { type: 'OPENED', valueVnd: 0n, metadata: { batchCount: 40 } },
      { type: 'OPENED', valueVnd: 0n, metadata: null },
      ...Array.from({ length: 10 }, () => ({ type: 'CLICKED', valueVnd: 0n, metadata: null })),
      ...Array.from({ length: 3 }, () => ({ type: 'SUBSCRIBED', valueVnd: 0n, metadata: null })),
      { type: 'CONVERTED', valueVnd: 5_000_000n, metadata: { batchCount: 5 } },
      { type: 'CONVERTED', valueVnd: 7_000_000n, metadata: null },
    ];
    const stats = marketing.buildCampaignStats(events);
    const { row } = single(
      {},
      {
        groups: [
          g('c1', 'SPEND', 1, 5_000_000n),
          g('c1', 'SENT', 4),
          g('c1', 'OPENED', 2),
          g('c1', 'CLICKED', 10),
          g('c1', 'SUBSCRIBED', 3),
          g('c1', 'CONVERTED', 2, 12_000_000n),
        ],
        batchRows: [
          { campaignId: 'c1', type: 'SENT', metadata: { batchCount: 100 } },
          { campaignId: 'c1', type: 'SENT', metadata: { batchCount: 'many' } },
          { campaignId: 'c1', type: 'SENT', metadata: [1, 2] },
          { campaignId: 'c1', type: 'SENT', metadata: { batchCount: 0 } },
          { campaignId: 'c1', type: 'OPENED', metadata: { batchCount: 40 } },
          { campaignId: 'c1', type: 'CONVERTED', metadata: { batchCount: 5 } },
        ],
      },
    );
    expect(row.funnel).toEqual({
      sent: stats.sent,
      opened: stats.opened,
      clicked: stats.clicked,
      subscribed: stats.subscribed,
      converted: stats.converted,
    });
    expect(row.spendVnd).toBe(stats.spendVnd);
    expect(row.attributedValueVnd).toBe(stats.convertedValueVnd);
    expect(row.roas).toBe(stats.roas);
    expect(row.ctr).toBe(stats.ctr);
    expect(row.cvr).toBe(stats.cvr);
  });

  it('truncates ROAS to two decimals using the existing BigInt floor rule', () => {
    const { row } = single(
      {},
      {
        groups: [g('c1', 'SPEND', 1, 3_000_000n), g('c1', 'CONVERTED', 1, 2_000_000n)],
      },
    );
    expect(row.roas).toBe(0.66);
    // Projected spend doubles at half-flight, so projected ROAS halves to 0.33 (floor).
    expect(row.projectedRoas).toBe(0.33);
  });

  it('classifies OVER_BUDGET before other statuses and reports exact overrun/remaining', () => {
    const { report, row } = single(
      {},
      {
        groups: [g('c1', 'SPEND', 1, 12_000_000n), g('c1', 'CONVERTED', 1, 5_000_000n)],
      },
    );
    expect(row.pacingStatus).toBe('OVER_BUDGET');
    expect(row.spendProgressBps).toBe(12000);
    expect(row.pacingGapBps).toBe(7000);
    expect(row.expectedSpendVnd).toBe('5000000');
    expect(row.pacingDeltaVnd).toBe('7000000');
    expect(row.remainingBudgetVnd).toBe('0');
    expect(row.projectedSpendVnd).toBe('24000000');
    expect(row.projectedOverrunVnd).toBe('14000000');
    expect(row.projectedRemainingVnd).toBe('0');
    expect(row.roas).toBe(0.41);
    expect(row.projectedRoas).toBe(0.2);
    expect(report.alerts.map((alert) => `${alert.code}:${alert.severity}:${alert.campaignCode}`)).toEqual([
      'OVER_BUDGET:CRITICAL:C1',
      'LOW_ROAS:WARNING:C1',
    ]);
  });

  it('classifies OVER_PACING at the +1500 bps boundary', () => {
    const { report, row } = single(
      {},
      {
        groups: [g('c1', 'SPEND', 1, 6_500_000n), g('c1', 'CONVERTED', 1, 8_000_000n)],
      },
    );
    expect(row.pacingStatus).toBe('OVER_PACING');
    expect(row.spendProgressBps).toBe(6500);
    expect(row.pacingGapBps).toBe(1500);
    expect(row.pacingDeltaVnd).toBe('1500000');
    expect(row.projectedSpendVnd).toBe('13000000');
    expect(row.projectedOverrunVnd).toBe('3000000');
    expect(row.roas).toBe(1.23);
    expect(row.projectedRoas).toBe(0.61);
    expect(report.alerts.map((alert) => alert.code)).toEqual(['OVER_PACING']);
  });

  it('classifies UNDER_PACING at the -1500 bps / 15% flight boundary', () => {
    const { report, row } = single(
      {},
      {
        groups: [g('c1', 'SPEND', 1, 3_000_000n), g('c1', 'CONVERTED', 1, 4_000_000n)],
      },
    );
    expect(row.pacingStatus).toBe('UNDER_PACING');
    expect(row.spendProgressBps).toBe(3000);
    expect(row.pacingGapBps).toBe(-2000);
    expect(row.pacingDeltaVnd).toBe('-2000000');
    expect(row.projectedSpendVnd).toBe('6000000');
    expect(row.projectedOverrunVnd).toBe('0');
    expect(row.roas).toBe(1.33);
    expect(row.projectedRoas).toBe(0.66);
    expect(report.alerts.map((alert) => alert.code)).toEqual(['UNDER_PACING']);
  });

  it('classifies NO_SPEND from 20% flight elapsed and leaves earlier zero-spend flights UNDER_PACING', () => {
    const atBoundary = run({
      asOf: new Date('2026-06-12T12:00:00.000Z'),
      campaigns: [campaign()],
    });
    expect(atBoundary.campaigns[0].timeProgressBps).toBe(2000);
    expect(atBoundary.campaigns[0].pacingStatus).toBe('NO_SPEND');
    expect(atBoundary.campaigns[0].spendProgressBps).toBe(0);
    expect(atBoundary.campaigns[0].pacingGapBps).toBe(-2000);
    expect(atBoundary.campaigns[0].expectedSpendVnd).toBe('2000000');
    expect(atBoundary.campaigns[0].pacingDeltaVnd).toBe('-2000000');
    expect(atBoundary.campaigns[0].projectedSpendVnd).toBe('0');
    expect(atBoundary.campaigns[0].projectedRoas).toBeNull();
    expect(atBoundary.alerts.map((alert) => `${alert.code}:${alert.severity}`)).toEqual(['NO_SPEND:WARNING']);

    const beforeBoundary = run({
      asOf: new Date('2026-06-12T11:59:00.000Z'),
      campaigns: [campaign()],
    });
    expect(beforeBoundary.campaigns[0].timeProgressBps).toBe(1999);
    expect(beforeBoundary.campaigns[0].pacingStatus).toBe('UNDER_PACING');
  });

  it('classifies ENDED after end (unless over budget) with full-flight expected spend', () => {
    const { report, row } = single(
      {
        startsAt: new Date('2026-06-01T12:00:00.000Z'),
        endsAt: new Date('2026-06-10T12:00:00.000Z'),
      },
      {
        groups: [g('c1', 'SPEND', 1, 7_000_000n), g('c1', 'CONVERTED', 1, 6_000_000n)],
      },
    );
    expect(row.lifecycle).toBe('ENDED');
    expect(row.pacingStatus).toBe('ENDED');
    expect(row.totalDays).toBe(9);
    expect(row.daysRemaining).toBe(0);
    expect(row.timeProgressBps).toBe(10000);
    expect(row.spendProgressBps).toBe(7000);
    expect(row.pacingGapBps).toBe(-3000);
    expect(row.expectedSpendVnd).toBe('10000000');
    expect(row.pacingDeltaVnd).toBe('-3000000');
    expect(row.projectedSpendVnd).toBe('7000000');
    expect(row.projectedOverrunVnd).toBe('0');
    expect(row.projectedRoas).toBe(0.85);
    expect(row.roas).toBe(0.85);
    expect(row.remainingBudgetVnd).toBe('3000000');
    expect(row.projectedRemainingVnd).toBe('3000000');
    expect(report.alerts.map((alert) => alert.code)).toEqual(['LOW_ROAS']);
  });

  it('keeps OVER_BUDGET precedence over SCHEDULED/ENDED', () => {
    const endedOver = single(
      {
        startsAt: new Date('2026-06-01T12:00:00.000Z'),
        endsAt: new Date('2026-06-10T12:00:00.000Z'),
      },
      { groups: [g('c1', 'SPEND', 1, 10_000_001n), g('c1', 'CONVERTED', 1, 20_000_000n)] },
    );
    expect(endedOver.row.pacingStatus).toBe('OVER_BUDGET');
    expect(endedOver.row.projectedSpendVnd).toBe('10000001');
    expect(endedOver.row.projectedOverrunVnd).toBe('1');
    expect(endedOver.row.projectedRoas).toBe(1.99);

    const scheduledOver = single(
      {
        startsAt: new Date('2026-06-20T12:00:00.000Z'),
        endsAt: new Date('2026-06-25T12:00:00.000Z'),
      },
      { groups: [g('c1', 'SPEND', 1, 11_000_000n)] },
    );
    expect(scheduledOver.row.pacingStatus).toBe('OVER_BUDGET');
  });

  it('treats a zero budget as "unbudgeted" instead of a hard zero ceiling', () => {
    const zeroBudgetZeroSpend = single({ budgetVnd: 0n });
    expect(zeroBudgetZeroSpend.row.spendProgressBps).toBe(0);
    expect(zeroBudgetZeroSpend.row.expectedSpendVnd).toBe('0');
    // Không có ngân sách thì không có nhịp để lệch.
    expect(zeroBudgetZeroSpend.row.pacingGapBps).toBe(0);
    expect(zeroBudgetZeroSpend.row.pacingStatus).toBe('NO_SPEND');
    expect(zeroBudgetZeroSpend.row.projectedSpendVnd).toBe('0');
    expect(zeroBudgetZeroSpend.row.roas).toBeNull();
    expect(zeroBudgetZeroSpend.row.projectedRoas).toBeNull();
    expect(zeroBudgetZeroSpend.row.remainingBudgetVnd).toBe('0');
    expect(zeroBudgetZeroSpend.row.budgeted).toBe(false);

    // Chi 1.000 ₫ với ngân sách 0 là chiến dịch chưa đặt ngân sách, không phải
    // vượt trần: không có OVER_BUDGET, không có overrun bịa ra.
    const zeroBudgetWithSpend = single({ budgetVnd: 0n }, { groups: [g('c1', 'SPEND', 1, 1000n)] });
    expect(zeroBudgetWithSpend.row.spendProgressBps).toBe(0);
    expect(zeroBudgetWithSpend.row.expectedSpendVnd).toBe('0');
    expect(zeroBudgetWithSpend.row.pacingDeltaVnd).toBe('1000');
    expect(zeroBudgetWithSpend.row.pacingGapBps).toBe(0);
    expect(zeroBudgetWithSpend.row.pacingStatus).toBe('ON_TRACK');
    expect(zeroBudgetWithSpend.row.projectedSpendVnd).toBe('2000');
    expect(zeroBudgetWithSpend.row.projectedOverrunVnd).toBe('0');
    expect(zeroBudgetWithSpend.row.projectedRemainingVnd).toBe('0');
    expect(zeroBudgetWithSpend.row.roas).toBe(0);
    expect(zeroBudgetWithSpend.row.budgeted).toBe(false);
    // LOW_ROAS vẫn là tín hiệu thật (đã chi mà chưa quy đổi); điều không được
    // xảy ra là OVER_BUDGET từ một trần 0 đồng.
    expect(zeroBudgetWithSpend.report.alerts.map((alert) => alert.code)).toEqual(['LOW_ROAS']);

    const zeroDuration = single(
      {
        budgetVnd: 1_000_000n,
        startsAt: new Date('2026-06-15T12:00:00.000Z'),
        endsAt: new Date('2026-06-15T12:00:00.000Z'),
      },
      { groups: [g('c1', 'SPEND', 1, 300_000n), g('c1', 'CONVERTED', 1, 500_000n)] },
    );
    expect(zeroDuration.row.lifecycle).toBe('ENDED');
    expect(zeroDuration.row.pacingStatus).toBe('ENDED');
    expect(zeroDuration.row.totalDays).toBe(1);
    expect(zeroDuration.row.daysRemaining).toBe(0);
    expect(zeroDuration.row.timeProgressBps).toBe(10000);
    expect(zeroDuration.row.expectedSpendVnd).toBe('0');
    expect(zeroDuration.row.projectedSpendVnd).toBe('300000');
    expect(zeroDuration.row.roas).toBe(1.66);
    expect(zeroDuration.row.projectedRoas).toBe(1.66);
  });
});

describe('computeMarketingPacing — alerts and summary', () => {
  it('orders alerts deterministically by severity, campaign code, alert code and includes money strings', () => {
    const report = run({
      campaigns: [
        campaign({ id: 'z1', code: 'Z-OVER', budgetVnd: 1_000_000n }),
        campaign({ id: 'a1', code: 'A-NOSPEND', budgetVnd: 1_000_000n }),
        campaign({ id: 'b1', code: 'B-LOW' }),
        campaign({ id: 'c1', code: 'C-OVER' }),
        campaign({
          id: 's1',
          code: 'S-SCHED',
          startsAt: new Date('2026-06-20T12:00:00.000Z'),
          endsAt: new Date('2026-06-25T12:00:00.000Z'),
        }),
        campaign({
          id: 'e1',
          code: 'E-ENDED',
          startsAt: new Date('2026-06-01T12:00:00.000Z'),
          endsAt: new Date('2026-06-10T12:00:00.000Z'),
        }),
      ],
      groups: [
        g('z1', 'SPEND', 1, 2_000_000n),
        g('b1', 'SPEND', 1, 5_000_000n),
        g('b1', 'CONVERTED', 1, 4_000_000n),
        g('c1', 'SPEND', 1, 6_500_000n),
        g('c1', 'CONVERTED', 1, 8_000_000n),
        g('e1', 'SPEND', 1, 2_000_000n),
        g('e1', 'CONVERTED', 1, 1_000_000n),
      ],
    });
    expect(report.alerts.map((alert) => `${alert.campaignCode}:${alert.code}:${alert.severity}`)).toEqual([
      'Z-OVER:OVER_BUDGET:CRITICAL',
      'A-NOSPEND:NO_SPEND:WARNING',
      'B-LOW:LOW_ROAS:WARNING',
      'C-OVER:OVER_PACING:WARNING',
      'E-ENDED:LOW_ROAS:WARNING',
      'Z-OVER:LOW_ROAS:WARNING',
    ]);
    for (const alert of report.alerts) {
      expect(typeof alert.spendVnd).toBe('string');
      expect(typeof alert.budgetVnd).toBe('string');
      expect(typeof alert.expectedSpendVnd).toBe('string');
      expect(typeof alert.attributedValueVnd).toBe('string');
      expect(alert.message.length).toBeGreaterThan(0);
    }
    expect(report.summary.alertCount).toBe(6);
    expect(report.summary.pacingCounts).toEqual({
      OVER_BUDGET: 1,
      OVER_PACING: 1,
      UNDER_PACING: 0,
      ON_TRACK: 1,
      NO_SPEND: 1,
      SCHEDULED: 1,
      ENDED: 1,
    });
    expect(report.summary.activeRunningCount).toBe(4);
  });

  it('aggregates summary money with BigInt strings and zero-fills empty reports', () => {
    const report = run();
    expect(report.campaigns).toEqual([]);
    expect(report.alerts).toEqual([]);
    expect(report.suggestions).toEqual([]);
    expect(report.dailySeries).toHaveLength(14);
    expect(report.summary).toEqual({
      totalCampaigns: 0,
      totalBudgetVnd: '0',
      totalSpendVnd: '0',
      totalRemainingBudgetVnd: '0',
      totalAttributedValueVnd: '0',
      blendedRoas: null,
      totalProjectedSpendVnd: '0',
      totalProjectedOverrunVnd: '0',
      pacingCounts: {
        OVER_BUDGET: 0,
        OVER_PACING: 0,
        UNDER_PACING: 0,
        ON_TRACK: 0,
        NO_SPEND: 0,
        SCHEDULED: 0,
        ENDED: 0,
      },
      activeRunningCount: 0,
      alertCount: 0,
    });
    expect(report.truncated).toBe(false);
    expect(report.truncation).toEqual({ campaigns: false, batches: false, dailySeries: false });
  });

  it('sums summary totals across campaigns including over-budget and projected overrun', () => {
    const report = run({
      campaigns: [
        campaign({ id: 'c1', code: 'ON' }),
        campaign({ id: 'c2', code: 'OVER', budgetVnd: 1_000_000n }),
      ],
      groups: [
        g('c1', 'SPEND', 1, 5_000_000n),
        g('c1', 'CONVERTED', 1, 12_000_000n),
        g('c2', 'SPEND', 1, 2_000_000n),
      ],
    });
    expect(report.summary.totalBudgetVnd).toBe('11000000');
    expect(report.summary.totalSpendVnd).toBe('7000000');
    expect(report.summary.totalRemainingBudgetVnd).toBe('5000000');
    expect(report.summary.totalAttributedValueVnd).toBe('12000000');
    expect(report.summary.totalProjectedSpendVnd).toBe('14000000');
    expect(report.summary.totalProjectedOverrunVnd).toBe('3000000');
    expect(report.summary.blendedRoas).toBe(1.71);
  });
});

describe('computeMarketingPacing — reallocation suggestions', () => {
  it('pairs under-pacing/NO_SPEND sources to the highest-ROAS target in deterministic order and respects headroom', () => {
    const report = run({
      campaigns: [
        campaign({ id: 's1', code: 'SRC-A', budgetVnd: 10_000_000n }),
        campaign({ id: 's2', code: 'SRC-B', budgetVnd: 20_000_000n }),
        campaign({ id: 't1', code: 'TGT-A' }),
        campaign({ id: 't2', code: 'TGT-B' }),
      ],
      groups: [
        g('s1', 'SPEND', 1, 3_000_000n),
        g('s1', 'CONVERTED', 1, 4_000_000n),
        g('t1', 'SPEND', 1, 5_000_000n),
        g('t1', 'CONVERTED', 1, 12_000_000n),
        g('t2', 'SPEND', 1, 6_500_000n),
        g('t2', 'CONVERTED', 1, 8_000_000n),
      ],
    });
    expect(report.suggestions).toHaveLength(2);
    expect(report.suggestions[0]).toMatchObject({
      fromCampaignId: 's2',
      fromCode: 'SRC-B',
      toCampaignId: 't1',
      toCode: 'TGT-A',
      amountVnd: '4000000',
      sourceGapBps: -5000,
      targetRoas: 2.4,
    });
    expect(report.suggestions[1]).toMatchObject({
      fromCampaignId: 's1',
      fromCode: 'SRC-A',
      toCampaignId: 't1',
      toCode: 'TGT-A',
      amountVnd: '1000000',
      sourceGapBps: -2000,
      targetRoas: 2.4,
    });
    expect(report.suggestions[1].reason).toContain('SRC-A');
    expect(report.suggestions[1].reason).toContain('TGT-A');
    for (const suggestion of report.suggestions) {
      expect(suggestion.fromCampaignId).not.toBe(suggestion.toCampaignId);
    }
  });

  it('caps the source contribution at floor(20% budget) and skips targets without headroom', () => {
    const report = run({
      campaigns: [
        campaign({ id: 's1', code: 'SRC', budgetVnd: 10_000_003n }),
        campaign({ id: 't0', code: 'TGT-FULL', budgetVnd: 10_000_000n }),
        campaign({ id: 't2', code: 'TGT-B' }),
      ],
      groups: [
        // TGT-FULL is OVER_PACING but has zero remaining headroom.
        g('t0', 'SPEND', 1, 10_000_000n),
        g('t0', 'CONVERTED', 1, 15_000_000n),
        g('t2', 'SPEND', 1, 6_500_000n),
        g('t2', 'CONVERTED', 1, 8_000_000n),
      ],
    });
    expect(report.suggestions).toHaveLength(1);
    expect(report.suggestions[0]).toMatchObject({
      fromCode: 'SRC',
      toCode: 'TGT-B',
      // floor(10_000_003 * 20%) = 2_000_000; targetB headroom = 3_500_000.
      amountVnd: '2000000',
      targetRoas: 1.23,
    });
    expect(report.suggestions[0].sourceGapBps).toBe(-5000);
  });

  it('returns no suggestions when there is no source or no eligible target, and ignores non-RUNNING DB campaigns', () => {
    const onlySource = run({
      campaigns: [campaign({ id: 's1', code: 'SRC' })],
      groups: [g('s1', 'SPEND', 1, 3_000_000n)],
    });
    expect(onlySource.suggestions).toEqual([]);

    const onlyTarget = run({
      campaigns: [campaign({ id: 't1', code: 'TGT' })],
      groups: [g('t1', 'SPEND', 1, 5_000_000n), g('t1', 'CONVERTED', 1, 12_000_000n)],
    });
    expect(onlyTarget.suggestions).toEqual([]);

    const pausedSource = run({
      campaigns: [
        campaign({ id: 's1', code: 'SRC', status: 'PAUSED' }),
        campaign({ id: 't1', code: 'TGT' }),
      ],
      groups: [
        g('s1', 'SPEND', 1, 3_000_000n),
        g('t1', 'SPEND', 1, 5_000_000n),
        g('t1', 'CONVERTED', 1, 12_000_000n),
      ],
    });
    expect(pausedSource.suggestions).toEqual([]);
  });

  it('caps suggestions at 10 ordered by source slack desc then code asc', () => {
    const campaigns = Array.from({ length: 12 }, (_, index) =>
      campaign({
        id: `s${index}`,
        code: `SRC-${String(index + 1).padStart(2, '0')}`,
        budgetVnd: BigInt(12 - index) * 1_000_000n,
      }),
    );
    campaigns.push(
      campaign({
        id: 'target',
        code: 'TGT',
        budgetVnd: 1_000_000_000n,
      }),
    );
    const report = run({
      campaigns,
      groups: [g('target', 'SPEND', 1, 500_000_000n), g('target', 'CONVERTED', 1, 2_000_000_000n)],
    });
    expect(report.suggestions).toHaveLength(10);
    expect(report.suggestions.map((suggestion) => suggestion.fromCode)).toEqual([
      'SRC-01',
      'SRC-02',
      'SRC-03',
      'SRC-04',
      'SRC-05',
      'SRC-06',
      'SRC-07',
      'SRC-08',
      'SRC-09',
      'SRC-10',
    ]);
    expect(report.suggestions.map((suggestion) => suggestion.amountVnd)).toEqual([
      '2400000',
      '2200000',
      '2000000',
      '1800000',
      '1600000',
      '1400000',
      '1200000',
      '1000000',
      '800000',
      '600000',
    ]);
    expect(report.suggestions.every((suggestion) => suggestion.toCode === 'TGT')).toBe(true);
  });
});

describe('computeMarketingPacing — 14-day daily series', () => {
  it('zero-fills 14 UTC days ending at asOf date inclusive and ignores out-of-window events', () => {
    const report = run({
      dailyEvents: [
        { type: 'SPEND', valueVnd: 500_000n, createdAt: new Date('2026-06-02T00:00:00.000Z') },
        { type: 'SPEND', valueVnd: 7_777_777n, createdAt: new Date('2026-06-01T23:59:59.999Z') },
        { type: 'SPEND', valueVnd: 1_000_000n, createdAt: new Date('2026-06-15T10:00:00.000Z') },
        { type: 'CONVERTED', valueVnd: 2_500_000n, createdAt: new Date('2026-06-15T11:00:00.000Z') },
        { type: 'CONVERTED', valueVnd: 500_000n, createdAt: new Date('2026-06-15T11:30:00.000Z') },
        { type: 'CONVERTED', valueVnd: 4_000_000n, createdAt: new Date('2026-06-15T11:45:00.000Z') },
        { type: 'SPEND', valueVnd: 9_999_999n, createdAt: new Date('2026-06-15T12:00:00.001Z') },
        { type: 'SENT', valueVnd: 0n, createdAt: new Date('2026-06-15T11:00:00.000Z') },
      ],
    });
    expect(report.dailySeries).toHaveLength(14);
    expect(report.dailySeries[0]).toEqual({ date: '2026-06-02', spendVnd: '500000', attributedValueVnd: '0', conversions: 0 });
    expect(report.dailySeries[1]).toEqual({ date: '2026-06-03', spendVnd: '0', attributedValueVnd: '0', conversions: 0 });
    expect(report.dailySeries[13]).toEqual({
      date: '2026-06-15',
      spendVnd: '1000000',
      attributedValueVnd: '7000000',
      conversions: 3,
    });
    expect(report.dailySeries[12].date).toBe('2026-06-14');
  });

  it('exposes truncation flags when any bounded read hit its cap', () => {
    const report = run({ campaignsTruncated: true, batchesTruncated: true, dailySeriesTruncated: true });
    expect(report.truncated).toBe(true);
    expect(report.truncation).toEqual({ campaigns: true, batches: true, dailySeries: true });
  });
});

describe('MarketingPacingService with Prisma', () => {
  function makeService() {
    const prisma = {
      marketingCampaign: { findMany: jest.fn() },
      marketingEvent: { groupBy: jest.fn(), findMany: jest.fn() },
      $queryRaw: jest.fn(),
    };
    return { prisma, service: new MarketingPacingService(prisma as unknown as PrismaService) };
  }

  function campaignRow(overrides: Record<string, unknown> = {}) {
    return {
      id: 'c1',
      code: 'C1',
      name: 'Campaign 1',
      channel: 'EMAIL',
      objective: 'SALES',
      status: 'RUNNING',
      budgetVnd: 10_000_000n,
      startsAt: RUN_START,
      endsAt: RUN_END,
      ...overrides,
    };
  }

  it('loads bounded queries without N+1 and applies batchCount extras consistently', async () => {
    const { prisma, service } = makeService();
    prisma.marketingCampaign.findMany.mockResolvedValue([campaignRow()]);
    prisma.marketingEvent.groupBy.mockResolvedValue([
      { campaignId: 'c1', type: 'SENT', _count: { _all: 2 }, _sum: { valueVnd: 0n } },
      { campaignId: 'c1', type: 'SPEND', _count: { _all: 1 }, _sum: { valueVnd: 5_000_000n } },
      { campaignId: 'c1', type: 'CONVERTED', _count: { _all: 2 }, _sum: { valueVnd: 12_000_000n } },
    ]);
    prisma.$queryRaw.mockResolvedValue([
      { campaignId: 'c1', type: 'SENT', metadata: { batchCount: 100 } },
      { campaignId: 'c1', type: 'SENT', metadata: { batchCount: 'bad' } },
    ]);
    prisma.marketingEvent.findMany.mockResolvedValue([
      { type: 'SPEND', valueVnd: 1_000_000n, createdAt: new Date('2026-06-15T10:00:00.000Z') },
    ]);

    const report = await service.pacing(AS_OF);

    expect(report.asOf).toBe('2026-06-15T12:00:00.000Z');
    expect(report.truncated).toBe(false);
    expect(report.campaigns).toHaveLength(1);
    expect(report.campaigns[0].funnel.sent).toBe(101);
    expect(report.campaigns[0].spendVnd).toBe('5000000');
    expect(report.campaigns[0].attributedValueVnd).toBe('12000000');
    expect(report.campaigns[0].roas).toBe(2.4);
    expect(report.dailySeries[13]).toMatchObject({ date: '2026-06-15', spendVnd: '1000000' });
    expect(Object.keys(report.definitions)).toContain('pacing');

    expect(prisma.marketingCampaign.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.marketingCampaign.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        take: PACING_CAMPAIGN_CAP + 1,
        orderBy: [{ startsAt: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      }),
    );
    expect(prisma.marketingEvent.groupBy).toHaveBeenCalledTimes(1);
    expect(prisma.marketingEvent.groupBy).toHaveBeenCalledWith({
      by: ['campaignId', 'type'],
      where: { campaignId: { in: ['c1'] }, createdAt: { lte: AS_OF } },
      _count: { _all: true },
      _sum: { valueVnd: true },
    });
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    expect(prisma.marketingEvent.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.marketingEvent.findMany).toHaveBeenCalledWith({
      where: {
        createdAt: { gte: new Date('2026-06-02T00:00:00.000Z'), lte: AS_OF },
      },
      select: { type: true, valueVnd: true, createdAt: true },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 10_001,
    });
  });

  it('short-circuits aggregation queries when there are no campaigns but still zero-fills the daily series', async () => {
    const { prisma, service } = makeService();
    prisma.marketingCampaign.findMany.mockResolvedValue([]);
    prisma.marketingEvent.findMany.mockResolvedValue([]);

    const report = await service.pacing(AS_OF);

    expect(prisma.marketingEvent.groupBy).not.toHaveBeenCalled();
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
    expect(prisma.marketingEvent.findMany).toHaveBeenCalledTimes(1);
    expect(report.campaigns).toEqual([]);
    expect(report.summary.totalCampaigns).toBe(0);
    expect(report.summary.blendedRoas).toBeNull();
    expect(report.dailySeries).toHaveLength(14);
    expect(report.dailySeries.every((point) => point.spendVnd === '0' && point.conversions === 0)).toBe(true);
  });

  it('caps campaigns at 500 and flags truncation deterministically', async () => {
    const { prisma, service } = makeService();
    const rows = Array.from({ length: PACING_CAMPAIGN_CAP + 1 }, (_, index) =>
      campaignRow({ id: `c${index}`, code: `C${index}` }),
    );
    prisma.marketingCampaign.findMany.mockResolvedValue(rows);
    prisma.marketingEvent.groupBy.mockResolvedValue([]);
    prisma.$queryRaw.mockResolvedValue([]);
    prisma.marketingEvent.findMany.mockResolvedValue([]);

    const report = await service.pacing(AS_OF);
    expect(report.campaigns).toHaveLength(PACING_CAMPAIGN_CAP);
    expect(report.summary.totalCampaigns).toBe(PACING_CAMPAIGN_CAP);
    expect(report.truncated).toBe(true);
    expect(report.truncation).toEqual({ campaigns: true, batches: false, dailySeries: false });
  });

  it('flags batch-row and daily-series caps when the bounded reads overflow', async () => {
    const { prisma, service } = makeService();
    prisma.marketingCampaign.findMany.mockResolvedValue([campaignRow()]);
    prisma.marketingEvent.groupBy.mockResolvedValue([]);
    prisma.$queryRaw.mockResolvedValue(
      Array.from({ length: 5_001 }, () => ({ campaignId: 'c1', type: 'SENT', metadata: { batchCount: 1 } })),
    );
    prisma.marketingEvent.findMany.mockResolvedValue(
      Array.from({ length: 10_001 }, () => ({
        type: 'SPEND',
        valueVnd: 1n,
        createdAt: new Date('2026-06-15T10:00:00.000Z'),
      })),
    );

    const report = await service.pacing(AS_OF);
    expect(report.truncated).toBe(true);
    expect(report.truncation).toEqual({ campaigns: false, batches: true, dailySeries: true });
    expect(report.dailySeries[13].spendVnd).toBe('10000');
  });

  it('rejects an invalid asOf Date passed directly', async () => {
    const { service } = makeService();
    await expect(service.pacing(new Date('invalid'))).rejects.toThrow(BadRequestException);
  });
});

describe('marketing pacing CSV', () => {
  it('escapes RFC-4180 cells and neutralizes spreadsheet formula prefixes', () => {
    expect(csvCell('=1+1')).toBe("'=1+1");
    expect(csvCell('+SUM(A1)')).toBe("'+SUM(A1)");
    expect(csvCell('-10')).toBe("'-10");
    expect(csvCell('@cmd')).toBe("'@cmd");
    expect(csvCell('\t=cmd')).toBe("'\t=cmd");
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('a"b')).toBe('"a""b"');
    expect(csvCell('a\nb')).toBe('"a\nb"');
    expect(csvCell(null)).toBe('');
    expect(csvCell(0)).toBe('0');
    expect(csvCell(123n)).toBe('123');
  });

  it('builds sectioned summary, campaign, alert, suggestion and daily-series rows safely', () => {
    const report: MarketingPacingReport = run({
      campaigns: [
        campaign({ id: 's1', code: 'CSV-1', name: '=SUM(A1),"x"' }),
        campaign({
          id: 't1',
          code: 'TGT-1',
          name: 'Target, "ok"',
        }),
      ],
      groups: [
        g('t1', 'SPEND', 1, 5_000_000n),
        g('t1', 'CONVERTED', 1, 12_000_000n),
      ],
    });
    const csv = buildMarketingPacingCsv(report);
    const lines = csv.split('\n');

    expect(lines[0]).toBe('section:summary');
    expect(csv).toContain('section:campaigns');
    expect(csv).toContain('section:alerts');
    expect(csv).toContain('section:suggestions');
    expect(csv).toContain('section:daily_series');
    expect(csv).toContain('funnel_sent');
    expect(csv).toContain("'=SUM(A1)");
    expect(csv).toContain('"\'=SUM(A1),""x"""');
    expect(csv).toContain('"Target, ""ok"""');
    expect(csv).toContain('CSV-1');
    expect(csv).toContain('NO_SPEND');
    expect(csv).toContain('TGT-1');
    expect(csv).toContain('2026-06-15');

    // No raw cell (header or data) may begin with a formula trigger.
    for (const line of lines) {
      expect(line).not.toMatch(/(^|,)[=+\-@]/);
    }
    // Negative pacing delta is preserved but neutralized.
    expect(csv).toContain("'-5000000");
  });
});
