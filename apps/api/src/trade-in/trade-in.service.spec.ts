import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';

import type { CreateTradeInRequestDto, PatchTradeInRequestDto } from './dto';
import { TradeInModule } from './trade-in.module';
import { TRADE_IN_CREDIT_APPLICATION_MODE, TRADE_IN_CREDIT_EXCESS_POLICY, TRADE_IN_ERRORS, type TradeInStaffAction } from './trade-in.constants';
import { TradeInService } from './trade-in.service';

const CUSTOMER = { sub: 'customer-1', email: 'customer@example.vn', role: 'CUSTOMER' };
const OTHER_CUSTOMER = 'customer-2';
const ADMIN = { sub: 'admin-1', email: 'admin@example.vn', role: 'ADMIN' };
const SELLER = { sub: 'seller-1', email: 'seller@example.vn', role: 'SELLER' };
const MANAGER = { sub: 'manager-1', email: 'manager@example.vn', role: 'DEALER_MANAGER' };

const createInput: CreateTradeInRequestDto = {
  brand: 'Toyota',
  model: 'Vios G',
  year: 2020,
  mileageKm: 45_200,
  plate: '30A-123.45',
  conditionNotes: 'Xe bảo dưỡng định kỳ, không tai nạn.',
  photos: ['https://cdn.example.vn/trade-in/front.webp'],
  dealerId: 'dealer-1',
} as CreateTradeInRequestDto;

function makeService() {
  const tx = {
    dealer: { findUnique: jest.fn() },
    tradeInRequest: {
      findUnique: jest.fn(),
      create: jest.fn(),
      updateMany: jest.fn(),
      findUniqueOrThrow: jest.fn(),
    },
  };
  const prisma = {
    user: { findUnique: jest.fn() },
    tradeInRequest: { findMany: jest.fn().mockResolvedValue([]), count: jest.fn().mockResolvedValue(0) },
    $transaction: jest.fn((callback: (txArg: typeof tx) => unknown) => callback(tx)),
  } as unknown as PrismaService;
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const notifications = { notify: jest.fn().mockResolvedValue({}) };
  const service = new TradeInService(prisma, audit as never, notifications as never);
  return { service, prisma, tx, audit, notifications };
}

function patchInput(action: TradeInStaffAction): PatchTradeInRequestDto {
  if (action === 'ASSIGN_DEALER') return { action, dealerId: 'dealer-2' } as PatchTradeInRequestDto;
  if (action === 'START_REVIEW') return { action } as PatchTradeInRequestDto;
  if (action === 'MAKE_OFFER') return { action, offerVnd: '150000000', offerNote: 'Xe đẹp, đủ điều kiện thu mua.' } as PatchTradeInRequestDto;
  return { action, reason: 'Xe không đủ điều kiện thu mua.' } as PatchTradeInRequestDto;
}

function arrangePatch(
  tx: ReturnType<typeof makeService>['tx'],
  row: { id: string; dealerId: string | null; status: string; userId?: string; brand?: string; model?: string; year?: number } | null = { id: 'trade-1', dealerId: 'dealer-1', status: 'SUBMITTED' },
  claimCount = 1,
) {
  const stored = row ? { userId: CUSTOMER.sub, brand: 'Toyota', model: 'Vios G', year: 2020, ...row } : null;
  tx.tradeInRequest.findUnique.mockResolvedValue(stored);
  tx.tradeInRequest.updateMany.mockResolvedValue({ count: claimCount });
  tx.tradeInRequest.findUniqueOrThrow.mockResolvedValue({ id: row?.id ?? 'missing' });
  tx.dealer.findUnique.mockResolvedValue({ id: 'dealer-2', status: 'ACTIVE' });
  return row;
}

function invalidTransitionCases() {
  const illegal: Record<TradeInStaffAction, string[]> = {
    ASSIGN_DEALER: ['OFFERED', 'ACCEPTED', 'REJECTED', 'CANCELLED'],
    START_REVIEW: ['REVIEWING', 'OFFERED', 'ACCEPTED', 'REJECTED', 'CANCELLED'],
    MAKE_OFFER: ['SUBMITTED', 'OFFERED', 'ACCEPTED', 'REJECTED', 'CANCELLED'],
    REJECT: ['OFFERED', 'ACCEPTED', 'REJECTED', 'CANCELLED'],
  };
  return (Object.entries(illegal) as Array<[TradeInStaffAction, string[]]>).flatMap(([action, statuses]) =>
    statuses.map((status) => ({ action, status, input: patchInput(action) })),
  );
}

