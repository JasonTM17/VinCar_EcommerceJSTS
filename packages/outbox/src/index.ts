import type { PrismaClient } from '@prisma/client';
import { EmailProviderError, type EmailSender } from './email';
import { renderTransactionalEmail } from './email-templates';
import {
  injectEmailTracking,
  rewriteUnsubscribeLinks,
  TRACKED_EMAIL_TYPES,
  UNSUBSCRIBE_HEADER_EMAIL_TYPES,
  type EmailTrackingConfig,
} from './email-tracking';
import { slotStartAt } from './test-drive-reminders';
import { CART_DISCOUNT_ALERT_TYPE, selectCartDeals } from './cart-deals';

export { DisabledEmailSender, EmailProviderError, HttpRelayEmailSender, NoopEmailSender, ResendEmailSender, SmtpEmailSender, createEmailSenderFromEnv, emailConfigurationProblems, emailConfigurationWarnings, parseEmailEnabled, parseEmailProvider } from './email';
export type { EmailLogSink, EmailProvider, EmailSendResult, EmailSender, SmtpSendInfo, SmtpTransportFactory, SmtpTransportLike, SmtpTransportMessage, SmtpTransportOptions, TransactionalEmailMessage } from './email';
export { renderTransactionalEmail, listTransactionalEmailTypes } from './email-templates';
export type { RenderedTransactionalEmail } from './email-templates';
export {
  TRACKED_EMAIL_TYPES,
  UNSUBSCRIBE_HEADER_EMAIL_TYPES,
  buildEmailTrackingUrl,
  createClickTrackingToken,
  createEmailUnsubscribeUrl,
  createOpenTrackingToken,
  createUnsubscribeToken,
  emailTrackingConfigFromEnv,
  injectEmailTracking,
  rewriteUnsubscribeLinks,
  verifyTrackingToken,
  verifyUnsubscribeToken,
} from './email-tracking';
export type { EmailTrackingConfig, VerifiedTrackingToken, VerifiedUnsubscribeToken } from './email-tracking';
export {
  BIRTHDAY_OCCASION,
  PROMOTION_OCCASION_TYPE,
  couponOfferSnapshot,
  findActivePublicCoupon,
  occasionForVietnamDate,
  promotionBirthdayEventId,
  promotionOccasionEventId,
  sendBirthdayPromotions,
  sendOccasionPromotions,
  startOfVietnamDayUtc,
  vietnamDateParts,
} from './promo-occasions';
export type { CouponOffer, OccasionDefinition, OccasionTheme } from './promo-occasions';
export { releaseExpiredReservations } from './inventory-expiry';
export type { ReleaseExpiredHooks, ReleaseExpiredOptions, ReleaseExpiredResult } from './inventory-expiry';
export {
  DEFAULT_GROWTH_SWEEP_MS,
  MIN_GROWTH_SWEEP_MS,
  MAX_GROWTH_SWEEP_MS,
  clampGrowthSweepMs,
  shouldAlert,
  observe,
  deliver,
  growthTick,
} from './price-watch';
export {
  TEST_DRIVE_REMINDER_WINDOW_MS,
  slotStartAt,
  isTestDriveReminderDue,
  remindTestDrives,
} from './test-drive-reminders';
export {
  CART_DISCOUNT_ALERT_TYPE,
  computeCartDiscount,
  selectCartDeals,
  enqueueCartDeals,
  enqueueCartDealsForCartItem,
  enqueueCartDealsForOwner,
} from './cart-deals';
export type { CartPromotionRow, SelectedCartDeal } from './cart-deals';

type OutboxEvent = { id: string; type: string; payload: unknown; attempts?: number };
type Payload = Record<string, unknown>;

const DEFAULT_MAX_ATTEMPTS = 10;

export interface DispatchOutboxOptions {
  /**
   * Required whenever a claimed event carries the email channel. Keeping this
   * explicit prevents an accidental bare dispatchOutbox() call from silently
   * dropping customer-facing email in production.
   */
  emailSender?: EmailSender;
  /** Maximum transient retry attempts before quarantining an event as FAILED. */
  maxAttempts?: number;
  /** Optional observer called when a transient failure releases an event for retry or quarantines it. */
  onError?: (eventId: string, error: unknown) => void;
  /** Enables signed open/click tracking and one-click unsubscribe for promotional emails. */
  tracking?: EmailTrackingConfig;
}

