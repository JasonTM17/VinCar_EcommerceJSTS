import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { AuditService, AUDIT_CSV_MAX_ROWS, auditLogsCsv } from './audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { AuditController } from './audit.controller';

describe('AuditService audit explorer', () => {
  function makeService(overrides: { total?: number; actionGroups?: unknown[]; resourceGroups?: unknown[]; rows?: unknown[] } = {}) {
    const findMany = jest.fn().mockResolvedValue(overrides.rows ?? []);
    const count = jest.fn().mockResolvedValue(overrides.total ?? 0);
    const createMock = jest.fn().mockResolvedValue({});
    const groupBy = jest.fn().mockImplementation((args: { by: string[] }) => {
      if (args.by[0] === 'action') {
        return Promise.resolve(overrides.actionGroups ?? [{ action: 'ORDER_CREATED', _count: { _all: 3 } }]);
      }
      return Promise.resolve(overrides.resourceGroups ?? [{ resource: 'Order', _count: { _all: 2 } }]);
    });
    const prisma = {
      auditLog: { findMany, count, groupBy, create: createMock },
      $transaction: jest.fn(async (callback: (client: unknown) => unknown) =>
        callback({ auditLog: { findMany, count, groupBy, create: createMock } }),
      ),
    } as unknown as PrismaService;
    return { service: new AuditService(prisma), findMany, count, groupBy, createMock };
  }

  it('returns paginated rows, meta and facets with safe defaults', async () => {
    const { service, findMany, groupBy } = makeService({
      total: 42,
      actionGroups: [
        { action: 'ORDER_CREATED', _count: { _all: 2 } },
        { action: 'REFUND_PROCESSED', _count: { _all: 5 } },
      ],
      resourceGroups: [{ resource: 'Refund', _count: { _all: 4 } }],
    });
    const result = await service.search({});
    expect(findMany).toHaveBeenCalledWith({
      where: {},
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: 0,
      take: 25,
    });
    expect(result.meta).toEqual({ page: 1, limit: 25, total: 42, pages: 2, hasNext: true });
    expect(result.facets.actions).toEqual([
      { value: 'REFUND_PROCESSED', count: 5 },
      { value: 'ORDER_CREATED', count: 2 },
    ]);
    expect(result.facets.resources).toEqual([{ value: 'Refund', count: 4 }]);
    expect(groupBy).toHaveBeenCalledWith({ by: ['action'], where: {}, _count: { _all: true } });
  });

  it('applies keyword, action, resource, actor and date filters to rows but keeps facets on base filters', async () => {
    const { service, findMany, count, groupBy } = makeService({ total: 1, rows: [{ id: 'log-1' }] });
    await service.search({
      q: 'REFUND',
      action: 'REFUND_PROCESSED',
      resource: 'Refund',
      actorId: 'admin-1',
      from: '2026-01-01',
      to: '2026-01-31',
      page: '2',
      limit: '10',
    });
    const call = findMany.mock.calls[0][0];
    expect(call.skip).toBe(10);
    expect(call.take).toBe(10);
    expect(call.where.action).toBe('REFUND_PROCESSED');
    expect(call.where.resource).toBe('Refund');
    expect(call.where.actorId).toBe('admin-1');
    expect(call.where.createdAt).toEqual({
      gte: new Date('2026-01-01T00:00:00.000Z'),
      lte: new Date('2026-01-31T23:59:59.999Z'),
    });
    expect(call.where.OR).toHaveLength(4);
    expect(call.where.OR[0]).toEqual({ action: { contains: 'REFUND', mode: 'insensitive' } });
    expect(count).toHaveBeenCalledWith({ where: call.where });

    const facetWhere = groupBy.mock.calls[0][0].where;
    expect(facetWhere.actorId).toBe('admin-1');
    expect(facetWhere.OR).toHaveLength(4);
    expect(facetWhere.createdAt).toEqual(call.where.createdAt);
    expect(facetWhere).not.toHaveProperty('action');
    expect(facetWhere).not.toHaveProperty('resource');
  });

  it('accepts ISO datetimes with timezone and trims blank filters away', async () => {
    const { service, findMany } = makeService();
    await service.search({ q: '   ', action: '', from: '2026-01-01T08:30:00+07:00' });
    const call = findMany.mock.calls[0][0];
    expect(call.where).toEqual({
      createdAt: { gte: new Date('2026-01-01T08:30:00+07:00') },
    });
  });

  it.each([
    [{ page: '0' }, /page/],
    [{ page: 'abc' }, /page/],
    [{ limit: '101' }, /limit/],
    [{ limit: '-1' }, /limit/],
    [{ from: '2026-02-31' }, /from/],
    [{ to: '01/02/2026' }, /to/],
    [{ from: '2026-02-01', to: '2026-01-01' }, /from must not be after to/],
    [{ q: 'x'.repeat(101) }, /q/],
  ])('rejects invalid query %j with 400', async (query, message) => {
    const { service, findMany } = makeService();
    await expect(service.search(query)).rejects.toThrow(BadRequestException);
    await expect(service.search(query)).rejects.toThrow(message);
    expect(findMany).not.toHaveBeenCalled();
  });

  it('exports the same filtered rows as CSV bounded by the max row cap', async () => {
    const rows = [
      {
        id: 'log-1',
        actorId: 'admin-1',
        action: 'ORDER_CREATED',
        resource: 'Order',
        resourceId: 'ord-1',
        meta: { note: '=HYPERLINK("https://evil","x")' },
        createdAt: new Date('2026-01-02T03:04:05.000Z'),
      },
    ];
    const { service, findMany } = makeService({ rows });
    const csv = await service.exportCsv({ action: 'ORDER_CREATED', limit: '1' });
    expect(findMany).toHaveBeenCalledWith({
      where: { action: 'ORDER_CREATED' },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: AUDIT_CSV_MAX_ROWS,
    });
    const lines = csv.split('\n');
    expect(lines[0]).toBe('created_at,actor_id,action,resource,resource_id,meta');
    expect(lines[1]).toContain('2026-01-02T03:04:05.000Z,admin-1,ORDER_CREATED,Order,ord-1,"{""note"":""');
    expect(lines[1]).toContain('=HYPERLINK');
    expect(lines[1].endsWith('"')).toBe(true);
  });

  it('audits the PII-bearing export itself with the filters and row count', async () => {
    const rows = [{ id: 'log-1', actorId: 'admin-1', action: 'ORDER_CREATED', resource: 'Order', resourceId: 'ord-1', meta: {}, createdAt: new Date('2026-01-02T03:04:05.000Z') }];
    const { service, createMock } = makeService({ rows });

    await service.exportCsv({ action: 'ORDER_CREATED' }, 'admin-9');

    expect(createMock).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorId: 'admin-9',
        action: 'AUDIT_LOG_EXPORTED',
        resource: 'AuditLog',
        meta: expect.objectContaining({
          filters: expect.objectContaining({ action: 'ORDER_CREATED' }),
          rows: 1,
          truncated: false,
          maxRows: AUDIT_CSV_MAX_ROWS,
        }),
      }),
    });
  });

  it('escapes quotes, commas, newlines and formula prefixes in the pure CSV writer', () => {
    const csv = auditLogsCsv([
      {
        id: 'a',
        actorId: null,
        action: '+SUM(A1)',
        resource: 'Order, "x"',
        resourceId: null,
        meta: { line: 'a\nb' },
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
      },
    ]);
    expect(csv).toContain("'+SUM(A1),\"Order, \"\"x\"\"\"");
    expect(csv).toContain('"{""line"":""a\\nb""}"');
  });
});