describe('TradeInService customer creation and reads', () => {
  it('creates a SUBMITTED request with validated vehicle data, URLs and an audit entry', async () => {
    const { service, tx, audit } = makeService();
    tx.dealer.findUnique.mockResolvedValue({ id: 'dealer-1', status: 'ACTIVE' });
    tx.tradeInRequest.create.mockImplementation(async (args: { data: Record<string, unknown> }) => ({ id: 'trade-1', ...args.data }));

    const created = await service.create(CUSTOMER.sub, createInput);

    expect(tx.dealer.findUnique).toHaveBeenCalledWith({ where: { id: 'dealer-1' }, select: { id: true, status: true } });
    expect(tx.tradeInRequest.create).toHaveBeenCalledTimes(1);
    const args = tx.tradeInRequest.create.mock.calls[0][0];
    expect(args.data).toEqual({
      userId: CUSTOMER.sub,
      dealerId: 'dealer-1',
      brand: 'Toyota',
      model: 'Vios G',
      year: 2020,
      mileageKm: 45_200,
      plate: '30A-123.45',
      conditionNotes: createInput.conditionNotes,
      photos: createInput.photos,
      status: 'SUBMITTED',
    });
    expect(created).toEqual(expect.objectContaining({ id: 'trade-1', status: 'SUBMITTED' }));
    expect(audit.record).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        actorId: CUSTOMER.sub,
        action: 'TRADE_IN_SUBMITTED',
        resource: 'TradeInRequest',
        resourceId: 'trade-1',
        meta: expect.objectContaining({ dealerId: 'dealer-1', photoCount: 1 }),
      }),
    );
  });

  it('defaults optional creation fields without requiring a dealer lookup', async () => {
    const { service, tx } = makeService();
    tx.tradeInRequest.create.mockImplementation(async (args: { data: Record<string, unknown> }) => ({ id: 'trade-1', ...args.data }));
    const minimal = { brand: 'Honda', model: 'City', year: 2019, mileageKm: 0 } as CreateTradeInRequestDto;

    await service.create(CUSTOMER.sub, minimal);

    expect(tx.dealer.findUnique).not.toHaveBeenCalled();
    expect(tx.tradeInRequest.create.mock.calls[0][0].data).toEqual(
      expect.objectContaining({ dealerId: null, plate: null, conditionNotes: null, photos: [], status: 'SUBMITTED' }),
    );
  });

  it.each([null, { id: 'dealer-1', status: 'INACTIVE' }])('rejects a missing or inactive customer-selected dealer before insert', async (dealer) => {
    const { service, tx, audit } = makeService();
    tx.dealer.findUnique.mockResolvedValue(dealer);

    await expect(service.create(CUSTOMER.sub, createInput)).rejects.toThrow(BadRequestException);
    await expect(service.create(CUSTOMER.sub, createInput)).rejects.toThrow(TRADE_IN_ERRORS.dealerInvalid);
    expect(tx.tradeInRequest.create).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('scopes the customer list to the owner and caps it', async () => {
    const { service, prisma } = makeService();
    await service.listForUser(CUSTOMER.sub);
    expect(prisma.tradeInRequest.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: CUSTOMER.sub }, orderBy: { createdAt: 'desc' }, take: 100 }),
    );
  });
});