const TITLES: Record<string, (payload: Payload) => { title: string; body: string }> = {
  TEST_DRIVE_BOOKED: (p) => ({
    title: 'Đăng ký lái thử thành công',
    body: `Lịch hẹn ${p.bookingId ?? ''} của bạn đã được xác nhận.`,
  }),
  SERVICE_BOOKING_BOOKED: (p) => ({
    title: 'Lịch bảo dưỡng đã được ghi nhận',
    body: `Lịch bảo dưỡng${p.vehiclePlate ? ` cho xe ${p.vehiclePlate}` : ''} tại ${p.dealerName ?? 'đại lý'} đã được ghi nhận.`,
  }),
  USER_REGISTERED: (p) => ({
    title: 'Chào mừng bạn đến với Lạc Việt EV',
    body: `Tài khoản${p.displayName ? ` ${p.displayName}` : ''} của bạn đã sẵn sàng. Khám phá xe điện và quản lý hành trình trong mục tài khoản.`,
  }),
  // Email-only promotional sweep; the builder exists so every dispatched event
  // has inbox copy even though no inbox row is written for email-only channels.
  PROMOTION_OCCASION: (p) => {
    const offer = p.offer && typeof p.offer === 'object' && !Array.isArray(p.offer) ? (p.offer as Payload) : null;
    const code = typeof offer?.couponCode === 'string' ? offer.couponCode : '';
    return {
      title: `${p.occasionName ?? 'Ưu đãi'} đặc biệt từ Lạc Việt EV`,
      body: `${p.occasionHeadline ?? 'Ưu đãi dành cho bạn'}${code ? ` — mã ${code}` : ''}.`,
    };
  },
  // Email-only reminders are written with an immediate inbox row by the
  // reminder sweep; this builder exists so dispatch can process the event
  // without creating a duplicate inbox notification.
  TEST_DRIVE_REMINDER: (p) => ({
    title: `Nhắc lịch lái thử ${p.modelSlug ?? ''}`.trim(),
    body: `Lịch lái thử ${p.modelSlug ?? ''} tại ${p.dealerName ?? ''} sắp bắt đầu.`,
  }),
  // Email-only price alert companion to the in-app PRICE_DROP notification.
  PRICE_DROP_ALERT: (p) => ({
    title: 'Giá xe bạn theo dõi vừa giảm',
    body: `${[p.model, p.trim].filter(Boolean).join(' · ')} vừa giảm giá.`,
  }),
  CART_DISCOUNT_ALERT: (p) => ({
    title: 'Ưu đãi cho xe trong giỏ hàng',
    body: `${[p.model, p.trim].filter(Boolean).join(' · ')} đang có ưu đãi ${p.promotionName ?? ''}.`.trim(),
  }),
  ORDER_CREATED: (p) => ({
    title: 'Đơn đặt cọc đã tạo',
    body: `Đơn ${p.orderId ?? ''} đang chờ thanh toán đặt cọc.`,
  }),
  PAYMENT_SUCCEEDED: (p) => ({
    title: 'Đã nhận đặt cọc',
    body: `Chúng tôi đã nhận ${p.amountVnd ?? ''} VND cho đơn ${p.orderId ?? ''}.`,
  }),
  ORDER_CANCELLED: (p) => ({
    title: 'Đơn đã bị hủy',
    body: `Đơn ${p.orderId ?? ''} đã bị hủy.${p.refundVnd ? ` Khoản hoàn tiền ${p.refundVnd} VND đang chờ xử lý.` : ''}`,
  }),
  REFUND_REQUESTED: (p) => ({
    title: 'Yêu cầu hoàn tiền đã ghi nhận',
    body: `Khoản hoàn ${p.amountVnd ?? ''} VND cho đơn ${p.orderId ?? ''} đang chờ nhân viên duyệt.`,
  }),
  REFUND_PROCESSED: (p) => ({
    title: 'Đã hoàn tiền',
    body: `Chúng tôi đã hoàn ${p.amountVnd ?? ''} VND cho đơn ${p.orderId ?? ''}. Vui lòng kiểm tra lại trong 1-3 ngày làm việc.`,
  }),
  REFUND_REJECTED: (p) => ({
    title: 'Yêu cầu hoàn tiền bị từ chối',
    body: `Yêu cầu hoàn ${p.amountVnd ?? ''} VND cho đơn ${p.orderId ?? ''} không được duyệt. Vui lòng liên hệ showroom để biết chi tiết.`,
  }),
  // Emailed via the dedicated HTML template; this inbox copy never carries the
  // reset link or token fields so the secret only travels in the email body.
  PASSWORD_RESET: () => ({
    title: 'Yêu cầu đặt lại mật khẩu',
    body: 'Chúng tôi đã gửi hướng dẫn đặt lại mật khẩu tới email của bạn.',
  }),
};