describe('AuditController', () => {
  const search = jest.fn().mockResolvedValue({ data: [], meta: {}, facets: {} });
  const exportCsv = jest.fn().mockResolvedValue('created_at\n');
  const audit = { search, exportCsv } as unknown as AuditService;
  const controller = new AuditController(audit);

  beforeEach(() => jest.clearAllMocks());

  it('rejects non-ADMIN roles on list and CSV export with 403', () => {
    for (const role of ['CUSTOMER', 'SELLER', 'DEALER_MANAGER']) {
      expect(() => controller.list({ sub: 'u1', email: 'a@b.c', role }, {})).toThrow(ForbiddenException);
      expect(() => controller.exportCsv({ sub: 'u1', email: 'a@b.c', role }, {})).toThrow(ForbiddenException);
    }
    expect(search).not.toHaveBeenCalled();
    expect(exportCsv).not.toHaveBeenCalled();
  });

  it('forwards the validated query filters to search and exportCsv for ADMIN', async () => {
    const user = { sub: 'admin-1', email: 'admin@example.test', role: 'ADMIN' };
    const query = { action: 'REFUND_PROCESSED', page: '2' };
    await controller.list(user, query);
    await controller.exportCsv(user, query);
    expect(search).toHaveBeenCalledWith(query);
    // The exporting admin is forwarded so the service can write the access row.
    expect(exportCsv).toHaveBeenCalledWith(query, 'admin-1');
  });
});
