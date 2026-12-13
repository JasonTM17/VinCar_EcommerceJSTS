import { BadRequestException, ForbiddenException } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';

import { FinanceInsightsController } from './insights.controller';
import { FinanceInsightsService, financeInsightsCsv, type FinanceInsights } from './insights.service';

const ADMIN = { sub: 'u-admin', email: 'admin@autonova.vn', role: 'ADMIN' };
const CUSTOMER = { sub: 'u-customer', email: 'customer@autonova.vn', role: 'CUSTOMER' };

interface MockData {
  orderStatusGroups?: unknown[];
  paymentGroups?: unknown[];
  refundStatusGroups?: unknown[];
  refundOutstanding?: unknown;
  payoutStatusGroups?: unknown[];
  payoutPendingOutstanding?: unknown;
  payoutApprovedOutstanding?: unknown;
  ledgerGroups?: unknown[];
  campaignGroups?: unknown[];
  campaignRows?: unknown[];
  referralGroups?: unknown[];
  tradeInStatusGroups?: unknown[];
  tradeInCreditAggregate?: unknown;
  vehicleRows?: unknown[];
  batteryRows?: unknown[];
  couponRows?: unknown[];
}

function outstandingAggregate(amountVnd: bigint | null = null, count = 0, createdAt: Date | null = null) {
  return {
    _count: { _all: count },
    _sum: { amountVnd },
    _min: { createdAt },
  };
}

/**
 * Fully aggregate-shaped Prisma double. It deliberately exposes no findMany on
 * the money tables: the report must be computable from GROUP BY/aggregate/raw
 * aggregate rows alone, never from a capped row scan.
 */
function makePrisma(data: MockData = {}) {
  return {
    order: {
      groupBy: jest.fn().mockImplementation(async (args: { by: string[] }) =>
        args.by.includes('campaignCode') ? (data.campaignGroups ?? []) : (data.orderStatusGroups ?? []),
      ),
      aggregate: jest.fn().mockResolvedValue(
        data.tradeInCreditAggregate ?? {
          _count: { _all: 0 },
          _sum: { tradeInCreditVnd: null },
        },
      ),
    },
    payment: { groupBy: jest.fn().mockResolvedValue(data.paymentGroups ?? []) },
    refund: {
      groupBy: jest.fn().mockResolvedValue(data.refundStatusGroups ?? []),
      aggregate: jest.fn().mockResolvedValue(data.refundOutstanding ?? outstandingAggregate()),
    },
    payout: {
      groupBy: jest.fn().mockResolvedValue(data.payoutStatusGroups ?? []),
      aggregate: jest.fn().mockImplementation(async (args: { where: { status: string } }) =>
        args.where.status === 'PENDING'
          ? (data.payoutPendingOutstanding ?? outstandingAggregate())
          : (data.payoutApprovedOutstanding ?? outstandingAggregate()),
      ),
    },
    ledgerEntry: { groupBy: jest.fn().mockResolvedValue(data.ledgerGroups ?? []) },
    referral: { groupBy: jest.fn().mockResolvedValue(data.referralGroups ?? []) },
    tradeInRequest: { groupBy: jest.fn().mockResolvedValue(data.tradeInStatusGroups ?? []) },
    marketingCampaign: { findMany: jest.fn().mockResolvedValue(data.campaignRows ?? []) },
    $queryRaw: jest.fn().mockImplementation(async (strings: TemplateStringsArray) => {
      const sql = strings.join('');
      if (sql.includes('snapshot')) return data.vehicleRows ?? [];
      if (sql.includes('batteryMode')) return data.batteryRows ?? [];
      if (sql.includes('CouponRedemption')) return data.couponRows ?? [];
      return [];
    }),
  } as unknown as PrismaService;
}

