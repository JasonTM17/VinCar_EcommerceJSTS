import { Catch, HttpStatus, Logger } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import type { ArgumentsHost } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { AbstractHttpAdapter } from '@nestjs/core';

/**
 * Maps the Prisma failure modes that reach an unguarded query onto honest
 * HTTP status codes. Without this filter every one of them surfaces as an
 * opaque 500 (`POST /admin/catalog/vehicle-models` with a duplicate slug,
 * registering an email twice in the same instant, `findUniqueOrThrow` on a
 * deleted row), which reads as a server bug and hides the real cause from the
 * client. Unknown codes stay 500 but are logged once with the code only — the
 * Prisma message can embed row values (PII), so it is not logged.
 */
const PRISMA_STATUS: Record<string, { status: number; message: string }> = {
  P2002: { status: HttpStatus.CONFLICT, message: 'Dữ liệu đã tồn tại.' },
  P2003: { status: HttpStatus.BAD_REQUEST, message: 'Dữ liệu tham chiếu không hợp lệ.' },
  P2016: { status: HttpStatus.NOT_FOUND, message: 'Không tìm thấy dữ liệu.' },
  P2023: { status: HttpStatus.BAD_REQUEST, message: 'Mã định danh không hợp lệ.' },
  P2025: { status: HttpStatus.NOT_FOUND, message: 'Không tìm thấy dữ liệu.' },
  P2024: { status: HttpStatus.SERVICE_UNAVAILABLE, message: 'Hệ thống đang bận, vui lòng thử lại sau.' },
};

@Catch()
export class PrismaExceptionFilter extends BaseExceptionFilter {
  private readonly logger = new Logger(PrismaExceptionFilter.name);

  constructor(adapter: AbstractHttpAdapter) {
    super(adapter);
  }

  catch(exception: unknown, host: ArgumentsHost): void {
    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      const mapped = PRISMA_STATUS[exception.code];
      if (mapped) {
        const response = host.switchToHttp().getResponse();
        response.status(mapped.status).json({ statusCode: mapped.status, message: mapped.message });
        return;
      }
      this.logger.error(`Unhandled Prisma error ${exception.code}`);
      const response = host.switchToHttp().getResponse();
      response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({ statusCode: 500, message: 'Internal server error' });
      return;
    }
    // Everything else (HttpException included) keeps Nest's default handling.
    super.catch(exception, host);
  }
}
