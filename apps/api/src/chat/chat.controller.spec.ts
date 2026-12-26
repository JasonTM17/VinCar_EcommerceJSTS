import type { JwtService } from '@nestjs/jwt';
import type { PrismaService } from '../prisma/prisma.service';
import { ChatController } from './chat.controller';
import type { ChatService } from './chat.service';

interface PrismaUserMock {
  user: { findUnique: jest.Mock };
}

function makeController() {
  const chatMock = {
    postMessage: jest.fn().mockResolvedValue({ sessionId: 's1' }),
    listMessages: jest.fn().mockResolvedValue({ sessionId: 's1', messages: [] }),
    deleteSession: jest.fn().mockResolvedValue({ deleted: true }),
  };
  const jwtMock = { verify: jest.fn() };
  const prismaMock: PrismaUserMock = { user: { findUnique: jest.fn() } };
  const controller = new ChatController(
    chatMock as unknown as ChatService,
    jwtMock as unknown as JwtService,
    prismaMock as unknown as PrismaService,
  );
  return { controller, chatMock, jwtMock, prismaMock };
}

/**
 * Chat is the one public surface that accepts an *optional* bearer token. A bad
 * token must degrade to anonymous (never a 401), but a revoked one must not keep
 * acting as its user: logout and password reset bump `tokenVersion`, and this is
 * the same server-side check AuthGuard performs.
 */
describe('ChatController optional identity', () => {
  it('stays anonymous without an Authorization header', async () => {
    const { controller, chatMock, prismaMock } = makeController();
    await controller.postMessage({ message: 'xin chào' }, undefined);

    expect(chatMock.postMessage).toHaveBeenCalledWith({ message: 'xin chào' }, undefined);
    expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
  });

  it.each([['Basic abc'], ['Bearer '], ['Bearer not-a-jwt']])('treats %s as anonymous instead of failing', async (header) => {
    const { controller, jwtMock, chatMock } = makeController();
    jwtMock.verify.mockImplementation(() => {
      throw new Error('bad signature');
    });

    await controller.postMessage({ message: 'xin chào' }, header);
    expect(chatMock.postMessage).toHaveBeenCalledWith({ message: 'xin chào' }, undefined);
  });

  it('identifies the caller when the token version still matches the account', async () => {
    const { controller, jwtMock, prismaMock, chatMock } = makeController();
    jwtMock.verify.mockReturnValue({ sub: 'u1', role: 'CUSTOMER', tv: 3 });
    prismaMock.user.findUnique.mockResolvedValue({ tokenVersion: 3 });

    await controller.postMessage({ message: 'xin chào' }, 'Bearer good');
    expect(chatMock.postMessage).toHaveBeenCalledWith({ message: 'xin chào' }, 'u1');
  });

  it('falls back to anonymous once the token has been revoked by a newer tokenVersion', async () => {
    const { controller, jwtMock, prismaMock, chatMock } = makeController();
    jwtMock.verify.mockReturnValue({ sub: 'u1', role: 'CUSTOMER', tv: 3 });
    prismaMock.user.findUnique.mockResolvedValue({ tokenVersion: 4 });

    await controller.deleteSession('session-1', 'Bearer revoked');
    expect(chatMock.deleteSession).toHaveBeenCalledWith('session-1', undefined);
  });

  it('falls back to anonymous for a token whose account no longer exists', async () => {
    const { controller, jwtMock, prismaMock, chatMock } = makeController();
    jwtMock.verify.mockReturnValue({ sub: 'gone', role: 'CUSTOMER', tv: 0 });
    prismaMock.user.findUnique.mockResolvedValue(null);

    await controller.listMessages('session-1', 'Bearer deleted-user');
    expect(chatMock.listMessages).toHaveBeenCalledWith('session-1', undefined);
  });

  it.each([[{ sub: 'u1' }], [{ sub: 'u1', tv: '3' }], [{ tv: 3 }]])('rejects a signed token without the shape AuthGuard requires', async (payload) => {
    const { controller, jwtMock, prismaMock, chatMock } = makeController();
    jwtMock.verify.mockReturnValue(payload);

    await controller.postMessage({ message: 'xin chào' }, 'Bearer shaped-wrong');
    expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
    expect(chatMock.postMessage).toHaveBeenCalledWith({ message: 'xin chào' }, undefined);
  });

  it('degrades to anonymous when the revocation lookup throws', async () => {
    const { controller, jwtMock, prismaMock, chatMock } = makeController();
    jwtMock.verify.mockReturnValue({ sub: 'u1', role: 'CUSTOMER', tv: 1 });
    prismaMock.user.findUnique.mockRejectedValue(new Error('db down'));

    await controller.postMessage({ message: 'xin chào' }, 'Bearer good');
    expect(chatMock.postMessage).toHaveBeenCalledWith({ message: 'xin chào' }, undefined);
  });
});
