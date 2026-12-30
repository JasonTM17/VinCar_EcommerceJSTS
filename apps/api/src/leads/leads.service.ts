import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  canonicalLeadPhoneKey,
  LEAD_ACTIVE_DEDUPE_STATUSES,
  LEAD_DEFAULT_LIMIT,
  LEAD_DEFAULT_PAGE,
  LEAD_DEDUPE_WINDOW_MS,
  LEAD_ERRORS,
  LEAD_MAX_LIMIT,
  LEAD_MAX_PAGE,
  LEAD_MIN_LIMIT,
  LEAD_QUERY_MAX_LENGTH,
  LEAD_STATUSES,
  type LeadStatus,
} from './leads.constants';
import {
  assertLeadConsent,
  normalizeLeadDealerId,
  normalizeLeadEmail,
  normalizeLeadMessage,
  normalizeLeadModelSlug,
  normalizeLeadName,
  normalizeLeadNote,
  normalizeLeadPhone,
  normalizeLeadSessionId,
  normalizeLeadStatus,
  type CreateLeadDto,
  type UpdateLeadDto,
} from './leads.dto';

export interface LeadAuthUser {
  sub: string;
  email?: string;
  role?: string;
}

export interface LeadAdminQueryInput {
  status?: unknown;
  q?: unknown;
  page?: unknown;
  limit?: unknown;
}

export interface LeadAdminQuery {
  status?: LeadStatus;
  q?: string;
  page: number;
  limit: number;
}

export interface LeadSubmitResult {
  status: 'NEW';
  already: boolean;
}

const ADMIN_LEAD_SELECT = {
  id: true,
  name: true,
  phone: true,
  email: true,
  message: true,
  modelSlug: true,
  modelName: true,
  status: true,
  dealerId: true,
  dealer: { select: { name: true } },
  note: true,
  contactedAt: true,
  createdAt: true,
  updatedAt: true,
  userId: true,
  sessionId: true,
} satisfies Prisma.ChatLeadSelect;

type AdminLeadRecord = Prisma.ChatLeadGetPayload<{ select: typeof ADMIN_LEAD_SELECT }>;

function serializeAdminRow(row: AdminLeadRecord) {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    email: row.email,
    message: row.message,
    modelSlug: row.modelSlug,
    modelName: row.modelName,
    status: row.status,
    dealerId: row.dealerId,
    dealerName: row.dealer?.name ?? null,
    note: row.note,
    contactedAt: row.contactedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    linkedAccount: row.userId !== null,
    sessionId: row.sessionId,
  };
}

function parseStringParam(value: unknown, message: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw new BadRequestException(message);
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function parseBoundedInt(value: unknown, fallback: number, min: number, max: number, message: string): number {
  if (value === undefined) return fallback;
  if (typeof value !== 'string') throw new BadRequestException(message);
  const trimmed = value.trim();
  if (trimmed === '') return fallback;
  if (!/^\d+$/.test(trimmed)) throw new BadRequestException(message);
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) throw new BadRequestException(message);
  return parsed;
}

export function parseLeadAdminQuery(input: LeadAdminQueryInput = {}): LeadAdminQuery {
  const statusRaw = parseStringParam(input.status, LEAD_ERRORS.statusInvalid);
  if (statusRaw !== undefined && !(LEAD_STATUSES as readonly string[]).includes(statusRaw)) {
    throw new BadRequestException(LEAD_ERRORS.statusInvalid);
  }
  const status = statusRaw as LeadStatus | undefined;

  const q = parseStringParam(input.q, LEAD_ERRORS.queryInvalid);
  if (q !== undefined && q.length > LEAD_QUERY_MAX_LENGTH) throw new BadRequestException(LEAD_ERRORS.queryInvalid);

  const page = parseBoundedInt(input.page, LEAD_DEFAULT_PAGE, 1, LEAD_MAX_PAGE, LEAD_ERRORS.paginationInvalid);
  const limit = parseBoundedInt(
    input.limit,
    LEAD_DEFAULT_LIMIT,
    LEAD_MIN_LIMIT,
    LEAD_MAX_LIMIT,
    LEAD_ERRORS.paginationInvalid,
  );
  return { status, q, page, limit };
}

