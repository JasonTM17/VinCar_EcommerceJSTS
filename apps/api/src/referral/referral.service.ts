import { randomInt } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { formatVndVi } from '../notifications/notification-copy';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { REFERRAL_CODE_PATTERN, REFERRAL_ERRORS, REFERRAL_REWARD_VND } from './referral.constants';

export { REFERRAL_CODE_PATTERN, REFERRAL_ERRORS, REFERRAL_REWARD_VND } from './referral.constants';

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
   */
  async cancelForOrder(tx: Prisma.TransactionClient, orderId: string, reason?: string, actorId?: string | null) {
    const referral = await tx.referral.findUnique({
      where: { orderId },
      select: { id: true, status: true, code: true, refereeUserId: true },
    });
    if (!referral || referral.status === 'CANCELLED') return { cancelled: false as const };

    const claimed = await tx.referral.updateMany({
      where: { id: referral.id, status: { not: 'CANCELLED' } },
      data: { status: 'CANCELLED', cancelledAt: new Date() },
    });
    if (claimed.count === 0) return { cancelled: false as const };

    await this.audit.record(tx, {
      actorId: actorId ?? null,
      action: 'REFERRAL_CANCELLED',
      resource: 'Referral',
      resourceId: referral.id,
      meta: { orderId, code: referral.code, previousStatus: referral.status, reason: reason ?? null },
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
