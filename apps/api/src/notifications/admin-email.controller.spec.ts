import { BadRequestException, ForbiddenException, ValidationPipe } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { AuthGuard } from '../auth/auth.guard';
import { ROLES_KEY } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { AdminEmailController, PreviewEmailDto, TestSendEmailDto } from './admin-email.controller';
import { AdminEmailService } from './admin-email.service';

function makeController() {
  const service = {
    listTemplates: jest.fn(),
    preview: jest.fn(),
    testSend: jest.fn(),
    listOutbox: jest.fn(),
    retryAllFailed: jest.fn(),
    retryOutbox: jest.fn(),
    analytics: jest.fn(),
  };
  return { controller: new AdminEmailController(service as unknown as AdminEmailService), service };
}

describe('AdminEmailController', () => {
  it('declares AuthGuard + RolesGuard and ADMIN role metadata on the controller', () => {
    const guards = (Reflect.getMetadata(GUARDS_METADATA, AdminEmailController) ?? []) as unknown[];
    expect(guards).toEqual(expect.arrayContaining([AuthGuard, RolesGuard]));
    expect(Reflect.getMetadata(ROLES_KEY, AdminEmailController)).toEqual(['ADMIN']);
  });

  it('rejects non-admin callers on every handler without touching the service', () => {
    const { controller, service } = makeController();
    expect(() => controller.listTemplates({ role: 'CUSTOMER' })).toThrow(ForbiddenException);
    expect(() => controller.preview({ role: 'SELLER' }, { type: 'USER_REGISTERED' })).toThrow(ForbiddenException);
    expect(() => controller.testSend({ sub: 'u1', role: 'DEALER_MANAGER' }, { type: 'USER_REGISTERED', to: 'a@b.co' })).toThrow(
      ForbiddenException,
    );
    expect(() => controller.listOutbox({ role: 'CUSTOMER' })).toThrow(ForbiddenException);
    expect(() => controller.retryAllFailed({ sub: 'u1', role: 'CUSTOMER' })).toThrow(ForbiddenException);
    expect(() => controller.retryOutbox({ sub: 'u1', role: 'CUSTOMER' }, 'evt-1')).toThrow(ForbiddenException);
    expect(() => controller.analytics({ role: 'CUSTOMER' }, '30')).toThrow(ForbiddenException);
    expect(Object.values(service).every((fn) => fn.mock.calls.length === 0)).toBe(true);
  });

  it('delegates validated admin requests to the service', async () => {
    const { controller, service } = makeController();
    service.listTemplates.mockReturnValue({ types: ['USER_REGISTERED'], trackedTypes: ['USER_REGISTERED'] });
    service.preview.mockReturnValue({ type: 'USER_REGISTERED', subject: 's', html: '<p>x</p>', text: 'x' });
    service.testSend.mockResolvedValue({ ok: true });
    service.listOutbox.mockResolvedValue({ data: [], meta: {}, summary: {} });
    service.retryAllFailed.mockResolvedValue({ retried: 1 });
    service.retryOutbox.mockResolvedValue({ id: 'evt-1', status: 'PENDING' });
    service.analytics.mockResolvedValue({ sent: 0 });

    const admin = { sub: 'admin-1', role: 'ADMIN' };
    expect(controller.listTemplates(admin)).toEqual({ types: ['USER_REGISTERED'], trackedTypes: ['USER_REGISTERED'] });
    controller.preview(admin, { type: 'USER_REGISTERED' });
    expect(service.preview).toHaveBeenCalledWith('USER_REGISTERED');
    await controller.testSend(admin, { type: 'USER_REGISTERED', to: 'admin@example.vn' });
    expect(service.testSend).toHaveBeenCalledWith('admin-1', 'USER_REGISTERED', 'admin@example.vn');
    controller.listOutbox(admin, 'FAILED', 'USER_REGISTERED', '2', '25');
    expect(service.listOutbox).toHaveBeenCalledWith({
      status: 'FAILED',
      type: 'USER_REGISTERED',
      page: '2',
      limit: '25',
    });
    await controller.retryAllFailed(admin);
    expect(service.retryAllFailed).toHaveBeenCalledWith('admin-1');
    await controller.retryOutbox(admin, 'evt-1');
    expect(service.retryOutbox).toHaveBeenCalledWith('admin-1', 'evt-1');
    await controller.analytics(admin, '7');
    expect(service.analytics).toHaveBeenCalledWith('7');
  });

  it('validates preview and test-send DTOs through the global pipe shape', async () => {
    const pipe = new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true });
    const transform = (payload: unknown, metatype: new () => object) =>
      pipe.transform(payload, { type: 'body', metatype: metatype as never });
    await expect(transform({ type: 'USER_REGISTERED' }, PreviewEmailDto)).resolves.toMatchObject({
      type: 'USER_REGISTERED',
    });
    await expect(transform({ type: 'USER_REGISTERED', to: 'admin@example.vn' }, TestSendEmailDto)).resolves.toMatchObject({
      to: 'admin@example.vn',
    });
    await expect(transform({ type: '', to: 'admin@example.vn' }, TestSendEmailDto)).rejects.toBeInstanceOf(BadRequestException);
    await expect(transform({ type: 'USER_REGISTERED', to: 'not-an-email' }, TestSendEmailDto)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(
      transform({ type: 'USER_REGISTERED', to: 'admin@example.vn', extra: true }, TestSendEmailDto),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
