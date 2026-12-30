import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthUser } from './engagement.types';
import type { JoinWaitlistDto } from './engagement.dto';
import {
  WAITLIST_ACTIVE_STATUSES,
  WAITLIST_DEFAULT_LIMIT,
  WAITLIST_DEFAULT_PAGE,
  WAITLIST_EMAIL_MAX_LENGTH,
  WAITLIST_ERRORS,
  WAITLIST_MANUAL_STATUSES,
  WAITLIST_MAX_LIMIT,
  WAITLIST_MAX_PAGE,
  WAITLIST_MIN_LIMIT,
  WAITLIST_MODEL_ID_PATTERN,
  WAITLIST_NAME_MAX_LENGTH,
  WAITLIST_OWN_MAX_ITEMS,
  WAITLIST_STATUSES,
  type WaitlistManualStatus,
} from './waitlist.constants';

const SERVICE_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const ADMIN_WAITLIST_SELECT = {
  id: true,
  email: true,
  name: true,
  modelId: true,
  trimId: true,
  status: true,
  notifiedAt: true,
  createdAt: true,
  model: { select: { name: true, slug: true } },
  trim: { select: { name: true } },
} satisfies Prisma.WaitlistEntrySelect;

type AdminWaitlistRecord = Prisma.WaitlistEntryGetPayload<{ select: typeof ADMIN_WAITLIST_SELECT }>;

const OWN_WAITLIST_SELECT = {
  id: true,
  modelId: true,
  trimId: true,
  status: true,
  createdAt: true,
  notifiedAt: true,
  model: { select: { name: true, slug: true } },
  trim: { select: { name: true } },
} satisfies Prisma.WaitlistEntrySelect;

type OwnWaitlistRecord = Prisma.WaitlistEntryGetPayload<{ select: typeof OWN_WAITLIST_SELECT }>;

export interface WaitlistAdminQueryInput {
  status?: unknown;
  modelId?: unknown;
  page?: unknown;
  limit?: unknown;
}

export interface WaitlistAdminQuery {
  status?: string;
  modelId?: string;
  page: number;
  limit: number;
}

function serializeAdminRow(row: AdminWaitlistRecord) {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    modelId: row.modelId,
    modelName: row.model?.name ?? null,
    modelSlug: row.model?.slug ?? null,
    trimId: row.trimId,
    trimName: row.trim?.name ?? null,
    status: row.status,
    notifiedAt: row.notifiedAt,
    createdAt: row.createdAt,
  };
}

function serializeOwnRow(row: OwnWaitlistRecord) {
  return {
    id: row.id,
    modelId: row.modelId,
    modelName: row.model?.name ?? null,
    modelSlug: row.model?.slug ?? null,
    trimId: row.trimId,
    trimName: row.trim?.name ?? null,
    status: row.status,
    createdAt: row.createdAt,
    notifiedAt: row.notifiedAt,
  };
}

function normalizeEmail(value: unknown): string {
  if (typeof value !== 'string') throw new BadRequestException(WAITLIST_ERRORS.emailInvalid);
  const normalized = value.trim().toLowerCase();
  if (!normalized || normalized.length > WAITLIST_EMAIL_MAX_LENGTH || !SERVICE_EMAIL_PATTERN.test(normalized)) {
    throw new BadRequestException(WAITLIST_ERRORS.emailInvalid);
  }
  return normalized;
}

function normalizeName(value: unknown): string | null {
  if (value === undefined) return null;
  if (typeof value !== 'string') throw new BadRequestException(WAITLIST_ERRORS.nameInvalid);
  const trimmed = value.trim();
  if (trimmed.length < 1 || trimmed.length > WAITLIST_NAME_MAX_LENGTH) {
    throw new BadRequestException(WAITLIST_ERRORS.nameInvalid);
  }
  return trimmed;
}

function validateIdToken(value: unknown, message: string): string {
  if (typeof value !== 'string' || !WAITLIST_MODEL_ID_PATTERN.test(value)) throw new BadRequestException(message);
  return value;
}