describe('TradeInService customer cancellation', () => {
  function arrangeOwned(tx: ReturnType<typeof makeService>['tx'], overrides: Record<string, unknown> = {}) {
    const row = { id: 'trade-1', userId: CUSTOMER.sub, status: 'SUBMITTED', ...overrides };
    tx.tradeInRequest.findUnique.mockResolvedValue(row);
    return row;
  }

  it.each(['SUBMITTED', 'REVIEWING'])('cancels a %s request through one atomic owner+state claim and audits it', async (status) => {
    const { service, tx, audit } = makeService();
    arrangeOwned(tx, { status });
    tx.tradeInRequest.updateMany.mockResolvedValue({ count: 1 });
    tx.tradeInRequest.findUniqueOrThrow.mockResolvedValue({ id: 'trade-1', status: 'CANCELLED' });

    const cancelled = await service.cancel(CUSTOMER.sub, 'trade-1');

    expect(tx.tradeInRequest.updateMany).toHaveBeenCalledWith({
      where: { id: 'trade-1', userId: CUSTOMER.sub, status: { in: ['SUBMITTED', 'REVIEWING'] } },
      data: { status: 'CANCELLED' },
    });
    expect(audit.record).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ actorId: CUSTOMER.sub, action: 'TRADE_IN_CANCELLED', resourceId: 'trade-1', meta: { from: status, to: 'CANCELLED' } }),
    );
    expect(cancelled).toEqual(expect.objectContaining({ status: 'CANCELLED' }));
  });

  it('does not expose or mutate another customer request', async () => {
    const { service, tx, audit } = makeService();
    arrangeOwned(tx, { userId: OTHER_CUSTOMER });

    await expect(service.cancel(CUSTOMER.sub, 'trade-1')).rejects.toThrow(ForbiddenException);
    await expect(service.cancel(CUSTOMER.sub, 'trade-1')).rejects.toThrow(TRADE_IN_ERRORS.forbidden);
    expect(tx.tradeInRequest.updateMany).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it.each(['OFFERED', 'ACCEPTED', 'REJECTED', 'CANCELLED'])('rejects cancellation from illegal state %s', async (status) => {
    const { service, tx, audit } = makeService();
    arrangeOwned(tx, { status });

    await expect(service.cancel(CUSTOMER.sub, 'trade-1')).rejects.toThrow(ConflictException);
    await expect(service.cancel(CUSTOMER.sub, 'trade-1')).rejects.toThrow(TRADE_IN_ERRORS.invalidState);
    expect(tx.tradeInRequest.updateMany).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('does not audit or return a row when a concurrent transition wins the cancel claim', async () => {
    const { service, tx, audit } = makeService();
    arrangeOwned(tx);
    tx.tradeInRequest.updateMany.mockResolvedValue({ count: 0 });

    await expect(service.cancel(CUSTOMER.sub, 'trade-1')).rejects.toThrow(TRADE_IN_ERRORS.invalidState);
    expect(audit.record).not.toHaveBeenCalled();
    expect(tx.tradeInRequest.findUniqueOrThrow).not.toHaveBeenCalled();
  });

  it('returns the machine-prefixed Vietnamese 404 for a missing request', async () => {
    const { service, tx } = makeService();
    tx.tradeInRequest.findUnique.mockResolvedValue(null);

    await expect(service.cancel(CUSTOMER.sub, 'missing')).rejects.toThrow(NotFoundException);
    await expect(service.cancel(CUSTOMER.sub, 'missing')).rejects.toThrow(TRADE_IN_ERRORS.notFound);
  });
});

describe('TradeInService customer offer acceptance', () => {
  function arrangeOffer(tx: ReturnType<typeof makeService>['tx'], overrides: Record<string, unknown> = {}) {
    const row = { id: 'trade-1', userId: CUSTOMER.sub, status: 'OFFERED', offerVnd: 150_000_000n, ...overrides };
    tx.tradeInRequest.findUnique.mockResolvedValue(row);
    return row;
  }

  it('accepts only through an atomic OFFERED claim and records the credit scope boundary in audit', async () => {
    const { service, tx, audit } = makeService();
    arrangeOffer(tx);
    tx.tradeInRequest.updateMany.mockResolvedValue({ count: 1 });
    tx.tradeInRequest.findUniqueOrThrow.mockResolvedValue({ id: 'trade-1', status: 'ACCEPTED' });

    const accepted = await service.accept(CUSTOMER.sub, 'trade-1');

    expect(tx.tradeInRequest.updateMany).toHaveBeenCalledWith({
      where: { id: 'trade-1', userId: CUSTOMER.sub, status: 'OFFERED' },
      data: { status: 'ACCEPTED' },
    });
    expect(audit.record).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        actorId: CUSTOMER.sub,
        action: 'TRADE_IN_ACCEPTED',
        resourceId: 'trade-1',
        meta: expect.objectContaining({
          from: 'OFFERED',
          to: 'ACCEPTED',
          offerVnd: '150000000',
          creditApplicationMode: TRADE_IN_CREDIT_APPLICATION_MODE,
          creditExcessPolicy: TRADE_IN_CREDIT_EXCESS_POLICY,
        }),
      }),
    );
    expect(accepted).toEqual(expect.objectContaining({ status: 'ACCEPTED' }));
  });

  it('does not expose or mutate another customer offer', async () => {
    const { service, tx, audit } = makeService();
    arrangeOffer(tx, { userId: OTHER_CUSTOMER });

    await expect(service.accept(CUSTOMER.sub, 'trade-1')).rejects.toThrow(ForbiddenException);
    expect(tx.tradeInRequest.updateMany).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it.each(['SUBMITTED', 'REVIEWING', 'ACCEPTED', 'REJECTED', 'CANCELLED'])('rejects acceptance from illegal state %s', async (status) => {
    const { service, tx, audit } = makeService();
    arrangeOffer(tx, { status });

    await expect(service.accept(CUSTOMER.sub, 'trade-1')).rejects.toThrow(ConflictException);
    await expect(service.accept(CUSTOMER.sub, 'trade-1')).rejects.toThrow(TRADE_IN_ERRORS.invalidState);
    expect(tx.tradeInRequest.updateMany).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it.each([null, 0n, -1n])('fails closed if stored offer data is invalid (%s)', async (offerVnd) => {
    const { service, tx } = makeService();
    arrangeOffer(tx, { offerVnd });

    await expect(service.accept(CUSTOMER.sub, 'trade-1')).rejects.toThrow(TRADE_IN_ERRORS.invalidState);
    expect(tx.tradeInRequest.updateMany).not.toHaveBeenCalled();
  });

  it('does not audit when a concurrent customer/staff transition wins the accept claim', async () => {
    const { service, tx, audit } = makeService();
    arrangeOffer(tx);
    tx.tradeInRequest.updateMany.mockResolvedValue({ count: 0 });

    await expect(service.accept(CUSTOMER.sub, 'trade-1')).rejects.toThrow(TRADE_IN_ERRORS.invalidState);
    expect(audit.record).not.toHaveBeenCalled();
    expect(tx.tradeInRequest.findUniqueOrThrow).not.toHaveBeenCalled();
  });
});

describe('TradeInService admin and seller list scoping', () => {
  it('lists admin requests platform-wide with optional status/dealer filters and no password-bearing user relation', async () => {
    const { service, prisma } = makeService();
    (prisma.tradeInRequest.count as jest.Mock).mockResolvedValue(41);
    const result = await service.listForAdmin(ADMIN, 'OFFERED', 'dealer-1', 2, 20);

    const args = (prisma.tradeInRequest.findMany as jest.Mock).mock.calls[0][0];
    expect(args.where).toEqual({ status: 'OFFERED', dealerId: 'dealer-1' });
    expect(args.take).toBe(20);
    expect(args.skip).toBe(20);
    expect(args.include.user).toEqual({ select: { id: true, email: true, name: true } });
    expect(JSON.stringify(args.include.user)).not.toContain('passwordHash');
    expect(result.meta).toEqual({ page: 2, limit: 20, total: 41, pages: 3 });
  });

  it('bounds untrusted page/limit inputs and defaults to the newest 20', async () => {
    const { service, prisma } = makeService();
    await service.listForAdmin(ADMIN, undefined, undefined, -3, 10_000);

    const args = (prisma.tradeInRequest.findMany as jest.Mock).mock.calls[0][0];
    expect(args.skip).toBe(0);
    expect(args.take).toBe(100);
  });

  it.each(['CUSTOMER', 'SELLER', 'DEALER_MANAGER'])('fails closed for admin list role %s before querying', (role) => {
    const { service, prisma } = makeService();
    expect(() => service.listForAdmin({ ...ADMIN, role })).toThrow(ForbiddenException);
    expect(() => service.listForAdmin({ ...ADMIN, role })).toThrow(TRADE_IN_ERRORS.forbidden);
    expect(prisma.tradeInRequest.findMany).not.toHaveBeenCalled();
  });

  it('pins a seller list to their bound dealer, applies the status filter, and omits customer email', async () => {
    const { service, prisma } = makeService();
    (prisma.user.findUnique as jest.Mock).mockResolvedValue({ dealerId: 'dealer-own' });

    await service.listForDealer(SELLER, 'dealer-other', 'REVIEWING');

    const args = (prisma.tradeInRequest.findMany as jest.Mock).mock.calls[0][0];
    expect(args.where).toEqual({ dealerId: 'dealer-own', status: 'REVIEWING' });
    expect(args.take).toBe(100);
    expect(args.include.user).toEqual({ select: { id: true, name: true } });
    expect(JSON.stringify(args.include.user)).not.toContain('email');
  });

  it('rejects a customer role before reading the dealer-scoped list', async () => {
    const { service, prisma } = makeService();
    await expect(service.listForDealer(CUSTOMER, 'dealer-1')).rejects.toThrow(ForbiddenException);
    expect(prisma.tradeInRequest.findMany).not.toHaveBeenCalled();
  });

  it('rejects a dealer manager naming another dealer before reading the list', async () => {
    const { service, prisma } = makeService();
    (prisma.user.findUnique as jest.Mock).mockResolvedValue({ dealerId: 'dealer-own' });
    await expect(service.listForDealer(MANAGER, 'dealer-other')).rejects.toThrow('Dealer scope mismatch');
    expect(prisma.tradeInRequest.findMany).not.toHaveBeenCalled();
  });
});

describe('TradeInService staff state machine valid transitions', () => {
  it.each([
    ['SUBMITTED', null],
    ['REVIEWING', 'dealer-1'],
  ])('assigns an active dealer from %s with a dealer/state snapshot guard and audit', async (status, previousDealerId) => {
    const { service, tx, audit } = makeService();
    arrangePatch(tx, { id: 'trade-1', dealerId: previousDealerId, status });

    await service.patchForAdmin(ADMIN, 'trade-1', patchInput('ASSIGN_DEALER'));

    expect(tx.dealer.findUnique).toHaveBeenCalledWith({ where: { id: 'dealer-2' }, select: { id: true, status: true } });
    expect(tx.tradeInRequest.updateMany).toHaveBeenCalledWith({
      where: { id: 'trade-1', status: { in: ['SUBMITTED', 'REVIEWING'] }, dealerId: previousDealerId },
      data: { dealerId: 'dealer-2' },
    });
    expect(audit.record).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        actorId: ADMIN.sub,
        action: 'TRADE_IN_DEALER_ASSIGNED',
        resource: 'TradeInRequest',
        resourceId: 'trade-1',
        meta: { dealerId: 'dealer-2', previousDealerId, from: status, to: status },
      }),
    );
    const include = tx.tradeInRequest.findUniqueOrThrow.mock.calls[0][0].include;
    expect(include.user).toEqual({ select: { id: true, email: true, name: true } });
  });

  it('moves an assigned SUBMITTED request to REVIEWING through one conditional update', async () => {
    const { service, tx, audit } = makeService();
    arrangePatch(tx, { id: 'trade-1', dealerId: 'dealer-1', status: 'SUBMITTED' });

    await service.patchForAdmin(ADMIN, 'trade-1', patchInput('START_REVIEW'));

    expect(tx.tradeInRequest.updateMany).toHaveBeenCalledWith({
      where: { id: 'trade-1', status: 'SUBMITTED', dealerId: 'dealer-1' },
      data: { status: 'REVIEWING' },
    });
    expect(audit.record).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ action: 'TRADE_IN_REVIEW_STARTED', meta: { dealerId: 'dealer-1', from: 'SUBMITTED', to: 'REVIEWING' } }),
    );
  });

  it('makes a positive BigInt VND offer from REVIEWING and audits the amount as a decimal string', async () => {
    const { service, tx, audit, notifications } = makeService();
    arrangePatch(tx, { id: 'trade-1', dealerId: 'dealer-1', status: 'REVIEWING' });

    await service.patchForAdmin(ADMIN, 'trade-1', patchInput('MAKE_OFFER'));

    expect(tx.tradeInRequest.updateMany).toHaveBeenCalledWith({
      where: { id: 'trade-1', status: 'REVIEWING', dealerId: 'dealer-1' },
      data: { status: 'OFFERED', offerVnd: 150_000_000n, offerNote: 'Xe đẹp, đủ điều kiện thu mua.', rejectionReason: null },
    });
    expect(audit.record).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        action: 'TRADE_IN_OFFERED',
        meta: expect.objectContaining({
          offerVnd: '150000000',
          creditApplicationMode: TRADE_IN_CREDIT_APPLICATION_MODE,
          creditExcessPolicy: TRADE_IN_CREDIT_EXCESS_POLICY,
        }),
      }),
    );
    expect(notifications.notify).toHaveBeenCalledWith(
      CUSTOMER.sub,
      'TRADE_IN_OFFERED',
      'Đã có báo giá xe cũ',
      'Báo giá thu mua xe Toyota Vios G 2020 là 150.000.000 ₫.',
      '/me?tab=tradein',
      tx,
    );
  });

  it('persists an offer above Number.MAX_SAFE_INTEGER without float rounding', async () => {
    const { service, tx } = makeService();
    arrangePatch(tx, { id: 'trade-1', dealerId: 'dealer-1', status: 'REVIEWING' });
    const exact = '9007199254740993';

    await service.patchForAdmin(ADMIN, 'trade-1', { action: 'MAKE_OFFER', offerVnd: exact } as PatchTradeInRequestDto);

    expect(tx.tradeInRequest.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ offerVnd: 9_007_199_254_740_993n }) }),
    );
  });

  it.each(['SUBMITTED', 'REVIEWING'])('rejects a %s request with a stored trimmed reason and audit', async (status) => {
    const { service, tx, audit, notifications } = makeService();
    arrangePatch(tx, { id: 'trade-1', dealerId: status === 'SUBMITTED' ? null : 'dealer-1', status });
    const input = { ...patchInput('REJECT'), reason: '  Xe không đủ điều kiện thu mua.  ' } as PatchTradeInRequestDto;

    await service.patchForAdmin(ADMIN, 'trade-1', input);

    const expectedDealerId = status === 'SUBMITTED' ? null : 'dealer-1';
    expect(tx.tradeInRequest.updateMany).toHaveBeenCalledWith({
      where: { id: 'trade-1', status: { in: ['SUBMITTED', 'REVIEWING'] }, dealerId: expectedDealerId },
      data: {
        status: 'REJECTED',
        rejectionReason: 'Xe không đủ điều kiện thu mua.',
        offerVnd: null,
        offerNote: null,
      },
    });
    expect(audit.record).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ action: 'TRADE_IN_REJECTED', meta: expect.objectContaining({ reason: 'Xe không đủ điều kiện thu mua.' }) }),
    );
    expect(notifications.notify).toHaveBeenCalledWith(
      CUSTOMER.sub,
      'TRADE_IN_REJECTED',
      'Yêu cầu thu cũ bị từ chối',
      'Yêu cầu thu cũ xe Toyota Vios G 2020 đã bị từ chối.',
      '/me?tab=tradein',
      tx,
    );
  });
});

