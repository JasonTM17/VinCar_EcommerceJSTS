import { ForbiddenException } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';

import { AdminCatalogController } from './admin-catalog.controller';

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