function parseStringParam(value: unknown, message: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw new BadRequestException(message);
  const trimmed = value.trim();
  return trimmed || undefined;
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

export function parseWaitlistAdminQuery(input: WaitlistAdminQueryInput = {}): WaitlistAdminQuery {
  const status = parseStringParam(input.status, WAITLIST_ERRORS.statusFilterInvalid);
  if (status && !(WAITLIST_STATUSES as readonly string[]).includes(status)) {
    throw new BadRequestException(WAITLIST_ERRORS.statusFilterInvalid);
  }
  const modelId = parseStringParam(input.modelId, WAITLIST_ERRORS.modelIdQueryInvalid);
  if (modelId && !WAITLIST_MODEL_ID_PATTERN.test(modelId)) {
    throw new BadRequestException(WAITLIST_ERRORS.modelIdQueryInvalid);
  }
  const page = parseBoundedInt(input.page, WAITLIST_DEFAULT_PAGE, 1, WAITLIST_MAX_PAGE, WAITLIST_ERRORS.paginationInvalid);
  const limit = parseBoundedInt(
    input.limit,
    WAITLIST_DEFAULT_LIMIT,
    WAITLIST_MIN_LIMIT,
    WAITLIST_MAX_LIMIT,
    WAITLIST_ERRORS.paginationInvalid,
  );
  return { status, modelId, page, limit };
}

@Injectable()
export class WaitlistService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  /**
   * Public demand capture: validated, published-only, deduplicated by active
   * email+model+trim. When a signed-in caller's verified account email matches
   * the submitted email, the entry is linked to that account (so an admin can
   * deliver the inbox notification). Guests remain userId=null and never get
   * the existing row id/status leaked back: an anonymous duplicate returns a
   * generic accepted response only.
   */
  async join(input: JoinWaitlistDto, authUser?: AuthUser | null) {
    const email = normalizeEmail(input.email);
    const name = normalizeName(input.name);
    const modelId = validateIdToken(input.modelId, WAITLIST_ERRORS.modelIdInvalid);
    const trimId = input.trimId === undefined ? null : validateIdToken(input.trimId, WAITLIST_ERRORS.trimIdInvalid);
    const authEmail = typeof authUser?.email === 'string' ? authUser.email.trim().toLowerCase() : '';
    const linkedUserId =
      typeof authUser?.sub === 'string' && authUser.sub.length > 0 && authEmail.length > 0 && authEmail === email
        ? authUser.sub
        : null;

    const model = await this.prisma.vehicleModel.findUnique({
      where: { id: modelId },
      select: { id: true, status: true },
    });
    if (!model || model.status !== 'PUBLISHED') throw new NotFoundException(WAITLIST_ERRORS.modelNotFound);

    if (trimId !== null) {
      const trim = await this.prisma.vehicleTrim.findUnique({
        where: { id: trimId },
        select: { id: true, modelId: true },
      });
      if (!trim || trim.modelId !== model.id) throw new BadRequestException(WAITLIST_ERRORS.trimInvalid);
    }

    const activeWhere: Prisma.WaitlistEntryWhereInput = {
      email,
      modelId,
      trimId,
      status: { in: [...WAITLIST_ACTIVE_STATUSES] },
    };
    const existingSelect = { id: true, status: true, userId: true } as const;

    try {
      return await this.prisma.$transaction(async (tx) => {
        const existing = await tx.waitlistEntry.findFirst({
          where: activeWhere,
          orderBy: { createdAt: 'desc' },
          select: existingSelect,
        });
        if (existing) {
          const owns = linkedUserId !== null && (existing.userId === null || existing.userId === linkedUserId);
          if (!owns) return { status: 'WAITING', already: true };
          if (existing.userId === null) {
            await tx.waitlistEntry.update({ where: { id: existing.id }, data: { userId: linkedUserId } });
          }
          return { id: existing.id, status: existing.status, already: true };
        }

        const created = await tx.waitlistEntry.create({
          data: {
            email,
            name,
            modelId,
            trimId,
            status: 'WAITING',
            userId: linkedUserId,
          },
          select: { id: true, status: true },
        });
        await this.audit.record(tx, {
          actorId: linkedUserId,
          action: 'WAITLIST_JOINED',
          resource: 'WaitlistEntry',
          resourceId: created.id,
          meta: { modelId, trimId, linkedAccount: linkedUserId !== null },
        });
        return { id: created.id, status: created.status, already: false };
      });
    } catch (error) {
      // The partial unique index (active email+model+trim, null-trim aware) is
      // the race backstop: a concurrent insert won, so converge on that row.
      if ((error as { code?: string } | null)?.code !== 'P2002') throw error;
      const raced = await this.prisma.waitlistEntry.findFirst({
        where: activeWhere,
        orderBy: { createdAt: 'desc' },
        select: existingSelect,
      });
      if (!raced) throw error;
      const owns = linkedUserId !== null && (raced.userId === null || raced.userId === linkedUserId);
      if (!owns) return { status: 'WAITING', already: true };
      if (raced.userId === null) {
        await this.prisma.waitlistEntry.update({ where: { id: raced.id }, data: { userId: linkedUserId } });
      }
      return { id: raced.id, status: raced.status, already: true };
    }
  }

  /** Customer-owned list: strictly linked by userId. Never returns emails. */
  async listMine(user: AuthUser) {
    const rows = await this.prisma.waitlistEntry.findMany({
      where: { userId: user.sub },
      select: OWN_WAITLIST_SELECT,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: WAITLIST_OWN_MAX_ITEMS,
    });
    return rows.map(serializeOwnRow);
  }

  private ownsEntry(entry: { userId: string | null }, user: AuthUser): boolean {
    return entry.userId !== null && entry.userId === user.sub;
  }

  /** Owner-scoped soft cancel: updates status CANCELLED, never deletes the row, 404 when foreign/missing. */
  async cancelMine(user: AuthUser, id: string) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.waitlistEntry.findUnique({
        where: { id },
        select: { id: true, userId: true, email: true, status: true },
      });
      if (!existing || !this.ownsEntry(existing, user)) throw new NotFoundException(WAITLIST_ERRORS.notFound);
      if (existing.status === 'CANCELLED') return { count: 0 };

      const updated = await tx.waitlistEntry.updateMany({
        where: { id, status: { not: 'CANCELLED' } },
        data: { status: 'CANCELLED' },
      });
      if (updated.count > 0) {
        await this.audit.record(tx, {
          actorId: user.sub,
          action: 'WAITLIST_CANCELLED',
          resource: 'WaitlistEntry',
          resourceId: id,
          meta: { previousStatus: existing.status, source: 'customer' },
        });
      }
      return { count: updated.count };
    });
  }

  /** Admin queue with exact global per-status summary counts (not page-scoped). */
  async adminList(input: WaitlistAdminQueryInput = {}) {
    const { status, modelId, page, limit } = parseWaitlistAdminQuery(input);
    const where: Prisma.WaitlistEntryWhereInput = {
      ...(status ? { status } : {}),
      ...(modelId ? { modelId } : {}),
    };
    const [rows, total, groups] = await Promise.all([
      this.prisma.waitlistEntry.findMany({
        where,
        select: ADMIN_WAITLIST_SELECT,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.waitlistEntry.count({ where }),
      this.prisma.waitlistEntry.groupBy({
        by: ['status'],
        _count: { _all: true },
      }),
    ]);

    const summary = { waiting: 0, notified: 0, fulfilled: 0, cancelled: 0 };
    for (const group of groups) {
      if (group.status === 'WAITING') summary.waiting = group._count._all;
      else if (group.status === 'NOTIFIED') summary.notified = group._count._all;
      else if (group.status === 'FULFILLED') summary.fulfilled = group._count._all;
      else if (group.status === 'CANCELLED') summary.cancelled = group._count._all;
    }

    return {
      data: rows.map(serializeAdminRow),
      meta: { page, limit, total, pages: Math.ceil(total / limit) },
      summary,
    };
  }

  /**
   * Transition WAITING -> NOTIFIED and write one inbox notification for a linked
   * account. Guest entries have no inbox, so they answer an honest 409; replaying
   * an already-NOTIFIED row is idempotent and never duplicates the notification.
   */
  async notify(actorId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.waitlistEntry.findUnique({
        where: { id },
        select: {
          id: true,
          status: true,
          userId: true,
          modelId: true,
          trimId: true,
          model: { select: { name: true, slug: true } },
          trim: { select: { name: true } },
        },
      });
      if (!existing) throw new NotFoundException(WAITLIST_ERRORS.notFound);
      if (existing.status === 'NOTIFIED') {
        return { id: existing.id, status: 'NOTIFIED', already: true, notificationId: null };
      }
      if (!existing.userId) throw new ConflictException(WAITLIST_ERRORS.guestNoInbox);
      if (existing.status !== 'WAITING') throw new BadRequestException(WAITLIST_ERRORS.invalidState);

      const notifiedAt = new Date();
      const claimed = await tx.waitlistEntry.updateMany({
        where: { id, status: 'WAITING' },
        data: { status: 'NOTIFIED', notifiedAt },
      });
      if (claimed.count === 0) {
        const current = await tx.waitlistEntry.findUnique({ where: { id }, select: { status: true } });
        if (current?.status === 'NOTIFIED') {
          return { id, status: 'NOTIFIED', already: true, notificationId: null };
        }
        throw new BadRequestException(WAITLIST_ERRORS.invalidState);
      }

      const modelName = existing.model.name;
      const slug = existing.model.slug;
      const trimName = existing.trim?.name ?? null;
      const trimSuffix = trimName ? ` (phiên bản ${trimName})` : '';
      const notification = await this.notifications.notify(
        existing.userId,
        'WAITLIST_AVAILABLE',
        `Mẫu xe ${modelName} có cập nhật mới`,
        `Mẫu xe ${modelName}${trimSuffix} vừa có cập nhật mới. Xem chi tiết tại /vehicles/${slug}.`,
        `/vehicles/${slug}`,
        tx,
      );
      await this.audit.record(tx, {
        actorId,
        action: 'WAITLIST_NOTIFIED',
        resource: 'WaitlistEntry',
        resourceId: id,
        meta: { modelId: existing.modelId, trimId: existing.trimId, notificationId: notification.id },
      });
      return { id, status: 'NOTIFIED', notifiedAt, notificationId: notification.id };
    });
  }

  /** Manual operational status change (WAITING|FULFILLED|CANCELLED); NOTIFIED only via notify. */
  async updateStatus(actorId: string, id: string, statusInput: unknown) {
    if (typeof statusInput !== 'string' || !(WAITLIST_MANUAL_STATUSES as readonly string[]).includes(statusInput)) {
      throw new BadRequestException(WAITLIST_ERRORS.statusInvalid);
    }
    const status = statusInput as WaitlistManualStatus;
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.waitlistEntry.findUnique({ where: { id }, select: ADMIN_WAITLIST_SELECT });
      if (!existing) throw new NotFoundException(WAITLIST_ERRORS.notFound);
      if (existing.status === status) return serializeAdminRow(existing);

      const claimed = await tx.waitlistEntry.updateMany({
        where: { id, status: existing.status },
        data: status === 'WAITING' ? { status, notifiedAt: null } : { status },
      });
      if (claimed.count === 0) throw new ConflictException(WAITLIST_ERRORS.statusConflict);

      const updated = await tx.waitlistEntry.findUniqueOrThrow({ where: { id }, select: ADMIN_WAITLIST_SELECT });
      await this.audit.record(tx, {
        actorId,
        action: 'WAITLIST_STATUS_CHANGED',
        resource: 'WaitlistEntry',
        resourceId: id,
        meta: { from: existing.status, to: status },
      });
      return serializeAdminRow(updated);
    });
  }
}
