import { ForbiddenException } from '@nestjs/common';
import { AdminFeatureFlagsController } from './admin-flags.controller';
import type { FeatureFlagService } from './feature-flag.service';

function makeController() {
  const flags = {
    list: jest.fn().mockResolvedValue([]),
    setEnabled: jest.fn().mockResolvedValue({ key: 'RAG_CHAT_ENABLED', enabled: true }),
  };
  return { controller: new AdminFeatureFlagsController(flags as unknown as FeatureFlagService), flags };
}

const FORBIDDEN_ROLES = ['CUSTOMER', 'SELLER', 'DEALER_MANAGER', undefined];

describe('AdminFeatureFlagsController', () => {
  it.each(FORBIDDEN_ROLES)('rejects role %s with 403 and no service call', (role) => {
    const { controller, flags } = makeController();
    const user = { sub: 'user-1', role };
    expect(() => controller.list(user as never)).toThrow(ForbiddenException);
    expect(() => controller.setEnabled(user as never, 'RAG_CHAT_ENABLED', { enabled: true })).toThrow(ForbiddenException);
    expect(flags.list).not.toHaveBeenCalled();
    expect(flags.setEnabled).not.toHaveBeenCalled();
  });

  it('lets ADMIN list and toggle, forwarding the actor id', async () => {
    const { controller, flags } = makeController();
    const user = { sub: 'admin-1', role: 'ADMIN' };
    await controller.list(user);
    await controller.setEnabled(user, 'RAG_CHAT_ENABLED', { enabled: true });
    expect(flags.setEnabled).toHaveBeenCalledWith('RAG_CHAT_ENABLED', true, 'admin-1');
  });
});