/**
 * Default lifetime of a PROCESSING claim before another dispatch may reclaim
 * the event. Claims left behind by a crashed worker are returned to PENDING so
 * those events stay retryable instead of being stuck forever.
 */
const DEFAULT_CLAIM_LEASE_MS = 5 * 60_000;

type DeliveryChannel = 'inbox' | 'email';

/** Payload/address contract violations can never succeed by retrying the same event. */
class PermanentOutboxError extends Error {}

/** Wiring bug: email-capable event reached dispatchOutbox without an EmailSender. */
class MissingEmailSenderError extends Error {}

function isPermanentFailure(error: unknown): boolean {
  if (error instanceof PermanentOutboxError) return true;
  // Provider validation/idempotency-conflict responses will not change by
  // retrying the identical event. Timeouts, rate limits, and 5xx stay retryable.
  return error instanceof EmailProviderError && typeof error.status === 'number' && error.status >= 400 && error.status < 500 && error.status !== 408 && error.status !== 429;
}

/**
 * Outbox-native events default to both customer channels. Some legacy flows
 * already write their immediate inbox row inside the domain transaction; those
 * callers publish the same lifecycle event with `channels: ['email']` so the
 * asynchronous processor can deliver email without duplicating the inbox row.
 */
function deliveryChannels(payload: Payload): { channels: Set<DeliveryChannel>; explicit: boolean } {
  const raw = payload.channels;
  if (raw === undefined) return { channels: new Set<DeliveryChannel>(['inbox', 'email']), explicit: false };
  if (!Array.isArray(raw) || raw.length === 0) throw new PermanentOutboxError('Outbox payload channels must be a non-empty array');
  const channels = new Set<DeliveryChannel>();
  for (const value of raw) {
    if (value !== 'inbox' && value !== 'email') throw new PermanentOutboxError(`Unsupported outbox delivery channel: ${String(value)}`);
    channels.add(value);
  }
  return { channels, explicit: true };
}

type EmailSendOutcome = 'sent' | 'skipped';

const PROMOTION_KEY_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_CART_DEAL_PROMOTIONS = 50;

/**
 * Validates the promotion identifiers carried by a cart-discount event.
 * New events carry structured `promotionIds` (preferred); legacy queued rows
 * fall back to the comma-separated display `promotionCode`. Anything present
 * but malformed fails closed instead of widening the lookup.
 */
function parseCartDealPromotionKeys(payload: Payload): { ids: string[]; codes: string[] } | null {
  if (payload.promotionIds !== undefined) {
    if (
      !Array.isArray(payload.promotionIds) ||
      payload.promotionIds.length === 0 ||
      payload.promotionIds.length > MAX_CART_DEAL_PROMOTIONS
    ) {
      return null;
    }
    const ids: string[] = [];
    for (const value of payload.promotionIds) {
      if (typeof value !== 'string') return null;
      const id = value.trim();
      if (!PROMOTION_KEY_PATTERN.test(id)) return null;
      if (!ids.includes(id)) ids.push(id);
    }
    return ids.length > 0 ? { ids, codes: [] } : null;
  }
  if (typeof payload.promotionCode === 'string') {
    const raw = payload.promotionCode
      .split(',')
      .map((code) => code.trim())
      .filter(Boolean);
    if (raw.length === 0 || raw.length > MAX_CART_DEAL_PROMOTIONS) return null;
    const codes: string[] = [];
    for (const code of raw) {
      if (!PROMOTION_KEY_PATTERN.test(code)) return null;
      if (!codes.includes(code)) codes.push(code);
    }
    return codes.length > 0 ? { ids: [], codes } : null;
  }
  return null;
}

