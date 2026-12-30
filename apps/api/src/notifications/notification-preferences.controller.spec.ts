import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { AuthGuard } from '../auth/auth.guard';
import { PrismaService } from '../prisma/prisma.service';
import {
  NotificationPreferencesController,
  UpdateNotificationPreferencesDto,
  parsePriceAlertEmail,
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

  it('reads only the authenticated owner preference', async () => {
    const { controller, findUniqueOrThrow } = makeController();
    findUniqueOrThrow.mockResolvedValue({ priceAlertEmail: true });

    await expect(controller.get({ sub: 'owner-1' })).resolves.toEqual({ priceAlertEmail: true });
    expect(findUniqueOrThrow).toHaveBeenCalledWith({
      where: { id: 'owner-1' },
      select: { priceAlertEmail: true },
    });
  });

  it('updates the authenticated owner row and returns the stored boolean', async () => {
    const { controller, update } = makeController();
    update.mockResolvedValue({ priceAlertEmail: true });

    await expect(controller.update({ sub: 'owner-1' }, { priceAlertEmail: true })).resolves.toEqual({
      priceAlertEmail: true,
    });
    expect(update).toHaveBeenCalledWith({
      where: { id: 'owner-1' },
      data: { priceAlertEmail: true },
      select: { priceAlertEmail: true },
    });
  });

  it.each([
    {},
    { priceAlertEmail: 'true' },
    { priceAlertEmail: 1 },
    { priceAlertEmail: null },
    { priceAlertEmail: undefined },
  ])('rejects invalid direct bodies %j with the machine-prefixed 400', (body) => {
    expect(() => parsePriceAlertEmail(body)).toThrow(BadRequestException);
    expect(() => parsePriceAlertEmail(body)).toThrow(NOTIFICATION_ERRORS.preferenceInvalid);
  });

  it.each([
    {},
    { priceAlertEmail: 'true' },
    { priceAlertEmail: 1 },
    { priceAlertEmail: null },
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

  it.each([true, false])('accepts a strict boolean %s through the validation pipe', async (priceAlertEmail) => {
    await expect(validationError({ priceAlertEmail })).resolves.toMatchObject({ priceAlertEmail });
  });
});
