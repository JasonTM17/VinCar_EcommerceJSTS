import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { analyzeReviewPsychology, reviewDigestParagraphs, type PsychologyAnalysis } from '../rag/rag-review-digest';
import { AuditService } from '../audit/audit.service';
import { RedisService } from '../common/redis.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { maskReferralDisplayName } from '../referral/referral.service';
import type { CreateReviewDto, UpdateReviewDto } from './dto';
import {
  REVIEW_ADMIN_EXCERPT_LENGTH,
  REVIEW_BODY_MAX_LENGTH,
  REVIEW_DEFAULT_PAGE_SIZE,
  REVIEW_ELIGIBLE_ORDER_STATUSES,
  REVIEW_ERRORS,
  REVIEW_MAX_PAGE_SIZE,
  REVIEW_MODEL_ID_PATTERN,
  REVIEW_MODERATION_STATUSES,
  REVIEW_OWNED_MAX_ITEMS,
  REVIEW_REPLY_MAX_LENGTH,
  REVIEW_REPLY_MIN_LENGTH,
  REVIEW_SUMMARY_MAX_MODELS,
  REVIEW_TITLE_MAX_LENGTH,
} from './reviews.constants';

/** Review-row budget for the psychology report; hitting it flips `truncated`. */
const PSYCHOLOGY_REVIEW_CAP = 3_000;

/** Short in-process cache TTL for the expensive admin psychology aggregation. */
export const PSYCHOLOGY_REPORT_CACHE_TTL_MS = 30_000;

/** Redis pub/sub channel used to drop other replicas' psychology cache copies. */
export const PSYCHOLOGY_INVALIDATION_CHANNEL = 'autonova:reviews:psychology:invalidate';

export interface PsychologyReport {
  generatedAt: string;
  reviewCap: number;
  truncated: boolean;
  totals: {
    models: number;
    reviews: number;
    averageRating: number;
    distribution: Record<'1' | '2' | '3' | '4' | '5', number>;
  };
  aspects: PsychologyAnalysis['aspects'];
  strengths: PsychologyAnalysis['strengths'];
  frictions: PsychologyAnalysis['frictions'];
  models: Array<
    {
      id: string;
      name: string;
      slug: string;
      category: string | null;
      digestParagraphs: string[];
    } & PsychologyAnalysis
  >;
}

export interface AuthUser {
  sub: string;
  email: string;
  role: string;
}

type ReviewWithReviewer = {
  id: string;
  vehicleModelId: string;
  rating: number;
  title: string | null;
  body: string;
  status: string;
  adminReply: string | null;
  adminRepliedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  user: { name: string };
};

const REVIEWER_SELECT = {
  id: true,
  vehicleModelId: true,
  rating: true,
  title: true,
  body: true,
  status: true,
  adminReply: true,
  adminRepliedAt: true,
  createdAt: true,
  updatedAt: true,
  user: { select: { name: true } },
} satisfies Prisma.VehicleReviewSelect;

type OwnedReviewWithModel = ReviewWithReviewer & {
  vehicleModel: { id: string; name: string; slug: string };
};

const OWNED_REVIEW_SELECT = {
  ...REVIEWER_SELECT,
  vehicleModel: { select: { id: true, name: true, slug: true } },
} satisfies Prisma.VehicleReviewSelect;

type AdminReviewRow = {
  id: string;
  rating: number;
  title: string | null;
  body: string;
  status: string;
  adminReply: string | null;
  adminRepliedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  user: { id: string; name: string; email: string };
  vehicleModel: { id: string; name: string };
};

/**
 * Moderation rows carry the reviewer's real identity — the same exposure the
 * other admin list endpoints make (trade-in, orders) — plus the full body so a
 * moderator never decides on truncated evidence. The excerpt is display sugar.
 */
