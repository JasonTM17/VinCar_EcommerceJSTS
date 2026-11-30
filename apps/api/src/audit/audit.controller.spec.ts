import { ForbiddenException } from '@nestjs/common';

import { AuditService } from './audit.service';

import { AuditController } from './audit.controller';

describe('AuditController role guard', () => {
  const list = jest.fn().mockResolvedValue([]);
  const audit = { list } as unknown as AuditService;
  const controller = new AuditController(audit);

  beforeEach(() => list.mockClear());

  it('rejects non-ADMIN roles with a real 403 instead of a 200 empty body', () => {
    expect(() => controller.list({ role: 'CUSTOMER' })).toThrow(ForbiddenException);
    expect(() => controller.list({ role: 'DEALER_MANAGER' })).toThrow(ForbiddenException);
    expect(list).not.toHaveBeenCalled();
  });

  it('serves the audit log to ADMIN', () => {
    controller.list({ role: 'ADMIN' });
    expect(list).toHaveBeenCalled();
  });
});
