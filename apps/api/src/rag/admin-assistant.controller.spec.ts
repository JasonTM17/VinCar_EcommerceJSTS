import { ForbiddenException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { AdminAssistantController } from './admin-assistant.controller';
import type { AssistantService } from './assistant.service';
import type { FeatureFlagService } from './feature-flag.service';

function makeController(options: { flagEnabled?: boolean } = {}) {
  const assistant = {
    consult: jest.fn().mockResolvedValue({ answer: 'ok', mode: 'llm' }),
    history: jest.fn().mockResolvedValue([]),
    buildSnapshot: jest.fn().mockResolvedValue({ orderCount: 0 }),
  };
  const flags = {
    isEnabled: jest.fn().mockResolvedValue(options.flagEnabled ?? true),
  };
  const controller = new AdminAssistantController(
    assistant as unknown as AssistantService,
    flags as unknown as FeatureFlagService,
  );
  return { controller, assistant, flags };
}

const FORBIDDEN_ROLES = ['CUSTOMER', 'SELLER', 'DEALER_MANAGER', undefined];

describe('AdminAssistantController', () => {
  it.each(FORBIDDEN_ROLES)('rejects role %s with 403 and no service call', async (role) => {
    const { controller, assistant, flags } = makeController();
    const user = { sub: 'user-1', role };
    expect(() => controller.consult(user as never, { question: 'Doanh thu tháng này?' })).toThrow(ForbiddenException);
    expect(() => controller.history(user as never)).toThrow(ForbiddenException);
    // snapshot() is async: the guard rejects instead of throwing synchronously.
    await expect(controller.snapshot(user as never)).rejects.toBeInstanceOf(ForbiddenException);
    expect(assistant.consult).not.toHaveBeenCalled();
    expect(assistant.history).not.toHaveBeenCalled();
    expect(assistant.buildSnapshot).not.toHaveBeenCalled();
    expect(flags.isEnabled).not.toHaveBeenCalled();
  });

  it('lets ADMIN consult, forwarding the actor id and question', async () => {
    const { controller, assistant } = makeController();
    const user = { sub: 'admin-1', role: 'ADMIN' };
    await controller.consult(user, { question: 'Doanh thu tháng này?' });
    expect(assistant.consult).toHaveBeenCalledWith('admin-1', 'Doanh thu tháng này?');
    await controller.history(user);
    await controller.snapshot(user);
    expect(assistant.history).toHaveBeenCalled();
    expect(assistant.buildSnapshot).toHaveBeenCalled();
  });

  it('forwards an optional orderId on ADMIN consult and still rejects non-admin callers with 403', async () => {
    const { controller, assistant } = makeController();
    const user = { sub: 'admin-1', role: 'ADMIN' };
    await controller.consult(user, { question: 'Vì sao đơn này bị hủy?', orderId: 'order-admin-1' });
    expect(assistant.consult).toHaveBeenCalledWith('admin-1', 'Vì sao đơn này bị hủy?', 'order-admin-1');

    const forbidden = { sub: 'user-1', role: 'SELLER' };
    expect(() =>
      controller.consult(forbidden as never, { question: 'Xem đơn', orderId: 'order-admin-1' }),
    ).toThrow(ForbiddenException);
    expect(assistant.consult).toHaveBeenCalledTimes(1);
  });

  it('serves the snapshot only while the assistant flag is on', async () => {
    const { controller, assistant, flags } = makeController({ flagEnabled: false });
    const user = { sub: 'admin-1', role: 'ADMIN' };
    await expect(controller.snapshot(user)).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(flags.isEnabled).toHaveBeenCalledWith('RAG_ADMIN_ASSISTANT_ENABLED', expect.any(Boolean));
    expect(assistant.buildSnapshot).not.toHaveBeenCalled();
  });

  it('fails closed when the flag read itself fails', async () => {
    const { controller, assistant, flags } = makeController();
    (flags.isEnabled as jest.Mock).mockRejectedValue(new Error('flag db down'));
    const user = { sub: 'admin-1', role: 'ADMIN' };

    await expect(controller.snapshot(user)).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(assistant.buildSnapshot).not.toHaveBeenCalled();
  });

  it('answers 404 for consult history while the assistant flag is off, without reading it', async () => {
    const { controller, assistant, flags } = makeController({ flagEnabled: false });
    const user = { sub: 'admin-1', role: 'ADMIN' };

    await expect(controller.history(user)).rejects.toBeInstanceOf(NotFoundException);
    expect(flags.isEnabled).toHaveBeenCalledWith('RAG_ADMIN_ASSISTANT_ENABLED', expect.any(Boolean));
    expect(assistant.history).not.toHaveBeenCalled();
  });

  it('fails the consult history closed when the flag read itself fails', async () => {
    const { controller, assistant, flags } = makeController();
    (flags.isEnabled as jest.Mock).mockRejectedValue(new Error('flag db down'));
    const user = { sub: 'admin-1', role: 'ADMIN' };

    await expect(controller.history(user)).rejects.toBeInstanceOf(NotFoundException);
    expect(assistant.history).not.toHaveBeenCalled();
  });

  it('serves the consult history while the assistant flag is on', async () => {
    const { controller, assistant } = makeController({ flagEnabled: true });
    const user = { sub: 'admin-1', role: 'ADMIN' };

    await controller.history(user);
    expect(assistant.history).toHaveBeenCalled();
  });
});
