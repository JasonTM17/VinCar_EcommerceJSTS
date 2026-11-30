import { ForbiddenException } from '@nestjs/common';

import { validate } from 'class-validator';

import { PrismaService } from '../prisma/prisma.service';

import { AdminInventoryController, AllocateOrderDto } from './admin-inventory.controller';

import { InventoryService } from './inventory.service';

describe('AdminInventoryController', () => {
  const allocate = jest.fn();
  const listUnits = jest.fn();
  const listReservations = jest.fn();
  const releaseExpired = jest.fn();
  const inventory = { allocate, listUnits, listReservations, releaseExpired } as unknown as InventoryService;
  const vehicleUnitCreate = jest.fn();
  const prisma = { vehicleUnit: { create: vehicleUnitCreate } } as unknown as PrismaService;
  const controller = new AdminInventoryController(inventory, prisma);

  beforeEach(() => {
    allocate.mockClear().mockResolvedValue({});
    vehicleUnitCreate.mockClear();
  });

  it('denies non-ADMIN roles on allocate and never calls the service', () => {
    expect(() => controller.allocate({ role: 'CUSTOMER' }, 'ord-1', { vehicleUnitId: 'unit-1' })).toThrow(ForbiddenException);
    expect(() => controller.allocate({ role: 'DEALER_MANAGER' }, 'ord-1', { vehicleUnitId: 'unit-1' })).toThrow(ForbiddenException);
    expect(allocate).not.toHaveBeenCalled();
  });

  it('forwards the vehicleUnitId for ADMIN', () => {
    controller.allocate({ role: 'ADMIN' }, 'ord-1', { vehicleUnitId: 'unit-1' });
    expect(allocate).toHaveBeenCalledWith('ord-1', 'unit-1');
  });

  it('AllocateOrderDto rejects non-string vehicleUnitId (the old body had no metatype, so the pipe skipped it)', async () => {
    expect(await validate(Object.assign(new AllocateOrderDto(), { vehicleUnitId: 42 }))).not.toHaveLength(0);
    expect(await validate(Object.assign(new AllocateOrderDto(), {}))).not.toHaveLength(0);
    expect(await validate(Object.assign(new AllocateOrderDto(), { vehicleUnitId: 'unit-1' }))).toHaveLength(0);
  });
});
