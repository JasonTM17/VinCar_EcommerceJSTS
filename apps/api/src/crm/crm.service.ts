import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import {
  maskEmail,
  rfmFrequencyScore,
  rfmRecencyScore,
  rfmSegment,
  SEGMENT_LABELS_VI,
  type CustomerSegment,
} from '../customer-insights/customer-insights.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { CRM_COUPON_CODE_PATTERN } from './crm.dto';

const MS_PER_DAY = 86_400_000;
const VN_OFFSET_MS = 7 * 3_600_000;

export const OPPORTUNITY_TYPES = ['ALL', 'QUOTE_EXPIRING', 'TEST_DRIVE_FOLLOW_UP', 'AT_RISK_CUSTOMER'] as const;
export type OpportunityFilterType = (typeof OPPORTUNITY_TYPES)[number];
export type OpportunityType = Exclude<OpportunityFilterType, 'ALL'>;

export const OPPORTUNITY_DEFAULT_TYPE: OpportunityFilterType = 'ALL';
export const OPPORTUNITY_DEFAULT_LIMIT = 50;
export const OPPORTUNITY_MIN_LIMIT = 1;
export const OPPORTUNITY_MAX_LIMIT = 200;
export const OPPORTUNITY_DEFAULT_DAYS = 30;
export const OPPORTUNITY_MIN_DAYS = 7;
export const OPPORTUNITY_MAX_DAYS = 180;

/** Expiring quotes are urgent inside this short fixed horizon. */
export const QUOTE_EXPIRY_HORIZON_DAYS = 7;
/** Win-back targets have no non-cancelled order inside this window. */
export const AT_RISK_WINDOW_DAYS = 120;
/** Hard cap for every per-segment scan so the endpoint stays bounded under load. */
export const OPPORTUNITY_SCAN_LIMIT = 800;
export const CRM_COUPON_LIST_LIMIT = 50;
export const CRM_OFFER_NOTIFICATION_TYPE = 'ADMIN_OFFER';

export const CRM_ERRORS = {
  userNotFound: 'CRM_USER_NOT_FOUND: Không tìm thấy khách hàng cần gửi ưu đãi.',
  targetNotCustomer: 'CRM_TARGET_NOT_CUSTOMER: Chỉ có thể gửi ưu đãi cho tài khoản khách hàng.',
  userInvalid: 'CRM_USER_INVALID: Mã khách hàng không hợp lệ.',
  messageInvalid: 'CRM_MESSAGE_INVALID: Lời nhắn phải từ 3 đến 280 ký tự.',
  couponInvalid: 'CRM_COUPON_INVALID: Mã giảm giá không hợp lệ, không tồn tại, đã tắt hoặc hết hạn.',
} as const;

export interface OpportunityQuery {
  type: OpportunityFilterType;
  limit: number;
  days: number;
}

export interface SuggestedCoupon {
  code: string;
  name: string;
  discountType: string;
  discountValueVnd: string;
  minOrderVnd: string;
  maxDiscountVnd: string | null;
  endsAt: string;
  reason: string;
}

export interface OpportunityRow {
  id: string;
  type: OpportunityType;
  customerId: string;
  customerName: string;
  maskedEmail: string;
  reason: string;
  actionLabel: string;
  valueVnd: string | null;
  /** Win-back rows also expose historical spend explicitly; null for other segments. */
  totalSpendVnd: string | null;
  modelName: string | null;
  dealerName: string | null;
  quoteId: string | null;
  bookingId: string | null;
  bookingDate: string | null;
  expiresAt: string | null;
  lastOrderAt: string | null;
  rfmSegment: CustomerSegment;
  rfmLabel: string;
  suggestedCoupon: SuggestedCoupon | null;
}

export interface OpportunitiesResponse {
  summary: {
    total: number;
    byType: Record<OpportunityType, number>;
  };
  data: OpportunityRow[];
}

export interface ActiveCouponRow {
  code: string;
  name: string;
  discountType: string;
  discountValueVnd: string;
  minOrderVnd: string;
  maxDiscountVnd: string | null;
  endsAt: string;
}

export interface ActiveCouponsResponse {
  data: ActiveCouponRow[];
}

export interface SendOfferInput {
  actorId: string;
  userId: string;
  couponCode?: string;
  message?: string;
}

export interface SendOfferResult {
  notificationId: string;
  userId: string;
  couponCode: string | null;
}

type OpportunityDraft = Omit<OpportunityRow, 'rfmSegment' | 'rfmLabel' | 'suggestedCoupon'> & {
  sortValue: bigint;
  sortAt: number;
};

export interface SuggestedCouponCandidate {
  code: string;
  name: string;
  discountType: string;
  discountValueVnd: string;
  minOrderVnd: string;
  maxDiscountVnd: string | null;
  endsAt: Date;
}

interface SuggestionCandidateInternal extends SuggestedCouponCandidate {
  id: string;
  perUserLimit: number;
}

interface SuggestionContext {
  candidates: SuggestionCandidateInternal[];
  perUserByCoupon: Map<string, Map<string, number>>;
}

