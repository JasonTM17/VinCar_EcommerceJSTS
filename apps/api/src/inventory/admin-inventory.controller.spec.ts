import { ForbiddenException } from '@nestjs/common';

import { validate } from 'class-validator';

import { PrismaService } from '../prisma/prisma.service';

import { AdminInventoryController, AllocateOrderDto, InventoryHealthQueryDto } from './admin-inventory.controller';

import { InventoryService } from './inventory.service';

describe('AdminInventoryController', () => {
  const allocate = jest.fn();
  const listUnits = jest.fn();
  const listReservations = jest.fn();
  const releaseExpired = jest.fn();
  const inventoryHealth = jest.fn().mockResolvedValue({ summary: {} });
  const inventory = { allocate, listUnits, listReservations, releaseExpired, inventoryHealth } as unknown as InventoryService;
  const vehicleUnitCreate = jest.fn();
  const vehicleTrimFindUnique = jest.fn();
  // The transaction client the controller's mutations must run against: the audit
  // row is only atomic when it is recorded through this same client object.
  const tx = { vehicleUnit: { create: vehicleUnitCreate }, vehicleTrim: { findUnique: vehicleTrimFindUnique } };
  const transaction = jest.fn(async (cb: (client: unknown) => unknown) => cb(tx));
  const prisma = { vehicleUnit: { create: vehicleUnitCreate }, $transaction: transaction } as unknown as PrismaService;
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const controller = new AdminInventoryController(inventory, prisma, audit as never);

  beforeEach(() => {
    allocate.mockClear().mockResolvedValue({});
    vehicleUnitCreate.mockClear();
    vehicleTrimFindUnique.mockReset().mockResolvedValue({ modelId: 'model-1' });
    transaction.mockClear();
    audit.record.mockClear();
  });

  it('denies non-ADMIN roles on allocate and never calls the service', () => {
    expect(() => controller.allocate({ sub: 'x', role: 'CUSTOMER' }, 'ord-1', { vehicleUnitId: 'unit-1' })).toThrow(ForbiddenException);
    expect(() => controller.allocate({ sub: 'x', role: 'DEALER_MANAGER' }, 'ord-1', { vehicleUnitId: 'unit-1' })).toThrow(ForbiddenException);
    expect(allocate).not.toHaveBeenCalled();
  });

  it('forwards the vehicleUnitId and the admin actor for ADMIN', () => {
    controller.allocate({ sub: 'admin-1', role: 'ADMIN' }, 'ord-1', { vehicleUnitId: 'unit-1' });
    expect(allocate).toHaveBeenCalledWith('ord-1', 'unit-1', 'admin-1');
  });

  it('AllocateOrderDto rejects non-string vehicleUnitId (the old body had no metatype, so the pipe skipped it)', async () => {
    expect(await validate(Object.assign(new AllocateOrderDto(), { vehicleUnitId: 42 }))).not.toHaveLength(0);
    expect(await validate(Object.assign(new AllocateOrderDto(), {}))).not.toHaveLength(0);
    expect(await validate(Object.assign(new AllocateOrderDto(), { vehicleUnitId: 'unit-1' }))).toHaveLength(0);
  });

  it('createUnit writes UNIT_CREATED inside one transaction with the admin actor', async () => {
    vehicleUnitCreate.mockResolvedValue({ id: 'unit-new' });
    await controller.createUnit(
      { sub: 'admin-1', role: 'ADMIN' },
      { dealerId: 'dealer-1', modelId: 'model-1', trimId: 'trim-1', vin: 'VIN-X' },
    );
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(vehicleUnitCreate).toHaveBeenCalledTimes(1);
    expect(audit.record).toHaveBeenCalledTimes(1);
    expect(audit.record).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        actorId: 'admin-1',
        action: 'UNIT_CREATED',
        resource: 'VehicleUnit',
        resourceId: 'unit-new',
        meta: expect.objectContaining({ dealerId: 'dealer-1', modelId: 'model-1', trimId: 'trim-1' }),
      }),
    );
  });

  it('rejects a trim that belongs to a different model before creating the unit', async () => {
    vehicleTrimFindUnique.mockResolvedValue({ modelId: 'model-other' });
    await expect(
      controller.createUnit(
        { sub: 'admin-1', role: 'ADMIN' },
        { dealerId: 'dealer-1', modelId: 'model-1', trimId: 'trim-other', vin: 'VIN-Y' },
      ),
    ).rejects.toThrow('TRIM_MODEL_MISMATCH');
    expect(vehicleUnitCreate).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('exposes inventory health for ADMIN only and forwards the validated query', async () => {
    for (const role of ['CUSTOMER', 'SELLER', 'DEALER_MANAGER']) {
      expect(() => controller.health({ role }, {})).toThrow(ForbiddenException);
    }
    expect(inventoryHealth).not.toHaveBeenCalled();
    const query = { dealerId: 'dealer-hcm', staleDays: '120' };
    await expect(controller.health({ role: 'ADMIN' }, query)).resolves.toEqual({ summary: {} });
    expect(inventoryHealth).toHaveBeenCalledWith(query);
    expect(await validate(Object.assign(new InventoryHealthQueryDto(), { staleDays: 120 }))).not.toHaveLength(0);
    expect(await validate(Object.assign(new InventoryHealthQueryDto(), { dealerId: 'dealer-hcm', staleDays: '120' }))).toHaveLength(0);
  });

  it('denies non-ADMIN roles on createUnit and never audits', () => {
    for (const role of ['CUSTOMER', 'SELLER', 'DEALER_MANAGER']) {
      expect(() => controller.createUnit({ sub: 'x', role }, { dealerId: 'dealer-1', modelId: 'model-1' })).toThrow(ForbiddenException);
      expect(() => controller.units({ role })).toThrow(ForbiddenException);
      expect(() => controller.reservations({ role })).toThrow(ForbiddenException);
      expect(() => controller.releaseExpired({ sub: 'x', role })).toThrow(ForbiddenException);
    }
    expect(vehicleUnitCreate).not.toHaveBeenCalled();
    expect(listUnits).not.toHaveBeenCalled();
    expect(listReservations).not.toHaveBeenCalled();
    expect(releaseExpired).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('forwards the admin actor to releaseExpired', () => {
    controller.releaseExpired({ sub: 'admin-1', role: 'ADMIN' });
    expect(releaseExpired).toHaveBeenCalledWith('admin-1');
  });
});
