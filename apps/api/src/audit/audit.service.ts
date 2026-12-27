import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export interface AuditEntry {
  actorId?: string | null;
  action: string;
  resource: string;
  resourceId?: string | null;
  meta?: Prisma.InputJsonValue;
}

export const AUDIT_DEFAULT_LIMIT = 25;
export const AUDIT_MAX_LIMIT = 100;
export const AUDIT_CSV_MAX_ROWS = 5000;

export interface AuditLogQueryInput {
  q?: string;
  action?: string;
  resource?: string;
  actorId?: string;
  from?: string;
  to?: string;
  page?: string;
  limit?: string;
}

type AuditRow = {
  id: string;
  actorId: string | null;
  action: string;
  resource: string;
  resourceId: string | null;
  meta: Prisma.JsonValue | null;
  createdAt: Date;
};

type ParsedFilters = {
  baseWhere: Prisma.AuditLogWhereInput;
  action?: string;
  resource?: string;
};

function cleanText(value: string | undefined, field: string, maxLength: number): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw new BadRequestException(`${field} must be a string`);
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > maxLength) throw new BadRequestException(`${field} must be at most ${maxLength} characters`);
  return trimmed;
}

function parsePositiveInt(value: string | undefined, field: string, fallback: number, min: number, max: number): number {
  const trimmed = cleanText(value, field, 10);
  if (trimmed === undefined) return fallback;
  if (!/^\d+$/.test(trimmed)) throw new BadRequestException(`${field} must be an integer between ${min} and ${max}`);
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    throw new BadRequestException(`${field} must be an integer between ${min} and ${max}`);
  }
  return parsed;
}

function parseDateBound(value: string | undefined, field: 'from' | 'to'): Date | undefined {
  const trimmed = cleanText(value, field, 40);
  if (trimmed === undefined) return undefined;
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (dateOnly) {
    const year = Number(dateOnly[1]);
    const month = Number(dateOnly[2]);
    const day = Number(dateOnly[3]);
    const check = new Date(Date.UTC(year, month - 1, day));
    if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
      throw new BadRequestException(`${field} must be a valid ISO date (YYYY-MM-DD or ISO-8601 with timezone)`);
    }
    if (field === 'from') return new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
    return new Date(Date.UTC(year, month - 1, day, 23, 59, 59, 999));
  }
  const isoDateTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(trimmed);
  if (!isoDateTime) {
    throw new BadRequestException(`${field} must be a valid ISO date (YYYY-MM-DD or ISO-8601 with timezone)`);
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new BadRequestException(`${field} must be a valid ISO date (YYYY-MM-DD or ISO-8601 with timezone)`);
  }
  return parsed;
}

function parseFilters(input: AuditLogQueryInput): ParsedFilters {
  const q = cleanText(input.q, 'q', 100);
  const action = cleanText(input.action, 'action', 80);
  const resource = cleanText(input.resource, 'resource', 80);
  const actorId = cleanText(input.actorId, 'actorId', 64);
  const from = parseDateBound(input.from, 'from');
  const to = parseDateBound(input.to, 'to');
  if (from && to && from.getTime() > to.getTime()) {
    throw new BadRequestException('from must not be after to');
  }
  const baseWhere: Prisma.AuditLogWhereInput = {};
  if (from || to) {
    baseWhere.createdAt = {
      ...(from ? { gte: from } : {}),
      ...(to ? { lte: to } : {}),
    };
  }
  if (q) {
    baseWhere.OR = [
      { action: { contains: q, mode: 'insensitive' } },
      { resource: { contains: q, mode: 'insensitive' } },
      { resourceId: { contains: q, mode: 'insensitive' } },
      { actorId: { contains: q, mode: 'insensitive' } },
    ];
  }
  if (actorId) baseWhere.actorId = actorId;
  return { baseWhere, action, resource };
}