function makeScenarioPrisma() {
  return makePrisma({
    orderStatusGroups: [
      { status: 'CANCELLED', _count: { _all: 1 }, _sum: { amountVnd: 2_000_000n } },
      { status: 'DELIVERED', _count: { _all: 2 }, _sum: { amountVnd: 1_500_000n } },
      { status: 'DEPOSIT_PAID', _count: { _all: 1 }, _sum: { amountVnd: 500_000n } },
    ],
    paymentGroups: [
      { provider: 'mock', status: 'SUCCEEDED', _count: { _all: 2 }, _sum: { amountVnd: 900_000n } },
      { provider: 'mock', status: 'REFUNDED', _count: { _all: 1 }, _sum: { amountVnd: 100_000n } },
      { provider: 'vnpay', status: 'CREATED', _count: { _all: 1 }, _sum: { amountVnd: 50_000n } },
    ],
    refundStatusGroups: [
      { status: 'REQUESTED', _count: { _all: 1 }, _sum: { amountVnd: 80_000n } },
      { status: 'PROCESSED', _count: { _all: 2 }, _sum: { amountVnd: 120_000n } },
    ],
    refundOutstanding: outstandingAggregate(80_000n, 1, new Date('2025-01-03T00:00:00.000Z')),
    payoutStatusGroups: [
      { status: 'PAID', _count: { _all: 2 }, _sum: { amountVnd: 600_000n } },
      { status: 'PENDING', _count: { _all: 1 }, _sum: { amountVnd: 200_000n } },
    ],
    payoutPendingOutstanding: outstandingAggregate(200_000n, 1, new Date('2025-01-04T00:00:00.000Z')),
    payoutApprovedOutstanding: outstandingAggregate(300_000n, 1, new Date('2025-01-05T00:00:00.000Z')),
    ledgerGroups: [
      { type: 'COMMISSION_ACCRUAL', direction: 'CREDIT', _count: { _all: 2 }, _sum: { amountVnd: 700_000n } },
      { type: 'PAYOUT', direction: 'DEBIT', _count: { _all: 1 }, _sum: { amountVnd: 400_000n } },
    ],
    campaignGroups: [
      {
        campaignCode: 'TET2025',
        _count: { _all: 2 },
        _sum: { amountVnd: 1_000_000n, discountVnd: 100_000n, commissionVnd: 80_000n },
      },
    ],
    campaignRows: [{ code: 'TET2025', name: 'Chiến dịch Tết', channel: 'SOCIAL' }],
    referralGroups: [{ status: 'QUALIFIED', _count: { _all: 2 }, _sum: { rewardVnd: 2_000_000n } }],
    tradeInStatusGroups: [{ status: 'ACCEPTED', _count: { _all: 1 }, _sum: { offerVnd: 150_000n } }],
    tradeInCreditAggregate: { _count: { _all: 1 }, _sum: { tradeInCreditVnd: 150_000n } },
    vehicleRows: [
      {
        modelName: 'LV-5 SUV',
        trimName: 'Luxury',
        orders: 1,
        gmvVnd: 700_000n,
        netRevenueVnd: 650_000n,
        commissionVnd: 30_000n,
      },
      {
        modelName: 'LV-5 SUV',
        trimName: 'Standard',
        orders: 1,
        gmvVnd: 300_000n,
        netRevenueVnd: 280_000n,
        commissionVnd: 10_000n,
      },
      {
        modelName: 'LV-7 MPV',
        trimName: 'Prestige',
        orders: 1,
        gmvVnd: 500_000n,
        netRevenueVnd: 490_000n,
        commissionVnd: 20_000n,
      },
    ],
    batteryRows: [
      { mode: 'PURCHASE', orders: 2, gmvVnd: 1_200_000n, netRevenueVnd: 1_100_000n },
      { mode: 'RENTAL', orders: 1, gmvVnd: 300_000n, netRevenueVnd: 300_000n },
    ],
    couponRows: [
      {
        couponId: 'cp1',
        code: 'SALE10',
        name: 'Giảm 10%',
        redemptions: 2,
        discountVnd: 100_000n,
        gmvVnd: 1_000_000n,
        netRevenueVnd: 900_000n,
      },
    ],
  });
}

