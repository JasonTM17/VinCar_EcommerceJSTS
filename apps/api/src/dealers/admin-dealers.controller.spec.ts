import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

import { PrismaService } from '../prisma/prisma.service';

import { AdminDealersController, CreateDealerDto } from './admin-dealers.controller';
import { AuditService } from '../audit/audit.service';

function makeController() {
  const tx = {
    dealer: {
      create: jest.fn().mockResolvedValue({ id: 'dealer-1', name: 'Showroom Test' }),
      findUnique: jest.fn().mockResolvedValue({ id: 'dealer-1', status: 'ACTIVE', name: 'Showroom Test' }),
      update: jest.fn().mockResolvedValue({ id: 'dealer-1', status: 'INACTIVE' }),
    },
    auditLog: { create: jest.fn().mockResolvedValue({}) },
  };
  const prisma = {
    dealer: { findMany: jest.fn().mockResolvedValue([]) },
    $transaction: jest.fn(async (cb: (arg: unknown) => unknown) => cb(tx)),
  } as unknown as PrismaService;
  const audit = new AuditService(prisma);
  return { controller: new AdminDealersController(prisma, audit), prisma, tx };
}

describe('AdminDealersController authorization', () => {
  const admin = { sub: 'admin-1', role: 'ADMIN' };
  const body = { name: 'Showroom Test', province: 'Ha Noi', city: 'Ha Noi', address: '1 Test', phone: '0900000000' };

  beforeEach(() => jest.clearAllMocks());

  it.each([{ role: 'CUSTOMER' }, { role: 'SELLER' }, { role: 'DEALER_MANAGER' }, {}])(
    'rejects create with 403 for role %s',
    async (user) => {
      const { controller, prisma } = makeController();
      await expect(controller.create(user as never, body)).rejects.toThrow('Admin only');
      expect(prisma.$transaction).not.toHaveBeenCalled();
    },
  );

  it.each([{ role: 'CUSTOMER' }, { role: 'SELLER' }, { role: 'DEALER_MANAGER' }, {}])(
    'rejects setStatus with 403 for role %s',
    async (user) => {
      const { controller, prisma } = makeController();
      await expect(controller.setStatus(user as never, 'dealer-1', { status: 'INACTIVE' })).rejects.toThrow('Admin only');
      expect(prisma.$transaction).not.toHaveBeenCalled();
    },
  );

  it('creates a dealer with the validated fields', async () => {
    const { controller, tx } = makeController();
    const result = await controller.create(admin, body);
    expect(result).toEqual(expect.objectContaining({ id: 'dealer-1' }));
    expect(tx.dealer.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ name: 'Showroom Test', province: 'Ha Noi', city: 'Ha Noi' }),
    });
  });

  it('defaults vrUrl to the dealer\'s native /vr/<id> page when not provided', async () => {
    const { controller, tx } = makeController();
    await controller.create(admin, body);
    expect(tx.dealer.update).toHaveBeenCalledWith({ where: { id: 'dealer-1' }, data: { vrUrl: '/vr/dealer-1' } });
  });

  it('keeps an explicit vrUrl instead of the default', async () => {
    const { controller, tx } = makeController();
    tx.dealer.create.mockResolvedValueOnce({ id: 'dealer-9', name: 'X', vrUrl: 'https://vr.example.com/tour' });
    await controller.create(admin, { ...body, vrUrl: 'https://vr.example.com/tour' });
    expect(tx.dealer.update).not.toHaveBeenCalled();
  });

  it('records DEALER_CREATED with the actor id inside the same transaction', async () => {
    const { controller, tx } = makeController();
    await controller.create(admin, body);
    expect(tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ actorId: 'admin-1', action: 'DEALER_CREATED', resource: 'dealer', resourceId: 'dealer-1' }),
      }),
    );
  });

  it('flips status with a DEALER_STATUS audit row inside the transaction', async () => {
    const { controller, tx } = makeController();
    const result = await controller.setStatus(admin, 'dealer-1', { status: 'INACTIVE' });
    expect(result).toEqual(expect.objectContaining({ status: 'INACTIVE' }));
    expect(tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ actorId: 'admin-1', action: 'DEALER_STATUS', resource: 'dealer', resourceId: 'dealer-1' }),
      }),
    );
  });

  it('404s an unknown dealer without writing anything', async () => {
    const { controller, tx } = makeController();
    tx.dealer.findUnique.mockResolvedValueOnce(null);
    await expect(controller.setStatus(admin, 'missing', { status: 'INACTIVE' })).rejects.toThrow('Dealer not found');
    expect(tx.dealer.update).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it('lists all dealers for admins, capped and ordered', async () => {
    const { controller, prisma } = makeController();
    await controller.list(admin);
    expect(prisma.dealer.findMany).toHaveBeenCalledWith({ orderBy: [{ status: 'asc' }, { name: 'asc' }], take: 500 });
  });

  it('rejects the list for non-admins before touching the database', async () => {
    const { controller, prisma } = makeController();
    expect(() => controller.list({ role: 'DEALER_MANAGER' })).toThrow('Admin only');
    expect(prisma.dealer.findMany).not.toHaveBeenCalled();
  });
});

