import { BadRequestException, ForbiddenException, ValidationPipe } from '@nestjs/common';

import { validate } from 'class-validator';

import { PrismaService } from '../prisma/prisma.service';

import { AdminCatalogController, CreateColorDto, CreateOptionDto, CreateTrimDto } from './admin-catalog.controller';
import { AdminCatalogService } from './admin-catalog.service';

describe('AdminCatalogController', () => {
  const create = jest.fn();
  const update = jest.fn();
  const trimCreate = jest.fn();
  const colorCreate = jest.fn();
  const optionCreate = jest.fn();
  const brandFindMany = jest.fn();
  const txApi = {
    vehicleModel: { create, update },
    vehicleTrim: { create: trimCreate },
    exteriorColor: { create: colorCreate },
    trimOption: { create: optionCreate },
  };
  const prisma = {
    ...txApi,
    brand: { findMany: brandFindMany },
    $transaction: jest.fn(async (fn: (tx: unknown) => unknown) => fn(txApi)),
  } as unknown as PrismaService;
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const adminCatalog = new AdminCatalogService(prisma);
  const controller = new AdminCatalogController(prisma, audit as never, adminCatalog);

  beforeEach(() => {
    jest.clearAllMocks();
    create.mockResolvedValue({ id: 'm-new', name: 'LV-9', slug: 'lv-9', category: 'SUV', status: 'DRAFT' });
    update.mockResolvedValue({ id: 'm1', name: 'LV-9', category: 'SUV', status: 'PUBLISHED' });
    trimCreate.mockResolvedValue({ id: 'tr-new', name: 'Plus', basePriceVnd: 900_000_000n });
    colorCreate.mockResolvedValue({ id: 'c-new', name: 'Đỏ', surchargeVnd: 5_000_000n });
    optionCreate.mockResolvedValue({ id: 'o-new', name: 'Sunroof', priceVnd: 20_000_000n });
    brandFindMany.mockResolvedValue([{ id: 'b1', name: 'Lạc Việt EV' }]);
  });

  const modelDto = { brandId: 'b1', name: 'LV-9', slug: 'lv-9', category: 'SUV', seats: 5, powertrain: 'BEV' };

  it('denies non-ADMIN roles on the brand list and reads nothing', async () => {
    for (const role of ['CUSTOMER', 'SELLER', 'DEALER_MANAGER', undefined]) {
      await expect(controller.listBrands({ role: role as string })).rejects.toThrow(ForbiddenException);
    }
    expect(brandFindMany).not.toHaveBeenCalled();
  });

  it('lists brand ids and names for ADMIN in name order', async () => {
    const brands = [{ id: 'b1', name: 'Lạc Việt EV' }];
    brandFindMany.mockResolvedValue(brands);

    await expect(controller.listBrands({ role: 'ADMIN' })).resolves.toBe(brands);
    expect(brandFindMany).toHaveBeenCalledWith({
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
  });

  it('denies non-ADMIN roles on every mutation and writes nothing', () => {
    for (const role of ['CUSTOMER', 'SELLER', 'DEALER_MANAGER']) {
      expect(() => controller.createModel({ sub: 'x', role }, modelDto)).toThrow(ForbiddenException);
      expect(() => controller.updateModel({ sub: 'x', role }, 'm1', { name: 'x' })).toThrow(ForbiddenException);
      expect(() => controller.createTrim({ sub: 'x', role }, 'm1', { name: 't', basePriceVnd: '1', rangeKm: 400 })).toThrow(ForbiddenException);
      expect(() => controller.createColor({ sub: 'x', role }, 't1', { name: 'Đỏ', hex: '#f00', surchargeVnd: '0' })).toThrow(ForbiddenException);
      expect(() => controller.createOption({ sub: 'x', role }, 't1', { name: 'Sunroof', priceVnd: '0' })).toThrow(ForbiddenException);
    }
    expect(create).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    expect(trimCreate).not.toHaveBeenCalled();
    expect(colorCreate).not.toHaveBeenCalled();
    expect(optionCreate).not.toHaveBeenCalled();
  });

  it('creates a model for ADMIN', () => {
    create.mockResolvedValue({ id: 'm1', name: 'LV-9', slug: 'lv-9', category: 'SUV', status: 'DRAFT' });
    controller.createModel({ sub: 'admin-1', role: 'ADMIN' }, modelDto);
    expect(create).toHaveBeenCalledWith({ data: modelDto, include: { brand: true } });
  });

  it('converts trim/colour/option money to BigInt for ADMIN', () => {
    trimCreate.mockResolvedValue({ id: 'tr1', name: 'Plus', basePriceVnd: 900_000_000n });
    colorCreate.mockResolvedValue({ id: 'c1', name: 'Đỏ', surchargeVnd: 5_000_000n });
    optionCreate.mockResolvedValue({ id: 'o1', name: 'Sunroof', priceVnd: 20_000_000n });
    controller.createTrim({ sub: 'admin-1', role: 'ADMIN' }, 'm1', { name: 'Plus', basePriceVnd: '900000000', rangeKm: 420 });
    controller.createColor({ sub: 'admin-1', role: 'ADMIN' }, 't1', { name: 'Đỏ', hex: '#f00', surchargeVnd: '5000000' });
    controller.createOption({ sub: 'admin-1', role: 'ADMIN' }, 't1', { name: 'Sunroof', priceVnd: '20000000' });
    expect(trimCreate).toHaveBeenCalledWith({
      data: { modelId: 'm1', name: 'Plus', basePriceVnd: 900_000_000n, rangeKm: 420, batteryKwh: null },
    });
    expect(colorCreate).toHaveBeenCalledWith({ data: { trimId: 't1', name: 'Đỏ', hex: '#f00', surchargeVnd: 5_000_000n } });
    expect(optionCreate).toHaveBeenCalledWith({ data: { trimId: 't1', name: 'Sunroof', priceVnd: 20_000_000n } });
  });
  it('denies non-ADMIN roles on the admin vehicle list', async () => {
    for (const role of ['CUSTOMER', 'SELLER', 'DEALER_MANAGER', undefined]) {
      await expect(controller.listVehicles({ role: role as string })).rejects.toThrow(ForbiddenException);
    }
  });

  it('lists draft and published vehicles for ADMIN with a bounded take', async () => {
    const findMany = jest.fn().mockResolvedValue([{ id: 'm1', status: 'DRAFT', brand: { name: 'Lạc Việt EV' }, trims: [] }]);
    const count = jest.fn().mockResolvedValue(1);
    (prisma as unknown as { vehicleModel: { findMany: jest.Mock; count: jest.Mock } }).vehicleModel.findMany = findMany;
    (prisma as unknown as { vehicleModel: { findMany: jest.Mock; count: jest.Mock } }).vehicleModel.count = count;
    (txApi as unknown as { vehicleModel: { findMany: jest.Mock; count: jest.Mock } }).vehicleModel.findMany = findMany;
    (txApi as unknown as { vehicleModel: { findMany: jest.Mock; count: jest.Mock } }).vehicleModel.count = count;

    const result = await controller.listVehicles({ role: 'ADMIN' }, 'DRAFT', undefined, '1', '9999');
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { status: 'DRAFT' },
      take: 100, // clamped to the cap, never the raw 9999
      orderBy: { createdAt: 'desc' },
    }));
    expect(result.data).toHaveLength(1);
    expect(result.meta.total).toBe(1);
  });

  it('maps a Prisma P2025 on updateModel to a 404', async () => {
    const { Prisma } = await import('@prisma/client');
    update.mockRejectedValue(new Prisma.PrismaClientKnownRequestError('Record not found', { code: 'P2025', clientVersion: 'test' }));
    await expect(controller.updateModel({ sub: 'admin-1', role: 'ADMIN' }, 'missing', { name: 'x' })).rejects.toThrow('Vehicle not found');
    const { NotFoundException } = await import('@nestjs/common');
    await expect(controller.updateModel({ sub: 'admin-1', role: 'ADMIN' }, 'missing', { name: 'x' })).rejects.toBeInstanceOf(NotFoundException);
  });

  it('writes CATALOG_* audits with the admin actor inside the mutation transaction', async () => {
    create.mockResolvedValue({ id: 'm-new', name: 'LV-9', slug: 'lv-9', category: 'SUV' });
    trimCreate.mockResolvedValue({ id: 'tr-new', name: 'Plus', basePriceVnd: 900_000_000n });
    colorCreate.mockResolvedValue({ id: 'c-new', name: 'Đỏ', surchargeVnd: 5_000_000n });
    optionCreate.mockResolvedValue({ id: 'o-new', name: 'Sunroof', priceVnd: 0n });
    audit.record.mockClear();

    await controller.createModel({ sub: 'admin-1', role: 'ADMIN' }, modelDto);
    await controller.createTrim({ sub: 'admin-1', role: 'ADMIN' }, 'm1', { name: 'Plus', basePriceVnd: '900000000', rangeKm: 420 });
    await controller.createColor({ sub: 'admin-1', role: 'ADMIN' }, 't1', { name: 'Đỏ', hex: '#f00', surchargeVnd: '5000000' });
    await controller.createOption({ sub: 'admin-1', role: 'ADMIN' }, 't1', { name: 'Sunroof', priceVnd: '0' });

    const actions = audit.record.mock.calls.map(([, input]) => (input as { action: string }).action);
    expect(actions).toEqual(['CATALOG_MODEL_CREATED', 'CATALOG_TRIM_CREATED', 'CATALOG_COLOR_CREATED', 'CATALOG_OPTION_CREATED']);
    for (const call of audit.record.mock.calls) {
      expect((call[1] as { actorId: string }).actorId).toBe('admin-1');
    }
    expect(audit.record).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      action: 'CATALOG_TRIM_CREATED', meta: expect.objectContaining({ basePriceVnd: '900000000' }),
    }));
    expect(audit.record).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      action: 'CATALOG_COLOR_CREATED', meta: expect.objectContaining({ surchargeVnd: '5000000' }),
    }));
  });

});