describe('FinanceInsightsService', () => {
  it('builds cross-dimension finance detail from server-side aggregates with exact bigint money strings', async () => {
    const prisma = makeScenarioPrisma();
    const service = new FinanceInsightsService(prisma);

    const result = await service.insights({ from: '2025-01-01T00:00:00.000Z', to: '2025-02-01T00:00:00.000Z' });

    expect(result.from).toBe('2025-01-01T00:00:00.000Z');
    expect(result.to).toBe('2025-02-01T00:00:00.000Z');
    expect(result.ordersByStatus).toEqual([
      { status: 'CANCELLED', orders: 1, amountVnd: '2000000' },
      { status: 'DELIVERED', orders: 2, amountVnd: '1500000' },
      { status: 'DEPOSIT_PAID', orders: 1, amountVnd: '500000' },
    ]);
    expect(result.paymentProviders).toEqual([
      { provider: 'mock', payments: 3, amountVnd: '1000000', succeededVnd: '900000', refundedVnd: '100000' },
      { provider: 'vnpay', payments: 1, amountVnd: '50000', succeededVnd: '0', refundedVnd: '0' },
    ]);
    expect(result.paymentStatuses[0]).toEqual({ provider: 'mock', status: 'SUCCEEDED', payments: 2, amountVnd: '900000' });
    expect(result.refundQueue).toEqual({
      requestedCount: 1,
      requestedVnd: '80000',
      oldestRequestedAt: '2025-01-03T00:00:00.000Z',
    });
    expect(result.payoutQueue).toEqual({
      pendingCount: 1,
      pendingVnd: '200000',
      oldestPendingAt: '2025-01-04T00:00:00.000Z',
      approvedCount: 1,
      approvedVnd: '300000',
      oldestApprovedAt: '2025-01-05T00:00:00.000Z',
    });
    expect(result.ledgerNetVnd).toBe('300000');
    expect(result.campaigns).toEqual([
      {
        campaignCode: 'TET2025',
        campaignName: 'Chiến dịch Tết',
        channel: 'SOCIAL',
        orders: 2,
        gmvVnd: '1000000',
        netRevenueVnd: '900000',
        commissionVnd: '80000',
      },
    ]);
    expect(result.vehicleModels).toEqual([
      { modelName: 'LV-5 SUV', orders: 2, gmvVnd: '1000000', netRevenueVnd: '930000', commissionVnd: '40000' },
      { modelName: 'LV-7 MPV', orders: 1, gmvVnd: '500000', netRevenueVnd: '490000', commissionVnd: '20000' },
    ]);
    expect(result.vehicleTrims.map((row) => `${row.modelName}/${row.trimName}`)).toEqual([
      'LV-5 SUV/Luxury',
      'LV-7 MPV/Prestige',
      'LV-5 SUV/Standard',
    ]);
    expect(result.batteryModes).toEqual([
      { mode: 'PURCHASE', orders: 2, gmvVnd: '1200000', netRevenueVnd: '1100000' },
      { mode: 'RENTAL', orders: 1, gmvVnd: '300000', netRevenueVnd: '300000' },
    ]);
    expect(result.coupons[0]).toEqual({
      couponId: 'cp1',
      code: 'SALE10',
      name: 'Giảm 10%',
      redemptions: 2,
      discountVnd: '100000',
      gmvVnd: '1000000',
      netRevenueVnd: '900000',
    });
    expect(result.referrals).toEqual([{ status: 'QUALIFIED', count: 2, rewardVnd: '2000000' }]);
    expect(result.tradeIn).toEqual({
      creditedOrders: 1,
      creditVnd: '150000',
      requestsByStatus: [{ status: 'ACCEPTED', count: 1, amountVnd: '150000' }],
    });

    // Money tables are aggregate-only in this double; a row-scanning regression
    // would throw before producing any of the assertions above.
    expect((prisma.order as never as Record<string, unknown>).findMany).toBeUndefined();
    expect((prisma.payment as never as Record<string, unknown>).findMany).toBeUndefined();
    expect((prisma.refund as never as Record<string, unknown>).findMany).toBeUndefined();
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(3);
  });

  it('returns explicit empty sections and zero queues for an empty window', async () => {
    const service = new FinanceInsightsService(makePrisma());

    const result = await service.insights({ from: '2025-01-01T00:00:00.000Z', to: '2025-01-10T00:00:00.000Z' });

    expect(result.ordersByStatus).toEqual([]);
    expect(result.paymentProviders).toEqual([]);
    expect(result.vehicleModels).toEqual([]);
    expect(result.coupons).toEqual([]);
    expect(result.ledgerNetVnd).toBe('0');
    expect(result.refundQueue).toEqual({ requestedCount: 0, requestedVnd: '0', oldestRequestedAt: null });
    expect(result.payoutQueue).toEqual({
      pendingCount: 0,
      pendingVnd: '0',
      oldestPendingAt: null,
      approvedCount: 0,
      approvedVnd: '0',
      oldestApprovedAt: null,
    });
    expect(result.tradeIn).toEqual({ creditedOrders: 0, creditVnd: '0', requestsByStatus: [] });
  });

  it('rejects invalid windows before any query runs', async () => {
    const prisma = makePrisma();
    const service = new FinanceInsightsService(prisma);

    await expect(service.insights({ from: 'not-a-date', to: '2025-02-01T00:00:00.000Z' })).rejects.toThrow(
      BadRequestException,
    );
    await expect(service.insights({ from: '2025-02-01T00:00:00.000Z', to: '2025-01-01T00:00:00.000Z' })).rejects.toThrow(
      'from must be before to',
    );
    await expect(service.insights({ from: '2024-01-01T00:00:00.000Z', to: '2025-06-01T00:00:00.000Z' })).rejects.toThrow(
      'window must be at most 365 days',
    );
    expect(prisma.order.groupBy).not.toHaveBeenCalled();
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });
});