async function sendEventEmail(
  prisma: PrismaClient,
  event: OutboxEvent,
  payload: Payload,
  emailSender: EmailSender | undefined,
  required: boolean,
  tracking?: EmailTrackingConfig,
): Promise<EmailSendOutcome> {
  const rendered = renderTransactionalEmail(event.type, payload);
  if (!rendered) {
    if (required) throw new PermanentOutboxError(`No transactional email template exists for outbox event type ${event.type}`);
    return 'skipped';
  }
  if (!emailSender) throw new MissingEmailSenderError('dispatchOutbox requires an EmailSender for email-capable events');

  const userId = typeof payload.userId === 'string' && payload.userId.trim() ? payload.userId : null;
  if (!userId) throw new PermanentOutboxError(`Outbox event ${event.id} cannot be emailed without payload.userId`);
  const recipient = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, priceAlertEmail: true, marketingEmail: true, cartDealEmail: true },
  });
  if (!recipient?.email) throw new PermanentOutboxError(`Outbox event ${event.id} recipient user is missing or has no email`);

  // Queued lifecycle emails can be delayed or retried. Re-check consent at send
  // time: a user who opted out after enqueue must not receive the email. Other
  // event types still complete PROCESSED without writing an inbox row; stale
  // cart-deal skips are handled by the dispatcher, which releases the
  // deterministic event id instead of occupying it as PROCESSED.
  if (event.type === 'PRICE_DROP_ALERT' && recipient.priceAlertEmail !== true) {
    return 'skipped';
  }
  if (event.type === CART_DISCOUNT_ALERT_TYPE) {
    if (recipient.cartDealEmail !== true) return 'skipped';
    const cartItemId = typeof payload.cartItemId === 'string' && payload.cartItemId.trim() ? payload.cartItemId.trim() : null;
    if (!cartItemId) return 'skipped';
    const item = await prisma.cartItem.findFirst({
      where: { id: cartItemId, ownerId: userId },
      select: {
        id: true,
        modelId: true,
        trimId: true,
        trim: { select: { name: true, basePriceVnd: true, model: { select: { name: true, slug: true, status: true } } } },
      },
    });
    if (!item || item.trim.model.status !== 'PUBLISHED' || item.trim.basePriceVnd <= 0n) return 'skipped';

    const promotionKeys = parseCartDealPromotionKeys(payload);
    if (!promotionKeys) return 'skipped';
    const expectedKeys = promotionKeys.ids.length > 0 ? promotionKeys.ids : promotionKeys.codes;
    const nowDate = new Date();
    const promotions = await prisma.promotion.findMany({
      where: {
        status: 'ACTIVE',
        startsAt: { lte: nowDate },
        endsAt: { gte: nowDate },
        ...(promotionKeys.ids.length > 0
          ? { id: { in: promotionKeys.ids } }
          : { code: { in: promotionKeys.codes } }),
      },
      select: {
        id: true,
        code: true,
        name: true,
        discountType: true,
        discountValue: true,
        maxDiscountVnd: true,
        minVehiclePriceVnd: true,
        stacking: true,
        startsAt: true,
        endsAt: true,
        models: { select: { modelId: true } },
        excludedTrims: { select: { trimId: true } },
      },
    });
    // Every recorded promotion must still be ACTIVE inside its window; a
    // missing one means the set is stale.
    if (promotions.length !== expectedKeys.length) return 'skipped';
    const selected = selectCartDeals(item.trim.basePriceVnd, item.modelId, item.trimId, promotions, nowDate);
    if (selected.selected.length === 0) return 'skipped';
    if (promotionKeys.ids.length > 0) {
      const selectedIds = selected.selected.map((entry) => entry.promotion.id).sort();
      const expectedIds = [...promotionKeys.ids].sort();
      if (selectedIds.length !== expectedIds.length || selectedIds.some((id, index) => id !== expectedIds[index])) return 'skipped';
    } else {
      const selectedCodes = selected.selected.map((entry) => entry.promotion.code).sort();
      const expectedCodes = [...promotionKeys.codes].sort();
      if (selectedCodes.length !== expectedCodes.length || selectedCodes.some((code, index) => code !== expectedCodes[index])) return 'skipped';
    }
    if (
      payload.discountVnd !== undefined &&
      selected.discountVnd.toString() !== String(payload.discountVnd)
    ) {
      return 'skipped';
    }
    const expectedFinal = (item.trim.basePriceVnd - selected.discountVnd).toString();
    if (payload.finalPrice !== undefined && String(payload.finalPrice) !== expectedFinal) return 'skipped';
    // The template renders snapshotted display fields; an admin rename or a
    // changed code/deadline would show stale or non-working copy, so skip it.
    const liveSorted = [...selected.selected].sort((a, b) =>
      a.promotion.code < b.promotion.code ? -1 : a.promotion.code > b.promotion.code ? 1 : 0,
    );
    const liveCodes = liveSorted.map((entry) => entry.promotion.code).join(', ');
    const liveNames = liveSorted.map((entry) => entry.promotion.name).join(' + ');
    const liveEnd = liveSorted.reduce<Date | null>(
      (earliest, entry) => (earliest === null || entry.promotion.endsAt < earliest ? entry.promotion.endsAt : earliest),
      null,
    );
    if (
      payload.promotionCode !== liveCodes ||
      payload.promotionName !== liveNames ||
      (liveEnd !== null && payload.endsAt !== liveEnd.toISOString()) ||
      payload.model !== item.trim.model.name ||
      payload.modelSlug !== item.trim.model.slug ||
      payload.trim !== item.trim.name
    ) {
      return 'skipped';
    }
  }
  if (event.type === 'PROMOTION_OCCASION') {
    if (recipient.marketingEmail !== true) return 'skipped';
    const offer = payload.offer && typeof payload.offer === 'object' && !Array.isArray(payload.offer)
      ? (payload.offer as Payload)
      : null;
    const couponCode = typeof offer?.couponCode === 'string' && offer.couponCode.trim() ? offer.couponCode.trim() : null;
    if (!couponCode) return 'skipped';
    // The coupon snapshot was taken when queued; skip a delayed promo if the
    // coupon was disabled, assigned to someone else, or left its validity window.
    const coupon = await prisma.coupon.findUnique({
      where: { code: couponCode },
      select: { status: true, assignedUserId: true, startsAt: true, endsAt: true },
    });
    const now = Date.now();
    if (
      !coupon ||
      coupon.status !== 'ACTIVE' ||
      coupon.assignedUserId !== null ||
      coupon.startsAt.getTime() > now ||
      coupon.endsAt.getTime() < now
    ) {
      return 'skipped';
    }
  }

  // Reminders are also state-checked at send time: cancelled or already-past
  // bookings are skipped instead of emailing stale reminder copy.
  if (event.type === 'TEST_DRIVE_REMINDER') {
    const bookingId =
      typeof payload.bookingId === 'string' && payload.bookingId.trim() ? payload.bookingId.trim() : null;
    if (!bookingId) return 'skipped';
    const booking = await prisma.testDrive.findUnique({
      where: { id: bookingId },
      select: { status: true, slot: { select: { date: true, startTime: true } } },
    });
    if (!booking || booking.status !== 'CONFIRMED') return 'skipped';
    const slotDate =
      booking.slot?.date ??
      (typeof payload.slotDate === 'string' && payload.slotDate ? new Date(payload.slotDate) : null);
    const startTime =
      booking.slot?.startTime ??
      (typeof payload.startTime === 'string' ? payload.startTime : '');
    if (slotDate && startTime) {
      const start = slotStartAt(slotDate, startTime);
      if (start && start.getTime() <= Date.now()) return 'skipped';
    }
  }

  let html = rendered.html;
  let text = rendered.text;
  let listUnsubscribeUrl: string | undefined;
  if (tracking) {
    if (TRACKED_EMAIL_TYPES.includes(event.type)) {
      html = injectEmailTracking(html, { eventId: event.id, eventType: event.type, config: tracking });
    }
    if (UNSUBSCRIBE_HEADER_EMAIL_TYPES.includes(event.type)) {
      const rewritten = rewriteUnsubscribeLinks({ html, text }, { userId, config: tracking });
      html = rewritten.html;
      text = rewritten.text;
      listUnsubscribeUrl = rewritten.unsubscribeUrl;
    }
  }

  await emailSender.send({
    to: recipient.email,
    subject: rendered.subject,
    html,
    text,
    ...(listUnsubscribeUrl ? { listUnsubscribeUrl } : {}),
    // Stable for every retry of this logical event. Resend deduplicates the key
    // for 24h, closing the crash window between a provider send and the DB mark.
    idempotencyKey: `lacviet-outbox/${event.id}`,
  });
  return 'sent';
}

