import { ForbiddenException } from '@nestjs/common';

import { AuditService } from './audit.service';

import { AuditController } from './audit.controller';

describe('AuditController role guard', () => {
  const list = jest.fn().mockResolvedValue([]);
  const audit = { list } as unknown as AuditService;
  const controller = new AuditController(audit);

  beforeEach(() => list.mockClear());

  it('rejects non-ADMIN roles with a real 403 instead of a 200 empty body', () => {
    for (const role of ['CUSTOMER', 'SELLER', 'DEALER_MANAGER']) {
      expect(() => controller.list({ role })).toThrow(ForbiddenException);
    }
    expect(list).not.toHaveBeenCalled();
  });

  it('serves the audit log to ADMIN and passes the service result through', async () => {
    const rows = [{ id: 'log-1', action: 'REFUND_PROCESSED' }];
    list.mockResolvedValueOnce(rows);
    await expect(controller.list({ role: 'ADMIN' })).resolves.toBe(rows);
    expect(list).toHaveBeenCalledTimes(1);
  });

  it('forwards no filters — the single surviving handler takes no query params', () => {
    // The web app has no audit screen (nothing under apps/web/src references
    // audit-logs), so no caller sends filters; the duplicate admin controller
    // route this replaces accepted none either. This pins the contract so a
    // future filter parameter is added deliberately, here and in the UI.
    controller.list({ role: 'ADMIN' });
    expect(list).toHaveBeenCalledWith();
  });
});