describe('TradeInService staff state machine invalid transitions and payload rules', () => {
  it.each(invalidTransitionCases())('rejects $action from illegal state $status before mutating or auditing', async ({ input, status }) => {
    const { service, tx, audit } = makeService();
    arrangePatch(tx, { id: 'trade-1', dealerId: 'dealer-1', status });

    await expect(service.patchForAdmin(ADMIN, 'trade-1', input)).rejects.toThrow(ConflictException);
    await expect(service.patchForAdmin(ADMIN, 'trade-1', input)).rejects.toThrow(TRADE_IN_ERRORS.invalidState);
    expect(tx.tradeInRequest.updateMany).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('rejects START_REVIEW while the request is still unassigned', async () => {
    const { service, tx } = makeService();
    arrangePatch(tx, { id: 'trade-1', dealerId: null, status: 'SUBMITTED' });

    await expect(service.patchForAdmin(ADMIN, 'trade-1', patchInput('START_REVIEW'))).rejects.toThrow(TRADE_IN_ERRORS.invalidState);
    expect(tx.tradeInRequest.updateMany).not.toHaveBeenCalled();
  });

  it.each([undefined, 0, -1, 1.5, Number.NaN, '0', '-1', '1.5', 'abc', '150000000 ', '9223372036854775808', '9'.repeat(20)])(
    'rejects MAKE_OFFER offerVnd %s with TRADE_IN_OFFER_INVALID before opening a transaction',
    async (offerVnd) => {
      const { service, prisma } = makeService();
      const input = { action: 'MAKE_OFFER', offerVnd } as PatchTradeInRequestDto;

      await expect(service.patchForAdmin(ADMIN, 'trade-1', input)).rejects.toThrow(BadRequestException);
      await expect(service.patchForAdmin(ADMIN, 'trade-1', input)).rejects.toThrow(TRADE_IN_ERRORS.offerInvalid);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    },
  );

  it('requires a rejection reason before opening a transaction', async () => {
    const { service, prisma } = makeService();
    await expect(service.patchForAdmin(ADMIN, 'trade-1', { action: 'REJECT' } as PatchTradeInRequestDto)).rejects.toThrow(
      TRADE_IN_ERRORS.reasonRequired,
    );
    await expect(service.patchForAdmin(ADMIN, 'trade-1', { action: 'REJECT', reason: '   ' } as PatchTradeInRequestDto)).rejects.toThrow(
      TRADE_IN_ERRORS.reasonRequired,
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it.each([
    { input: { action: 'ASSIGN_DEALER' }, label: 'missing dealer' },
    { input: { action: 'ASSIGN_DEALER', dealerId: 'dealer-2', offerVnd: '1' }, label: 'offer on assignment' },
    { input: { action: 'START_REVIEW', dealerId: 'dealer-2' }, label: 'dealer on review' },
    { input: { action: 'MAKE_OFFER', offerVnd: '150000000', reason: 'no' }, label: 'reason on offer' },
    { input: { action: 'REJECT', reason: 'Không phù hợp', offerNote: 'no' }, label: 'offer note on reject' },
  ])('rejects incompatible patch payload ($label) before opening a transaction', async ({ input }) => {
    const { service, prisma } = makeService();
    await expect(service.patchForAdmin(ADMIN, 'trade-1', input as PatchTradeInRequestDto)).rejects.toThrow(TRADE_IN_ERRORS.actionInvalid);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it.each(['CUSTOMER', 'SELLER', 'DEALER_MANAGER'])('rejects admin patch role %s before validation or transaction', async (role) => {
    const { service, prisma } = makeService();
    await expect(service.patchForAdmin({ ...ADMIN, role }, 'trade-1', patchInput('START_REVIEW'))).rejects.toThrow(TRADE_IN_ERRORS.forbidden);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('returns the machine-prefixed Vietnamese 404 for an unknown staff request', async () => {
    const { service, tx, audit } = makeService();
    arrangePatch(tx, null);

    await expect(service.patchForAdmin(ADMIN, 'missing', patchInput('START_REVIEW'))).rejects.toThrow(NotFoundException);
    await expect(service.patchForAdmin(ADMIN, 'missing', patchInput('START_REVIEW'))).rejects.toThrow(TRADE_IN_ERRORS.notFound);
    expect(tx.tradeInRequest.updateMany).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it.each([
    ['ASSIGN_DEALER', 'SUBMITTED'],
    ['START_REVIEW', 'SUBMITTED'],
    ['MAKE_OFFER', 'REVIEWING'],
    ['REJECT', 'REVIEWING'],
  ] as Array<[TradeInStaffAction, string]>)('does not audit or read back %s when the optimistic claim affects no row', async (action, status) => {
    const { service, tx, audit } = makeService();
    arrangePatch(tx, { id: 'trade-1', dealerId: 'dealer-1', status }, 0);

    await expect(service.patchForAdmin(ADMIN, 'trade-1', patchInput(action))).rejects.toThrow(TRADE_IN_ERRORS.invalidState);
    expect(tx.tradeInRequest.updateMany).toHaveBeenCalledTimes(1);
    expect(audit.record).not.toHaveBeenCalled();
    expect(tx.tradeInRequest.findUniqueOrThrow).not.toHaveBeenCalled();
  });
});

describe('TradeInService dealer-scoped seller transitions', () => {
  it('pins a seller mutation to their bound dealer and returns seller-minimal customer data', async () => {
    const { service, prisma, tx, audit } = makeService();
    (prisma.user.findUnique as jest.Mock).mockResolvedValue({ dealerId: 'dealer-own' });
    arrangePatch(tx, { id: 'trade-1', dealerId: 'dealer-own', status: 'REVIEWING' });

    await service.patchForDealer(SELLER, 'trade-1', patchInput('MAKE_OFFER'), 'dealer-other');

    expect(prisma.user.findUnique).toHaveBeenCalledWith({ where: { id: SELLER.sub }, select: { dealerId: true } });
    expect(tx.tradeInRequest.updateMany).toHaveBeenCalledWith({
      where: { id: 'trade-1', status: 'REVIEWING', dealerId: 'dealer-own' },
      data: expect.objectContaining({ status: 'OFFERED', offerVnd: 150_000_000n }),
    });
    expect(audit.record).toHaveBeenCalledWith(tx, expect.objectContaining({ actorId: SELLER.sub, action: 'TRADE_IN_OFFERED' }));
    const include = tx.tradeInRequest.findUniqueOrThrow.mock.calls[0][0].include;
    expect(include.user).toEqual({ select: { id: true, name: true } });
    expect(JSON.stringify(include.user)).not.toContain('email');
  });

  it('rejects a row outside the seller dealer scope before claiming a transition', async () => {
    const { service, prisma, tx, audit } = makeService();
    (prisma.user.findUnique as jest.Mock).mockResolvedValue({ dealerId: 'dealer-own' });
    arrangePatch(tx, { id: 'trade-1', dealerId: 'dealer-other', status: 'REVIEWING' });

    await expect(service.patchForDealer(SELLER, 'trade-1', patchInput('MAKE_OFFER'))).rejects.toThrow(ForbiddenException);
    await expect(service.patchForDealer(SELLER, 'trade-1', patchInput('MAKE_OFFER'))).rejects.toThrow(TRADE_IN_ERRORS.forbidden);
    expect(tx.tradeInRequest.updateMany).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('forbids dealer-local staff from assigning or reassigning dealer ownership', async () => {
    const { service, prisma } = makeService();
    (prisma.user.findUnique as jest.Mock).mockResolvedValue({ dealerId: 'dealer-own' });

    await expect(service.patchForDealer(SELLER, 'trade-1', patchInput('ASSIGN_DEALER'))).rejects.toThrow(TRADE_IN_ERRORS.forbidden);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects a customer before opening a seller mutation transaction', async () => {
    const { service, prisma, tx } = makeService();
    await expect(service.patchForDealer(CUSTOMER, 'trade-1', patchInput('START_REVIEW'), 'dealer-own')).rejects.toThrow(ForbiddenException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.tradeInRequest.findUnique).not.toHaveBeenCalled();
  });

  it('fails closed for an unbound seller before opening a transaction', async () => {
    const { service, prisma } = makeService();
    (prisma.user.findUnique as jest.Mock).mockResolvedValue({ dealerId: null });

    await expect(service.patchForDealer(SELLER, 'trade-1', patchInput('START_REVIEW'))).rejects.toThrow('Seller has no dealer bound');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects a dealer manager naming another dealer before opening a transaction', async () => {
    const { service, prisma } = makeService();
    (prisma.user.findUnique as jest.Mock).mockResolvedValue({ dealerId: 'dealer-own' });

    await expect(service.patchForDealer(MANAGER, 'trade-1', patchInput('START_REVIEW'), 'dealer-other')).rejects.toThrow('Dealer scope mismatch');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('requires ADMIN using the seller route to name a dealer scope', async () => {
    const { service, prisma } = makeService();
    await expect(service.patchForDealer(ADMIN, 'trade-1', patchInput('START_REVIEW'))).rejects.toThrow('dealerId required');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe('TradeInModule wiring', () => {
  it('exports the module registered in the API application module', () => {
    expect(TradeInModule).toBeDefined();
  });
});