/**
 * Turns pending outbox events into customer notifications.
 *
 * Each event is first claimed atomically: a single `updateMany` flips the row
 * from PENDING to PROCESSING only while it is still PENDING, so when several
 * workers (or the admin endpoint) dispatch at the same time, exactly one of them
 * wins each event. While PROCESSING the row's `processedAt` doubles as the claim
 * timestamp; it is cleared again if the event fails or the claim is released.
 *
 * Email is sent after the atomic claim and before the final database mark. The
 * inbox row and PROCESSED mark still commit in one transaction. If the provider
 * call fails, neither write happens and the event returns to PENDING; if the
 * process crashes after a provider success but before that commit, retrying with
 * the event-stable Resend Idempotency-Key prevents a duplicate customer email.
 */
export async function dispatchOutbox(
  prisma: PrismaClient,
  limit = 100,
  claimLeaseMs = DEFAULT_CLAIM_LEASE_MS,
  options: DispatchOutboxOptions = {},
): Promise<{ pending: number; processed: number }> {
  // Reclaim claims abandoned by a crashed worker (lease expired).
  await prisma.outboxEvent.updateMany({
    where: { status: 'PROCESSING', processedAt: { lt: new Date(Date.now() - claimLeaseMs) } },
    data: { status: 'PENDING', processedAt: null },
  });

  const events: OutboxEvent[] = await prisma.outboxEvent.findMany({
    where: { status: 'PENDING' },
    orderBy: { createdAt: 'asc' },
    take: limit,
  });

  let processed = 0;
  for (const event of events) {
    // Atomic claim: this UPDATE only matches while the row is still PENDING,
    // so a concurrent dispatch that claimed the event first makes count 0.
    const claimedAt = new Date();
    const claim = await prisma.outboxEvent.updateMany({
      where: { id: event.id, status: 'PENDING' },
      data: { status: 'PROCESSING', processedAt: claimedAt },
    });
    if (claim.count === 0) continue;

    const builder = TITLES[event.type];
    if (!builder) {
      await prisma.outboxEvent.update({ where: { id: event.id }, data: { status: 'FAILED', attempts: { increment: 1 }, processedAt: null } });
      continue;
    }
    const payload = (event.payload ?? {}) as Payload;
    const { title, body } = builder(payload);
    try {
      const delivery = deliveryChannels(payload);
      let emailOutcome: EmailSendOutcome | undefined;
      if (delivery.channels.has('email')) {
        emailOutcome = await sendEventEmail(prisma, event, payload, options.emailSender, delivery.explicit, options.tracking);
      }
      if (event.type === CART_DISCOUNT_ALERT_TYPE && emailOutcome === 'skipped') {
        // Cart-deal events use a deterministic id. A skipped stale email must
        // release that id instead of occupying it as PROCESSED, otherwise a
        // later re-opt-in/re-enqueue can never send. Delete only the row this
        // worker still owns (claim timestamp matches); never touch a row that a
        // concurrent worker reclaimed, and never write an inbox notification.
        await prisma.outboxEvent.deleteMany({
          where: { id: event.id, status: 'PROCESSING', processedAt: claimedAt },
        });
        continue;
      }

      const markProcessed = prisma.outboxEvent.update({ where: { id: event.id }, data: { status: 'PROCESSED', processedAt: new Date() } });
      if (delivery.channels.has('inbox')) {
        await prisma.$transaction([
          prisma.notification.create({ data: { userId: (payload.userId as string) ?? null, type: event.type, title, body } }),
          markProcessed,
        ]);
      } else {
        await prisma.$transaction([markProcessed]);
      }
      processed += 1;
    } catch (error) {
      if (error instanceof MissingEmailSenderError) {
        // Programming/wiring error: fail loudly instead of quarantining valid events.
        await prisma.outboxEvent
          .updateMany({ where: { id: event.id, status: 'PROCESSING' }, data: { status: 'PENDING', processedAt: null } })
          .catch(() => undefined);
        throw error;
      }
      if (isPermanentFailure(error)) {
        // Bad channel metadata, a missing template/recipient, or a permanent
        // provider rejection can never be fixed by re-sending the same payload. Quarantine the poison
        // event instead of letting it occupy the head of every retry batch.
        await prisma.outboxEvent.update({ where: { id: event.id }, data: { status: 'FAILED', attempts: { increment: 1 }, processedAt: null } });
        continue;
      }
      const maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
      const nextAttempts = (event.attempts ?? 0) + 1;
      options.onError?.(event.id, error);
      if (nextAttempts >= maxAttempts) {
        // Quarantine repeatedly failing transient events so they never stall
        // the queue forever.
        await prisma.outboxEvent
          .update({ where: { id: event.id }, data: { status: 'FAILED', attempts: nextAttempts, processedAt: null } })
          .catch(() => undefined);
        continue;
      }
      // Release the claim (best effort) so transient provider/database failures
      // go back to PENDING with incremented attempts, and continue processing
      // later events instead of head-of-line blocking the whole batch.
      await prisma.outboxEvent
        .updateMany({ where: { id: event.id, status: 'PROCESSING' }, data: { status: 'PENDING', attempts: nextAttempts, processedAt: null } })
        .catch(() => undefined);
      continue;
    }
  }
  return { pending: events.length, processed };
}
