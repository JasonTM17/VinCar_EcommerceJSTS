import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AdminOnRoadFeeController } from './admin-onroad-fee.controller';
import { AdminOnRoadFeeService } from './admin-onroad-fee.service';

const now = Date.now();

function makeService(existing: Array<Record<string, unknown>> = []) {
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const tx = {
    onRoadFeeRule: {
      findMany: jest.fn().mockResolvedValue(existing),
      create: jest.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'rule-new',
        createdAt: new Date(),
        ...data,
      })),
      findUnique: jest.fn(),
      update: jest.fn(),
    },
  };
  const prisma = {
    onRoadFeeRule: {
      findMany: jest.fn().mockResolvedValue(
        existing.map((row, index) => ({
          id: `rule-${index}`,
          province: 'Ho Chi Minh',
          category: 'ALL',
          feeType: 'REGISTRATION',
          amountVnd: 10_000_000n,
          effectiveFrom: new Date('2025-01-01T00:00:00.000Z'),
          effectiveTo: null,
          createdAt: new Date('2025-01-01T00:00:00.000Z'),
          ...row,
        })),
      ),
    },
    $transaction: jest.fn(async (cb: (t: unknown) => unknown) => cb(tx)),
  };
  return {
    service: new AdminOnRoadFeeService(prisma as unknown as PrismaService, audit as never),
    prisma,
    tx,
    audit,
  };
}

describe('AdminOnRoadFeeService', () => {
  it('creates an effective-dated fee rule with audit inside one transaction', async () => {
    const { service, tx, audit } = makeService([]);
    const created = await service.create(
      {
        province: ' Ho Chi Minh ',
        feeType: 'PLATE',
        amountVnd: '500000',
        effectiveFrom: new Date(now - 86_400_000).toISOString(),
      },
      'admin-1',
    );
    expect(created).toMatchObject({
      id: 'rule-new',
      province: 'Ho Chi Minh',
      category: 'ALL',
      feeType: 'PLATE',
      amountVnd: '500000',
      status: 'ACTIVE',
    });
    expect(tx.onRoadFeeRule.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ province: 'Ho Chi Minh', category: 'ALL', feeType: 'PLATE', amountVnd: 500_000n }),
    });
    expect(audit.record).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        actorId: 'admin-1',
        action: 'ONROAD_FEE_RULE_CREATED',
        resource: 'OnRoadFeeRule',
        resourceId: 'rule-new',
        meta: expect.objectContaining({ province: 'Ho Chi Minh', amountVnd: '500000' }),
      }),
    );
  });

  it('rejects overlapping effective windows for the same province/category/feeType', async () => {
    const { service, tx } = makeService([
      {
        id: 'existing',
        effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
        effectiveTo: new Date('2026-12-31T00:00:00.000Z'),
      },
    ]);
    await expect(
      service.create({
        province: 'Ho Chi Minh',
        feeType: 'REGISTRATION',
        amountVnd: '10000000',
        effectiveFrom: '2026-06-01T00:00:00.000Z',
        effectiveTo: '2027-01-01T00:00:00.000Z',
      }),
    ).rejects.toThrow(ConflictException);
    expect(tx.onRoadFeeRule.create).not.toHaveBeenCalled();
  });

  it('rejects invalid date windows, blank province and malformed amount', async () => {
    const { service } = makeService([]);
    const base = {
      province: 'Ha Noi',
      feeType: 'PLATE' as const,
      amountVnd: '1000000',
      effectiveFrom: '2026-02-01T00:00:00.000Z',
    };
    await expect(service.create({ ...base, effectiveTo: '2026-01-01T00:00:00.000Z' })).rejects.toThrow(BadRequestException);
    await expect(service.create({ ...base, province: '   ' })).rejects.toThrow(BadRequestException);
    await expect(service.create({ ...base, amountVnd: 'abc' })).rejects.toThrow(BadRequestException);
    await expect(service.create({ ...base, amountVnd: '1000000000000000' })).rejects.toThrow(BadRequestException);
  });

  it('updates amount/effectiveTo and audits before/after values; 404s missing rules', async () => {
    const existingRow = {
      id: 'rule-1',
      province: 'Ho Chi Minh',
      category: 'ALL',
      feeType: 'REGISTRATION',
      amountVnd: 10_000_000n,
      effectiveFrom: new Date('2025-01-01T00:00:00.000Z'),
      effectiveTo: null as Date | null,
      createdAt: new Date('2025-01-01T00:00:00.000Z'),
    };
    const { service, tx, audit } = makeService([]);
    // Keep the effectiveTo horizon relative to now so the computed ACTIVE
    // status assertion does not expire as the calendar advances.
    const futureEffectiveTo = new Date(now + 30 * 86_400_000).toISOString();
    tx.onRoadFeeRule.findUnique.mockResolvedValue(existingRow);
    tx.onRoadFeeRule.update.mockResolvedValue({
      ...existingRow,
      amountVnd: 12_000_000n,
      effectiveTo: new Date(futureEffectiveTo),
    });
    const result = await service.update(
      'rule-1',
      { amountVnd: '12000000', effectiveTo: futureEffectiveTo },
      'admin-1',
    );
    expect(result).toMatchObject({ id: 'rule-1', amountVnd: '12000000', status: 'ACTIVE' });
    expect(audit.record).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        action: 'ONROAD_FEE_RULE_UPDATED',
        meta: expect.objectContaining({
          amountVnd: { from: '10000000', to: '12000000' },
        }),
      }),
    );

    tx.onRoadFeeRule.findUnique.mockResolvedValue(null);
    await expect(service.update('missing', { amountVnd: '1' })).rejects.toThrow(NotFoundException);
    await expect(service.update('rule-1', {})).rejects.toThrow(BadRequestException);
  });

  it('lists rules with computed ACTIVE/SCHEDULED/EXPIRED status and string money', async () => {
    const past = new Date(now - 10 * 86_400_000);
    const future = new Date(now + 10 * 86_400_000);
    const { service } = makeService([
      { id: 'a', effectiveFrom: past, effectiveTo: null },
      { id: 'b', effectiveFrom: future, effectiveTo: null },
      { id: 'c', effectiveFrom: new Date(now - 20 * 86_400_000), effectiveTo: past },
    ]);
    const rows = await service.list();
    expect(rows.map((row) => row.status)).toEqual(['ACTIVE', 'SCHEDULED', 'EXPIRED']);
    expect(rows[0].amountVnd).toBe('10000000');
  });
});

