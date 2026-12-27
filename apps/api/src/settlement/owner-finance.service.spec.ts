import { BadRequestException, ForbiddenException } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';

import { OwnerFinanceController } from './owner-finance.controller';
import { OWNER_ALERT_THRESHOLDS, OwnerFinanceService, ownerFinanceCsv } from './owner-finance.service';

const FROM = '2025-02-01T00:00:00.000Z';
const TO = '2025-03-01T00:00:00.000Z';

function outstanding(count: number, amountVnd: bigint, oldest: Date) {
  return { _count: { _all: count }, _sum: { amountVnd }, _min: { createdAt: oldest } };
}

function makePrisma(overrides: Record<string, unknown> = {}) {
  let spendCall = 0;
  let referralCall = 0;
  return {
    order: {
      aggregate: jest
        .fn()
        .mockResolvedValueOnce({
          _sum: { amountVnd: 1_000_000n, discountVnd: 100_000n, commissionVnd: 45_000n },
          _count: { _all: 2 },
        })
        .mockResolvedValueOnce({
          _sum: { amountVnd: 500_000n, discountVnd: 0n, commissionVnd: 25_000n },
          _count: { _all: 1 },
        }),
      groupBy: jest.fn().mockImplementation(async (args: { by: string[] }) => {
        if (args.by.includes('dealerId')) {
          return [
            { dealerId: 'dealer-a', _count: { _all: 1 }, _sum: { amountVnd: 700_000n } },
            { dealerId: 'dealer-b', _count: { _all: 1 }, _sum: { amountVnd: 300_000n } },
          ];
        }
        return [
          { status: 'DELIVERED', _count: { _all: 3 } },
          { status: 'CANCELLED', _count: { _all: 1 } },
        ];
      }),
    },
    payment: { aggregate: jest.fn().mockResolvedValue({ _sum: { amountVnd: 120_000n } }) },
    refund: {
      aggregate: jest.fn().mockImplementation(async (args: { where: { status: string } }) =>
        args.where.status === 'PROCESSED'
          ? { _sum: { amountVnd: 10_000n } }
          : outstanding(2, 25_000n, new Date('2025-02-25T00:00:00.000Z')),
      ),
    },
    ledgerEntry: {
      aggregate: jest.fn().mockResolvedValue({ _sum: { amountVnd: 30_000n } }),
      groupBy: jest.fn().mockResolvedValue([
        { direction: 'CREDIT', _sum: { amountVnd: 200_000n } },
        { direction: 'DEBIT', _sum: { amountVnd: 50_000n } },
      ]),
    },
    marketingEvent: {
      aggregate: jest.fn().mockImplementation(async () => {
        spendCall += 1;
        return { _sum: { valueVnd: spendCall === 1 ? 9_000n : 5_000n } };
      }),
      groupBy: jest.fn().mockResolvedValue([
        { campaignId: 'camp-1', type: 'SPEND', _sum: { valueVnd: 12_000n } },
        { campaignId: 'camp-1', type: 'CONVERTED', _sum: { valueVnd: 50_000n } },
      ]),
    },
    referral: {
      aggregate: jest.fn().mockImplementation(async () => {
        referralCall += 1;
        return { _sum: { rewardVnd: referralCall === 1 ? 3_000n : 1_000n } };
      }),
    },
    payout: {
      aggregate: jest.fn().mockImplementation(async (args: { where: { status: string } }) =>
        args.where.status === 'PENDING'
          ? outstanding(1, 40_000n, new Date('2025-01-01T00:00:00.000Z'))
          : outstanding(1, 20_000n, new Date('2025-01-02T00:00:00.000Z')),
      ),
    },
    dealer: { findMany: jest.fn().mockResolvedValue([{ id: 'dealer-a', name: 'Showroom A' }]) },
    marketingCampaign: {
      findMany: jest.fn().mockResolvedValue([
        { id: 'camp-1', code: 'TET', name: 'Chiến dịch Tết', channel: 'EMAIL', status: 'RUNNING', budgetVnd: 10_000n },
      ]),
    },
    $queryRaw: jest.fn().mockImplementation(async (strings: TemplateStringsArray) => {
      const sql = strings.join('');
      if (sql.includes('snapshot')) {
        return [
          { modelName: 'LV-5 SUV', orders: 1, gmvVnd: 600_000n },
          { modelName: 'LV-7 MPV', orders: 1, gmvVnd: 400_000n },
        ];
      }
      if (sql.includes('"MarketingEvent"')) return [{ bucket: '2025-02', totalVnd: 9_000n }];
      if (sql.includes('"Referral"')) return [{ bucket: '2025-02', costVnd: 6_000n }];
      if (sql.includes('"Payment"')) return [{ bucket: '2025-02', totalVnd: 120_000n }];
      if (sql.includes('"Refund"')) return [{ bucket: '2025-02', totalVnd: 10_000n }];
      if (sql.includes('"LedgerEntry"')) return [{ bucket: '2025-02', totalVnd: 30_000n }];
      if (sql.includes('"Order"')) {
        return [
          {
            bucket: '2025-02',
            orders: 2,
            gmvVnd: 1_000_000n,
            netRevenueVnd: 900_000n,
            commissionVnd: 45_000n,
            couponDiscountVnd: 100_000n,
          },
        ];
      }
      return [];
    }),
    ...overrides,
  } as unknown as PrismaService;
}

