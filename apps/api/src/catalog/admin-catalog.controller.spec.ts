import { BadRequestException, ForbiddenException, ValidationPipe } from '@nestjs/common';

import { validate } from 'class-validator';

import { PrismaService } from '../prisma/prisma.service';

import { AdminCatalogController, CreateColorDto, CreateOptionDto, CreateTrimDto, UpdateOptionDto } from './admin-catalog.controller';
import { AdminCatalogService } from './admin-catalog.service';

describe('AdminCatalogController', () => {
  const create = jest.fn();
  const update = jest.fn();
  const trimCreate = jest.fn();
  const colorCreate = jest.fn();
  const optionCreate = jest.fn();
  const optionUpdate = jest.fn();
  const optionDelete = jest.fn();
  const brandFindMany = jest.fn();
  const txApi = {
    vehicleModel: { create, update },
    vehicleTrim: { create: trimCreate },
    exteriorColor: { create: colorCreate },
    trimOption: { create: optionCreate, update: optionUpdate, delete: optionDelete },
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
    optionCreate.mockResolvedValue({ id: 'o-new', trimId: 't1', name: 'Sunroof', priceVnd: 20_000_000n, category: 'ACCESSORY' });
    optionUpdate.mockResolvedValue({ id: 'o1', trimId: 't1', name: 'Bảo hiểm toàn diện', priceVnd: 17_850_000n, category: 'INSURANCE' });
    optionDelete.mockResolvedValue({ id: 'o1', trimId: 't1', name: 'Bảo hiểm toàn diện', priceVnd: 17_850_000n, category: 'INSURANCE' });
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

  it('updates an existing trim price/range and audits the before/after snapshot', async () => {
    const trimFindUnique = jest.fn().mockResolvedValue({ id: 't1', name: 'Plus', basePriceVnd: 900_000_000n, rangeKm: 420 });
    const trimUpdate = jest.fn().mockResolvedValue({ id: 't1', modelId: 'm1', name: 'Plus', basePriceVnd: 950_000_000n, rangeKm: 460 });
    (txApi as unknown as { vehicleTrim: Record<string, jest.Mock> }).vehicleTrim = { create: trimCreate, findUnique: trimFindUnique, update: trimUpdate };

    await controller.updateTrim({ sub: 'admin-1', role: 'ADMIN' }, 't1', { basePriceVnd: '950000000', rangeKm: 460 });

    expect(trimFindUnique).toHaveBeenCalledWith({
      where: { id: 't1' },
      select: { id: true, name: true, basePriceVnd: true, rangeKm: true },
    });
    expect(trimUpdate).toHaveBeenCalledWith({
      where: { id: 't1' },
      data: { basePriceVnd: 950_000_000n, rangeKm: 460 },
    });
    expect(audit.record).toHaveBeenCalledWith(
      txApi,
      expect.objectContaining({
        actorId: 'admin-1',
        action: 'CATALOG_TRIM_UPDATED',
        resource: 'VehicleTrim',
        resourceId: 't1',
        meta: expect.objectContaining({
          modelId: 'm1',
          changes: expect.objectContaining({
            basePriceVnd: { from: '900000000', to: '950000000' },
            rangeKm: { from: 420, to: 460 },
          }),
        }),
      }),
    );
  });

  it('updates a colour surcharge/hex and audits the before/after snapshot', async () => {
    const colorFindUnique = jest.fn().mockResolvedValue({ id: 'c1', name: 'Đỏ', hex: '#f00', surchargeVnd: 5_000_000n });
    const colorUpdate = jest.fn().mockResolvedValue({ id: 'c1', trimId: 't1', name: 'Đỏ', hex: '#ff0000', surchargeVnd: 0n });
    (txApi as unknown as { exteriorColor: Record<string, jest.Mock> }).exteriorColor = { create: colorCreate, findUnique: colorFindUnique, update: colorUpdate };

    await controller.updateColor({ sub: 'admin-1', role: 'ADMIN' }, 'c1', { hex: '#ff0000', surchargeVnd: '0' });

    expect(colorUpdate).toHaveBeenCalledWith({ where: { id: 'c1' }, data: { hex: '#ff0000', surchargeVnd: 0n } });
    expect(audit.record).toHaveBeenCalledWith(
      txApi,
      expect.objectContaining({
        action: 'CATALOG_COLOR_UPDATED',
        resource: 'ExteriorColor',
        meta: expect.objectContaining({ trimId: 't1', changes: expect.objectContaining({ surchargeVnd: { from: '5000000', to: '0' } }) }),
      }),
    );
  });

  it('rejects an empty trim/colour patch and a missing target before writing anything', async () => {
    expect(() => controller.updateTrim({ sub: 'admin-1', role: 'ADMIN' }, 't1', {})).toThrow('CATALOG_TRIM_NOTHING_TO_UPDATE');
    expect(() => controller.updateColor({ sub: 'admin-1', role: 'ADMIN' }, 'c1', {})).toThrow('CATALOG_COLOR_NOTHING_TO_UPDATE');

    const trimFindUnique = jest.fn().mockResolvedValue(null);
    (txApi as unknown as { vehicleTrim: Record<string, jest.Mock> }).vehicleTrim = { create: trimCreate, findUnique: trimFindUnique, update: jest.fn() };
    await expect(controller.updateTrim({ sub: 'admin-1', role: 'ADMIN' }, 'missing', { name: 'X' })).rejects.toThrow('TRIM_NOT_FOUND');
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('denies non-ADMIN roles on every mutation and writes nothing', () => {
    for (const role of ['CUSTOMER', 'SELLER', 'DEALER_MANAGER']) {
      expect(() => controller.createModel({ sub: 'x', role }, modelDto)).toThrow(ForbiddenException);
      expect(() => controller.updateModel({ sub: 'x', role }, 'm1', { name: 'x' })).toThrow(ForbiddenException);
      expect(() => controller.updateTrim({ sub: 'x', role }, 't1', { basePriceVnd: '1' })).toThrow(ForbiddenException);
      expect(() => controller.updateColor({ sub: 'x', role }, 'c1', { surchargeVnd: '1' })).toThrow(ForbiddenException);
      expect(() => controller.createTrim({ sub: 'x', role }, 'm1', { name: 't', basePriceVnd: '1', rangeKm: 400 })).toThrow(ForbiddenException);
      expect(() => controller.createColor({ sub: 'x', role }, 't1', { name: 'Đỏ', hex: '#f00', surchargeVnd: '0' })).toThrow(ForbiddenException);
      expect(() => controller.createOption({ sub: 'x', role }, 't1', { name: 'Sunroof', priceVnd: '0' })).toThrow(ForbiddenException);
      expect(() => controller.updateOption({ sub: 'x', role }, 'o1', { priceVnd: '1' })).toThrow(ForbiddenException);
      expect(() => controller.deleteOption({ sub: 'x', role }, 'o1')).toThrow(ForbiddenException);
    }
    expect(create).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    expect(trimCreate).not.toHaveBeenCalled();
    expect(colorCreate).not.toHaveBeenCalled();
    expect(optionCreate).not.toHaveBeenCalled();
    expect(optionUpdate).not.toHaveBeenCalled();
    expect(optionDelete).not.toHaveBeenCalled();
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
    expect(optionCreate).toHaveBeenCalledWith({ data: { trimId: 't1', name: 'Sunroof', priceVnd: 20_000_000n, category: 'ACCESSORY' } });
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

  it('creates an INSURANCE option without weakening the exact money conversion', async () => {
    await controller.createOption(
      { sub: 'admin-1', role: 'ADMIN' },
      't1',
      { name: 'Bảo hiểm toàn diện', priceVnd: '17850000', category: 'INSURANCE' },
    );

    expect(optionCreate).toHaveBeenCalledWith({
      data: { trimId: 't1', name: 'Bảo hiểm toàn diện', priceVnd: 17_850_000n, category: 'INSURANCE' },
    });
  });

  it('updates an option category and price as BigInt and audits the resulting snapshot', async () => {
    audit.record.mockClear();

    await controller.updateOption(
      { sub: 'admin-1', role: 'ADMIN' },
      'o1',
      { name: 'Bảo hiểm toàn diện', priceVnd: '17850000', category: 'INSURANCE' },
    );

    expect(optionUpdate).toHaveBeenCalledWith({
      where: { id: 'o1' },
      data: { name: 'Bảo hiểm toàn diện', priceVnd: 17_850_000n, category: 'INSURANCE' },
    });
    expect(audit.record).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      action: 'CATALOG_OPTION_UPDATED',
      resource: 'TrimOption',
      resourceId: 'o1',
      actorId: 'admin-1',
      meta: expect.objectContaining({ category: 'INSURANCE', priceVnd: '17850000' }),
    }));
  });

  it('deletes an option only for ADMIN and audits the removed snapshot', async () => {
    audit.record.mockClear();

    await expect(controller.deleteOption({ sub: 'admin-1', role: 'ADMIN' }, 'o1')).resolves.toEqual({ deleted: true, id: 'o1' });

    expect(optionDelete).toHaveBeenCalledWith({ where: { id: 'o1' } });
    expect(audit.record).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      action: 'CATALOG_OPTION_DELETED',
      resource: 'TrimOption',
      resourceId: 'o1',
      actorId: 'admin-1',
      meta: expect.objectContaining({ category: 'INSURANCE', priceVnd: '17850000' }),
    }));
  });

  it('maps missing option rows on update/delete to a machine-prefixed Vietnamese 404', async () => {
    const { Prisma } = await import('@prisma/client');
    const missing = new Prisma.PrismaClientKnownRequestError('Record not found', { code: 'P2025', clientVersion: 'test' });
    optionUpdate.mockRejectedValueOnce(missing);
    optionDelete.mockRejectedValueOnce(missing);

    await expect(controller.updateOption({ sub: 'admin-1', role: 'ADMIN' }, 'missing', { priceVnd: '1' })).rejects.toThrow('TRIM_OPTION_NOT_FOUND');
    await expect(controller.deleteOption({ sub: 'admin-1', role: 'ADMIN' }, 'missing')).rejects.toThrow('TRIM_OPTION_NOT_FOUND');
  });

  it('writes CATALOG_* audits with the admin actor inside the mutation transaction', async () => {
    create.mockResolvedValue({ id: 'm-new', name: 'LV-9', slug: 'lv-9', category: 'SUV' });
    trimCreate.mockResolvedValue({ id: 'tr-new', name: 'Plus', basePriceVnd: 900_000_000n });
    colorCreate.mockResolvedValue({ id: 'c-new', name: 'Đỏ', surchargeVnd: 5_000_000n });
    optionCreate.mockResolvedValue({ id: 'o-new', trimId: 't1', name: 'Sunroof', priceVnd: 0n, category: 'ACCESSORY' });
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

  it('accepts INSURANCE as an option category and rejects unknown categories with a machine-prefixed vi-VN 400', async () => {
    expect(await validate(Object.assign(new CreateOptionDto(), {
      name: 'Bảo hiểm toàn diện',
      priceVnd: '17850000',
      category: 'INSURANCE',
    }))).toHaveLength(0);
    expect(await validate(Object.assign(new UpdateOptionDto(), { category: 'ACCESSORY' }))).toHaveLength(0);

    const created = await expectBadRequest({ name: 'Gói lạ', priceVnd: '1', category: 'SERVICE' }, CreateOptionDto);
    expect(JSON.stringify(created.getResponse())).toContain('TRIM_OPTION_CATEGORY_INVALID');
    expect(JSON.stringify(created.getResponse())).toContain('Danh mục tùy chọn');
    const updated = await expectBadRequest({ category: 'INSURANCE_EXTRA' }, UpdateOptionDto);
    expect(JSON.stringify(updated.getResponse())).toContain('TRIM_OPTION_CATEGORY_INVALID');
  });

  it('rejects invalid update option money with the machine-prefixed vi-VN price error', async () => {
    const error = await expectBadRequest({ priceVnd: '12.5' }, UpdateOptionDto);
    expect(JSON.stringify(error.getResponse())).toContain('TRIM_OPTION_PRICE_INVALID');
    expect(JSON.stringify(error.getResponse())).toContain('priceVnd');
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