@Injectable()
export class LeadsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Public callback-lead capture. Links the signed-in account by verified user
   * id (never by claimed email), validates published models and owned/guest
   * chat sessions, and absorbs a repeated open lead for the same phone/model
   * within 24h with a generic response that never leaks the existing row.
   */
  async submit(input: CreateLeadDto, authUser?: LeadAuthUser | null): Promise<LeadSubmitResult> {
    assertLeadConsent(input.consent);
    const name = normalizeLeadName(input.name);
    const phone = normalizeLeadPhone(input.phone);
    const email = normalizeLeadEmail(input.email);
    const message = normalizeLeadMessage(input.message);
    const modelSlug = normalizeLeadModelSlug(input.modelSlug);
    const sessionId = normalizeLeadSessionId(input.sessionId);
    const phoneKey = canonicalLeadPhoneKey(phone);
    const userId =
      authUser && typeof authUser.sub === 'string' && authUser.sub.length > 0 ? authUser.sub : null;

    let modelName: string | null = null;
    if (modelSlug !== null) {
      const model = await this.prisma.vehicleModel.findUnique({
        where: { slug: modelSlug },
        select: { slug: true, name: true, status: true },
      });
      if (!model || model.status !== 'PUBLISHED') throw new BadRequestException(LEAD_ERRORS.modelInvalid);
      modelName = model.name;
    }

    if (sessionId !== null) {
      const session = await this.prisma.chatSession.findUnique({
        where: { id: sessionId },
        select: { id: true, userId: true },
      });
      if (!session) throw new BadRequestException(LEAD_ERRORS.sessionInvalid);
      if (session.userId !== null && session.userId !== userId) {
        throw new BadRequestException(LEAD_ERRORS.sessionInvalid);
      }
    }

    return this.prisma.$transaction(async (tx) => {
      // Serialize concurrent submissions for the same phone/model key so the
      // second transaction observes the row inserted by the first.
      const lockKey = `chat-lead:${phoneKey}:${modelSlug ?? ''}`;
      // $executeRaw returns a row count without deserializing the PostgreSQL
      // `void` result that $queryRaw cannot map.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
      const since = new Date(Date.now() - LEAD_DEDUPE_WINDOW_MS);
      const duplicate = await tx.chatLead.findFirst({
        where: {
          phoneKey,
          modelSlug,
          status: { in: [...LEAD_ACTIVE_DEDUPE_STATUSES] },
          createdAt: { gte: since },
        },
        orderBy: { createdAt: 'desc' },
        select: { id: true },
      });
      if (duplicate) return { status: 'NEW', already: true };

      const created = await tx.chatLead.create({
        data: {
          sessionId,
          userId,
          name,
          phone,
          phoneKey,
          email,
          message,
          modelSlug,
          modelName,
          status: 'NEW',
          consent: true,
        },
        select: { id: true },
      });
      await this.audit.record(tx, {
        actorId: userId,
        action: 'CHAT_LEAD_CREATED',
        resource: 'ChatLead',
        resourceId: created.id,
        meta: {
          modelSlug,
          hasEmail: email !== null,
          hasMessage: message !== null,
          linkedAccount: userId !== null,
        },
      });
      return { status: 'NEW', already: false };
    });
  }

  /** Admin queue: filtered page plus exact global per-status summary counts. */
  async list(input: LeadAdminQueryInput = {}) {
    const { status, q, page, limit } = parseLeadAdminQuery(input);
    const where: Prisma.ChatLeadWhereInput = {
      ...(status ? { status } : {}),
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: 'insensitive' } },
              { phone: { contains: q, mode: 'insensitive' } },
              { email: { contains: q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [rows, total, groups] = await Promise.all([
      this.prisma.chatLead.findMany({
        where,
        select: ADMIN_LEAD_SELECT,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.chatLead.count({ where }),
      this.prisma.chatLead.groupBy({
        by: ['status'],
        _count: { _all: true },
      }),
    ]);

    const summary = { total: 0, new: 0, contacted: 0, qualified: 0, closed: 0 };
    for (const group of groups) {
      const count = group._count._all;
      summary.total += count;
      if (group.status === 'NEW') summary.new = count;
      else if (group.status === 'CONTACTED') summary.contacted = count;
      else if (group.status === 'QUALIFIED') summary.qualified = count;
      else if (group.status === 'CLOSED') summary.closed = count;
    }

    return {
      data: rows.map(serializeAdminRow),
      meta: { page, limit, total, pages: Math.ceil(total / limit) },
      summary,
    };
  }

  /**
   * Admin lead follow-up update: validates optional status/note/dealerId,
   * stamps contactedAt the first time a lead becomes CONTACTED, audits inside
   * the same transaction, and returns the serialized admin row.
   */
  async update(actorId: string, id: string, input: UpdateLeadDto) {
    const hasStatus = input.status !== undefined;
    const hasNote = input.note !== undefined;
    const hasDealer = input.dealerId !== undefined;
    if (!hasStatus && !hasNote && !hasDealer) throw new BadRequestException(LEAD_ERRORS.updateEmpty);

    const status = hasStatus ? normalizeLeadStatus(input.status) : undefined;
    const note = hasNote ? normalizeLeadNote(input.note) : undefined;
    const dealerId = hasDealer ? normalizeLeadDealerId(input.dealerId) : undefined;

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.chatLead.findUnique({
        where: { id },
        select: ADMIN_LEAD_SELECT,
      });
      if (!existing) throw new NotFoundException(LEAD_ERRORS.notFound);

      if (dealerId !== undefined && dealerId !== null) {
        const dealer = await tx.dealer.findUnique({
          where: { id: dealerId },
          select: { id: true, status: true },
        });
        if (!dealer || dealer.status !== 'ACTIVE') throw new BadRequestException(LEAD_ERRORS.dealerInvalid);
      }

      const data: Prisma.ChatLeadUncheckedUpdateInput = {};
      if (status !== undefined) data.status = status;
      if (note !== undefined) data.note = note;
      if (dealerId !== undefined) data.dealerId = dealerId;
      if (status === 'CONTACTED' && existing.contactedAt === null) data.contactedAt = new Date();

      const updated = await tx.chatLead.update({
        where: { id },
        data,
        select: ADMIN_LEAD_SELECT,
      });

      await this.audit.record(tx, {
        actorId,
        action: 'CHAT_LEAD_UPDATED',
        resource: 'ChatLead',
        resourceId: id,
        meta: {
          statusFrom: existing.status,
          statusTo: status ?? existing.status,
          hasNote: note !== undefined && note !== null,
          dealerId: dealerId ?? null,
        },
      });

      return serializeAdminRow(updated);
    });
  }
}