function emptyInsights(): FinanceInsights {
  return {
    from: '2025-01-01T00:00:00.000Z',
    to: '2025-02-01T00:00:00.000Z',
    ordersByStatus: [],
    paymentProviders: [],
    paymentStatuses: [],
    refundsByStatus: [],
    refundQueue: { requestedCount: 0, requestedVnd: '0', oldestRequestedAt: null },
    payoutsByStatus: [],
    payoutQueue: {
      pendingCount: 0,
      pendingVnd: '0',
      oldestPendingAt: null,
      approvedCount: 0,
      approvedVnd: '0',
      oldestApprovedAt: null,
    },
    ledgerEntries: [],
    ledgerNetVnd: '0',
    coupons: [],
    campaigns: [],
    referrals: [],
    vehicleModels: [],
    vehicleTrims: [],
    batteryModes: [],
    tradeIn: { creditedOrders: 0, creditVnd: '0', requestsByStatus: [] },
  };
}

describe('financeInsightsCsv', () => {
  it('emits long-format rows and escapes commas, quotes and spreadsheet formulas', () => {
    const insights = emptyInsights();
    insights.coupons = [
      {
        couponId: 'cp,in',
        code: 'SALE,2025',
        name: '=HYPERLINK("https://evil","x")',
        redemptions: 1,
        discountVnd: '1000',
        gmvVnd: '2000',
        netRevenueVnd: '1000',
      },
    ];
    insights.vehicleModels = [
      { modelName: 'LV-5 "SUV"', orders: 1, gmvVnd: '2000', netRevenueVnd: '1800', commissionVnd: '100' },
    ];

    const csv = financeInsightsCsv(insights);

    expect(csv.split('\n')[0]).toBe('section,group,key,status,count,amount_vnd,gmv_vnd,net_revenue_vnd,commission_vnd,extra');
    expect(csv).toContain('coupon,"SALE,2025","\'=HYPERLINK(""https://evil"",""x"")",,1,1000,2000,1000,,"cp,in"');
    expect(csv).toContain('vehicle_model,model,"LV-5 ""SUV""",,1,,2000,1800,100');
    expect(csv).toContain('trade_in_credit,trade_in,applied_credit,,0,0');
  });
});

describe('FinanceInsightsController', () => {
  it('is admin-only: non-admin callers are rejected before the service runs', () => {
    const service = { insights: jest.fn() } as unknown as FinanceInsightsService;
    const controller = new FinanceInsightsController(service);

    expect(() => controller.insights(CUSTOMER, '2025-01-01', '2025-02-01')).toThrow(ForbiddenException);
    expect(() => controller.insights(CUSTOMER, '2025-01-01', '2025-02-01')).toThrow('Admin only');
    expect(service.insights).not.toHaveBeenCalled();
  });

  it('forwards the window for ADMIN and renders the detailed CSV export', async () => {
    const service = { insights: jest.fn().mockResolvedValue(emptyInsights()) } as unknown as FinanceInsightsService & {
      insights: jest.Mock;
    };
    const controller = new FinanceInsightsController(service);

    controller.insights(ADMIN, '2025-01-01', '2025-02-01');
    expect(service.insights).toHaveBeenCalledWith({ from: '2025-01-01', to: '2025-02-01' });

    const csv = await controller.insightsCsv(ADMIN, '2025-01-01', '2025-02-01');
    expect(csv).toContain('section,group,key,status,count,amount_vnd,gmv_vnd,net_revenue_vnd,commission_vnd,extra');
    expect(csv).toContain('trade_in_credit,trade_in,applied_credit,,0,0');
  });
});