interface QuoteRow {
  id: string;
  userId: string;
  totalVnd: bigint | number | string;
  expiresAt: Date | string;
  snapshot: unknown;
  user?: { name?: string | null; email?: string | null } | null;
}

interface TestDriveRow {
  id: string;
  userId: string;
  modelSlug?: string | null;
  slot?: { date?: Date | string | null; startTime?: string | null } | null;
  dealer?: { name?: string | null } | null;
  user?: { name?: string | null; email?: string | null } | null;
}

interface OrderGroupRow {
  userId: string;
  _sum?: { amountVnd?: bigint | number | string | null } | null;
  _count?: { _all?: number | bigint | string | null } | null;
  _max?: { createdAt?: Date | string | null } | null;
}

interface UserRow {
  id: string;
  name?: string | null;
  email?: string | null;
}

interface CouponRow {
  id: string;
  code: string;
  name: string;
  discountType: string;
  discountValue: bigint | number | string;
  minOrderVnd: bigint | number | string;
  maxDiscountVnd: bigint | number | string | null;
  endsAt: Date | string;
  usageLimit: number | null;
  perUserLimit?: number | null;
  assignedUserId?: string | null;
  status?: string;
  startsAt?: Date | string;
}

interface OfferCouponRow {
  id: string;
  code: string;
  name: string;
  status: string;
  startsAt: Date | string;
  endsAt: Date | string;
  usageLimit: number | null;
  perUserLimit: number;
  assignedUserId?: string | null;
}

const OPPORTUNITY_PRIORITY: Record<OpportunityType, number> = {
  QUOTE_EXPIRING: 3,
  TEST_DRIVE_FOLLOW_UP: 2,
  AT_RISK_CUSTOMER: 1,
};

function toDate(value: unknown): Date | null {
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value : null;
  if (typeof value === 'string' || typeof value === 'number') {
    const parsed = new Date(value);
    return Number.isFinite(parsed.getTime()) ? parsed : null;
  }
  return null;
}

function toBigInt(value: unknown): bigint {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return BigInt(Math.trunc(value));
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) return BigInt(value.trim());
  return 0n;
}

function toCount(value: unknown): number {
  if (typeof value === 'bigint') return value > 0n ? Number(value) : 0;
  if (typeof value === 'number' && Number.isFinite(value)) return Math.max(0, Math.trunc(value));
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) return Number(value.trim());
  return 0;
}

function cleanName(value: unknown): string {
  const name = typeof value === 'string' ? value.trim() : '';
  return name || 'Khách hàng';
}

function cleanEmail(value: unknown): string {
  return maskEmail(typeof value === 'string' ? value : undefined);
}

/** Calendar date in Vietnam local time (UTC+7), always dd/mm/yyyy. */
export function formatDateVi(date: Date): string {
  const local = new Date(date.getTime() + VN_OFFSET_MS);
  const day = String(local.getUTCDate()).padStart(2, '0');
  const month = String(local.getUTCMonth() + 1).padStart(2, '0');
  return `${day}/${month}/${local.getUTCFullYear()}`;
}

function groupDigits(value: string): string {
  return value.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

function extractQuoteModelName(snapshot: unknown): string | null {
  if (!snapshot || typeof snapshot !== 'object') return null;
  const configuration = (snapshot as { configuration?: unknown }).configuration;
  if (!configuration || typeof configuration !== 'object') return null;
  const modelName = (configuration as { modelName?: unknown }).modelName;
  return typeof modelName === 'string' && modelName.trim() ? modelName.trim() : null;
}

function parseBoundedInt(raw: string | undefined, name: string, fallback: number, min: number, max: number): number {
  if (raw === undefined || (typeof raw === 'string' && raw.trim() === '')) return fallback;
  if (typeof raw !== 'string') throw new BadRequestException(`${name} không hợp lệ`);
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) throw new BadRequestException(`${name} không hợp lệ`);
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    throw new BadRequestException(`${name} phải trong khoảng ${min}..${max}`);
  }
  return parsed;
}

export function parseOpportunityQuery(
  query: { type?: string; limit?: string; days?: string } = {},
): OpportunityQuery {
  let type: OpportunityFilterType = OPPORTUNITY_DEFAULT_TYPE;
  if (query.type !== undefined && typeof query.type === 'string' && query.type.trim() !== '') {
    const trimmed = query.type.trim();
    if (!(OPPORTUNITY_TYPES as readonly string[]).includes(trimmed)) {
      throw new BadRequestException(`type phải là một trong ${OPPORTUNITY_TYPES.join(', ')}`);
    }
    type = trimmed as OpportunityFilterType;
  } else if (query.type !== undefined && typeof query.type !== 'string') {
    throw new BadRequestException(`type phải là một trong ${OPPORTUNITY_TYPES.join(', ')}`);
  }
  const limit = parseBoundedInt(query.limit, 'limit', OPPORTUNITY_DEFAULT_LIMIT, OPPORTUNITY_MIN_LIMIT, OPPORTUNITY_MAX_LIMIT);
  const days = parseBoundedInt(query.days, 'days', OPPORTUNITY_DEFAULT_DAYS, OPPORTUNITY_MIN_DAYS, OPPORTUNITY_MAX_DAYS);
  return { type, limit, days };
}