describe('AdminDealersController update', () => {
  const admin = { sub: 'admin-1', role: 'ADMIN' };

  beforeEach(() => jest.clearAllMocks());

  it.each([{ role: 'CUSTOMER' }, { role: 'SELLER' }, { role: 'DEALER_MANAGER' }, {}])(
    'rejects update with 403 for role %s',
    async (user) => {
      const { controller, prisma } = makeController();
      await expect(controller.update(user as never, 'dealer-1', { vrUrl: '/vr/dealer-1' })).rejects.toThrow('Admin only');
      expect(prisma.$transaction).not.toHaveBeenCalled();
    },
  );

  it('updates only the provided fields', async () => {
    const { controller, tx } = makeController();
    await controller.update(admin, 'dealer-1', { vrUrl: '/vr/dealer-1', phone: '0901111111' });
    expect(tx.dealer.update).toHaveBeenCalledWith({
      where: { id: 'dealer-1' },
      data: { vrUrl: '/vr/dealer-1', phone: '0901111111' },
    });
  });

  it('clears vrUrl to null when an empty string is sent', async () => {
    const { controller, tx } = makeController();
    await controller.update(admin, 'dealer-1', { vrUrl: '' });
    expect(tx.dealer.update).toHaveBeenCalledWith({
      where: { id: 'dealer-1' },
      data: { vrUrl: null },
    });
  });

  it('throws NotFound for a missing dealer', async () => {
    const { controller, tx } = makeController();
    tx.dealer.findUnique.mockResolvedValueOnce(null);
    await expect(controller.update(admin, 'missing', { name: 'X' })).rejects.toThrow('Dealer not found');
    expect(tx.dealer.update).not.toHaveBeenCalled();
  });

  it('records DEALER_UPDATED inside the same transaction', async () => {
    const { controller, tx } = makeController();
    await controller.update(admin, 'dealer-1', { city: 'Hue' });
    expect(tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'DEALER_UPDATED', actorId: 'admin-1', resourceId: 'dealer-1' }),
      }),
    );
  });

  it('audits the before/after values of every changed field', async () => {
    const { controller, tx } = makeController();
    tx.dealer.findUnique.mockResolvedValueOnce({ id: 'dealer-1', status: 'ACTIVE', name: 'Showroom Test', vrUrl: '/vr/dealer-1' });
    await controller.update(admin, 'dealer-1', { vrUrl: 'https://vr.example.com/tour' });
    expect(tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          meta: expect.objectContaining({ changes: { vrUrl: { from: '/vr/dealer-1', to: 'https://vr.example.com/tour' } } }),
        }),
      }),
    );
  });

  it('rejects an empty update body with 400 instead of writing a no-op audit row', async () => {
    const { controller, tx } = makeController();
    await expect(controller.update(admin, 'dealer-1', {})).rejects.toThrow('No fields to update');
    expect(tx.dealer.update).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it('rejects explicit null on a non-nullable field with 400 (never a 500 from Prisma)', async () => {
    const { controller, tx } = makeController();
    await expect(controller.update(admin, 'dealer-1', { name: null as never })).rejects.toThrow('must not be null');
    await expect(controller.update(admin, 'dealer-1', { vrUrl: null as never })).rejects.toThrow('must not be null');
    expect(tx.dealer.update).not.toHaveBeenCalled();
  });

  it('rejects empty-string required fields and non-URL vrUrl schemes', async () => {
    const { controller, tx } = makeController();
    await expect(controller.update(admin, 'dealer-1', { name: '   ' })).rejects.toThrow('must not be empty');
    await expect(controller.update(admin, 'dealer-1', { vrUrl: 'javascript:alert(1)' })).rejects.toThrow('vrUrl');
    await expect(controller.update(admin, 'dealer-1', { vrUrl: '//evil.example.com' })).rejects.toThrow('vrUrl');
    expect(tx.dealer.update).not.toHaveBeenCalled();
  });
});

describe('CreateDealerDto pipe validation (400 before any DB write)', () => {
  it('rejects a missing or empty required field instead of reaching Prisma (500)', async () => {
    for (const body of [{}, { name: 'X' }, { name: '', province: 'Ha Noi', city: 'Ha Noi', address: '1', phone: '0900' }, { name: null }]) {
      const errors = await validate(plainToInstance(CreateDealerDto, body));
      expect(errors.length).toBeGreaterThan(0);
    }
  });

  it('rejects a non-URL vrUrl scheme at the pipe', async () => {
    const errors = await validate(
      plainToInstance(CreateDealerDto, { name: 'X', province: 'p', city: 'c', address: 'a', phone: '0', vrUrl: 'javascript:alert(1)' }),
    );
    expect(errors.some((e) => e.property === 'vrUrl')).toBe(true);
  });

  it('accepts the full valid payload', async () => {
    const errors = await validate(
      plainToInstance(CreateDealerDto, { name: 'X', province: 'p', city: 'c', address: 'a', phone: '0', vrUrl: '/vr/dealer-1' }),
    );
    expect(errors).toHaveLength(0);
  });
});
