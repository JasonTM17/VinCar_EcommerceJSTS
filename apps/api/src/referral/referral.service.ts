import { randomInt } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { formatVndVi } from '../notifications/notification-copy';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { REFERRAL_CODE_PATTERN, REFERRAL_ERRORS, REFERRAL_REWARD_VND, REFERRAL_STATUSES } from './referral.constants';

export { REFERRAL_CODE_PATTERN, REFERRAL_ERRORS, REFERRAL_REWARD_VND, REFERRAL_STATUSES } from './referral.constants';

const REFERRAL_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I ambiguity
const REFERRAL_CODE_SUFFIX_LENGTH = 6;
const MAX_CODE_GENERATION_ATTEMPTS = 8;

/** Canonical server-side form: upper-case, whitespace-trimmed, strictly LV-XXXXXX. */
export function normalizeReferralCode(code: string): string {
  const normalized = code.trim().toUpperCase();
  if (!REFERRAL_CODE_PATTERN.test(normalized)) throw new BadRequestException(REFERRAL_ERRORS.invalidFormat);
  return normalized;
}

/** Generates one human-shareable code; the database unique index remains the final uniqueness guard. */
export function generateReferralCode(nextInt: (max: number) => number = (max) => randomInt(max)): string {
  let suffix = '';
  for (let index = 0; index < REFERRAL_CODE_SUFFIX_LENGTH; index += 1) {
    suffix += REFERRAL_CODE_ALPHABET[nextInt(REFERRAL_CODE_ALPHABET.length)];
  }
  return `LV-${suffix}`;
}

function firstLetter(value: string): string {
  return (Array.from(value)[0] ?? '').toLocaleUpperCase('vi-VN');
}

/**
 * Privacy-first display form. Examples:
 * "Nguyễn Văn An" -> "Nguyễn V. A***", "Nguyễn An" -> "Nguyễn A***".
 * Only the family name and initials are exposed; full given names, emails and
 * user ids never leave the referral endpoints.
 */
export function maskReferralDisplayName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'Khách hàng';
  if (parts.length === 1) return `${firstLetter(parts[0])}***`;
  const familyName = parts[0];
  const middleInitials = parts.slice(1, -1).map((part) => `${firstLetter(part)}.`).join(' ');
  const maskedGivenName = `${firstLetter(parts[parts.length - 1])}***`;
  return [familyName, middleInitials, maskedGivenName].filter(Boolean).join(' ');
}