describe('AdminOnRoadFeeController', () => {
  const admin = { sub: 'admin-1', email: 'admin@example.test', role: 'ADMIN' };
  const customer = { sub: 'c1', email: 'c@example.test', role: 'CUSTOMER' };
  const manager = { sub: 'm1', email: 'm@example.test', role: 'DEALER_MANAGER' };
  const feeRules = {
    list: jest.fn().mockResolvedValue([]),
    create: jest.fn().mockResolvedValue({ id: 'r1' }),
    update: jest.fn().mockResolvedValue({ id: 'r1' }),
  };
  const controller = new AdminOnRoadFeeController(feeRules as never);

  beforeEach(() => jest.clearAllMocks());

  it('is admin-only for list/create/update', () => {
    const dto = { province: 'Ha Noi', feeType: 'PLATE' as const, amountVnd: '1', effectiveFrom: new Date().toISOString() };
    for (const user of [customer, manager]) {
      expect(() => controller.list(user)).toThrow(ForbiddenException);
      expect(() => controller.create(user, dto)).toThrow(ForbiddenException);
      expect(() => controller.update(user, 'r1', { amountVnd: '2' })).toThrow(ForbiddenException);
    }
    expect(feeRules.list).not.toHaveBeenCalled();
  });

  it('forwards list/create/update with the admin actor', async () => {
    const dto = { province: 'Ha Noi', feeType: 'PLATE' as const, amountVnd: '1', effectiveFrom: new Date().toISOString() };
    await controller.list(admin);
    await controller.create(admin, dto);
    await controller.update(admin, 'r1', { amountVnd: '2' });
    expect(feeRules.list).toHaveBeenCalledTimes(1);
    expect(feeRules.create).toHaveBeenCalledWith(dto, 'admin-1');
    expect(feeRules.update).toHaveBeenCalledWith('r1', { amountVnd: '2' }, 'admin-1');
  });
});
