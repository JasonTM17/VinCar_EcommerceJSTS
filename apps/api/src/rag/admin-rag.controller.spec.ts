import { ForbiddenException } from '@nestjs/common';
import { AdminRagController } from './admin-rag.controller';
import type { RagIndexService } from './rag-index.service';

function makeController() {
  const index = {
    status: jest.fn().mockResolvedValue({ chunks: 0 }),
    reindex: jest.fn().mockResolvedValue(undefined),
  };
  return { controller: new AdminRagController(index as unknown as RagIndexService), index };
}

const FORBIDDEN_ROLES = ['CUSTOMER', 'SELLER', 'DEALER_MANAGER', undefined];

describe('AdminRagController', () => {
  it.each(FORBIDDEN_ROLES)('rejects role %s with 403 and no service call', async (role) => {
    const { controller, index } = makeController();
    const user = { sub: 'user-1', role };
    // status() throws synchronously; reindex() is async so the guard rejects.
    expect(() => controller.status(user as never)).toThrow(ForbiddenException);
    await expect(controller.reindex(user as never)).rejects.toBeInstanceOf(ForbiddenException);
    expect(index.status).not.toHaveBeenCalled();
    expect(index.reindex).not.toHaveBeenCalled();
  });

  it('lets ADMIN read the index status and trigger a rebuild', async () => {
    const { controller, index } = makeController();
    const user = { sub: 'admin-1', role: 'ADMIN' };
    await controller.status(user);
    await controller.reindex(user);
    expect(index.status).toHaveBeenCalledTimes(2);
    expect(index.reindex).toHaveBeenCalledTimes(1);
  });
});