const ADMIN_REVIEW_SELECT = {
  id: true,
  rating: true,
  title: true,
  body: true,
  status: true,
  adminReply: true,
  adminRepliedAt: true,
  createdAt: true,
  updatedAt: true,
  user: { select: { id: true, name: true, email: true } },
  vehicleModel: { select: { id: true, name: true } },
} satisfies Prisma.VehicleReviewSelect;

function serializePublicReview(review: ReviewWithReviewer) {
  // Public reviews deliberately carry no userId, email, or even a user object:
  // the buyer's identity is reduced to the same privacy-first mask used by referrals.
  // The official admin reply is storefront content, not reviewer identity; its
  // timestamp is only exposed when a reply actually exists.
  return {
    id: review.id,
    rating: review.rating,
    title: review.title,
    body: review.body,
    reviewerDisplayName: maskReferralDisplayName(review.user.name),
    adminReply: review.adminReply ?? null,
    adminRepliedAt: review.adminReply ? review.adminRepliedAt ?? null : null,
    createdAt: review.createdAt,
    updatedAt: review.updatedAt,
  };
}

function serializeOwnedReview(review: ReviewWithReviewer) {
  return {
    ...serializePublicReview(review),
    vehicleModelId: review.vehicleModelId,
    status: review.status,
  };
}

function serializeOwnedReviewWithModel(review: OwnedReviewWithModel) {
  return {
    ...serializeOwnedReview(review),
    vehicleModel: {
      id: review.vehicleModel.id,
      name: review.vehicleModel.name,
      slug: review.vehicleModel.slug,
    },
  };
}

/** Word-boundary excerpt for the moderation table; keeps the ellipsis honest by only cutting overlong bodies. */
export function excerptReviewBody(body: string) {
  if (body.length <= REVIEW_ADMIN_EXCERPT_LENGTH) return body;
  const cut = body.slice(0, REVIEW_ADMIN_EXCERPT_LENGTH);
  const lastSpace = cut.lastIndexOf(' ');
  return `${lastSpace >= REVIEW_ADMIN_EXCERPT_LENGTH / 2 ? cut.slice(0, lastSpace) : cut}…`;
}

function serializeAdminReview(review: AdminReviewRow) {
  return {
    id: review.id,
    rating: review.rating,
    title: review.title,
    body: review.body,
    bodyExcerpt: excerptReviewBody(review.body),
    status: review.status,
    adminReply: review.adminReply ?? null,
    adminRepliedAt: review.adminReply ? review.adminRepliedAt ?? null : null,
    createdAt: review.createdAt,
    updatedAt: review.updatedAt,
    reviewer: { id: review.user.id, name: review.user.name, email: review.user.email },
    vehicleModel: { id: review.vehicleModel.id, name: review.vehicleModel.name },
  };
}

function cleanCreateInput(input: CreateReviewDto) {
  if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) {
    throw new BadRequestException(REVIEW_ERRORS.ratingInvalid);
  }
  if (typeof input.body !== 'string') throw new BadRequestException(REVIEW_ERRORS.bodyInvalid);
  const body = input.body.trim();
  if (body.length < 1 || body.length > REVIEW_BODY_MAX_LENGTH) throw new BadRequestException(REVIEW_ERRORS.bodyInvalid);

  let title: string | null = null;
  if (input.title !== undefined) {
    if (typeof input.title !== 'string') throw new BadRequestException(REVIEW_ERRORS.titleInvalid);
    const trimmed = input.title.trim();
    if (trimmed.length < 1 || trimmed.length > REVIEW_TITLE_MAX_LENGTH) throw new BadRequestException(REVIEW_ERRORS.titleInvalid);
    title = trimmed;
  }
  return { rating: input.rating, title, body };
}

function cleanReplyInput(input: unknown) {
  if (typeof input !== 'string') throw new BadRequestException(REVIEW_ERRORS.replyInvalid);
  const reply = input.trim();
  if (reply.length < REVIEW_REPLY_MIN_LENGTH || reply.length > REVIEW_REPLY_MAX_LENGTH) {
    throw new BadRequestException(REVIEW_ERRORS.replyInvalid);
  }
  return reply;
}