function facetValues(groups: Array<{ value: string; count: number }>) {
  return [...groups].sort((left, right) => right.count - left.count || left.value.localeCompare(right.value)).slice(0, 100);
}

function csvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function csvLine(values: Array<string | number | null | undefined>): string {
  return values.map(csvCell).join(',');
}

/** RFC-4180-style audit export without customer PII, neutralizing spreadsheet formulas. */
export function auditLogsCsv(rows: AuditRow[]): string {
  const lines = ['created_at,actor_id,action,resource,resource_id,meta'];
  for (const row of rows) {
    lines.push(
      csvLine([
        row.createdAt.toISOString(),
        row.actorId ?? '',
        row.action,
        row.resource,
        row.resourceId ?? '',
        row.meta === null || row.meta === undefined ? '' : JSON.stringify(row.meta),
      ]),
    );
  }
  return lines.join('\n');
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  /** Writes an audit record inside the caller's transaction. */
  async record(tx: Prisma.TransactionClient, entry: AuditEntry) {
    await tx.auditLog.create({
      data: {
        actorId: entry.actorId ?? null,
        action: entry.action,
        resource: entry.resource,
        resourceId: entry.resourceId ?? null,
        meta: entry.meta,
      },
    });
  }

  /**
   * Server-side audit explorer: keyword search across action/resource/id/actor,
   * exact action/resource/actor filters and an inclusive UTC date window.
   * Facets are computed from the base filters (without action/resource) so
   * selecting one does not collapse the other dropdown options.
   */
  async search(input: AuditLogQueryInput = {}) {
    const { baseWhere, action, resource } = parseFilters(input);
    const page = parsePositiveInt(input.page, 'page', 1, 1, 1_000_000);
    const limit = parsePositiveInt(input.limit, 'limit', AUDIT_DEFAULT_LIMIT, 1, AUDIT_MAX_LIMIT);
    const where: Prisma.AuditLogWhereInput = {
      ...baseWhere,
      ...(action ? { action } : {}),
      ...(resource ? { resource } : {}),
    };
    const [rows, total, actionGroups, resourceGroups] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.groupBy({ by: ['action'], where: baseWhere, _count: { _all: true } }),
      this.prisma.auditLog.groupBy({ by: ['resource'], where: baseWhere, _count: { _all: true } }),
    ]);
    return {
      data: rows,
      meta: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit),
        hasNext: page * limit < total,
      },
      facets: {
        actions: facetValues(actionGroups.map((group) => ({ value: group.action, count: group._count._all }))),
        resources: facetValues(resourceGroups.map((group) => ({ value: group.resource, count: group._count._all }))),
      },
    };
  }

  /**
   * Bounded CSV export of the same server-side audit filters. When an actor is
   * supplied the export is itself audited (filters, row count, truncation): the
   * file carries actor ids and arbitrary meta, i.e. personal data, so who pulled
   * which slice has to be answerable later.
   */
  async exportCsv(input: AuditLogQueryInput = {}, actorId?: string | null): Promise<string> {
    const { baseWhere, action, resource } = parseFilters(input);
    const where: Prisma.AuditLogWhereInput = {
      ...baseWhere,
      ...(action ? { action } : {}),
      ...(resource ? { resource } : {}),
    };
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.auditLog.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: AUDIT_CSV_MAX_ROWS,
      });
      if (actorId !== undefined) {
        await this.record(tx, {
          actorId: actorId ?? null,
          action: 'AUDIT_LOG_EXPORTED',
          resource: 'AuditLog',
          meta: {
            filters: {
              q: input.q ?? null,
              action: action ?? null,
              resource: resource ?? null,
              actorId: input.actorId ?? null,
              from: input.from ?? null,
              to: input.to ?? null,
            },
            rows: rows.length,
            truncated: rows.length >= AUDIT_CSV_MAX_ROWS,
            maxRows: AUDIT_CSV_MAX_ROWS,
          },
        });
      }
      return auditLogsCsv(rows);
    });
  }
}
