import { HttpStatus } from '@nestjs/common';
import type { ArgumentsHost } from '@nestjs/common';
import type { AbstractHttpAdapter } from '@nestjs/core';
import { Prisma } from '@prisma/client';
import { PrismaExceptionFilter } from './prisma-exception.filter';

function hostWith(response: { status: jest.Mock; json: jest.Mock }): ArgumentsHost {
  return {
    switchToHttp: () => ({ getResponse: () => response, getRequest: () => ({ url: '/api/v1/test' }) }),
    getArgByIndex: (index: number) => (index === 1 ? response : undefined),
    getArgs: () => [],
    getType: () => 'http',
  } as unknown as ArgumentsHost;
}

function makeResponse() {
  const response = { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() };
  return response;
}

function prismaError(code: string) {
  return new Prisma.PrismaClientKnownRequestError('raw message with user@example.com', {
    code,
    clientVersion: 'test',
  });
}

describe('PrismaExceptionFilter', () => {
  const adapter = { isHeadersSent: () => false, reply: jest.fn(), end: jest.fn() } as unknown as AbstractHttpAdapter;

  it.each([
    ['P2002', HttpStatus.CONFLICT, 'Dữ liệu đã tồn tại.'],
    ['P2003', HttpStatus.BAD_REQUEST, 'Dữ liệu tham chiếu không hợp lệ.'],
    ['P2016', HttpStatus.NOT_FOUND, 'Không tìm thấy dữ liệu.'],
    ['P2023', HttpStatus.BAD_REQUEST, 'Mã định danh không hợp lệ.'],
    ['P2025', HttpStatus.NOT_FOUND, 'Không tìm thấy dữ liệu.'],
    ['P2024', HttpStatus.SERVICE_UNAVAILABLE, 'Hệ thống đang bận, vui lòng thử lại sau.'],
  ])('maps %s to %i', (code, status, message) => {
    const response = makeResponse();
    const filter = new PrismaExceptionFilter(adapter);

    filter.catch(prismaError(code), hostWith(response));

    expect(response.status).toHaveBeenCalledWith(status);
    expect(response.json).toHaveBeenCalledWith({ statusCode: status, message });
  });

  it('keeps an unknown Prisma code a 500 and never echoes the raw message', () => {
    const response = makeResponse();
    const filter = new PrismaExceptionFilter(adapter);

    filter.catch(prismaError('P9999'), hostWith(response));

    expect(response.status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
    const body = response.json.mock.calls[0][0] as { message: string };
    expect(body.message).toBe('Internal server error');
    expect(JSON.stringify(body)).not.toContain('user@example.com');
  });

  it('leaves non-Prisma errors to the default Nest handling', () => {
    const response = makeResponse();
    const filter = new PrismaExceptionFilter(adapter);
    const error = new Error('boom');

    expect(() => filter.catch(error, hostWith(response))).not.toThrow();
    // The default handler writes a 500 body through the HTTP adapter, never
    // our Prisma-shaped response.
    expect(adapter.reply).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ statusCode: HttpStatus.INTERNAL_SERVER_ERROR }),
      HttpStatus.INTERNAL_SERVER_ERROR,
    );
  });
});