function cleanPatchInput(input: UpdateReviewDto) {
  const data: { rating?: number; title?: string; body?: string } = {};
  if (input.rating !== undefined) {
    if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) {
      throw new BadRequestException(REVIEW_ERRORS.ratingInvalid);
    }
    data.rating = input.rating;
  }
  if (input.title !== undefined) {
    if (typeof input.title !== 'string') throw new BadRequestException(REVIEW_ERRORS.titleInvalid);
    const title = input.title.trim();
    if (title.length < 1 || title.length > REVIEW_TITLE_MAX_LENGTH) throw new BadRequestException(REVIEW_ERRORS.titleInvalid);
    data.title = title;
  }
  if (input.body !== undefined) {
    if (typeof input.body !== 'string') throw new BadRequestException(REVIEW_ERRORS.bodyInvalid);
    const body = input.body.trim();
    if (body.length < 1 || body.length > REVIEW_BODY_MAX_LENGTH) throw new BadRequestException(REVIEW_ERRORS.bodyInvalid);
    data.body = body;
  }
  if (Object.keys(data).length === 0) throw new BadRequestException(REVIEW_ERRORS.nothingToUpdate);
  return data;
}

function normalizePagination(page: number | undefined, limit: number | undefined) {
  const normalizedPage = page ?? 1;
  const normalizedLimit = limit ?? REVIEW_DEFAULT_PAGE_SIZE;
  const valid =
    Number.isSafeInteger(normalizedPage) &&
    normalizedPage >= 1 &&
    Number.isSafeInteger(normalizedLimit) &&
    normalizedLimit >= 1 &&
    normalizedLimit <= REVIEW_MAX_PAGE_SIZE;
  if (!valid) throw new BadRequestException(REVIEW_ERRORS.paginationInvalid);
  const skip = (normalizedPage - 1) * normalizedLimit;
  if (!Number.isSafeInteger(skip)) throw new BadRequestException(REVIEW_ERRORS.paginationInvalid);
  return { page: normalizedPage, limit: normalizedLimit, skip };
}

function summarizeRatingGroups(groups: Array<{ rating: number; _count: { _all: number } }>) {
  const distribution: Record<'1' | '2' | '3' | '4' | '5', number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let count = 0;
  let ratingSum = 0;
  for (const group of groups) {
    if (!Number.isInteger(group.rating) || group.rating < 1 || group.rating > 5) continue;
    const bucket = String(group.rating) as keyof typeof distribution;
    distribution[bucket] += group._count._all;
    count += group._count._all;
    ratingSum += group.rating * group._count._all;
  }
  return {
    averageRating: count === 0 ? 0 : ratingSum / count,
    count,
    distribution,
  };
}

/** Service-boundary validation mirroring the DTO: allowlisted ids, deduped, non-empty, bounded. */
function normalizeSummaryModelIds(modelIds: unknown): string[] {
  if (!Array.isArray(modelIds)) throw new BadRequestException(REVIEW_ERRORS.modelIdsInvalid);
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const raw of modelIds) {
    if (typeof raw !== 'string') throw new BadRequestException(REVIEW_ERRORS.modelIdsInvalid);
    const id = raw.trim();
    if (!REVIEW_MODEL_ID_PATTERN.test(id)) throw new BadRequestException(REVIEW_ERRORS.modelIdsInvalid);
    if (seen.has(id)) continue;
    seen.add(id);
    unique.push(id);
  }
  if (unique.length === 0 || unique.length > REVIEW_SUMMARY_MAX_MODELS) {
    throw new BadRequestException(REVIEW_ERRORS.modelIdsInvalid);
  }
  return unique;
}