@Injectable()
export class ReferralService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  protected generateCode(): string {
    return generateReferralCode();
  }

  /** Public validation: existence is answerable, identity is not — only a masked display name is returned. */
  async validate(codeInput: string) {
    const code = normalizeReferralCode(codeInput);
    const referrer = await this.prisma.user.findUnique({
      where: { referralCode: code },
      select: { name: true },
    });
    if (!referrer) return { valid: false as const };
    return { valid: true as const, referrerDisplayName: maskReferralDisplayName(referrer.name) };
  }

  /**
   * Customer-owned summary. Existing users have referralCode NULL after the
   * additive migration, so the first read mints one lazily; the unique index
   * plus retry loop handles the vanishingly rare generated-code collision.
   */
  async mine(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, referralCode: true },
    });
    if (!user) throw new NotFoundException(REFERRAL_ERRORS.userNotFound);
    const referralCode = user.referralCode ?? (await this.mintReferralCode(userId));

    const [referrals, statusGroups] = await Promise.all([
      this.prisma.referral.findMany({
        where: { referrerUserId: userId },
        include: { referee: { select: { name: true } } },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      this.prisma.referral.groupBy({
        by: ['status'],
        where: { referrerUserId: userId },
        _count: { _all: true },
      }),
    ]);

    const stats = { invited: 0, pending: 0, qualified: 0, rewarded: 0, cancelled: 0 };
    for (const group of statusGroups) {
      stats.invited += group._count._all;
      if (group.status === 'PENDING') stats.pending = group._count._all;
      else if (group.status === 'QUALIFIED') stats.qualified = group._count._all;
      else if (group.status === 'REWARDED') stats.rewarded = group._count._all;
      else if (group.status === 'CANCELLED') stats.cancelled = group._count._all;
    }

    return {
      referralCode,
      rewardType: 'CREDIT' as const,
      rewardVndPerSide: REFERRAL_REWARD_VND,
      stats,
      referrals: referrals.map((referral) => ({
        id: referral.id,
        status: referral.status,
        code: referral.code,
        rewardType: referral.rewardType,
        rewardVnd: referral.rewardVnd,
        refereeDisplayName: maskReferralDisplayName(referral.referee.name),
        createdAt: referral.createdAt,
        qualifiedAt: referral.qualifiedAt,
        rewardedAt: referral.rewardedAt,
        cancelledAt: referral.cancelledAt,
      })),
    };
  }

  /**
   * Admin operations list: bounded, status-filtered, newest-first referral
   * rows with both parties (masked names are not needed for staff fulfilment)
   * and zero-filled per-status counts/sums. Amounts stay per-side in `rewardVnd`
   * and two-sided in `rewardTotalVnd` (rewardVnd × 2).
   */
  async adminList(query: { status?: string; page?: string; limit?: string }) {
    const status = query.status?.trim().toUpperCase() || undefined;
    if (status && !(REFERRAL_STATUSES as readonly string[]).includes(status)) {
      throw new BadRequestException(REFERRAL_ERRORS.statusInvalid);
    }
    const requestedPage = Number(query.page);
    const requestedLimit = Number(query.limit);
    const page = Number.isSafeInteger(requestedPage) && requestedPage >= 1 ? requestedPage : 1;
    const limit = Number.isSafeInteger(requestedLimit) ? Math.min(100, Math.max(1, requestedLimit)) : 20;
    const where = status ? { status } : {};
    const [rows, total, groups] = await Promise.all([
      this.prisma.referral.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          code: true,
          status: true,
          rewardType: true,
          rewardVnd: true,
          orderId: true,
          referrerUserId: true,
          refereeUserId: true,
          createdAt: true,
          qualifiedAt: true,
          rewardedAt: true,
          cancelledAt: true,
          referrer: { select: { id: true, name: true, email: true } },
          referee: { select: { id: true, name: true, email: true } },
          order: { select: { id: true, status: true, amountVnd: true, dealerId: true, createdAt: true } },
        },
      }),
      this.prisma.referral.count({ where }),
      this.prisma.referral.groupBy({
        by: ['status'],
        _count: { _all: true },
        _sum: { rewardVnd: true },
      }),
    ]);

    const statuses: Record<string, { count: number; rewardVnd: string }> = Object.fromEntries(
      REFERRAL_STATUSES.map((key) => [key, { count: 0, rewardVnd: '0' }]),
    );
    let totalAll = 0;
    for (const group of groups) {
      totalAll += group._count._all;
      if (statuses[group.status]) {
        statuses[group.status] = {
          count: group._count._all,
          rewardVnd: (group._sum.rewardVnd ?? 0n).toString(),
        };
      }
    }

    return {
      data: rows.map((row) => ({
        id: row.id,
        code: row.code,
        status: row.status,
        rewardType: row.rewardType,
        rewardVnd: row.rewardVnd.toString(),
        rewardTotalVnd: (row.rewardVnd * 2n).toString(),
        orderId: row.orderId,
        referrerUserId: row.referrerUserId,
        refereeUserId: row.refereeUserId,
        createdAt: row.createdAt,
        qualifiedAt: row.qualifiedAt,
        rewardedAt: row.rewardedAt,
        cancelledAt: row.cancelledAt,
        referrer: row.referrer,
        referee: row.referee,
        order: row.order
          ? { ...row.order, amountVnd: row.order.amountVnd.toString() }
          : null,
      })),
      summary: { total: totalAll, statuses },
      meta: { page, limit, total, pages: Math.ceil(total / limit) },
    };
  }

  /**
   * QUALIFIED -> REWARDED manual fulfilment edge. The conditional update is
   * single-shot (a replayed/racing request gets a 400, never a second reward),
   * the audit row and both notifications commit in the same transaction.
   * `fulfilmentRef` is the operator's proof of the off-system credit and is
   * mandatory: it is what lets finance reconcile or reverse this promise.
   */
  async markRewarded(actorId: string, id: string, fulfilmentRef: string) {
    const ref = typeof fulfilmentRef === 'string' ? fulfilmentRef.trim() : '';
    if (ref.length < 3 || ref.length > 120) throw new BadRequestException(REFERRAL_ERRORS.fulfilmentRefRequired);
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.referral.findUnique({
        where: { id },
        select: {
          id: true,
          code: true,
          status: true,
          rewardVnd: true,
          referrerUserId: true,
          refereeUserId: true,
          orderId: true,
        },
      });
      if (!existing) throw new NotFoundException(REFERRAL_ERRORS.notFound);
      if (existing.status !== 'QUALIFIED') throw new BadRequestException(REFERRAL_ERRORS.notQualified);
      const rewardedAt = new Date();
      const rewardVnd = existing.rewardVnd > 0n ? existing.rewardVnd : REFERRAL_REWARD_VND;
      const claimed = await tx.referral.updateMany({
        where: { id, status: 'QUALIFIED' },
        data: { status: 'REWARDED', rewardedAt, rewardVnd, rewardType: 'CREDIT' },
      });
      if (claimed.count === 0) throw new BadRequestException(REFERRAL_ERRORS.notQualified);
      await this.audit.record(tx, {
        actorId,
        action: 'REFERRAL_REWARDED',
        resource: 'Referral',
        resourceId: id,
        meta: {
          code: existing.code,
          orderId: existing.orderId,
          rewardVnd: rewardVnd.toString(),
          rewardPerSide: true,
          totalRewardVnd: (rewardVnd * 2n).toString(),
          rewardedAt: rewardedAt.toISOString(),
          fulfilmentRef: ref,
        },
      });
      const reward = formatVndVi(rewardVnd);
      await this.notifications.notify(
        existing.referrerUserId,
        'REFERRAL_REWARDED',
        'Phần thưởng giới thiệu đã được ghi nhận',
        `Phần thưởng ${reward} cho mã ${existing.code} đã được xác nhận xử lý.`,
        '/me?tab=referral',
        tx,
      );
      await this.notifications.notify(
        existing.refereeUserId,
        'REFERRAL_REWARDED',
        'Phần thưởng giới thiệu đã được ghi nhận',
        `Phần thưởng ${reward} từ mã ${existing.code} đã được xác nhận xử lý.`,
        '/me?tab=referral',
        tx,
      );
      const updated = await tx.referral.findUniqueOrThrow({
        where: { id },
        select: { id: true, code: true, status: true, rewardVnd: true, rewardedAt: true },
      });
      return {
        id: updated.id,
        code: updated.code,
        status: updated.status,
        rewardVnd: updated.rewardVnd.toString(),
        rewardedAt: updated.rewardedAt,
        fulfilmentRef: ref,
      };
    });
  }

  /**
   * Creates the PENDING referral atomically inside the order transaction. A
   * referral is financial-adjacent, so unknown/self/duplicate codes fail the
   * order loudly rather than becoming best-effort attribution like utm codes.
   */
  async createForOrder(
    tx: Prisma.TransactionClient,
    input: { code: string; orderId: string; refereeUserId: string },
  ) {
    const code = normalizeReferralCode(input.code);
    const referrer = await tx.user.findUnique({
      where: { referralCode: code },
      select: { id: true },
    });
    if (!referrer) throw new BadRequestException(REFERRAL_ERRORS.invalid);
    if (referrer.id === input.refereeUserId) throw new BadRequestException(REFERRAL_ERRORS.selfReferral);

    const existing = await tx.referral.findUnique({
      where: { refereeUserId: input.refereeUserId },
      select: { id: true },
    });
    if (existing) throw new ConflictException(REFERRAL_ERRORS.alreadyReferred);

    let referral;
    try {
      referral = await tx.referral.create({
        data: {
          referrerUserId: referrer.id,
          refereeUserId: input.refereeUserId,
          orderId: input.orderId,
          code,
          status: 'PENDING',
          rewardType: 'CREDIT',
          rewardVnd: 0n,
        },
      });
    } catch (error) {
      // The referee unique key is the final guard for two concurrent first orders.
      if (this.isUniqueConflict(error)) throw new ConflictException(REFERRAL_ERRORS.alreadyReferred);
      throw error;
    }

    await this.audit.record(tx, {
      actorId: input.refereeUserId,
      action: 'REFERRAL_CREATED',
      resource: 'Referral',
      resourceId: referral.id,
      meta: { code, orderId: input.orderId, referrerUserId: referrer.id, refereeUserId: input.refereeUserId },
    });
    return referral;
  }

  /**
   * Marks the referral earned when the referee order reaches DEPOSIT_PAID.
   * The atomic status predicate makes provider/webhook replays idempotent and
   * a CANCELLED row can never be resurrected by a late payment race.
   */
  async qualifyForOrder(tx: Prisma.TransactionClient, orderId: string) {
    const referral = await tx.referral.findUnique({
      where: { orderId },
      select: { id: true, status: true, code: true, referrerUserId: true, refereeUserId: true },
    });
    if (!referral || referral.status !== 'PENDING') return { qualified: false as const };

    const claimed = await tx.referral.updateMany({
      where: { id: referral.id, status: 'PENDING' },
      data: {
        status: 'QUALIFIED',
        qualifiedAt: new Date(),
        rewardType: 'CREDIT',
        rewardVnd: REFERRAL_REWARD_VND,
      },
    });
    if (claimed.count === 0) return { qualified: false as const };

    await this.audit.record(tx, {
      actorId: referral.refereeUserId,
      action: 'REFERRAL_QUALIFIED',
      resource: 'Referral',
      resourceId: referral.id,
      meta: {
        orderId,
        code: referral.code,
        rewardType: 'CREDIT',
        rewardVnd: REFERRAL_REWARD_VND.toString(),
        rewardVndPerSide: true,
        beneficiaries: ['referrer', 'referee'],
        manualFulfilmentRequired: true,
      },
    });
    const reward = formatVndVi(REFERRAL_REWARD_VND);
    await this.notifications.notify(
      referral.referrerUserId,
      'REFERRAL_QUALIFIED',
      'Giới thiệu đủ điều kiện',
      `Một đơn hàng dùng mã ${referral.code} đã đủ điều kiện; phần thưởng mỗi bên là ${reward}.`,
      '/me?tab=referral',
      tx,
    );
    await this.notifications.notify(
      referral.refereeUserId,
      'REFERRAL_QUALIFIED',
      'Mã giới thiệu đủ điều kiện',
      `Mã ${referral.code} trên đơn hàng của bạn đã đủ điều kiện; phần thưởng mỗi bên là ${reward}.`,
      '/me?tab=referral',
      tx,
    );
    return { qualified: true as const, referralId: referral.id };
  }

  /**
   * Cancellation always propagates to the referral in the same order transaction.
   * rewardVnd is retained as historical evidence of the promise amount; only a
   * non-CANCELLED operational status represents a still-fulfillable promise.
   * A referral that was already REWARDED is flagged in the audit row: the credit
   * was issued off-system, so finance must claw it back by hand.
   */
  async cancelForOrder(tx: Prisma.TransactionClient, orderId: string, reason?: string, actorId?: string | null) {
    const referral = await tx.referral.findUnique({
      where: { orderId },
      select: { id: true, status: true, code: true, rewardVnd: true, refereeUserId: true },
    });
    if (!referral || referral.status === 'CANCELLED') return { cancelled: false as const };

    const claimed = await tx.referral.updateMany({
      where: { id: referral.id, status: { not: 'CANCELLED' } },
      data: { status: 'CANCELLED', cancelledAt: new Date() },
    });
    if (claimed.count === 0) return { cancelled: false as const };

    const wasRewarded = referral.status === 'REWARDED';
    await this.audit.record(tx, {
      actorId: actorId ?? null,
      action: 'REFERRAL_CANCELLED',
      resource: 'Referral',
      resourceId: referral.id,
      meta: {
        orderId,
        code: referral.code,
        previousStatus: referral.status,
        reason: reason ?? null,
        // A rewarded row already paid out off-system: finance needs the amount
        // and the explicit clawback signal, not just "cancelled".
        rewardClawbackRequired: wasRewarded,
        ...(wasRewarded ? { clawbackVnd: (referral.rewardVnd * 2n).toString() } : {}),
      },
    });
    return { cancelled: true as const, referralId: referral.id };
  }

  private async mintReferralCode(userId: string): Promise<string> {
    for (let attempt = 1; attempt <= MAX_CODE_GENERATION_ATTEMPTS; attempt += 1) {
      const candidate = this.generateCode();
      try {
        const claimed = await this.prisma.user.updateMany({
          where: { id: userId, referralCode: null },
          data: { referralCode: candidate },
        });
        if (claimed.count === 1) return candidate;

        // A concurrent first read may have minted this user's code first. Reuse
        // that row instead of overwriting it or treating the race as a collision.
        const current = await this.prisma.user.findUnique({
          where: { id: userId },
          select: { referralCode: true },
        });
        if (!current) throw new NotFoundException(REFERRAL_ERRORS.userNotFound);
        if (current.referralCode) return current.referralCode;
      } catch (error) {
        if (!this.isUniqueConflict(error)) throw error;
        // Candidate collided with another user's code; try a fresh candidate.
      }
    }
    throw new ConflictException(REFERRAL_ERRORS.generationFailed);
  }

  private isUniqueConflict(error: unknown): boolean {
    return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
  }
}
