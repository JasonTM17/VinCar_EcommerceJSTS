import { ForbiddenException } from '@nestjs/common';
import { Test } from '@nestjs/testing';

import { AuthGuard } from '../auth/auth.guard';

import { AdjustLedgerDto, CreateCommissionRuleDto, CreatePayoutDto, RejectPayoutDto } from './dto';
import { SettlementController } from './settlement.controller';
import { SettlementService } from './settlement.service';

type User = { sub: string; email: string; role: string };

function userFor(role: string | undefined): User {
  return { sub: 'u-1', email: 'user@example.test', role } as User;
}

const admin: User = { sub: 'admin-1', email: 'admin@example.test', role: 'ADMIN' };

describe('SettlementController', () => {
  const settlement = {
    revenue: jest.fn(),
    listCommissionRules: jest.fn(),
    createCommissionRule: jest.fn(),
    setCommissionRuleStatus: jest.fn(),
    listPayouts: jest.fn(),
    createPayout: jest.fn(),
    approvePayout: jest.fn(),
    payPayout: jest.fn(),
    rejectPayout: jest.fn(),
    adjustLedger: jest.fn(),
    listLedger: jest.fn(),
  };

  let controller: SettlementController;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [SettlementController],
      providers: [{ provide: SettlementService, useValue: settlement }],
    })
      // Handlers are invoked directly so the guard never runs, but Nest still
      // instantiates it at compile time and JwtService is not in this module.
      .overrideGuard(AuthGuard)
      .useValue({ canActivate: () => true })
      .compile();
    controller = module.get(SettlementController);
  });

  beforeEach(() => jest.clearAllMocks());

  const commissionRuleDto: CreateCommissionRuleDto = { dealerId: 'd1', category: 'SUV', rateBps: 250 };
  const payoutDto: CreatePayoutDto = { dealerId: 'd1', periodStart: '2025-01-01', periodEnd: '2025-01-31' };
  const adjustDto: AdjustLedgerDto = { dealerId: 'd1', direction: 'CREDIT', amountVnd: '1000000', note: 'goodwill credit' };
  const rejectBody: RejectPayoutDto = { note: 'duplicate request' };

  // { route, service method it must reach, invocation, service args expected for ADMIN }.
  // The actor-taking methods must receive user.sub for the audit trail: approve/pay/reject
  // as their first argument; the create/adjust mutations as a trailing actorId argument.
  const routes: Array<{
    name: string;
    method: keyof typeof settlement;
    invoke: (user: User) => unknown;
    args: unknown[];
  }> = [
    {
      name: 'revenue',
      method: 'revenue',
      invoke: (user) => controller.revenue(user, '2025-01-01', '2025-12-31'),
      args: [{ from: '2025-01-01', to: '2025-12-31' }],
    },
    {
      name: 'listCommissionRules',
      method: 'listCommissionRules',
      invoke: (user) => controller.listCommissionRules(user),
      args: [],
    },
    {
      name: 'createCommissionRule',
      method: 'createCommissionRule',
      invoke: (user) => controller.createCommissionRule(user, commissionRuleDto),
      args: [commissionRuleDto, 'admin-1'],
    },
    {
      name: 'setCommissionRuleStatus',
      method: 'setCommissionRuleStatus',
      invoke: (user) => controller.setCommissionRuleStatus(user, 'r1', { status: 'DISABLED' }),
      args: ['r1', 'DISABLED', 'admin-1'],
    },
    {
      name: 'listPayouts',
      method: 'listPayouts',
      invoke: (user) => controller.listPayouts(user, 'PENDING'),
      args: ['PENDING'],
    },
    {
      name: 'createPayout',
      method: 'createPayout',
      invoke: (user) => controller.createPayout(user, payoutDto),
      args: [payoutDto, 'admin-1'],
    },
    {
      name: 'approvePayout',
      method: 'approvePayout',
      invoke: (user) => controller.approvePayout(user, 'po1'),
      args: ['admin-1', 'po1'],
    },
    {
      name: 'payPayout',
      method: 'payPayout',
      invoke: (user) => controller.payPayout(user, 'po1'),
      args: ['admin-1', 'po1'],
    },
    {
      name: 'rejectPayout',
      method: 'rejectPayout',
      invoke: (user) => controller.rejectPayout(user, 'po1', rejectBody),
      args: ['admin-1', 'po1', 'duplicate request'],
    },
    {
      name: 'adjustLedger',
      method: 'adjustLedger',
      invoke: (user) => controller.adjustLedger(user, adjustDto),
      args: [adjustDto, 'admin-1'],
    },
    {
      name: 'listLedger',
      method: 'listLedger',
      invoke: (user) => controller.listLedger(user, 'd1', '2', '25'),
      args: ['d1', 2, 25],
    },
  ];

  describe.each(routes)('$name', ({ method, invoke, args }) => {
    it.each(['CUSTOMER', 'SELLER', 'DEALER_MANAGER', undefined])('denies role %s with 403 and never calls the service', (role) => {
      expect(() => invoke(userFor(role))).toThrow(ForbiddenException);
      expect(settlement[method]).not.toHaveBeenCalled();
    });

    it('forwards to the service for ADMIN', () => {
      invoke(admin);
      expect(settlement[method]).toHaveBeenCalledWith(...args);
    });
  });
});

describe('SettlementController listLedger query validation', () => {
  const settlement = { listLedger: jest.fn() };
  let controller: SettlementController;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [SettlementController],
      providers: [{ provide: SettlementService, useValue: settlement }],
    })
      .overrideGuard(AuthGuard)
      .useValue({ canActivate: () => true })
      .compile();
    controller = module.get(SettlementController);
  });

  beforeEach(() => jest.clearAllMocks());

  const admin: User = { sub: 'admin-1', email: 'admin@example.test', role: 'ADMIN' };

  it('passes the documented defaults for an unpaged read', () => {
    controller.listLedger(admin);

    expect(settlement.listLedger).toHaveBeenCalledWith(undefined, 1, 50);
  });

  it('treats a blank dealer filter as no filter instead of a dealer named ""', () => {
    controller.listLedger(admin, '   ');

    expect(settlement.listLedger).toHaveBeenCalledWith(undefined, 1, 50);
  });

  it.each([
    ['0', '25'],
    ['abc', '25'],
    ['1', '0'],
    ['1', '500'],
    ['1.5', '25'],
  ])('rejects page=%s limit=%s with 400 instead of silently rewriting it', (page, limit) => {
    expect(() => controller.listLedger(admin, undefined, page, limit)).toThrow(
      expect.objectContaining({ status: 400 }),
    );
    expect(settlement.listLedger).not.toHaveBeenCalled();
  });
});