/** Per-segment row cap: enough headroom for filtering/dedupe without unbounded scans. */
export function opportunityScanTake(limit: number): number {
  return Math.min(OPPORTUNITY_SCAN_LIMIT, Math.max(limit * 4, 50));
}

function compareOpportunities(left: OpportunityDraft, right: OpportunityDraft): number {
  const priority = OPPORTUNITY_PRIORITY[right.type] - OPPORTUNITY_PRIORITY[left.type];
  if (priority !== 0) return priority;
  if (left.sortValue !== right.sortValue) return left.sortValue > right.sortValue ? -1 : 1;
  if (left.sortAt !== right.sortAt) return left.sortAt - right.sortAt;
  if (left.id < right.id) return -1;
  if (left.id > right.id) return 1;
  return 0;
}

function compareCodeAsc(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function compareEndsAtAsc(left: SuggestedCouponCandidate, right: SuggestedCouponCandidate): number {
  const diff = left.endsAt.getTime() - right.endsAt.getTime();
  if (diff !== 0) return diff < 0 ? -1 : 1;
  return 0;
}

function compareDiscountDesc(left: SuggestedCouponCandidate, right: SuggestedCouponCandidate): number {
  const leftValue = toBigInt(left.discountValueVnd);
  const rightValue = toBigInt(right.discountValueVnd);
  if (leftValue === rightValue) return 0;
  return leftValue > rightValue ? -1 : 1;
}

function compareMinOrderAsc(left: SuggestedCouponCandidate, right: SuggestedCouponCandidate): number {
  const leftValue = toBigInt(left.minOrderVnd);
  const rightValue = toBigInt(right.minOrderVnd);
  if (leftValue === rightValue) return 0;
  return leftValue < rightValue ? -1 : 1;
}

function suggestionReason(segment: CustomerSegment): string {
  switch (segment) {
    case 'CHAMPIONS':
      return 'Khách hàng vàng — ưu đãi giữ chân cao cấp';
    case 'LOYAL':
      return 'Khách trung thành — ưu đãi giữ chân ưu tiên';
    case 'AT_RISK':
    case 'HIBERNATING':
      return 'Khách có nguy cơ rời bỏ — ưu tiên ưu đãi mạnh nhất';
    default:
      return 'Khách mới/tiềm năng — mã dễ áp dụng nhất';
  }
}

/**
 * Deterministic advisory coupon suggestion for a customer's RFM segment.
 * Pure function: callers pass already-eligible coupons (active, public,
 * within validity window, global limit available, per-user limit available).
 */
export function pickSuggestedCoupon(
  segment: CustomerSegment,
  candidates: readonly SuggestedCouponCandidate[],
): SuggestedCoupon | null {
  if (!Array.isArray(candidates) || candidates.length === 0) return null;
  const pool = candidates.filter(
    (candidate) =>
      candidate &&
      typeof candidate.code === 'string' &&
      candidate.code.length > 0 &&
      candidate.endsAt instanceof Date &&
      Number.isFinite(candidate.endsAt.getTime()),
  );
  if (pool.length === 0) return null;

  let best: SuggestedCouponCandidate;
  if (segment === 'CHAMPIONS' || segment === 'LOYAL') {
    const typeRank = (type: string) => (type === 'PERCENTAGE' ? 0 : type === 'FIXED' ? 1 : 2);
    pool.sort(
      (left, right) =>
        typeRank(left.discountType) - typeRank(right.discountType) ||
        compareDiscountDesc(left, right) ||
        compareEndsAtAsc(left, right) ||
        compareCodeAsc(left.code, right.code),
    );
    best = pool[0];
  } else if (segment === 'AT_RISK' || segment === 'HIBERNATING') {
    const typeRank = (type: string) => (type === 'FIXED' ? 0 : type === 'PERCENTAGE' ? 1 : 2);
    pool.sort(
      (left, right) =>
        typeRank(left.discountType) - typeRank(right.discountType) ||
        compareDiscountDesc(left, right) ||
        compareEndsAtAsc(left, right) ||
        compareCodeAsc(left.code, right.code),
    );
    best = pool[0];
  } else {
    pool.sort(
      (left, right) =>
        compareMinOrderAsc(left, right) ||
        compareEndsAtAsc(left, right) ||
        compareDiscountDesc(left, right) ||
        compareCodeAsc(left.code, right.code),
    );
    best = pool[0];
  }

  return {
    code: best.code,
    name: best.name,
    discountType: best.discountType,
    discountValueVnd: best.discountValueVnd,
    minOrderVnd: best.minOrderVnd,
    maxDiscountVnd: best.maxDiscountVnd,
    endsAt: best.endsAt.toISOString(),
    reason: suggestionReason(segment),
  };
}

function toPublicOpportunity(
  row: OpportunityDraft,
  rfmSegment: CustomerSegment,
  suggestedCoupon: SuggestedCoupon | null,
): OpportunityRow {
  return {
    id: row.id,
    type: row.type,
    customerId: row.customerId,
    customerName: row.customerName,
    maskedEmail: row.maskedEmail,
    reason: row.reason,
    actionLabel: row.actionLabel,
    valueVnd: row.valueVnd,
    totalSpendVnd: row.totalSpendVnd,
    modelName: row.modelName,
    dealerName: row.dealerName,
    quoteId: row.quoteId,
    bookingId: row.bookingId,
    bookingDate: row.bookingDate,
    expiresAt: row.expiresAt,
    lastOrderAt: row.lastOrderAt,
    rfmSegment,
    rfmLabel: SEGMENT_LABELS_VI[rfmSegment],
    suggestedCoupon,
  };
}

function buildOfferCopy(
  coupon: { code: string; name: string; endsAt: Date } | null,
  message: string | undefined,
): { title: string; body: string } {
  const lines: string[] = [];
  let title: string;
  if (coupon) {
    title = 'Ưu đãi từ Lạc Việt EV';
    const couponName = coupon.name.trim();
    lines.push(`Lạc Việt EV gửi bạn mã giảm giá ${coupon.code}${couponName ? ` (${couponName})` : ''}.`);
    lines.push(`Mã có hiệu lực đến ngày ${formatDateVi(coupon.endsAt)}.`);
  } else {
    title = 'Lạc Việt EV gửi ưu đãi và tư vấn';
    lines.push('Lạc Việt EV gửi bạn ưu đãi và tư vấn dành cho khách hàng đang quan tâm xe điện.');
  }
  if (message) lines.push(`Lời nhắn: ${message}`);
  lines.push('Xem các mẫu xe và liên hệ đội ngũ tư vấn để được hỗ trợ.');
  return { title, body: lines.join(' ') };
}

@Injectable()
export class CrmService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  async opportunities(query: OpportunityQuery, now: Date = new Date()): Promise<OpportunitiesResponse> {
    if (!Number.isFinite(now.getTime())) throw new BadRequestException('Reference time is invalid');
    const take = opportunityScanTake(query.limit);
    const tasks: Array<Promise<OpportunityDraft[]>> = [];
    if (query.type === 'ALL' || query.type === 'QUOTE_EXPIRING') {
      tasks.push(this.loadQuoteOpportunities(take, now));
    }
    if (query.type === 'ALL' || query.type === 'TEST_DRIVE_FOLLOW_UP') {
      tasks.push(this.loadTestDriveOpportunities(take, query.days, now));
    }
    if (query.type === 'ALL' || query.type === 'AT_RISK_CUSTOMER') {
      tasks.push(this.loadAtRiskOpportunities(take, now));
    }

    const groups = await Promise.all(tasks);
    const drafts = groups.flat().sort(compareOpportunities);
    // One actionable row per customer: if a customer triggers several segments,
    // the highest-priority (then highest-value) opportunity owns the row.
    const seenCustomers = new Set<string>();
    const deduped: OpportunityDraft[] = [];
    for (const draft of drafts) {
      if (seenCustomers.has(draft.customerId)) continue;
      seenCustomers.add(draft.customerId);
      deduped.push(draft);
      if (deduped.length >= query.limit) break;
    }

    const customerIds = [
      ...new Set(
        deduped
          .map((row) => row.customerId)
          .filter((id): id is string => typeof id === 'string' && id.length > 0),
      ),
    ].sort();
    const [segmentByCustomer, suggestionContext] =
      customerIds.length > 0
        ? await Promise.all([
            this.loadCustomerSegments(customerIds, now),
            this.loadSuggestionContext(customerIds, now),
          ])
        : [new Map<string, CustomerSegment>(), { candidates: [], perUserByCoupon: new Map() } as SuggestionContext];

    const data: OpportunityRow[] = deduped.map((draft) => {
      const rfmSegment = segmentByCustomer.get(draft.customerId) ?? 'NO_ORDERS';
      const eligible = suggestionContext.candidates.filter((candidate) => {
        const used = suggestionContext.perUserByCoupon.get(candidate.id)?.get(draft.customerId) ?? 0;
        return used < candidate.perUserLimit;
      });
      return toPublicOpportunity(draft, rfmSegment, pickSuggestedCoupon(rfmSegment, eligible));
    });
    const byType: Record<OpportunityType, number> = {
      QUOTE_EXPIRING: 0,
      TEST_DRIVE_FOLLOW_UP: 0,
      AT_RISK_CUSTOMER: 0,
    };
    for (const row of data) byType[row.type] += 1;
    return { summary: { total: data.length, byType }, data };
  }

  /** All-time RFM segment per customer using one bounded grouped order query. */
  private async loadCustomerSegments(customerIds: string[], now: Date): Promise<Map<string, CustomerSegment>> {
    const segments = new Map<string, CustomerSegment>();
    const ids = [...new Set(customerIds.filter((id) => typeof id === 'string' && id.length > 0))].sort();
    if (ids.length === 0) return segments;
    const idSet = new Set(ids);
    const groups = (await this.prisma.order.groupBy({
      by: ['userId'],
      where: { userId: { in: ids }, status: { not: 'CANCELLED' }, createdAt: { lte: now } },
      _count: { _all: true },
      _max: { createdAt: true },
      orderBy: { userId: 'asc' },
      take: ids.length,
    })) as unknown as OrderGroupRow[];
    for (const group of groups) {
      if (!group || typeof group.userId !== 'string' || !idSet.has(group.userId)) continue;
      const count = toCount(group._count?._all);
      const lastOrderAt = count > 0 ? toDate(group._max?.createdAt) : null;
      if (count <= 0 || !lastOrderAt) {
        segments.set(group.userId, 'NO_ORDERS');
        continue;
      }
      const daysSinceLastOrder = Math.max(0, Math.floor((now.getTime() - lastOrderAt.getTime()) / MS_PER_DAY));
      const r = rfmRecencyScore(daysSinceLastOrder);
      const f = rfmFrequencyScore(count);
      segments.set(group.userId, rfmSegment(r, f));
    }
    return segments;
  }

  /**
   * Loads active public coupons once plus bounded global and per-customer
   * redemption counts. No per-row queries are issued.
   */
  private async loadSuggestionContext(customerIds: string[], now: Date): Promise<SuggestionContext> {
    const userIds = [...new Set(customerIds.filter((id) => typeof id === 'string' && id.length > 0))].sort();
    const rows = (await this.prisma.coupon.findMany({
      where: {
        status: 'ACTIVE',
        assignedUserId: null,
        startsAt: { lte: now },
        endsAt: { gte: now },
      },
      select: {
        id: true,
        code: true,
        name: true,
        discountType: true,
        discountValue: true,
        minOrderVnd: true,
        maxDiscountVnd: true,
        startsAt: true,
        endsAt: true,
        usageLimit: true,
        perUserLimit: true,
        status: true,
        assignedUserId: true,
      },
      orderBy: [{ endsAt: 'asc' }, { code: 'asc' }],
      take: CRM_COUPON_LIST_LIMIT,
    })) as unknown as CouponRow[];
    const couponIds = [
      ...new Set(
        rows
          .map((row) => row.id)
          .filter((id): id is string => typeof id === 'string' && id.length > 0),
      ),
    ];
    const globalUsage = new Map<string, number>();
    const perUserByCoupon = new Map<string, Map<string, number>>();
    if (couponIds.length > 0) {
      const [globalGroups, perUserGroups] = await Promise.all([
        this.prisma.couponRedemption.groupBy({
          by: ['couponId'],
          where: { couponId: { in: couponIds } },
          _count: { _all: true },
        }),
        userIds.length > 0
          ? this.prisma.couponRedemption.groupBy({
              by: ['couponId', 'userId'],
              where: { couponId: { in: couponIds }, userId: { in: userIds } },
              _count: { _all: true },
              orderBy: [{ couponId: 'asc' }, { userId: 'asc' }],
              take: couponIds.length * userIds.length,
            })
          : Promise.resolve([]),
      ]);
      for (const group of (globalGroups ?? []) as unknown as Array<{ couponId: string; _count?: { _all?: number } }>) {
        if (typeof group?.couponId === 'string') globalUsage.set(group.couponId, Number(group._count?._all ?? 0));
      }
      for (const group of (perUserGroups ?? []) as unknown as Array<{
        couponId: string;
        userId: string;
        _count?: { _all?: number };
      }>) {
        if (typeof group?.couponId !== 'string' || typeof group?.userId !== 'string') continue;
        let byUser = perUserByCoupon.get(group.couponId);
        if (!byUser) {
          byUser = new Map<string, number>();
          perUserByCoupon.set(group.couponId, byUser);
        }
        byUser.set(group.userId, Number(group._count?._all ?? 0));
      }
    }

    const candidates: SuggestionCandidateInternal[] = [];
    for (const row of rows) {
      if (!row || typeof row.id !== 'string' || typeof row.code !== 'string') continue;
      if (row.status !== 'ACTIVE') continue;
      if (row.assignedUserId !== null && row.assignedUserId !== undefined) continue;
      const startsAt = toDate(row.startsAt);
      const endsAt = toDate(row.endsAt);
      if (!startsAt || !endsAt || startsAt > now || endsAt < now) continue;
      if (
        row.usageLimit !== null &&
        row.usageLimit !== undefined &&
        (globalUsage.get(row.id) ?? 0) >= row.usageLimit
      ) {
        continue;
      }
      const perUserLimit =
        typeof row.perUserLimit === 'number' && Number.isFinite(row.perUserLimit) && row.perUserLimit > 0
          ? Math.trunc(row.perUserLimit)
          : 1;
      candidates.push({
        id: row.id,
        code: row.code,
        name: row.name,
        discountType: row.discountType,
        discountValueVnd: toBigInt(row.discountValue).toString(),
        minOrderVnd: toBigInt(row.minOrderVnd).toString(),
        maxDiscountVnd:
          row.maxDiscountVnd === null || row.maxDiscountVnd === undefined
            ? null
            : toBigInt(row.maxDiscountVnd).toString(),
        endsAt,
        perUserLimit,
      });
    }
    return { candidates, perUserByCoupon };
  }

  private async loadQuoteOpportunities(take: number, now: Date): Promise<OpportunityDraft[]> {
    const horizon = new Date(now.getTime() + QUOTE_EXPIRY_HORIZON_DAYS * MS_PER_DAY);
    const rows = (await this.prisma.quote.findMany({
      where: {
        status: 'ACTIVE',
        expiresAt: { gt: now, lte: horizon },
        orders: { none: { status: { not: 'CANCELLED' } } },
        user: { role: 'CUSTOMER' },
      },
      select: {
        id: true,
        userId: true,
        totalVnd: true,
        expiresAt: true,
        snapshot: true,
        user: { select: { name: true, email: true } },
      },
      orderBy: [{ expiresAt: 'asc' }, { id: 'asc' }],
      take,
    })) as unknown as QuoteRow[];

    return rows.flatMap((row) => {
      const expiresAt = toDate(row.expiresAt);
      if (!expiresAt) return [];
      const modelName = extractQuoteModelName(row.snapshot);
      const total = toBigInt(row.totalVnd);
      const subject = modelName ? `Báo giá ${modelName}` : 'Báo giá';
      const draft: OpportunityDraft = {
        id: `quote:${row.id}`,
        type: 'QUOTE_EXPIRING',
        customerId: row.userId,
        customerName: cleanName(row.user?.name),
        maskedEmail: cleanEmail(row.user?.email),
        reason: `${subject} sẽ hết hạn ngày ${formatDateVi(expiresAt)} và khách chưa đặt cọc.`,
        actionLabel: 'Gửi ưu đãi chốt báo giá',
        valueVnd: total.toString(),
        totalSpendVnd: null,
        modelName,
        dealerName: null,
        quoteId: row.id,
        bookingId: null,
        bookingDate: null,
        expiresAt: expiresAt.toISOString(),
        lastOrderAt: null,
        sortValue: total,
        sortAt: expiresAt.getTime(),
      };
      return [draft];
    });
  }

  private async loadTestDriveOpportunities(take: number, days: number, now: Date): Promise<OpportunityDraft[]> {
    const from = new Date(now.getTime() - days * MS_PER_DAY);
    const bookings = (await this.prisma.testDrive.findMany({
      where: {
        status: 'COMPLETED',
        slot: { date: { gte: from, lte: now } },
        user: { role: 'CUSTOMER' },
      },
      select: {
        id: true,
        userId: true,
        modelSlug: true,
        slot: { select: { date: true, startTime: true } },
        dealer: { select: { name: true } },
        user: { select: { name: true, email: true } },
      },
      orderBy: [{ slot: { date: 'desc' } }, { id: 'desc' }],
      take,
    })) as unknown as TestDriveRow[];
    if (bookings.length === 0) return [];

    const userIds = [...new Set(bookings.map((row) => row.userId).filter((id): id is string => typeof id === 'string' && id.length > 0))].sort();
    const orderGroups = userIds.length
      ? ((await this.prisma.order.groupBy({
          by: ['userId'],
          where: { userId: { in: userIds }, status: { not: 'CANCELLED' } },
          _max: { createdAt: true },
          orderBy: { userId: 'asc' },
          take: userIds.length,
        })) as unknown as OrderGroupRow[])
      : [];
    const lastOrderByUser = new Map<string, Date>();
    for (const group of orderGroups) {
      const lastOrderAt = toDate(group._max?.createdAt);
      if (typeof group.userId === 'string' && lastOrderAt) lastOrderByUser.set(group.userId, lastOrderAt);
    }

    const unfollowed = bookings.filter((row) => {
      const slotDate = toDate(row.slot?.date);
      if (!slotDate) return false;
      const lastOrderAt = lastOrderByUser.get(row.userId);
      return !lastOrderAt || lastOrderAt.getTime() < slotDate.getTime();
    });
    if (unfollowed.length === 0) return [];

    const slugs = [
      ...new Set(
        unfollowed
          .map((row) => row.modelSlug)
          .filter((slug): slug is string => typeof slug === 'string' && slug.length > 0),
      ),
    ].sort();
    const models = slugs.length
      ? ((await this.prisma.vehicleModel.findMany({
          where: { slug: { in: slugs } },
          select: { slug: true, name: true },
          take: slugs.length,
        })) as unknown as Array<{ slug: string; name: string }>)
      : [];
    const modelNameBySlug = new Map(models.map((model) => [model.slug, model.name]));

    return unfollowed.flatMap((row) => {
      const slotDate = toDate(row.slot?.date);
      if (!slotDate) return [];
      const modelName = (typeof row.modelSlug === 'string' && (modelNameBySlug.get(row.modelSlug) ?? row.modelSlug)) || null;
      const dealerName = typeof row.dealer?.name === 'string' && row.dealer.name.trim() ? row.dealer.name.trim() : null;
      const startTime = typeof row.slot?.startTime === 'string' && row.slot.startTime ? ` lúc ${row.slot.startTime}` : '';
      const reason = `Khách đã hoàn tất lái thử${modelName ? ` ${modelName}` : ''}${
        dealerName ? ` tại ${dealerName}` : ''
      } ngày ${formatDateVi(slotDate)}${startTime} nhưng chưa có đơn hàng nào sau đó.`;
      const draft: OpportunityDraft = {
        id: `test-drive:${row.id}`,
        type: 'TEST_DRIVE_FOLLOW_UP',
        customerId: row.userId,
        customerName: cleanName(row.user?.name),
        maskedEmail: cleanEmail(row.user?.email),
        reason,
        actionLabel: 'Gửi ưu đãi chốt đơn',
        valueVnd: null,
        totalSpendVnd: null,
        modelName,
        dealerName,
        quoteId: null,
        bookingId: row.id,
        bookingDate: slotDate.toISOString(),
        expiresAt: null,
        lastOrderAt: null,
        sortValue: 0n,
        sortAt: -slotDate.getTime(),
      };
      return [draft];
    });
  }

  private async loadAtRiskOpportunities(take: number, now: Date): Promise<OpportunityDraft[]> {
    const cutoff = new Date(now.getTime() - AT_RISK_WINDOW_DAYS * MS_PER_DAY);
    const groups = (await this.prisma.order.groupBy({
      by: ['userId'],
      where: {
        status: { not: 'CANCELLED' },
        createdAt: { lt: cutoff, lte: now },
        user: {
          role: 'CUSTOMER',
          orders: {
            none: { status: { not: 'CANCELLED' }, createdAt: { gte: cutoff } },
          },
        },
      },
      _sum: { amountVnd: true },
      _max: { createdAt: true },
      orderBy: [{ _sum: { amountVnd: 'desc' } }, { userId: 'asc' }],
      take,
    })) as unknown as OrderGroupRow[];
    if (groups.length === 0) return [];

    const userIds = [...new Set(groups.map((group) => group.userId).filter((id): id is string => typeof id === 'string' && id.length > 0))].sort();
    if (userIds.length === 0) return [];
    const users = (await this.prisma.user.findMany({
      where: { id: { in: userIds }, role: 'CUSTOMER' },
      select: { id: true, name: true, email: true },
      take: userIds.length,
    })) as unknown as UserRow[];
    const userById = new Map(users.map((user) => [user.id, user]));

    return groups.flatMap((group) => {
      const user = userById.get(group.userId);
      const lastOrderAt = toDate(group._max?.createdAt);
      if (!user || !lastOrderAt) return [];
      const totalSpend = toBigInt(group._sum?.amountVnd);
      const draft: OpportunityDraft = {
        id: `at-risk:${group.userId}`,
        type: 'AT_RISK_CUSTOMER',
        customerId: group.userId,
        customerName: cleanName(user.name),
        maskedEmail: cleanEmail(user.email),
        reason: `Khách chưa quay lại trong ${AT_RISK_WINDOW_DAYS} ngày (đơn gần nhất ${formatDateVi(lastOrderAt)}); tổng chi tiêu lịch sử ${groupDigits(totalSpend.toString())} ₫.`,
        actionLabel: 'Gửi ưu đãi giữ chân',
        valueVnd: totalSpend.toString(),
        totalSpendVnd: totalSpend.toString(),
        modelName: null,
        dealerName: null,
        quoteId: null,
        bookingId: null,
        bookingDate: null,
        expiresAt: null,
        lastOrderAt: lastOrderAt.toISOString(),
        sortValue: totalSpend,
        sortAt: lastOrderAt.getTime(),
      };
      return [draft];
    });
  }

  async activeCoupons(now: Date = new Date()): Promise<ActiveCouponsResponse> {
    const rows = (await this.prisma.coupon.findMany({
      where: {
        status: 'ACTIVE',
        assignedUserId: null,
        startsAt: { lte: now },
        endsAt: { gte: now },
      },
      select: {
        id: true,
        code: true,
        name: true,
        discountType: true,
        discountValue: true,
        minOrderVnd: true,
        maxDiscountVnd: true,
        endsAt: true,
        usageLimit: true,
      },
      orderBy: [{ endsAt: 'asc' }, { code: 'asc' }],
      take: CRM_COUPON_LIST_LIMIT,
    })) as unknown as CouponRow[];

    // A fully-redeemed coupon must not be offered to customers: filter it out
    // using the same global usageLimit rule the order flow enforces.
    const couponIds = rows.map((row) => row.id).filter((id): id is string => typeof id === 'string' && id.length > 0);
    const usageByCoupon = new Map<string, number>();
    if (couponIds.length > 0) {
      const groups = (await this.prisma.couponRedemption.groupBy({
        by: ['couponId'],
        where: { couponId: { in: couponIds } },
        _count: { _all: true },
      })) as unknown as Array<{ couponId: string; _count?: { _all?: number } }>;
      for (const group of groups) {
        usageByCoupon.set(group.couponId, Number(group._count?._all ?? 0));
      }
    }

    return {
      data: rows.flatMap((row) => {
        const endsAt = toDate(row.endsAt);
        if (!endsAt) return [];
        if (row.usageLimit !== null && row.usageLimit !== undefined && (usageByCoupon.get(row.id) ?? 0) >= row.usageLimit) {
          return [];
        }
        const maxDiscount = row.maxDiscountVnd === null || row.maxDiscountVnd === undefined ? null : toBigInt(row.maxDiscountVnd).toString();
        const coupon: ActiveCouponRow = {
          code: row.code,
          name: row.name,
          discountType: row.discountType,
          discountValueVnd: toBigInt(row.discountValue).toString(),
          minOrderVnd: toBigInt(row.minOrderVnd).toString(),
          maxDiscountVnd: maxDiscount,
          endsAt: endsAt.toISOString(),
        };
        return [coupon];
      }),
    };
  }

  async sendOffer(input: SendOfferInput): Promise<SendOfferResult> {
    const userId = typeof input.userId === 'string' ? input.userId.trim() : '';
    if (!userId) throw new BadRequestException(CRM_ERRORS.userInvalid);

    let couponCode: string | null = null;
    if (input.couponCode !== undefined) {
      if (typeof input.couponCode !== 'string') throw new BadRequestException(CRM_ERRORS.couponInvalid);
      const normalized = input.couponCode.trim().toUpperCase();
      if (!CRM_COUPON_CODE_PATTERN.test(normalized)) throw new BadRequestException(CRM_ERRORS.couponInvalid);
      couponCode = normalized;
    }

    let message: string | undefined;
    if (input.message !== undefined) {
      if (typeof input.message !== 'string') throw new BadRequestException(CRM_ERRORS.messageInvalid);
      const trimmed = input.message.trim();
      if (trimmed.length < 3 || trimmed.length > 280) throw new BadRequestException(CRM_ERRORS.messageInvalid);
      message = trimmed;
    }

    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({ where: { id: userId }, select: { id: true, role: true } });
      if (!user) throw new NotFoundException(CRM_ERRORS.userNotFound);
      if (user.role !== 'CUSTOMER') throw new BadRequestException(CRM_ERRORS.targetNotCustomer);

      let coupon: { code: string; name: string; endsAt: Date } | null = null;
      if (couponCode) {
        // Same lookup semantics as MarketingService.validateCoupon: the
        // canonical upper-case row wins, but legacy lower-case codes still
        // resolve (case-insensitive fallback) so an offered code cannot be
        // rejected at checkout just because it predates normalisation.
        const offerSelect = {
          id: true,
          code: true,
          name: true,
          status: true,
          startsAt: true,
          endsAt: true,
          usageLimit: true,
          perUserLimit: true,
          assignedUserId: true,
        } as const;
        let found = (await tx.coupon.findUnique({
          where: { code: couponCode },
          select: offerSelect,
        })) as OfferCouponRow | null;
        if (!found) {
          found = (await tx.coupon.findFirst({
            where: { code: { equals: couponCode, mode: 'insensitive' } },
            select: offerSelect,
          })) as OfferCouponRow | null;
        }
        if (!found || found.status !== 'ACTIVE') throw new BadRequestException(CRM_ERRORS.couponInvalid);
        // Personal vouchers are owned by one customer and must never be sent
        // through the admin offer flow, even to their assigned owner.
        if (found.assignedUserId) throw new BadRequestException(CRM_ERRORS.couponInvalid);
        const startsAt = toDate(found.startsAt);
        const endsAt = toDate(found.endsAt);
        if (!startsAt || !endsAt || startsAt > now || endsAt < now) {
          throw new BadRequestException(CRM_ERRORS.couponInvalid);
        }
        const [totalRedemptions, userRedemptions] = await Promise.all([
          tx.couponRedemption.count({ where: { couponId: found.id } }),
          tx.couponRedemption.count({ where: { couponId: found.id, userId } }),
        ]);
        if (found.usageLimit !== null && found.usageLimit !== undefined && totalRedemptions >= found.usageLimit) {
          throw new BadRequestException(CRM_ERRORS.couponInvalid);
        }
        if (userRedemptions >= found.perUserLimit) throw new BadRequestException(CRM_ERRORS.couponInvalid);
        coupon = { code: found.code, name: found.name, endsAt };
      }

      const copy = buildOfferCopy(coupon, message);
      const notification = await this.notifications.notify(
        userId,
        CRM_OFFER_NOTIFICATION_TYPE,
        copy.title,
        copy.body,
        '/vehicles',
        tx,
      );
      await this.audit.record(tx, {
        actorId: input.actorId,
        action: 'CRM_OFFER_SENT',
        resource: 'User',
        resourceId: userId,
        meta: {
          couponCode: coupon?.code ?? null,
          hasMessage: Boolean(message),
        },
      });
      return {
        notificationId: notification.id,
        userId,
        couponCode: coupon?.code ?? null,
      };
    });
  }
}
