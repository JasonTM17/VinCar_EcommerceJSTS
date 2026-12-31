import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { AuthGuard } from '../auth/auth.guard';
import { AddCartItemDto, GuestCartPreviewDto, UpdateCartPreferencesDto } from './cart.dto';
import { CartController } from './cart.controller';
import { GuestCartController } from './guest-cart.controller';
import type { CartService } from './cart.service';

const pipe = new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true });

function validate(payload: unknown, metatype: new () => unknown) {
  return pipe.transform(payload, { type: 'body', metatype });
}

describe('CartController', () => {
  const service = {
    list: jest.fn(),
    recommendations: jest.fn(),
    add: jest.fn(),
    remove: jest.fn(),
    updatePreferences: jest.fn(),
  };
  const controller = new CartController(service as unknown as CartService);

  beforeEach(() => jest.clearAllMocks());

  it('protects every cart handler with AuthGuard and always uses the JWT owner id', async () => {
    const classGuards = (Reflect.getMetadata(GUARDS_METADATA, CartController) ?? []) as unknown[];
    expect(classGuards).toContain(AuthGuard);
    for (const handler of [
      CartController.prototype.list,
      CartController.prototype.recommendations,
      CartController.prototype.add,
      CartController.prototype.preferences,
      CartController.prototype.remove,
    ]) {
      expect(typeof handler).toBe('function');
    }

    service.list.mockResolvedValue({ items: [] });
    service.recommendations.mockResolvedValue({ recommendations: [], basedOnItems: 0 });
    service.add.mockResolvedValue({ id: 'c1' });
    service.updatePreferences.mockResolvedValue({ cartDealEmail: true });
    service.remove.mockResolvedValue({ removed: true });

    await controller.list({ sub: 'owner-1' });
    await controller.recommendations({ sub: 'owner-1' });
    await controller.add({ sub: 'owner-1' }, { trimId: 'trim_1' });
    await controller.preferences({ sub: 'owner-1' }, { cartDealEmail: true });
    await controller.remove({ sub: 'owner-1' }, 'trim_1');

    expect(service.list).toHaveBeenCalledWith('owner-1');
    expect(service.recommendations).toHaveBeenCalledWith('owner-1');
    expect(service.add).toHaveBeenCalledWith('owner-1', { trimId: 'trim_1' });
    expect(service.updatePreferences).toHaveBeenCalledWith('owner-1', { cartDealEmail: true });
    expect(service.remove).toHaveBeenCalledWith('owner-1', 'trim_1');
  });

  it('validates cart DTOs strictly through the global validation pipe', async () => {
    await expect(validate({ trimId: 'trim_1' }, AddCartItemDto)).resolves.toMatchObject({ trimId: 'trim_1' });
    await expect(validate({ cartDealEmail: false }, UpdateCartPreferencesDto)).resolves.toMatchObject({
      cartDealEmail: false,
    });
    for (const [payload, type] of [
      [{}, AddCartItemDto],
      [{ trimId: 'bad id' }, AddCartItemDto],
      [{ trimId: 'trim.1' }, AddCartItemDto],
      [{ trimId: 'trim_1\n' }, AddCartItemDto],
      [{ trimId: 'a'.repeat(65) }, AddCartItemDto],
      [{ trimId: null }, AddCartItemDto],
      [{ trimId: ['trim_1'] }, AddCartItemDto],
      [{ trimId: 'trim_1', extra: true }, AddCartItemDto],
      [{ trimId: 'trim_1', promotionCode: 'TET2026' }, AddCartItemDto],
      [{}, UpdateCartPreferencesDto],
      [{ cartDealEmail: 'true' }, UpdateCartPreferencesDto],
      [{ cartDealEmail: 1 }, UpdateCartPreferencesDto],
      [{ cartDealEmail: null }, UpdateCartPreferencesDto],
      [{ cartDealEmail: true, extra: true }, UpdateCartPreferencesDto],
    ] as const) {
      await expect(validate(payload, type)).rejects.toBeInstanceOf(BadRequestException);
    }
  });
});

describe('GuestCartController', () => {
  const service = { preview: jest.fn() };
  const controller = new GuestCartController(service as unknown as CartService);

  it('exposes a public preview without AuthGuard and delegates the allowlisted trim list', async () => {
    const classGuards = (Reflect.getMetadata(GUARDS_METADATA, GuestCartController) ?? []) as unknown[];
    const methodGuards = (Reflect.getMetadata(GUARDS_METADATA, GuestCartController.prototype.preview) ?? []) as unknown[];
    expect(classGuards).not.toContain(AuthGuard);
    expect(methodGuards).not.toContain(AuthGuard);
    service.preview.mockResolvedValue({ items: [], recommendations: [], unavailableIds: [] });
    await expect(controller.preview({ trimIds: ['trim_1', 'trim_2'] })).resolves.toMatchObject({ items: [] });
    expect(service.preview).toHaveBeenCalledWith({ trimIds: ['trim_1', 'trim_2'] });
  });

  it('validates guest preview DTO bounds and id shape', async () => {
    await expect(validate({ trimIds: ['trim_1'] }, GuestCartPreviewDto)).resolves.toMatchObject({ trimIds: ['trim_1'] });
    await expect(validate({ trimIds: [] }, GuestCartPreviewDto)).resolves.toMatchObject({ trimIds: [] });
    for (const payload of [
      {},
      { trimIds: 'trim_1' },
      { trimIds: null },
      { trimIds: 'bad id' },
      { trimIds: ['bad id'] },
      { trimIds: ['bad.id'] },
      { trimIds: ['trim_1\n'] },
      { trimIds: ['a'.repeat(65)] },
      { trimIds: [1] },
      { trimIds: ['trim_1', 1] },
      { trimIds: ['trim_1'], extra: true },
      { trimIds: ['trim_1'], promotionCode: 'TET2026' },
      { trimIds: Array.from({ length: 51 }, (_, index) => `trim_${index}`) },
    ]) {
      await expect(validate(payload, GuestCartPreviewDto)).rejects.toBeInstanceOf(BadRequestException);
    }
  });
});