@Injectable()
export class ReviewsService implements OnModuleInit, OnModuleDestroy {
  private psychologyCache: { expiresAt: number; report: PsychologyReport } | null = null;
  private readonly instanceId = randomUUID();
  private unsubscribe: (() => void) | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    @Optional() private readonly redis?: RedisService,
  ) {}

  onModuleInit(): void {
    this.unsubscribe =
      this.redis?.subscribe(PSYCHOLOGY_INVALIDATION_CHANNEL, (message) => this.handleInvalidationMessage(message)) ?? null;
  }

  onModuleDestroy(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  /**
   * Creates the customer's single review for a model only when their own order
   * reached a deposit-backed state. There is no OrderItem table in this schema:
   * the honest purchase linkage is Order -> Quote.config.trimId -> VehicleTrim.modelId,
   * resolved in SQL rather than trusting client-supplied identifiers.
   */
  async create(userId: string, vehicleModelId: string, input: CreateReviewDto) {
    const cleaned = cleanCreateInput(input);
    const result = await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const vehicleModel = await tx.vehicleModel.findUnique({
        where: { id: vehicleModelId },
        select: { id: true },
      });
      if (!vehicleModel) throw new NotFoundException(REVIEW_ERRORS.vehicleNotFound);

      const existing = await tx.vehicleReview.findUnique({
        where: { userId_vehicleModelId: { userId, vehicleModelId } },
        select: { id: true },
      });
      if (existing) throw new ConflictException(REVIEW_ERRORS.alreadyExists);

      if (!(await this.hasEligiblePurchase(tx, userId, vehicleModelId))) {
        throw new ForbiddenException(REVIEW_ERRORS.notEligible);
      }

      let review: ReviewWithReviewer;
      try {
        review = await tx.vehicleReview.create({
          data: {
            userId,
            vehicleModelId,
            rating: cleaned.rating,
            title: cleaned.title,
            body: cleaned.body,
            status: 'PUBLISHED',
          },
          select: REVIEWER_SELECT,
        });
      } catch (error) {
        // The composite unique key is the final guard for concurrent first reviews.
        if (this.isUniqueConflict(error)) throw new ConflictException(REVIEW_ERRORS.alreadyExists);
        throw error;
      }

      await this.audit.record(tx, {
        actorId: userId,
        action: 'REVIEW_CREATED',
        resource: 'VehicleReview',
        resourceId: review.id,
        meta: { vehicleModelId, rating: cleaned.rating },
      });
      return serializeOwnedReview(review);
    });
    this.invalidatePsychologyCache();
    return result;
  }

  /** Public paginated reviews plus exact all-page aggregates for one published model. */
  async listPublic(vehicleModelId: string, pageInput?: number, limitInput?: number) {
    const { page, limit, skip } = normalizePagination(pageInput, limitInput);
    const vehicleModel = await this.prisma.vehicleModel.findUnique({
      where: { id: vehicleModelId },
      select: { id: true, status: true },
    });
    if (!vehicleModel || vehicleModel.status !== 'PUBLISHED') {
      throw new NotFoundException(REVIEW_ERRORS.vehicleNotFound);
    }

    const where = { vehicleModelId, status: 'PUBLISHED' } satisfies Prisma.VehicleReviewWhereInput;
    const [reviews, total, ratingGroups] = await Promise.all([
      this.prisma.vehicleReview.findMany({
        where,
        select: REVIEWER_SELECT,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take: limit,
      }),
      this.prisma.vehicleReview.count({ where }),
      this.prisma.vehicleReview.groupBy({
        by: ['rating'],
        where,
        _count: { _all: true },
      }),
    ]);

    return {
      data: reviews.map(serializePublicReview),
      aggregate: summarizeRatingGroups(ratingGroups),
      meta: { page, limit, total, pages: Math.ceil(total / limit) },
    };
  }

  /**
   * Public batch aggregates for storefront cards and Product JSON-LD. One grouped
   * query covers every requested model; only PUBLISHED models with at least one
   * PUBLISHED review are returned (missing/unpublished/zero-review models omitted,
   * never a fabricated 0-star rating).
   */
  async modelSummaries(modelIds: string[]) {
    const normalized = normalizeSummaryModelIds(modelIds);
    const groups = await this.prisma.vehicleReview.groupBy({
      by: ['vehicleModelId', 'rating'],
      where: {
        status: 'PUBLISHED',
        vehicleModelId: { in: normalized },
        vehicleModel: { status: 'PUBLISHED' },
      },
      _count: { _all: true },
    });

    const groupsByModel = new Map<string, Array<{ rating: number; _count: { _all: number } }>>();
    for (const group of groups) {
      const bucket = groupsByModel.get(group.vehicleModelId) ?? [];
      bucket.push({ rating: group.rating, _count: group._count });
      groupsByModel.set(group.vehicleModelId, bucket);
    }

    const data: Array<{
      modelId: string;
      averageRating: number;
      count: number;
      distribution: Record<'1' | '2' | '3' | '4' | '5', number>;
    }> = [];
    for (const modelId of normalized) {
      const modelGroups = groupsByModel.get(modelId);
      if (!modelGroups) continue;
      const aggregate = summarizeRatingGroups(modelGroups);
      if (aggregate.count === 0) continue;
      data.push({ modelId, ...aggregate });
    }
    return { data };
  }

  /**
   * Owner-scoped review list for the customer account area. No pagination is
   * exposed because the composite unique key caps the natural shape at one
   * review per model; the defensive 100-row cap matches the other /me lists.
   * HIDDEN rows stay visible to their owner with their honest status.
   */
  async listOwn(userId: string) {
    const reviews = await this.prisma.vehicleReview.findMany({
      where: { userId },
      select: OWNED_REVIEW_SELECT,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: REVIEW_OWNED_MAX_ITEMS,
    });
    return reviews.map(serializeOwnedReviewWithModel);
  }

  /** Owner edit. Moderation state is deliberately untouched: editing a HIDDEN review never republishes it. */
  async updateOwn(userId: string, id: string, input: UpdateReviewDto) {
    const data = cleanPatchInput(input);
    const result = await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const existing = await tx.vehicleReview.findUnique({
        where: { id },
        select: { id: true, userId: true, status: true, vehicleModelId: true },
      });
      if (!existing) throw new NotFoundException(REVIEW_ERRORS.notFound);
      if (existing.userId !== userId) throw new ForbiddenException(REVIEW_ERRORS.forbidden);

      const claimed = await tx.vehicleReview.updateMany({
        where: { id, userId },
        data,
      });
      if (claimed.count === 0) throw new NotFoundException(REVIEW_ERRORS.notFound);

      const updated = await tx.vehicleReview.findUniqueOrThrow({
        where: { id },
        select: REVIEWER_SELECT,
      });
      await this.audit.record(tx, {
        actorId: userId,
        action: 'REVIEW_UPDATED',
        resource: 'VehicleReview',
        resourceId: id,
        meta: { vehicleModelId: existing.vehicleModelId, status: existing.status, fields: Object.keys(data) },
      });
      return serializeOwnedReview(updated);
    });
    this.invalidatePsychologyCache();
    return result;
  }

  /** Owner hard delete. The audit row is not a copy of the review, so deletion stays a real deletion. */
  async deleteOwn(userId: string, id: string) {
    const result = await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const existing = await tx.vehicleReview.findUnique({
        where: { id },
        select: { id: true, userId: true, status: true, vehicleModelId: true },
      });
      if (!existing) throw new NotFoundException(REVIEW_ERRORS.notFound);
      if (existing.userId !== userId) throw new ForbiddenException(REVIEW_ERRORS.forbidden);

      const deleted = await tx.vehicleReview.deleteMany({ where: { id, userId } });
      if (deleted.count === 0) throw new NotFoundException(REVIEW_ERRORS.notFound);

      await this.audit.record(tx, {
        actorId: userId,
        action: 'REVIEW_DELETED',
        resource: 'VehicleReview',
        resourceId: id,
        meta: { vehicleModelId: existing.vehicleModelId, status: existing.status },
      });
      return { id, deleted: true as const };
    });
    this.invalidatePsychologyCache();
    return result;
  }

  /**
   * Moderation queue: paginated exactly like the public list, optionally
   * filtered by moderation status. Reviewer identity is intentionally NOT
   * masked here — moderation decisions need the real account behind a review,
   * matching the exposure every other admin list endpoint already makes.
   */
  async listForAdmin(user: AuthUser, input: { page?: number; limit?: number; status?: string }) {
    this.requireAdmin(user);
    if (input.status !== undefined && !(REVIEW_MODERATION_STATUSES as readonly string[]).includes(input.status)) {
      throw new BadRequestException(REVIEW_ERRORS.statusFilterInvalid);
    }
    const { page, limit, skip } = normalizePagination(input.page, input.limit);
    const where = { ...(input.status ? { status: input.status } : {}) } satisfies Prisma.VehicleReviewWhereInput;
    const [reviews, total] = await Promise.all([
      this.prisma.vehicleReview.findMany({
        where,
        select: ADMIN_REVIEW_SELECT,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take: limit,
      }),
      this.prisma.vehicleReview.count({ where }),
    ]);
    return {
      data: reviews.map(serializeAdminReview),
      meta: { page, limit, total, pages: Math.ceil(total / limit) },
    };
  }

  /**
   * Customer-psychology report over published verified reviews, grouped per
   * model. It uses the exact analysis the RAG index embeds, so the numbers an
   * admin reads here are the numbers the assistant retrieves. Read-only and
   * ADMIN-only; no reviewer identity is exposed.
   */
  async psychologyReport(user: AuthUser): Promise<PsychologyReport> {
    this.requireAdmin(user);
    const now = Date.now();
    if (this.psychologyCache && now < this.psychologyCache.expiresAt) {
      return structuredClone(this.psychologyCache.report);
    }
    // Capture the invalidation generation before querying. A mutation that
    // commits while this read is in flight bumps the version so the stale
    // result is returned to this caller only and never written back to cache.
    const version = this.psychologyCacheVersion;

    const rows = await this.prisma.vehicleReview.findMany({
      where: { status: 'PUBLISHED', vehicleModel: { status: 'PUBLISHED' } },
      select: {
        rating: true,
        body: true,
        createdAt: true,
        vehicleModel: { select: { id: true, name: true, slug: true, category: true } },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: PSYCHOLOGY_REVIEW_CAP,
    });

    const byModel = new Map<string, { model: { id: string; name: string; slug: string; category: string | null }; reviews: Array<{ rating: number; body: string; createdAt: Date }> }>();
    for (const row of rows) {
      const entry = byModel.get(row.vehicleModel.id) ?? { model: row.vehicleModel, reviews: [] };
      entry.reviews.push({ rating: row.rating, body: row.body, createdAt: row.createdAt });
      byModel.set(row.vehicleModel.id, entry);
    }

    const models = [...byModel.values()]
      .map(({ model, reviews }) => {
        const analysis = analyzeReviewPsychology(reviews);
        return {
          id: model.id,
          name: model.name,
          slug: model.slug,
          category: model.category,
          ...analysis,
          digestParagraphs: reviewDigestParagraphs(model.name, reviews),
        };
      })
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'vi'));

    const platform = analyzeReviewPsychology(
      rows.map((row) => ({ rating: row.rating, body: row.body, createdAt: row.createdAt })),
    );
    const report: PsychologyReport = {
      generatedAt: new Date().toISOString(),
      // Mọi con số dưới đây chỉ tính trên `rows`; nếu chạm trần thì phải nói ra
      // thay vì để mẫu xe cũ biến mất khỏi báo cáo một cách im lặng.
      reviewCap: PSYCHOLOGY_REVIEW_CAP,
      truncated: rows.length >= PSYCHOLOGY_REVIEW_CAP,
      totals: { models: models.length, reviews: platform.count, averageRating: platform.averageRating, distribution: platform.distribution },
      aspects: platform.aspects,
      strengths: platform.strengths,
      frictions: platform.frictions,
      models,
    };
    if (this.psychologyCacheVersion === version) {
      this.psychologyCache = { expiresAt: Date.now() + PSYCHOLOGY_REPORT_CACHE_TTL_MS, report };
    }
    return structuredClone(report);
  }

  hideForAdmin(user: AuthUser, id: string, reason: string) {
    return this.moderateForAdmin(user, id, 'HIDE', reason);
  }

  publishForAdmin(user: AuthUser, id: string) {
    return this.moderateForAdmin(user, id, 'PUBLISH');
  }

  /**
   * Creates or replaces the official storefront reply. The text is stored
   * trimmed as plain text (never HTML), and the audit meta records only the
   * model and length so reply prose does not leak into audit logs. Moderation
   * state is untouched; a reply on a HIDDEN review stays historical until the
   * review is published again.
   */
  async replyForAdmin(user: AuthUser, id: string, replyInput: unknown) {
    this.requireAdmin(user);
    const reply = cleanReplyInput(replyInput);
    const result = await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const existing = await tx.vehicleReview.findUnique({
        where: { id },
        select: { id: true, vehicleModelId: true },
      });
      if (!existing) throw new NotFoundException(REVIEW_ERRORS.notFound);

      const adminRepliedAt = new Date();
      const claimed = await tx.vehicleReview.updateMany({
        where: { id },
        data: { adminReply: reply, adminRepliedAt },
      });
      if (claimed.count === 0) throw new NotFoundException(REVIEW_ERRORS.notFound);

      const updated = await tx.vehicleReview.findUniqueOrThrow({
        where: { id },
        select: ADMIN_REVIEW_SELECT,
      });
      await this.audit.record(tx, {
        actorId: user.sub,
        action: 'REVIEW_REPLIED',
        resource: 'VehicleReview',
        resourceId: id,
        meta: { vehicleModelId: existing.vehicleModelId, length: reply.length },
      });
      return serializeAdminReview(updated);
    });
    this.invalidatePsychologyCache();
    return result;
  }

  /** Clears the official reply while keeping the review row and its moderation state. */
  async removeReplyForAdmin(user: AuthUser, id: string) {
    this.requireAdmin(user);
    const result = await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const existing = await tx.vehicleReview.findUnique({
        where: { id },
        select: { id: true, vehicleModelId: true, adminReply: true },
      });
      if (!existing) throw new NotFoundException(REVIEW_ERRORS.notFound);

      const claimed = await tx.vehicleReview.updateMany({
        where: { id },
        data: { adminReply: null, adminRepliedAt: null },
      });
      if (claimed.count === 0) throw new NotFoundException(REVIEW_ERRORS.notFound);

      const updated = await tx.vehicleReview.findUniqueOrThrow({
        where: { id },
        select: ADMIN_REVIEW_SELECT,
      });
      await this.audit.record(tx, {
        actorId: user.sub,
        action: 'REVIEW_REPLY_REMOVED',
        resource: 'VehicleReview',
        resourceId: id,
        meta: { vehicleModelId: existing.vehicleModelId, hadReply: existing.adminReply != null },
      });
      return serializeAdminReview(updated);
    });
    this.invalidatePsychologyCache();
    return result;
  }

  /**
   * Moderation edge. Hiding a member's review requires an operator reason: the
   * reason is audited and sent to the author, so a review can never vanish
   * without the person who wrote it learning why.
   */
  private async moderateForAdmin(user: AuthUser, id: string, action: 'HIDE' | 'PUBLISH', reason?: string) {
    this.requireAdmin(user);
    const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
    if (action === 'HIDE' && trimmedReason.length < 3) throw new BadRequestException(REVIEW_ERRORS.reasonRequired);
    const result = await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const existing = await tx.vehicleReview.findUnique({
        where: { id },
        select: { id: true, status: true, vehicleModelId: true, userId: true },
      });
      if (!existing) throw new NotFoundException(REVIEW_ERRORS.notFound);

      const from = action === 'HIDE' ? 'PUBLISHED' : 'HIDDEN';
      const to = action === 'HIDE' ? 'HIDDEN' : 'PUBLISHED';
      if (existing.status !== from) throw new ConflictException(REVIEW_ERRORS.invalidState);

      // The source state is part of the conditional write, so two moderators can
      // never both claim the same edge and write duplicate lifecycle audits.
      const claimed = await tx.vehicleReview.updateMany({
        where: { id, status: from },
        data: { status: to },
      });
      if (claimed.count === 0) throw new ConflictException(REVIEW_ERRORS.invalidState);

      const updated = await tx.vehicleReview.findUniqueOrThrow({
        where: { id },
        select: REVIEWER_SELECT,
      });
      await this.audit.record(tx, {
        actorId: user.sub,
        action: action === 'HIDE' ? 'REVIEW_HIDDEN' : 'REVIEW_PUBLISHED',
        resource: 'VehicleReview',
        resourceId: id,
        meta: {
          vehicleModelId: existing.vehicleModelId,
          from,
          to,
          ...(action === 'HIDE' ? { reason: trimmedReason } : {}),
        },
      });
      if (action === 'HIDE') {
        await this.notifications.notify(
          existing.userId,
          'REVIEW_HIDDEN',
          'Đánh giá của bạn đã được ẩn',
          `Đánh giá của bạn đã được ẩn khỏi trang mẫu xe. Lý do: ${trimmedReason}.`,
          '/me?tab=reviews',
          tx,
        );
      }
      return serializeOwnedReview(updated);
    });
    this.invalidatePsychologyCache();
    return result;
  }

  /**
   * Exact purchase test without loading a customer's unbounded order history:
   * PostgreSQL joins the immutable quote configuration trim id to the catalog trim.
   */
  private async hasEligiblePurchase(tx: Prisma.TransactionClient, userId: string, vehicleModelId: string) {
    const rows = await tx.$queryRaw<Array<{ orderId: string }>>`
      SELECT o."id" AS "orderId"
      FROM "Order" o
      JOIN "Quote" q ON q."id" = o."quoteId"
      JOIN "VehicleTrim" vt ON vt."id" = (q."config" ->> 'trimId')
      WHERE o."userId" = ${userId}
        AND o."status" IN (${Prisma.join(REVIEW_ELIGIBLE_ORDER_STATUSES)})
        AND vt."modelId" = ${vehicleModelId}
      LIMIT 1
    `;
    return rows.length > 0;
  }

  private requireAdmin(user: Pick<AuthUser, 'role'>) {
    if (user.role !== 'ADMIN') throw new ForbiddenException(REVIEW_ERRORS.forbidden);
  }

  private psychologyCacheVersion = 0;

  private invalidatePsychologyCache() {
    this.invalidatePsychologyCacheLocally();
    this.publishPsychologyInvalidation();
  }

  private invalidatePsychologyCacheLocally() {
    this.psychologyCacheVersion += 1;
    this.psychologyCache = null;
  }

  private publishPsychologyInvalidation() {
    if (!this.redis) return;
    try {
      const published = this.redis.publish(
        PSYCHOLOGY_INVALIDATION_CHANNEL,
        JSON.stringify({ origin: this.instanceId }),
      );
      if (published && typeof published.catch === 'function') {
        void published.catch(() => undefined);
      }
    } catch {
      // Cross-replica invalidation is best-effort; a mutation must never fail
      // because Redis is unavailable or a publish call throws synchronously.
    }
  }

  private handleInvalidationMessage(message: string) {
    let origin: unknown;
    try {
      const parsed = JSON.parse(message) as { origin?: unknown } | null;
      origin = parsed && typeof parsed === 'object' ? parsed.origin : undefined;
    } catch {
      // Ignore malformed messages from the shared channel.
      return;
    }
    // Our own mutation already cleared the local cache before publishing.
    if (origin === this.instanceId) return;
    this.invalidatePsychologyCacheLocally();
  }

  private isUniqueConflict(error: unknown): boolean {
    return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
  }
}
