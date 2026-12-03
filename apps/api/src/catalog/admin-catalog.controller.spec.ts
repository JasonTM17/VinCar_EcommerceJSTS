import { BadRequestException, ForbiddenException, ValidationPipe } from '@nestjs/common';

import { validate } from 'class-validator';

import { PrismaService } from '../prisma/prisma.service';

import { AdminCatalogController, CreateColorDto, CreateOptionDto, CreateTrimDto } from './admin-catalog.controller';

describe('AdminCatalogController', () => {
  const create = jest.fn();
  const update = jest.fn();
  const trimCreate = jest.fn();
  const colorCreate = jest.fn();
  const optionCreate = jest.fn();
  const prisma = {
    vehicleModel: { create, update },
    vehicleTrim: { create: trimCreate },
    exteriorColor: { create: colorCreate },
    trimOption: { create: optionCreate },
  } as unknown as PrismaService;
  const controller = new AdminCatalogController(prisma);

  beforeEach(() => jest.clearAllMocks());

  const modelDto = { brandId: 'b1', name: 'LV-9', slug: 'lv-9', category: 'SUV', seats: 5, powertrain: 'BEV' };

  it('denies non-ADMIN roles on every mutation and writes nothing', () => {
    for (const role of ['CUSTOMER', 'SELLER', 'DEALER_MANAGER']) {
      expect(() => controller.createModel({ role }, modelDto)).toThrow(ForbiddenException);
      expect(() => controller.updateModel({ role }, 'm1', { name: 'x' })).toThrow(ForbiddenException);
      expect(() => controller.createTrim({ role }, 'm1', { name: 't', basePriceVnd: '1', rangeKm: 400 })).toThrow(ForbiddenException);
      expect(() => controller.createColor({ role }, 't1', { name: 'Đỏ', hex: '#f00', surchargeVnd: '0' })).toThrow(ForbiddenException);
      expect(() => controller.createOption({ role }, 't1', { name: 'Sunroof', priceVnd: '0' })).toThrow(ForbiddenException);
    }
    expect(create).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    expect(trimCreate).not.toHaveBeenCalled();
    expect(colorCreate).not.toHaveBeenCalled();
    expect(optionCreate).not.toHaveBeenCalled();
  });

  it('creates a model for ADMIN', () => {
    create.mockReturnValue({ id: 'm1' });
    controller.createModel({ role: 'ADMIN' }, modelDto);
    expect(create).toHaveBeenCalledWith({ data: modelDto, include: { brand: true } });
  });

  it('converts trim/colour/option money to BigInt for ADMIN', () => {
    trimCreate.mockReturnValue({});
    colorCreate.mockReturnValue({});
    optionCreate.mockReturnValue({});
    controller.createTrim({ role: 'ADMIN' }, 'm1', { name: 'Plus', basePriceVnd: '900000000', rangeKm: 420 });
    controller.createColor({ role: 'ADMIN' }, 't1', { name: 'Đỏ', hex: '#f00', surchargeVnd: '5000000' });
    controller.createOption({ role: 'ADMIN' }, 't1', { name: 'Sunroof', priceVnd: '20000000' });
    expect(trimCreate).toHaveBeenCalledWith({
      data: { modelId: 'm1', name: 'Plus', basePriceVnd: 900_000_000n, rangeKm: 420, batteryKwh: null },
    });
    expect(colorCreate).toHaveBeenCalledWith({ data: { trimId: 't1', name: 'Đỏ', hex: '#f00', surchargeVnd: 5_000_000n } });
    expect(optionCreate).toHaveBeenCalledWith({ data: { trimId: 't1', name: 'Sunroof', priceVnd: 20_000_000n } });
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
});