describe('AdminCatalogController money-string DTO validation', () => {
  /** The exact pipe main.ts installs globally: DTO failures surface as a 400 Bad Request. */
  const pipe = new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true });

  async function expectBadRequest(payload: unknown, metatype: new () => object) {
    const error: unknown = await pipe
      .transform(payload, { type: 'body', metatype: metatype as never })
      .then(
        () => null,
        (thrown: unknown) => thrown,
      );
    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as BadRequestException).getStatus()).toBe(400);
    return error as BadRequestException;
  }

  it('rejects a non-numeric basePriceVnd with a 400 instead of a BigInt 500', async () => {
    const error = await expectBadRequest({ name: 'Plus', basePriceVnd: 'abc', rangeKm: 420 }, CreateTrimDto);
    expect(JSON.stringify(error.getResponse())).toContain('basePriceVnd');
  });

  it('rejects a non-numeric surchargeVnd and priceVnd with a 400', async () => {
    const surcharge = await expectBadRequest({ name: 'Đỏ', hex: '#f00', surchargeVnd: '10.5' }, CreateColorDto);
    expect(JSON.stringify(surcharge.getResponse())).toContain('surchargeVnd');
    const price = await expectBadRequest({ name: 'Sunroof', priceVnd: '-5' }, CreateOptionDto);
    expect(JSON.stringify(price.getResponse())).toContain('priceVnd');
  });

  it('accepts decimal-string money amounts', async () => {
    const trim = await pipe.transform({ name: 'Plus', basePriceVnd: '900000000', rangeKm: 420 }, { type: 'body', metatype: CreateTrimDto as never });
    expect(trim).toBeInstanceOf(CreateTrimDto);
    expect(await validate(Object.assign(new CreateColorDto(), { name: 'Đỏ', hex: '#f00', surchargeVnd: '0' }))).toHaveLength(0);
    expect(await validate(Object.assign(new CreateOptionDto(), { name: 'Sunroof', priceVnd: '20000000' }))).toHaveLength(0);
  });


  it('rejects an invalid model status with a 400', async () => {
    const { UpdateModelDto } = await import('./admin-catalog.controller');
    const bad = await expectBadRequest({ status: 'SOLD' }, UpdateModelDto);
    expect(JSON.stringify(bad.getResponse())).toContain('status');
    const good = Object.assign(new UpdateModelDto(), { status: 'PUBLISHED' });
    expect(await validate(good)).toHaveLength(0);
  });

  it('rejects exponent and oversized money strings with a 400', async () => {
    const exp = await expectBadRequest({ name: 'Plus', basePriceVnd: '1e30', rangeKm: 420 }, CreateTrimDto);
    expect(JSON.stringify(exp.getResponse())).toContain('basePriceVnd');
    const huge = await expectBadRequest({ name: 'Plus', basePriceVnd: '9999999999999999999999999', rangeKm: 420 }, CreateTrimDto);
    expect(JSON.stringify(huge.getResponse())).toContain('basePriceVnd');
  });
});