describe('OwnerFinanceService', () => {
  it('builds accrual P&L, cash flow, obligations, budgets, concentration and alerts from server aggregates', async () => {
    const prisma = makePrisma();
    const service = new OwnerFinanceService(prisma);

    const summary = await service.summary({ from: FROM, to: TO, granularity: 'MONTHLY' });

    expect(summary.from).toBe(FROM);
    expect(summary.to).toBe(TO);
    expect(summary.granularity).toBe('MONTHLY');
    expect(summary.pnl).toEqual({
      orders: 2,
      gmvVnd: '1000000',
      couponDiscountVnd: '100000',
      netRevenueVnd: '900000',
      commissionRevenueVnd: '45000',
      marketingSpendVnd: '9000',
      referralRewardCostVnd: '6000',
      operatingProfitVnd: '30000',
      takeRateBps: 450,
      discountBurdenBps: 1000,
      operatingMarginBps: 6666,
      marketingRatioBps: 2000,
      referralRatioBps: 1333,
      refundRateBps: 833,
      cancelRateBps: 2500,
      avgOrderValueVnd: '500000',
    });
    expect(summary.previous).toEqual({
      orders: 1,
      gmvVnd: '500000',
      netRevenueVnd: '500000',
      commissionRevenueVnd: '25000',
      marketingSpendVnd: '5000',
      referralRewardCostVnd: '2000',
      operatingProfitVnd: '18000',
    });
    expect(summary.deltas).toEqual({
      ordersPct: 100,
      gmvPct: 100,
      netRevenuePct: 80,
      commissionRevenuePct: 80,
      marketingSpendPct: 80,
      referralRewardCostPct: 200,
      operatingProfitPct: 66.66,
    });
    expect(summary.cashFlow).toEqual({
      depositsCollectedVnd: '120000',
      refundsPaidVnd: '10000',
      payoutsPaidVnd: '30000',
      netCashFlowVnd: '80000',
    });
    expect(summary.obligations).toMatchObject({
      dealerPayableVnd: '150000',
      refundsOutstandingVnd: '25000',
      refundsOutstandingCount: 2,
      payoutsPendingVnd: '40000',
      payoutsPendingCount: 1,
      payoutsApprovedVnd: '20000',
      payoutsApprovedCount: 1,
      totalObligationsVnd: '175000',
    });
    expect(summary.breakEven).toEqual({
      totalCostsVnd: '15000',
      breakEvenGmvVnd: '333334',
      coverageBps: 29999,
    });
    expect(summary.campaigns).toEqual([
      {
        id: 'camp-1',
        code: 'TET',
        name: 'Chiến dịch Tết',
        channel: 'EMAIL',
        status: 'RUNNING',
        budgetVnd: '10000',
        spendVnd: '12000',
        remainingVnd: '-2000',
        utilizationBps: 12000,
        attributedValueVnd: '50000',
        roas: 4.16,
        overBudget: true,
      },
    ]);
    expect(summary.concentration).toEqual({
      totalDealerGmvVnd: '1000000',
      totalModelGmvVnd: '1000000',
      topDealerShareBps: 7000,
      top3DealerShareBps: 10000,
      topModelShareBps: 6000,
      hhiDealer: 5800,
      topDealers: [
        { dealerId: 'dealer-a', dealerName: 'Showroom A', orders: 1, gmvVnd: '700000', shareBps: 7000 },
        { dealerId: 'dealer-b', dealerName: 'dealer-b', orders: 1, gmvVnd: '300000', shareBps: 3000 },
      ],
      topModels: [
        { modelName: 'LV-5 SUV', orders: 1, gmvVnd: '600000', shareBps: 6000 },
        { modelName: 'LV-7 MPV', orders: 1, gmvVnd: '400000', shareBps: 4000 },
      ],
    });
    expect(summary.series).toHaveLength(1);
    expect(summary.series[0]).toEqual({
      bucket: '2025-02',
      orders: 2,
      gmvVnd: '1000000',
      netRevenueVnd: '900000',
      commissionVnd: '45000',
      couponDiscountVnd: '100000',
      marketingSpendVnd: '9000',
      referralRewardCostVnd: '6000',
      operatingProfitVnd: '30000',
      depositsVnd: '120000',
      refundsVnd: '10000',
      payoutsVnd: '30000',
    });
    expect(summary.alerts.map((alert) => alert.code).sort()).toEqual([
      'DEALER_CONCENTRATION',
      'HIGH_CANCEL_RATE',
      'HIGH_DISCOUNT_BURDEN',
      'HIGH_REFUND_RATE',
      'MARKETING_OVER_BUDGET',
      'PAYOUT_BACKLOG',
      'REFUND_BACKLOG',
    ]);
    expect(summary.alerts.find((alert) => alert.code === 'MARKETING_OVER_BUDGET')).toMatchObject({
      severity: 'warning',
      count: 1,
      valueVnd: '2000',
    });
    expect(summary.alerts.find((alert) => alert.code === 'REFUND_BACKLOG')).toMatchObject({
      severity: 'warning',
      count: 2,
      valueVnd: '25000',
    });
    expect(summary.alerts.find((alert) => alert.code === 'HIGH_CANCEL_RATE')?.valueBps).toBe(2500);
  });

  it('flags a negative operating profit as critical', async () => {
    const prisma = makePrisma();
    // Current spend spikes above commission revenue: 45k - 60k - 6k = -21k.
    (prisma.marketingEvent.aggregate as jest.Mock)
      .mockReset()
      .mockResolvedValueOnce({ _sum: { valueVnd: 60_000n } })
      .mockResolvedValueOnce({ _sum: { valueVnd: 5_000n } });
    const service = new OwnerFinanceService(prisma);
    const summary = await service.summary({ from: FROM, to: TO, granularity: 'MONTHLY' });
    expect(summary.pnl.operatingProfitVnd).toBe('-21000');
    expect(summary.pnl.operatingMarginBps).toBe(-4666);
    expect(summary.alerts[0]).toMatchObject({ code: 'NEGATIVE_OPERATING_PROFIT', severity: 'critical', valueVnd: '-21000' });
    // Turning from profit into loss is a large negative growth, never hidden.
    expect(summary.deltas.operatingProfitPct).toBe(-216.66);
  });

  it('zero-fills daily buckets over the requested window', async () => {
    const prisma = makePrisma();
    const service = new OwnerFinanceService(prisma);
    const summary = await service.summary({
      from: '2025-02-01T00:00:00.000Z',
      to: '2025-02-04T00:00:00.000Z',
      granularity: 'DAILY',
    });
    expect(summary.series.map((point) => point.bucket)).toEqual(['2025-02-01', '2025-02-02', '2025-02-03']);
    expect(summary.series.every((point) => point.operatingProfitVnd === '0')).toBe(true);
  });

  it('rejects invalid or too-wide windows before any query runs', async () => {
    const prisma = makePrisma();
    const service = new OwnerFinanceService(prisma);
    await expect(service.summary({ from: '2025-03-01', to: '2025-02-01' })).rejects.toThrow(BadRequestException);
    await expect(service.summary({ from: 'not-a-date' })).rejects.toThrow(BadRequestException);
    await expect(
      service.summary({ from: '2024-01-01T00:00:00.000Z', to: '2025-03-01T00:00:00.000Z' }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.summary({ from: '2025-01-01T00:00:00.000Z', to: '2025-06-01T00:00:00.000Z', granularity: 'DAILY' }),
    ).rejects.toThrow(BadRequestException);
    await expect(service.summary({ from: FROM, to: TO, granularity: 'WEEKLY' })).rejects.toThrow(BadRequestException);
    expect(prisma.order.aggregate).not.toHaveBeenCalled();
  });

  it('exposes deterministic alert thresholds', () => {
    expect(OWNER_ALERT_THRESHOLDS).toMatchObject({
      highRefundRateBps: 500,
      highDiscountBurdenBps: 1000,
      highCancelRateBps: 2500,
      dealerConcentrationBps: 5000,
    });
  });
});

describe('ownerFinanceCsv', () => {
  it('emits long-format sections and neutralizes spreadsheet formulas', async () => {
    const prisma = makePrisma();
    const service = new OwnerFinanceService(prisma);
    const summary = await service.summary({ from: FROM, to: TO, granularity: 'MONTHLY' });
    const tampered = {
      ...summary,
      campaigns: [{ ...summary.campaigns[0], name: '=SUM(A1:A2)', code: 'TET' }],
    };
    const csv = ownerFinanceCsv(tampered);
    const lines = csv.split('\n');
    expect(lines[0]).toBe('section,key,label,status,count,amount_vnd,rate_bps,extra');
    expect(csv).toContain('pnl,operating_profit_vnd,Lợi nhuận vận hành ước tính,,,30000,,');
    expect(csv).toContain('cashflow,net_cash_flow_vnd,Dòng tiền thuần trong kỳ,,,80000,,');
    expect(csv).toContain('dealer_concentration,dealer-a,Showroom A,,1,700000,7000,');
    expect(csv).toContain("'=SUM(A1:A2)");
    expect(csv).not.toContain(',=SUM(');
    expect(csv).toContain('alert,HIGH_CANCEL_RATE,warning');
    expect(lines.some((line) => line.startsWith('series,2025-02,'))).toBe(true);
  });
});

describe('OwnerFinanceController', () => {
  const admin = { sub: 'admin-1', email: 'admin@example.test', role: 'ADMIN' };
  const customer = { sub: 'c1', email: 'c@example.test', role: 'CUSTOMER' };
  const manager = { sub: 'm1', email: 'm@example.test', role: 'DEALER_MANAGER' };

  function controllerWith(summaryResult: unknown) {
    const ownerFinance = {
      summary: jest.fn().mockResolvedValue(
        summaryResult ?? {
          from: FROM,
          to: TO,
          granularity: 'MONTHLY',
          asOf: TO,
          pnl: {
            orders: 0,
            gmvVnd: '0',
            couponDiscountVnd: '0',
            netRevenueVnd: '0',
            commissionRevenueVnd: '0',
            marketingSpendVnd: '0',
            referralRewardCostVnd: '0',
            operatingProfitVnd: '0',
            takeRateBps: 0,
            discountBurdenBps: 0,
            operatingMarginBps: 0,
            marketingRatioBps: 0,
            referralRatioBps: 0,
            refundRateBps: 0,
            cancelRateBps: 0,
            avgOrderValueVnd: '0',
          },
          previous: {
            orders: 0,
            gmvVnd: '0',
            netRevenueVnd: '0',
            commissionRevenueVnd: '0',
            marketingSpendVnd: '0',
            referralRewardCostVnd: '0',
            operatingProfitVnd: '0',
          },
          deltas: {
            ordersPct: null,
            gmvPct: null,
            netRevenuePct: null,
            commissionRevenuePct: null,
            marketingSpendPct: null,
            referralRewardCostPct: null,
            operatingProfitPct: null,
          },
          breakEven: { totalCostsVnd: '0', breakEvenGmvVnd: null, coverageBps: null },
          cashFlow: { depositsCollectedVnd: '0', refundsPaidVnd: '0', payoutsPaidVnd: '0', netCashFlowVnd: '0' },
          obligations: {
            asOf: TO,
            dealerPayableVnd: '0',
            refundsOutstandingVnd: '0',
            refundsOutstandingCount: 0,
            oldestRefundRequestedAt: null,
            payoutsPendingVnd: '0',
            payoutsPendingCount: 0,
            oldestPayoutPendingAt: null,
            payoutsApprovedVnd: '0',
            payoutsApprovedCount: 0,
            oldestPayoutApprovedAt: null,
            totalObligationsVnd: '0',
          },
          campaigns: [],
          concentration: {
            totalDealerGmvVnd: '0',
            totalModelGmvVnd: '0',
            topDealerShareBps: 0,
            top3DealerShareBps: 0,
            topModelShareBps: 0,
            hhiDealer: 0,
            topDealers: [],
            topModels: [],
          },
          series: [],
          alerts: [],
        },
      ),
    };
    return { controller: new OwnerFinanceController(ownerFinance as never), ownerFinance };
  }

  it('is admin-only: customers and dealer managers are rejected before the service runs', async () => {
    const { controller, ownerFinance } = controllerWith(null);
    for (const user of [customer, manager]) {
      expect(() => controller.summary(user, FROM, TO, 'MONTHLY')).toThrow(ForbiddenException);
      await expect(controller.summaryCsv(user, FROM, TO, 'MONTHLY')).rejects.toThrow(ForbiddenException);
    }
    expect(ownerFinance.summary).not.toHaveBeenCalled();
  });

  it('forwards the window for ADMIN and renders the CSV export', async () => {
    const { controller, ownerFinance } = controllerWith(null);
    await controller.summary(admin, FROM, TO, 'MONTHLY');
    expect(ownerFinance.summary).toHaveBeenCalledWith({ from: FROM, to: TO, granularity: 'MONTHLY' });
    const csv = await controller.summaryCsv(admin, FROM, TO, 'MONTHLY');
    expect(typeof csv).toBe('string');
    expect(csv.startsWith('\uFEFFsection,key,label,status,count,amount_vnd,rate_bps,extra')).toBe(true);
  });
});
