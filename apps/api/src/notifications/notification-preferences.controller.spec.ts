import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { AuthGuard } from '../auth/auth.guard';
import { PrismaService } from '../prisma/prisma.service';
import {
  NotificationPreferencesController,
  UpdateNotificationPreferencesDto,
  parseNotificationPreferences,
} from './notification-preferences.controller';
import { NOTIFICATION_ERRORS } from './notifications.constants';

const pipe = new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true });

function validationError(payload: unknown) {
  return pipe.transform(payload, { type: 'body', metatype: UpdateNotificationPreferencesDto as never });
}

function makeController() {
  const findUniqueOrThrow = jest.fn();
  const update = jest.fn();
  const prisma = { user: { findUniqueOrThrow, update } } as unknown as PrismaService;
  return {
    controller: new NotificationPreferencesController(prisma),
    prisma,
    findUniqueOrThrow,
    update,
  };
}

describe('NotificationPreferencesController', () => {
  it('requires AuthGuard on both preference handlers', () => {
    for (const handler of [
      NotificationPreferencesController.prototype.get,
      NotificationPreferencesController.prototype.update,
    ]) {
      const guards = (Reflect.getMetadata(GUARDS_METADATA, handler) ?? []) as unknown[];
      expect(guards).toContain(AuthGuard);
    }
  });

  it('reads only the authenticated owner preferences', async () => {
    const { controller, findUniqueOrThrow } = makeController();
    findUniqueOrThrow.mockResolvedValue({ priceAlertEmail: true, marketingEmail: false });

    await expect(controller.get({ sub: 'owner-1' })).resolves.toEqual({
      priceAlertEmail: true,
      marketingEmail: false,
    });
    expect(findUniqueOrThrow).toHaveBeenCalledWith({
      where: { id: 'owner-1' },
      select: { priceAlertEmail: true, marketingEmail: true },
    });
  });

  it('updates only the supplied preference and returns the stored booleans', async () => {
    const { controller, update } = makeController();
    update.mockResolvedValue({ priceAlertEmail: true, marketingEmail: true });

    await expect(controller.update({ sub: 'owner-1' }, { priceAlertEmail: true })).resolves.toEqual({
      priceAlertEmail: true,
      marketingEmail: true,
    });
    expect(update).toHaveBeenCalledWith({
      where: { id: 'owner-1' },
      data: { priceAlertEmail: true },
      select: { priceAlertEmail: true, marketingEmail: true },
    });
  });

  it('updates the marketing consent flag independently and accepts both flags together', async () => {
    const { controller, update } = makeController();
    update.mockResolvedValue({ priceAlertEmail: false, marketingEmail: true });

    await expect(controller.update({ sub: 'owner-1' }, { marketingEmail: true })).resolves.toEqual({
      priceAlertEmail: false,
      marketingEmail: true,
    });
    expect(update).toHaveBeenLastCalledWith({
      where: { id: 'owner-1' },
      data: { marketingEmail: true },
      select: { priceAlertEmail: true, marketingEmail: true },
    });

    update.mockResolvedValue({ priceAlertEmail: true, marketingEmail: false });
    await controller.update({ sub: 'owner-1' }, { priceAlertEmail: true, marketingEmail: false });
    expect(update).toHaveBeenLastCalledWith({
      where: { id: 'owner-1' },
      data: { priceAlertEmail: true, marketingEmail: false },
      select: { priceAlertEmail: true, marketingEmail: true },
    });
  });

  it.each([
    {},
    { priceAlertEmail: 'true' },
    { priceAlertEmail: 1 },
    { priceAlertEmail: null },
    { priceAlertEmail: undefined },
    { marketingEmail: 'true' },
    { marketingEmail: 1 },
    { marketingEmail: null },
    { priceAlertEmail: true, marketingEmail: 'yes' },
    { priceAlertEmail: true, role: 'ADMIN' },
    null,
    [],
  ])('rejects invalid direct bodies %j with the machine-prefixed 400', (body) => {
    expect(() => parseNotificationPreferences(body)).toThrow(BadRequestException);
    expect(() => parseNotificationPreferences(body)).toThrow(NOTIFICATION_ERRORS.preferenceInvalid);
  });

  it.each([
    { priceAlertEmail: 'true' },
    { priceAlertEmail: 1 },
    { priceAlertEmail: null },
    { marketingEmail: 'true' },
    { marketingEmail: 1 },
    { marketingEmail: null },
  ])('rejects invalid HTTP bodies %j through the validation pipe', async (body) => {
    const error: unknown = await validationError(body).then(
      () => null,
      (thrown: unknown) => thrown,
    );
    expect(error).toBeInstanceOf(BadRequestException);
    expect(JSON.stringify((error as BadRequestException).getResponse())).toContain(
      'NOTIFICATION_PREFERENCE_INVALID',
    );
  });

  it.each([
    { priceAlertEmail: true },
    { priceAlertEmail: false },
    { marketingEmail: true },
    { marketingEmail: false },
    { priceAlertEmail: true, marketingEmail: false },
  ])('accepts strict boolean payloads %j through the validation pipe', async (payload) => {
    await expect(validationError(payload)).resolves.toMatchObject(payload);
  });
});
