// Tests for the outbox dispatcher's atomic claiming and transactional-email behavior.
//
// This file is plain JS on purpose: the package has no @types/node dependency,
// so a src/*.test.ts importing node:test would not typecheck. It runs against
// the compiled dist output (the monorepo builds packages before running tests).
const test = require('node:test');
const assert = require('node:assert/strict');

const {
  DisabledEmailSender,
  EmailProviderError,
  HttpRelayEmailSender,
  NoopEmailSender,
  ResendEmailSender,
  SmtpEmailSender,
  createEmailSenderFromEnv,
  dispatchOutbox,
  emailConfigurationProblems,
  emailConfigurationWarnings,
  renderTransactionalEmail,
} = require('../dist/index.js');

/**
 * Minimal in-memory Prisma stand-in covering the exact query shapes
 * dispatchOutbox uses. updateMany bodies run synchronously (like a single
 * UPDATE statement), so a lost claim race is reported as count 0.
 *
 * notification.create / outboxEvent.update return lazy thenables so their
 * side effects only run when awaited inside $transaction, mirroring how
 * Prisma defers array-transaction elements and rolls back on failure.
 */
function lazy(fn) {
  let executed = false;
  let inner;
  return {
    then(onFulfilled, onRejected) {
      if (!executed) {
        executed = true;
        inner = fn();
      }
      return Promise.resolve(inner).then(onFulfilled, onRejected);
    },
    catch(onRejected) {
      return this.then(undefined, onRejected);
    },
  };
}

function createFakePrisma(seedEvents, seedUsers = [{ id: 'u1', email: 'khach@example.vn' }], seedTestDrives = []) {
  const events = new Map();
  for (const e of seedEvents) {
    events.set(e.id, { attempts: 0, processedAt: null, createdAt: new Date(), ...e });
  }
  const users = new Map(seedUsers.map((user) => [user.id, user]));
  const testDrives = new Map(seedTestDrives.map((booking) => [booking.id, booking]));
  const notifications = [];
  const prisma = {
    __failNotifications: false,
    __events: events,
    __notifications: notifications,
    __testDrives: testDrives,
    user: {
      findUnique: async ({ where }) => {
        const user = users.get(where.id);
        return user ? { ...user } : null;
      },
    },
    testDrive: {
      findUnique: async ({ where }) => {
        const booking = testDrives.get(where.id);
        return booking ? { ...booking } : null;
      },
    },
    outboxEvent: {
      findMany: async ({ where, orderBy, take }) =>
        [...events.values()]
          .filter((r) => matches(r, where))
          .sort((a, b) => (orderBy?.createdAt === 'asc' ? a.createdAt - b.createdAt : 0))
          .slice(0, take ?? Infinity)
          .map((r) => ({ ...r })),
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const row of events.values()) {
          if (matches(row, where)) {
            apply(row, data);
            count += 1;
          }
        }
        return { count };
      },
      update: ({ where, data }) =>
        lazy(() => {
          const row = events.get(where.id);
          if (!row) throw new Error(`outbox row not found: ${where.id}`);
          apply(row, data);
          return { ...row };
        }),
    },
    notification: {
      create: ({ data }) =>
        lazy(() => {
          if (prisma.__failNotifications) throw new Error('notification insert failed');
          const row = { id: `n${notifications.length + 1}`, ...data };
          notifications.push(row);
          return row;
        }),
    },
    $transaction: async (promises) => {
      const out = [];
      for (const p of promises) out.push(await p);
      return out;
    },
  };
  return prisma;
}

function matches(row, where) {
  if (where.id !== undefined && row.id !== where.id) return false;
  if (where.status !== undefined && row.status !== where.status) return false;
  if (where.processedAt?.lt !== undefined && !(row.processedAt instanceof Date && row.processedAt < where.processedAt.lt)) return false;
  return true;
}

function apply(row, data) {
  if (data.status !== undefined) row.status = data.status;
  if (data.processedAt !== undefined) row.processedAt = data.processedAt;
  if (typeof data.attempts === 'number') row.attempts = data.attempts;
  else if (data.attempts?.increment !== undefined) row.attempts += data.attempts.increment;
}

function createEmailSender() {
  const messages = [];
  const sender = {
    messages,
    failWith: null,
    send: async (message) => {
      if (sender.failWith) throw sender.failWith;
      messages.push(message);
      return { provider: 'test', providerId: `email-${messages.length}` };
    },
  };
  return sender;
}

function dispatch(prisma, sender = createEmailSender(), limit = 100) {
  return dispatchOutbox(prisma, limit, undefined, { emailSender: sender });
}

const PAYLOAD = { userId: 'u1', orderId: 'ord-1', amountVnd: '1000' };

test('pending events are claimed and processed into notifications and emails', async () => {
  const prisma = createFakePrisma([
    { id: 'e1', type: 'ORDER_CREATED', payload: { userId: 'u1', orderId: 'ord-1' }, status: 'PENDING' },
    { id: 'e2', type: 'PAYMENT_SUCCEEDED', payload: PAYLOAD, status: 'PENDING' },
  ]);
  const sender = createEmailSender();
  const result = await dispatch(prisma, sender);
  assert.deepEqual(result, { pending: 2, processed: 2 });
  assert.equal(prisma.__notifications.length, 2);
  assert.equal(prisma.__events.get('e1').status, 'PROCESSED');
  assert.equal(prisma.__events.get('e2').status, 'PROCESSED');
  assert.ok(prisma.__events.get('e1').processedAt instanceof Date);
  const n = prisma.__notifications.find((x) => x.type === 'PAYMENT_SUCCEEDED');
  assert.equal(n.userId, 'u1');
  assert.match(n.body, /ord-1/);
  assert.equal(sender.messages.length, 2);
  assert.equal(sender.messages[0].to, 'khach@example.vn');
  assert.equal(sender.messages[0].idempotencyKey, 'lacviet-outbox/e1');
  assert.equal(sender.messages[1].idempotencyKey, 'lacviet-outbox/e2');
});

test('empty outbox is a no-op', async () => {
  const prisma = createFakePrisma([]);
  assert.deepEqual(await dispatch(prisma), { pending: 0, processed: 0 });
  assert.equal(prisma.__notifications.length, 0);
});

test('permanent payload and recipient problems are quarantined instead of retried forever', async () => {
  const prisma = createFakePrisma([
    { id: 'bad-channels', type: 'ORDER_CREATED', payload: { ...PAYLOAD, channels: [] }, status: 'PENDING' },
    { id: 'missing-user', type: 'ORDER_CREATED', payload: { ...PAYLOAD, userId: 'deleted-user' }, status: 'PENDING' },
  ]);
  const sender = createEmailSender();

  assert.deepEqual(await dispatch(prisma, sender), { pending: 2, processed: 0 });
  for (const id of ['bad-channels', 'missing-user']) {
    assert.equal(prisma.__events.get(id).status, 'FAILED');
    assert.equal(prisma.__events.get(id).attempts, 1);
  }
  assert.equal(sender.messages.length, 0);
  assert.equal(prisma.__notifications.length, 0);
});

test('a permanent provider rejection is quarantined while rate-limit failures stay retryable', async () => {
  const permanentPrisma = createFakePrisma([{ id: 'bad-recipient-address', type: 'ORDER_CREATED', payload: PAYLOAD, status: 'PENDING' }]);
  const permanentSender = createEmailSender();
  permanentSender.failWith = new EmailProviderError('Resend email send failed with HTTP 422', 422);
  assert.deepEqual(await dispatch(permanentPrisma, permanentSender), { pending: 1, processed: 0 });
  assert.equal(permanentPrisma.__events.get('bad-recipient-address').status, 'FAILED');
  assert.equal(permanentPrisma.__events.get('bad-recipient-address').attempts, 1);

  const retryablePrisma = createFakePrisma([{ id: 'rate-limited', type: 'ORDER_CREATED', payload: PAYLOAD, status: 'PENDING' }]);
  const retryableSender = createEmailSender();
  retryableSender.failWith = new EmailProviderError('Resend email send failed with HTTP 429', 429);
  const errors = [];
  const res = await dispatchOutbox(retryablePrisma, 100, undefined, {
    emailSender: retryableSender,
    onError: (id, err) => errors.push({ id, msg: err.message }),
  });
  assert.deepEqual(res, { pending: 1, processed: 0 });
  assert.equal(retryablePrisma.__events.get('rate-limited').status, 'PENDING');
  assert.equal(retryablePrisma.__events.get('rate-limited').attempts, 1);
  assert.equal(errors.length, 1);
  assert.match(errors[0].msg, /HTTP 429/);
});

test('unknown event type is marked FAILED with attempts incremented, not processed', async () => {
  const prisma = createFakePrisma([{ id: 'e1', type: 'NOPE', payload: {}, status: 'PENDING' }]);
  const sender = createEmailSender();
  const result = await dispatch(prisma, sender);
  assert.deepEqual(result, { pending: 1, processed: 0 });
  const row = prisma.__events.get('e1');
  assert.equal(row.status, 'FAILED');
  assert.equal(row.attempts, 1);
  assert.equal(row.processedAt, null);
  assert.equal(prisma.__notifications.length, 0);
  assert.equal(sender.messages.length, 0);
});

test('two concurrent dispatches cannot double-dispatch or double-email the same event', async () => {
  const prisma = createFakePrisma([{ id: 'e1', type: 'ORDER_CREATED', payload: { userId: 'u1', orderId: 'ord-1' }, status: 'PENDING' }]);
  const sender = createEmailSender();
  const options = { emailSender: sender };
  const [a, b] = await Promise.all([
    dispatchOutbox(prisma, 100, undefined, options),
    dispatchOutbox(prisma, 100, undefined, options),
  ]);
  // Both dispatches observed the event as PENDING, but only one claim won.
  assert.equal(a.pending + b.pending >= 1, true);
  assert.equal(a.processed + b.processed, 1);
  assert.equal(prisma.__notifications.length, 1);
  assert.equal(sender.messages.length, 1);
  assert.equal(prisma.__events.get('e1').status, 'PROCESSED');
});

test('a lost claim (count 0) skips the event without a notification or email', async () => {
  const prisma = createFakePrisma([{ id: 'e1', type: 'ORDER_CREATED', payload: { userId: 'u1', orderId: 'ord-1' }, status: 'PENDING' }]);
  const sender = createEmailSender();
  // Simulate another worker holding the claim: findMany snapshot still shows
  // PENDING, but the row is already PROCESSING when the claim UPDATE runs.
  const origFindMany = prisma.outboxEvent.findMany;
  prisma.outboxEvent.findMany = async (args) => {
    const rows = await origFindMany(args);
    prisma.__events.get('e1').status = 'PROCESSING';
    prisma.__events.get('e1').processedAt = new Date();
    return rows;
  };
  const result = await dispatch(prisma, sender);
  assert.deepEqual(result, { pending: 1, processed: 0 });
  assert.equal(prisma.__notifications.length, 0);
  assert.equal(sender.messages.length, 0);
  assert.equal(prisma.__events.get('e1').status, 'PROCESSING');
});

test('stale PROCESSING claims are reclaimed and retried', async () => {
  const prisma = createFakePrisma([
    { id: 'e1', type: 'ORDER_CREATED', payload: { userId: 'u1', orderId: 'ord-1' }, status: 'PROCESSING', processedAt: new Date(Date.now() - 10 * 60_000) },
  ]);
  const result = await dispatch(prisma);
  assert.deepEqual(result, { pending: 1, processed: 1 });
  assert.equal(prisma.__events.get('e1').status, 'PROCESSED');
  assert.equal(prisma.__notifications.length, 1);
});

test('fresh PROCESSING claims by another worker are left alone', async () => {
  const prisma = createFakePrisma([
    { id: 'e1', type: 'ORDER_CREATED', payload: { userId: 'u1', orderId: 'ord-1' }, status: 'PROCESSING', processedAt: new Date() },
  ]);
  const sender = createEmailSender();
  const result = await dispatch(prisma, sender);
  assert.deepEqual(result, { pending: 0, processed: 0 });
  assert.equal(prisma.__events.get('e1').status, 'PROCESSING');
  assert.equal(prisma.__notifications.length, 0);
  assert.equal(sender.messages.length, 0);
});

test('a failed dispatch releases the claim so the event stays retryable', async () => {
  const prisma = createFakePrisma([{ id: 'e1', type: 'ORDER_CREATED', payload: { userId: 'u1', orderId: 'ord-1' }, status: 'PENDING' }]);
  const sender = createEmailSender();
  prisma.__failNotifications = true;
  const firstErrors = [];
  const firstResult = await dispatchOutbox(prisma, 100, undefined, {
    emailSender: sender,
    onError: (id, err) => firstErrors.push({ id, msg: err.message }),
  });
  assert.deepEqual(firstResult, { pending: 1, processed: 0 });
  assert.equal(firstErrors.length, 1);
  assert.match(firstErrors[0].msg, /notification insert failed/);
  const row = prisma.__events.get('e1');
  assert.equal(row.status, 'PENDING');
  assert.equal(row.attempts, 1);
  assert.equal(row.processedAt, null);
  assert.equal(prisma.__notifications.length, 0);
  assert.equal(sender.messages.length, 1);

  // Next dispatch succeeds. The retry carries the same stable provider
  // idempotency key, so Resend would return the original send rather than
  // delivering a second customer email for the crash-before-commit case.
  prisma.__failNotifications = false;
  const result = await dispatch(prisma, sender);
  assert.deepEqual(result, { pending: 1, processed: 1 });
  assert.equal(prisma.__events.get('e1').status, 'PROCESSED');
  assert.equal(prisma.__notifications.length, 1);
  assert.equal(sender.messages.length, 2);
  assert.equal(sender.messages[0].idempotencyKey, sender.messages[1].idempotencyKey);

  // Once the PROCESSED mark commits, normal outbox retries never even invoke
  // the provider again.
  const afterProcessed = await dispatch(prisma, sender);
  assert.deepEqual(afterProcessed, { pending: 0, processed: 0 });
  assert.equal(sender.messages.length, 2);
});

test('a Resend/provider failure leaves the event pending and unnotified for retry', async () => {
  const prisma = createFakePrisma([{ id: 'e1', type: 'PAYMENT_SUCCEEDED', payload: PAYLOAD, status: 'PENDING' }]);
  const sender = createEmailSender();
  sender.failWith = new Error('resend unavailable');

  const errs = [];
  const failResult = await dispatchOutbox(prisma, 100, undefined, {
    emailSender: sender,
    onError: (id, err) => errs.push({ id, msg: err.message }),
  });
  assert.deepEqual(failResult, { pending: 1, processed: 0 });
  assert.equal(errs.length, 1);
  assert.match(errs[0].msg, /resend unavailable/);
  assert.equal(prisma.__events.get('e1').status, 'PENDING');
  assert.equal(prisma.__events.get('e1').attempts, 1);
  assert.equal(prisma.__events.get('e1').processedAt, null);
  assert.equal(prisma.__notifications.length, 0);
  assert.equal(sender.messages.length, 0);

  sender.failWith = null;
  const result = await dispatch(prisma, sender);
  assert.deepEqual(result, { pending: 1, processed: 1 });
  assert.equal(prisma.__events.get('e1').status, 'PROCESSED');
  assert.equal(prisma.__notifications.length, 1);
  assert.equal(sender.messages.length, 1);
});

test('email-only events send email without duplicating the immediate inbox notification', async () => {
  const prisma = createFakePrisma([
    {
      id: 'e1',
      type: 'PAYMENT_SUCCEEDED',
      payload: { ...PAYLOAD, channels: ['email'] },
      status: 'PENDING',
    },
  ]);
  const sender = createEmailSender();
  const result = await dispatch(prisma, sender);
  assert.deepEqual(result, { pending: 1, processed: 1 });
  assert.equal(prisma.__notifications.length, 0);
  assert.equal(sender.messages.length, 1);
  assert.equal(sender.messages[0].to, 'khach@example.vn');
  assert.match(sender.messages[0].subject, /đặt cọc/i);
  assert.equal(prisma.__events.get('e1').status, 'PROCESSED');
});

test('email-capable events fail closed when dispatch is wired without an EmailSender', async () => {
  const prisma = createFakePrisma([{ id: 'e1', type: 'ORDER_CREATED', payload: { userId: 'u1', orderId: 'ord-1' }, status: 'PENDING' }]);
  await assert.rejects(() => dispatchOutbox(prisma), /requires an EmailSender/);
  assert.equal(prisma.__events.get('e1').status, 'PENDING');
  assert.equal(prisma.__notifications.length, 0);
});

test('limit caps how many events one dispatch handles', async () => {
  const prisma = createFakePrisma([
    { id: 'e1', type: 'ORDER_CREATED', payload: { userId: 'u1', orderId: 'o1' }, status: 'PENDING' },
    { id: 'e2', type: 'ORDER_CREATED', payload: { userId: 'u1', orderId: 'o2' }, status: 'PENDING' },
  ]);
  const result = await dispatch(prisma, createEmailSender(), 1);
  assert.deepEqual(result, { pending: 1, processed: 1 });
  assert.equal(prisma.__events.get('e2').status, 'PENDING');
});

test('ResendEmailSender posts the exact Resend API payload and stable idempotency header', async () => {
  const calls = [];
  const sender = new ResendEmailSender({
    apiKey: 're_test_secret',
    from: 'Lạc Việt EV <no-reply@example.vn>',
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return { ok: true, status: 200, text: async () => JSON.stringify({ id: 'email-provider-1' }) };
    },
  });

  const result = await sender.send({
    to: 'khach@example.vn',
    subject: 'Đặt cọc thành công',
    html: '<p>Đã xác nhận</p>',
    text: 'Đã xác nhận',
    idempotencyKey: 'lacviet-outbox/e1',
  });

  assert.deepEqual(result, { provider: 'resend', providerId: 'email-provider-1' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.resend.com/emails');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer re_test_secret');
  assert.equal(calls[0].init.headers['Content-Type'], 'application/json');
  assert.equal(calls[0].init.headers['Idempotency-Key'], 'lacviet-outbox/e1');
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    from: 'Lạc Việt EV <no-reply@example.vn>',
    to: ['khach@example.vn'],
    subject: 'Đặt cọc thành công',
    html: '<p>Đã xác nhận</p>',
    text: 'Đã xác nhận',
  });
});

test('ResendEmailSender turns provider failure into a retryable error without exposing secrets', async () => {
  const sender = new ResendEmailSender({
    apiKey: 're_test_secret',
    from: 'Lạc Việt EV <no-reply@example.vn>',
    fetchImpl: async () => ({ ok: false, status: 500, text: async () => '{"error":"upstream"}' }),
  });

  await assert.rejects(
    () => sender.send({ to: 'khach@example.vn', subject: 'x', html: '<p>x</p>', text: 'x', idempotencyKey: 'k' }),
    (error) => {
      assert.match(error.message, /HTTP 500/);
      assert.equal(error.message.includes('re_test_secret'), false);
      return true;
    },
  );
});

test('disabled dev/test email sender is a logging no-op and does not log recipient or body', async () => {
  const logs = [];
  const sender = createEmailSenderFromEnv({ NODE_ENV: 'test' }, { log: (message) => logs.push(message), warn: (message) => logs.push(message) });
  assert.equal(sender instanceof NoopEmailSender, true);
  const result = await sender.send({ to: 'secret-customer@example.vn', subject: 'Đặt cọc thành công', html: '<p>private</p>', text: 'private', idempotencyKey: 'k1' });
  assert.equal(result.skipped, true);
  assert.equal(logs.length, 1);
  assert.match(logs[0], /email delivery is disabled/);
  assert.equal(logs[0].includes('secret-customer@example.vn'), false);
  assert.equal(logs[0].includes('private'), false);
});

test('production-ish email misconfiguration warns honestly and delivery fails closed', async () => {
  const warnings = emailConfigurationWarnings({ NODE_ENV: 'production' });
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /EMAIL_ENABLED is not true/);
  const disabled = createEmailSenderFromEnv({ NODE_ENV: 'production' }, {});
  assert.equal(disabled instanceof DisabledEmailSender, true);
  await assert.rejects(
    () => disabled.send({ to: 'khach@example.vn', subject: 'x', html: '<p>x</p>', text: 'x', idempotencyKey: 'k' }),
      /delivery is disabled outside development\/test/,
  );
  assert.throws(
    () => createEmailSenderFromEnv({ NODE_ENV: 'production', EMAIL_ENABLED: 'true', EMAIL_FROM: 'Lạc Việt EV <no-reply@example.vn>' }),
    /RESEND_API_KEY is required/,
  );
  assert.throws(() => createEmailSenderFromEnv({ NODE_ENV: 'test', EMAIL_ENABLED: 'maybe' }), /EMAIL_ENABLED must be a boolean/);
});

test('vi-VN order email keeps diacritics, formats money, escapes HTML, and links to the account', () => {
  const email = renderTransactionalEmail('ORDER_CREATED', {
    orderId: 'ord-1',
    payableVnd: '123456789',
    depositVnd: '12345678',
    dealerName: 'Lạc Việt <Hà>Nội',
    dealerAddress: '1 Đường Láng',
    dealerCity: 'Hà Nội',
  });

  assert.match(email.subject, /Đơn đặt cọc ord-1 đã được tạo/);
  assert.match(email.text, /Giá trị đơn hàng: 123\.456\.789 ₫/);
  assert.match(email.text, /Tiền đặt cọc: 12\.345\.678 ₫/);
  assert.match(email.text, /https:\/\/lacviet-ev\.vercel\.app\/me\?tab=orders/);
  assert.match(email.html, /<meta charset="utf-8">/);
  assert.match(email.html, /Lạc Việt &lt;Hà&gt;Nội/);
  assert.equal(email.html.includes('Lạc Việt <Hà>Nội'), false);
});

test('vi-VN test-drive email renders confirmation time and delivery mode accurately', () => {
  const email = renderTransactionalEmail('TEST_DRIVE_BOOKED', {
    bookingId: 'td-1',
    modelSlug: 'lac-viet-mpv',
    dealerName: 'Lạc Việt Hà Nội',
    slotDate: '2030-01-01T00:00:00.000Z',
    startTime: '09:00',
    deliveryMode: 'AT_DEALER',
  });

  assert.equal(email.subject, 'Lịch lái thử đã được xác nhận');
  assert.match(email.text, /Thời gian: 09:00 ngày 01\/01\/2030/);
  assert.match(email.text, /Hình thức: Lái thử tại đại lý/);
  assert.match(email.html, /Lịch lái thử đã được xác nhận/);
});

test('AT_HOME test-drive email does not overpromise staff confirmation and escapes the supplied address', () => {
  const email = renderTransactionalEmail('TEST_DRIVE_BOOKED', {
    deliveryMode: 'AT_HOME',
    homeAddress: '12 <script>alert(1)</script>',
    homeWard: 'Phường Bến Nghé',
    homeDistrict: 'Quận 1',
    homeCity: 'Hồ Chí Minh',
  });
  assert.equal(email.subject, 'Đã ghi nhận lịch lái thử tại nhà');
  assert.match(email.text, /sẽ liên hệ để xác nhận thời gian và khu vực phục vụ/);
  assert.match(email.text, /Địa chỉ nhận xe: 12 <script>alert\(1\)<\/script>, Phường Bến Nghé/);
  assert.match(email.html, /12 &lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.equal(email.html.includes('<script>alert(1)</script>'), false);
});

test('password reset email links to the storefront reset page and escapes the href', () => {
  const email = renderTransactionalEmail('PASSWORD_RESET', {
    resetUrl: 'https://shop.example.vn/login?resetToken=abc&x=1',
  });

  assert.match(email.subject, /Đặt lại mật khẩu/);
  assert.match(email.text, /15 phút/);
  assert.match(email.text, /https:\/\/shop\.example\.vn\/login\?resetToken=abc&x=1/);
  assert.match(email.html, /href="https:\/\/shop\.example\.vn\/login\?resetToken=abc&amp;x=1"/);
  // Malformed or non-http(s) reset URLs fall back to the safe login page.
  const unsafe = renderTransactionalEmail('PASSWORD_RESET', { resetUrl: 'javascript:alert(1)' });
  assert.equal(unsafe.html.includes('javascript:'), false);
  assert.match(unsafe.html, /href="https:\/\/lacviet-ev\.vercel\.app\/login"/);
});

test('password reset outbox events are email-only and never write an inbox row with the link', async () => {
  const prisma = createFakePrisma([
    {
      id: 'e-reset',
      type: 'PASSWORD_RESET',
      payload: { userId: 'u1', resetUrl: 'https://shop.example.vn/login?resetToken=tok', channels: ['email'] },
      status: 'PENDING',
    },
  ]);
  const sender = createEmailSender();

  assert.deepEqual(await dispatch(prisma, sender), { pending: 1, processed: 1 });
  assert.equal(prisma.__events.get('e-reset').status, 'PROCESSED');
  assert.equal(sender.messages.length, 1);
  assert.equal(sender.messages[0].to, 'khach@example.vn');
  assert.match(sender.messages[0].html, /resetToken=tok/);
  assert.equal(prisma.__notifications.length, 0);
});

test('a transient failure on the oldest event does not block healthy events behind it', async () => {
  const prisma = createFakePrisma([
    { id: 'e-bad', type: 'ORDER_CREATED', payload: PAYLOAD, status: 'PENDING', createdAt: new Date(1000) },
    { id: 'e-good', type: 'ORDER_CREATED', payload: PAYLOAD, status: 'PENDING', createdAt: new Date(2000) },
  ]);
  const sender = {
    messages: [],
    send: async (msg) => {
      if (msg.idempotencyKey.endsWith('/e-bad')) throw new EmailProviderError('HTTP 503', 503);
      sender.messages.push(msg);
      return { provider: 'test', providerId: 'ok' };
    },
  };

  const result = await dispatchOutbox(prisma, 100, undefined, { emailSender: sender });
  assert.deepEqual(result, { pending: 2, processed: 1 });
  assert.equal(prisma.__events.get('e-bad').status, 'PENDING');
  assert.equal(prisma.__events.get('e-bad').attempts, 1);
  assert.equal(prisma.__events.get('e-good').status, 'PROCESSED');
  assert.equal(sender.messages.length, 1);
});

test('transient failures are quarantined as FAILED once maxAttempts is reached', async () => {
  const prisma = createFakePrisma([
    { id: 'e-poison', type: 'ORDER_CREATED', payload: PAYLOAD, status: 'PENDING', attempts: 9 },
  ]);
  const sender = createEmailSender();
  sender.failWith = new EmailProviderError('HTTP 500', 500);

  const result = await dispatchOutbox(prisma, 100, undefined, { emailSender: sender, maxAttempts: 10 });
  assert.deepEqual(result, { pending: 1, processed: 0 });
  assert.equal(prisma.__events.get('e-poison').status, 'FAILED');
  assert.equal(prisma.__events.get('e-poison').attempts, 10);
});

test('vi-VN price-drop alert email renders model/trim, old and new prices and the vehicle deep link', () => {
  const email = renderTransactionalEmail('PRICE_DROP_ALERT', {
    model: 'VF 9',
    trim: 'Plus',
    modelSlug: 'vf-9',
    trimId: 'trim-1',
    old: '600000000',
    new: '550000000',
    href: '/vehicles/vf-9?from=price-alert&trim=trim-1',
  });

  assert.match(email.subject, /VF 9 · Plus vừa giảm giá/);
  assert.match(email.text, /Giá cũ: 600\.000\.000 ₫/);
  assert.match(email.text, /Giá mới: 550\.000\.000 ₫/);
  assert.match(email.text, /https:\/\/lacviet-ev\.vercel\.app\/vehicles\/vf-9\?from=price-alert&trim=trim-1/);
  assert.match(email.html, /Giá xe bạn theo dõi vừa giảm/);

  const unsafe = renderTransactionalEmail('PRICE_DROP_ALERT', {
    model: 'VF <9>',
    old: '600000000',
    new: '550000000',
    href: 'javascript:alert(1)',
  });
  assert.equal(unsafe.html.includes('javascript:'), false);
  assert.match(unsafe.html, /VF &lt;9&gt;/);
  assert.match(unsafe.html, /href="https:\/\/lacviet-ev\.vercel\.app\/me"/);
});

test('vi-VN test-drive reminder email renders booking facts and links to the test-drive tab', () => {
  const email = renderTransactionalEmail('TEST_DRIVE_REMINDER', {
    userId: 'u1',
    bookingId: 'b1',
    modelSlug: 'vf-9',
    dealerName: 'Lạc Việt Hà Nội',
    slotDate: '2030-01-01T00:00:00.000Z',
    startTime: '09:00',
    deliveryMode: 'AT_DEALER',
  });

  assert.equal(email.subject, 'Nhắc lịch lái thử sắp diễn ra');
  assert.match(email.text, /Mẫu xe: vf-9/);
  assert.match(email.text, /Đại lý: Lạc Việt Hà Nội/);
  assert.match(email.text, /Thời gian: 09:00 ngày 01\/01\/2030/);
  assert.match(email.text, /Hình thức: Lái thử tại đại lý/);
  assert.match(email.text, /https:\/\/lacviet-ev\.vercel\.app\/me\?tab=testdrives/);
  assert.match(email.html, /Lịch lái thử của bạn sắp bắt đầu/);
});

const PRICE_DROP_ALERT_EVENT = {
  id: 'price:w1:2:email',
  type: 'PRICE_DROP_ALERT',
  payload: {
    userId: 'u1',
    model: 'VF 9',
    trim: 'Plus',
    modelSlug: 'vf-9',
    trimId: 'trim-1',
    old: '600000000',
    new: '550000000',
    href: '/vehicles/vf-9?from=price-alert&trim=trim-1',
    channels: ['email'],
  },
  status: 'PENDING',
};

test('price-drop alert outbox events are email-only and send only with current opt-in', async () => {
  const prisma = createFakePrisma(
    [PRICE_DROP_ALERT_EVENT],
    [{ id: 'u1', email: 'khach@example.vn', priceAlertEmail: true }],
  );
  const sender = createEmailSender();

  assert.deepEqual(await dispatch(prisma, sender), { pending: 1, processed: 1 });
  assert.equal(prisma.__notifications.length, 0);
  assert.equal(sender.messages.length, 1);
  assert.equal(sender.messages[0].to, 'khach@example.vn');
  assert.match(sender.messages[0].subject, /VF 9 · Plus vừa giảm giá/);
  assert.match(sender.messages[0].html, /vehicles\/vf-9\?from=price-alert&amp;trim=trim-1/);
  assert.equal(prisma.__events.get('price:w1:2:email').status, 'PROCESSED');
});

test('a queued price-drop email is skipped silently after the user opts out before dispatch', async () => {
  const prisma = createFakePrisma(
    [PRICE_DROP_ALERT_EVENT],
    [{ id: 'u1', email: 'khach@example.vn', priceAlertEmail: false }],
  );
  const sender = createEmailSender();

  assert.deepEqual(await dispatch(prisma, sender), { pending: 1, processed: 1 });
  assert.equal(sender.messages.length, 0);
  assert.equal(prisma.__notifications.length, 0);
  assert.equal(prisma.__events.get('price:w1:2:email').status, 'PROCESSED');
});

const REMINDER_BOOKING = {
  id: 'b1',
  status: 'CONFIRMED',
  slot: { date: new Date('2030-01-01T00:00:00.000Z'), startTime: '09:00' },
};

const TEST_DRIVE_REMINDER_EVENT = {
  id: 'test_drive_reminder:b1:email',
  type: 'TEST_DRIVE_REMINDER',
  payload: {
    userId: 'u1',
    bookingId: 'b1',
    modelSlug: 'vf-9',
    dealerName: 'Lạc Việt Hà Nội',
    slotDate: '2030-01-01T00:00:00.000Z',
    startTime: '09:00',
    deliveryMode: 'AT_HOME',
    channels: ['email'],
  },
  status: 'PENDING',
};

test('test-drive reminder outbox events are email-only and send for a confirmed future booking', async () => {
  const prisma = createFakePrisma(
    [TEST_DRIVE_REMINDER_EVENT],
    undefined,
    [REMINDER_BOOKING],
  );
  const sender = createEmailSender();

  assert.deepEqual(await dispatch(prisma, sender), { pending: 1, processed: 1 });
  assert.equal(prisma.__notifications.length, 0);
  assert.equal(sender.messages.length, 1);
  assert.match(sender.messages[0].subject, /Nhắc lịch lái thử sắp diễn ra/);
  assert.match(sender.messages[0].text, /Thời gian: 09:00 ngày 01\/01\/2030/);
  assert.match(sender.messages[0].text, /Hình thức: Lái thử tại nhà/);
  assert.match(sender.messages[0].text, /https:\/\/lacviet-ev\.vercel\.app\/me\?tab=testdrives/);
  assert.equal(prisma.__events.get('test_drive_reminder:b1:email').status, 'PROCESSED');
});

test('a queued test-drive reminder is skipped silently after the booking is cancelled', async () => {
  const prisma = createFakePrisma(
    [TEST_DRIVE_REMINDER_EVENT],
    undefined,
    [{ ...REMINDER_BOOKING, status: 'CANCELLED' }],
  );
  const sender = createEmailSender();

  assert.deepEqual(await dispatch(prisma, sender), { pending: 1, processed: 1 });
  assert.equal(sender.messages.length, 0);
  assert.equal(prisma.__notifications.length, 0);
  assert.equal(prisma.__events.get('test_drive_reminder:b1:email').status, 'PROCESSED');
});

const WELCOME_OFFER = {
  couponCode: 'WELCOME500',
  couponName: 'Giảm 5 triệu cho đơn đầu tiên',
  description: 'Áp dụng cho đơn hàng từ 100 triệu VND.',
  discountType: 'FIXED',
  discountValue: '5000000',
  maxDiscountVnd: null,
  minOrderVnd: '100000000',
  endsAt: '2030-01-01T00:00:00.000Z',
};

test('vi-VN registration welcome email greets the new customer, shows the welcome offer, and escapes payload values', () => {
  const email = renderTransactionalEmail('USER_REGISTERED', {
    displayName: 'Nguyễn <An>',
    offer: WELCOME_OFFER,
  });

  assert.match(email.subject, /Chào mừng Nguyễn <An> đến với Lạc Việt EV/);
  assert.match(email.text, /Tài khoản Lạc Việt ID đã sẵn sàng/);
  assert.match(email.text, /Mã ưu đãi: WELCOME500/);
  assert.match(email.text, /Giảm 5\.000\.000 ₫/);
  assert.match(email.text, /Đơn từ 100\.000\.000 ₫/);
  assert.match(email.text, /Hết hạn 01\/01\/2030/);
  assert.match(email.text, /Khám phá xe điện: https:\/\/lacviet-ev\.vercel\.app\/vehicles/);
  assert.match(email.html, /Nguyễn &lt;An&gt;/);
  assert.equal(email.html.includes('Nguyễn <An>'), false);
  assert.match(email.html, /https:\/\/lacviet-ev\.vercel\.app\/unsubscribe/);
  assert.match(email.html, /WELCOME500/);

  const plain = renderTransactionalEmail('USER_REGISTERED', { displayName: 'An' });
  assert.equal(plain.text.includes('Mã ưu đãi'), false);
  assert.match(plain.text, /Quản lý tài khoản: https:\/\/lacviet-ev\.vercel\.app\/me\?tab=notifications/);
});

test('vi-VN occasion promotion email uses the occasion theme, offer terms, safe deep link and unsubscribe footer', () => {
  const email = renderTransactionalEmail('PROMOTION_OCCASION', {
    displayName: 'Trần Bình',
    occasionCode: 'TET',
    occasionName: 'Tết Nguyên Đán',
    occasionTheme: 'tet',
    occasionEyebrow: 'Ưu đãi đầu xuân',
    occasionHeadline: 'Xuân an khang, vạn dặm bình an',
    occasionMessage: 'Chúc bạn một mùa Tết ấm áp.',
    offer: {
      couponCode: 'TET5PERCENT',
      couponName: 'Tết giảm 5%',
      description: 'Giảm 5% giá trị đơn.',
      discountType: 'PERCENTAGE',
      discountValue: '500',
      maxDiscountVnd: '30000000',
      minOrderVnd: '200000000',
      endsAt: '2030-02-06T00:00:00.000Z',
    },
    href: '/vehicles?utm_source=email&utm_medium=occasion&utm_campaign=tet',
  });

  assert.equal(email.subject, 'Tết Nguyên Đán · Giảm 5%');
  assert.match(email.text, /Xin chào Trần Bình, Chúc bạn một mùa Tết ấm áp\./);
  assert.match(email.text, /Mã ưu đãi: TET5PERCENT/);
  assert.match(email.text, /Giảm tối đa 30\.000\.000 ₫/);
  assert.match(email.text, /Đơn từ 200\.000\.000 ₫/);
  assert.match(email.text, /Hết hạn 06\/02\/2030/);
  assert.match(email.text, /Nhận ưu đãi: https:\/\/lacviet-ev\.vercel\.app\/vehicles\?utm_source=email&utm_medium=occasion&utm_campaign=tet/);
  assert.match(email.html, /Hủy nhận email khuyến mãi/);
  assert.match(email.html, /https:\/\/lacviet-ev\.vercel\.app\/unsubscribe/);
  assert.match(email.html, /background:#9F1D22/);

  const unsafe = renderTransactionalEmail('PROMOTION_OCCASION', {
    displayName: '<b>Bạn</b>',
    occasionName: 'Giáng sinh',
    occasionTheme: 'not-a-theme" onmouseover="x',
    offer: WELCOME_OFFER,
    href: 'javascript:alert(1)',
  });
  assert.equal(unsafe.html.includes('javascript:'), false);
  assert.match(unsafe.html, /href="https:\/\/lacviet-ev\.vercel\.app\/vehicles"/);
  assert.match(unsafe.html, /&lt;b&gt;Bạn&lt;\/b&gt;/);
  assert.equal(unsafe.html.includes('not-a-theme'), false);
});

test('vi-VN service booking email renders appointment facts and escapes the note', () => {
  const email = renderTransactionalEmail('SERVICE_BOOKING_BOOKED', {
    bookingId: 'svc-1',
    serviceType: 'BATTERY_CHECK',
    vehiclePlate: '30A-123.45',
    modelSlug: 'lv-5-suv',
    dealerName: 'Lạc Việt Hà Nội',
    dealerAddress: '1 Đường Láng',
    dealerCity: 'Hà Nội',
    slotDate: '2030-01-01T00:00:00.000Z',
    startTime: '09:00',
    note: 'Kiểm tra <pin> định kỳ',
  });

  assert.equal(email.subject, 'Đã ghi nhận lịch bảo dưỡng');
  assert.match(email.text, /Dịch vụ: Kiểm tra pin/);
  assert.match(email.text, /Xe: 30A-123\.45 · lv-5-suv/);
  assert.match(email.text, /Thời gian: 09:00 ngày 01\/01\/2030/);
  assert.match(email.text, /https:\/\/lacviet-ev\.vercel\.app\/me\?tab=service/);
  assert.match(email.html, /Kiểm tra &lt;pin&gt; định kỳ/);
  assert.equal(email.html.includes('Kiểm tra <pin>'), false);
});

const REGISTERED_EVENT = {
  id: 'welcome-u1',
  type: 'USER_REGISTERED',
  payload: {
    userId: 'u1',
    displayName: 'Khách Mới',
    channels: ['inbox', 'email'],
    offer: WELCOME_OFFER,
  },
  status: 'PENDING',
};

test('registration outbox events write one inbox welcome row and one welcome email', async () => {
  const prisma = createFakePrisma([REGISTERED_EVENT]);
  const sender = createEmailSender();

  assert.deepEqual(await dispatch(prisma, sender), { pending: 1, processed: 1 });
  assert.equal(prisma.__notifications.length, 1);
  assert.equal(prisma.__notifications[0].type, 'USER_REGISTERED');
  assert.match(prisma.__notifications[0].body, /Khách Mới/);
  assert.equal(sender.messages.length, 1);
  assert.match(sender.messages[0].subject, /Chào mừng Khách Mới đến với Lạc Việt EV/);
  assert.match(sender.messages[0].html, /WELCOME500/);
  assert.equal(prisma.__events.get('welcome-u1').status, 'PROCESSED');
});

const PROMO_EVENT = {
  id: 'promo_occasion:TET:2027:u1',
  type: 'PROMOTION_OCCASION',
  payload: {
    userId: 'u1',
    displayName: 'Khách Thân Thiết',
    occasionCode: 'TET',
    occasionName: 'Tết Nguyên Đán',
    occasionTheme: 'tet',
    occasionEyebrow: 'Ưu đãi đầu xuân',
    occasionHeadline: 'Xuân an khang, vạn dặm bình an',
    occasionMessage: 'Chúc bạn một mùa Tết ấm áp.',
    offer: {
      couponCode: 'TET5PERCENT',
      couponName: 'Tết giảm 5%',
      description: 'Giảm 5% giá trị đơn.',
      discountType: 'PERCENTAGE',
      discountValue: '500',
      maxDiscountVnd: '30000000',
      minOrderVnd: '200000000',
      endsAt: '2099-02-06T00:00:00.000Z',
    },
    href: '/vehicles?utm_source=email&utm_medium=occasion&utm_campaign=tet',
    channels: ['email'],
  },
  status: 'PENDING',
};

function activeCouponPrisma(prisma, overrides = {}) {
  prisma.coupon = {
    findUnique: async ({ where }) =>
      where.code === 'TET5PERCENT'
        ? {
            status: 'ACTIVE',
            assignedUserId: null,
            startsAt: new Date(Date.now() - 86400000),
            endsAt: new Date(Date.now() + 86400000),
            ...overrides,
          }
        : null,
  };
  return prisma;
}

test('occasion promotion outbox events send only to currently opted-in customers and write no inbox row', async () => {
  const prisma = activeCouponPrisma(
    createFakePrisma([PROMO_EVENT], [{ id: 'u1', email: 'khach@example.vn', marketingEmail: true }]),
  );
  const sender = createEmailSender();

  assert.deepEqual(await dispatch(prisma, sender), { pending: 1, processed: 1 });
  assert.equal(prisma.__notifications.length, 0);
  assert.equal(sender.messages.length, 1);
  assert.equal(sender.messages[0].to, 'khach@example.vn');
  assert.equal(sender.messages[0].subject, 'Tết Nguyên Đán · Giảm 5%');
  assert.equal(prisma.__events.get(PROMO_EVENT.id).status, 'PROCESSED');
});

test('SmtpEmailSender sends via the injected transport with deterministic Message-ID and TLS defaults', async () => {
  const sent = [];
  const optionsSeen = [];
  const sender = new SmtpEmailSender({
    host: 'smtp.gmail.com',
    port: 465,
    user: 'bot@example.vn',
    pass: 'app-password-secret',
    from: 'Lạc Việt EV <bot@example.vn>',
    transportFactory: (options) => {
      optionsSeen.push(options);
      return {
        sendMail: async (mail) => {
          sent.push(mail);
          return { messageId: '<provider-id@example.vn>' };
        },
      };
    },
  });

  assert.equal(optionsSeen.length, 1);
  assert.equal(optionsSeen[0].host, 'smtp.gmail.com');
  assert.equal(optionsSeen[0].port, 465);
  assert.equal(optionsSeen[0].secure, true);
  assert.equal(optionsSeen[0].requireTLS, false);
  assert.equal(optionsSeen[0].tls.minVersion, 'TLSv1.2');
  assert.equal(optionsSeen[0].auth.user, 'bot@example.vn');
  assert.equal(optionsSeen[0].auth.pass, 'app-password-secret');

  const result = await sender.send({
    to: 'khach@example.vn',
    subject: 'Đặt cọc thành công',
    html: '<p>Đã xác nhận</p>',
    text: 'Đã xác nhận',
    idempotencyKey: 'lacviet-outbox/e1',
  });

  assert.deepEqual(result, { provider: 'smtp', providerId: '<provider-id@example.vn>' });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].from, 'Lạc Việt EV <bot@example.vn>');
  assert.equal(sent[0].to, 'khach@example.vn');
  assert.equal(sent[0].subject, 'Đặt cọc thành công');
  assert.equal(sent[0].headers['Message-ID'], '<lacviet-outbox-e1@example.vn>');
  assert.equal(sent[0].headers['X-Entity-Ref-ID'], 'lacviet-outbox/e1');

  let startTlsOptions;
  new SmtpEmailSender({
    host: 'smtp.gmail.com',
    port: 587,
    user: 'bot@example.vn',
    pass: 'app-password-secret',
    from: 'bot@example.vn',
    transportFactory: (options) => {
      startTlsOptions = options;
      return { sendMail: async () => ({}) };
    },
  });
  assert.equal(startTlsOptions.secure, false);
  assert.equal(startTlsOptions.requireTLS, true);
});

test('SmtpEmailSender treats 5xx SMTP errors as permanent and 4xx as retryable without leaking credentials', async () => {
  const permanent = new SmtpEmailSender({
    host: 'smtp.gmail.com',
    port: 465,
    user: 'bot@example.vn',
    pass: 'app-password-secret',
    from: 'Lạc Việt EV <bot@example.vn>',
    transport: {
      sendMail: async () => {
        throw Object.assign(new Error('535 auth failed app-password-secret'), { responseCode: 535 });
      },
    },
  });
  await assert.rejects(
    () => permanent.send({ to: 'khach@example.vn', subject: 'x', html: '<p>x</p>', text: 'x', idempotencyKey: 'k' }),
    (error) => {
      assert.equal(error instanceof EmailProviderError, true);
      assert.equal(error.status, 535);
      assert.match(error.message, /SMTP 535/);
      assert.equal(error.message.includes('app-password-secret'), false);
      assert.equal(error.message.includes('khach@example.vn'), false);
      return true;
    },
  );

  const transient = new SmtpEmailSender({
    host: 'smtp.gmail.com',
    port: 465,
    user: 'bot@example.vn',
    pass: 'app-password-secret',
    from: 'Lạc Việt EV <bot@example.vn>',
    transport: {
      sendMail: async () => {
        throw Object.assign(new Error('421 try again'), { responseCode: 421, code: 'ETIMEDOUT' });
      },
    },
  });
  await assert.rejects(
    () => transient.send({ to: 'khach@example.vn', subject: 'x', html: '<p>x</p>', text: 'x', idempotencyKey: 'k' }),
    (error) => {
      assert.equal(error instanceof EmailProviderError, true);
      assert.equal(error.status, undefined);
      assert.match(error.message, /SMTP 421/);
      return true;
    },
  );
});

test('email configuration supports explicit SMTP provider and retains legacy Resend auto-detection', () => {
  const smtpEnv = {
    NODE_ENV: 'production',
    EMAIL_ENABLED: 'true',
    EMAIL_PROVIDER: 'smtp',
    EMAIL_FROM: 'Lạc Việt EV <bot@gmail.com>',
    SMTP_HOST: 'smtp.gmail.com',
    SMTP_PORT: '465',
    SMTP_SECURE: 'true',
    SMTP_USER: 'bot@gmail.com',
    SMTP_PASS: 'app-password-secret',
  };
  assert.deepEqual(emailConfigurationProblems(smtpEnv), []);
  assert.equal(createEmailSenderFromEnv(smtpEnv) instanceof SmtpEmailSender, true);

  assert.throws(
    () => createEmailSenderFromEnv({ ...smtpEnv, SMTP_PASS: '' }),
    /SMTP_PASS is required when EMAIL_PROVIDER=smtp/,
  );
  assert.throws(() => createEmailSenderFromEnv({ ...smtpEnv, SMTP_HOST: '' }), /SMTP_HOST is required/);
  assert.throws(() => createEmailSenderFromEnv({ ...smtpEnv, SMTP_USER: '' }), /SMTP_USER is required/);
  assert.throws(() => createEmailSenderFromEnv({ ...smtpEnv, SMTP_PORT: '99999' }), /SMTP_PORT must be an integer/);
  assert.throws(() => createEmailSenderFromEnv({ ...smtpEnv, SMTP_SECURE: 'maybe' }), /SMTP_SECURE must be a boolean/);
  assert.throws(() => createEmailSenderFromEnv({ ...smtpEnv, EMAIL_PROVIDER: 'mailgun' }), /EMAIL_PROVIDER must be resend, smtp or relay/);
  assert.throws(
    () => createEmailSenderFromEnv({ ...smtpEnv, EMAIL_PROVIDER: undefined, RESEND_API_KEY: 're_test' }),
    /EMAIL_PROVIDER is required when both SMTP and Resend settings are present/,
  );
  assert.equal(
    createEmailSenderFromEnv({
      NODE_ENV: 'production',
      EMAIL_ENABLED: 'true',
      RESEND_API_KEY: 're_test',
      EMAIL_FROM: 'Lạc Việt EV <no-reply@example.vn>',
    }) instanceof ResendEmailSender,
    true,
  );
});

test('HttpRelayEmailSender posts the rendered message with bearer auth and maps HTTP failures', async () => {
  const calls = [];
  const sender = new HttpRelayEmailSender({
    url: 'https://shop.example.vn/api/email/relay',
    secret: 'relay-secret-at-least-16-chars',
    from: 'Lạc Việt EV <bot@example.vn>',
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return { ok: true, status: 200, text: async () => JSON.stringify({ provider: 'smtp', providerId: '<relay-1@example.vn>' }) };
    },
  });

  const result = await sender.send({
    to: 'khach@example.vn',
    subject: 'Đặt cọc thành công',
    html: '<p>Đã xác nhận</p>',
    text: 'Đã xác nhận',
    idempotencyKey: 'lacviet-outbox/e1',
  });

  assert.deepEqual(result, { provider: 'smtp-relay', providerId: '<relay-1@example.vn>' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://shop.example.vn/api/email/relay');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer relay-secret-at-least-16-chars');
  assert.equal(calls[0].init.headers['Idempotency-Key'], 'lacviet-outbox/e1');
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    from: 'Lạc Việt EV <bot@example.vn>',
    to: 'khach@example.vn',
    subject: 'Đặt cọc thành công',
    html: '<p>Đã xác nhận</p>',
    text: 'Đã xác nhận',
    idempotencyKey: 'lacviet-outbox/e1',
  });

  const failing = new HttpRelayEmailSender({
    url: 'https://shop.example.vn/api/email/relay',
    secret: 'relay-secret-at-least-16-chars',
    from: 'Lạc Việt EV <bot@example.vn>',
    fetchImpl: async () => ({ ok: false, status: 422, text: async () => '{"error":"EMAIL_RELAY_REJECTED"}' }),
  });
  await assert.rejects(
    () => failing.send({ to: 'khach@example.vn', subject: 'x', html: '<p>x</p>', text: 'x', idempotencyKey: 'k' }),
    (error) => {
      assert.equal(error instanceof EmailProviderError, true);
      assert.equal(error.status, 422);
      assert.equal(error.message.includes('relay-secret-at-least-16-chars'), false);
      assert.equal(error.message.includes('khach@example.vn'), false);
      return true;
    },
  );
});

test('email configuration supports the HTTPS relay provider without exposing secrets', () => {
  const relayEnv = {
    NODE_ENV: 'production',
    EMAIL_ENABLED: 'true',
    EMAIL_PROVIDER: 'relay',
    EMAIL_FROM: 'Lạc Việt EV <bot@example.vn>',
    EMAIL_RELAY_URL: 'https://shop.example.vn/api/email/relay',
    EMAIL_RELAY_SECRET: 'relay-secret-at-least-16-chars',
  };
  assert.deepEqual(emailConfigurationProblems(relayEnv), []);
  assert.equal(createEmailSenderFromEnv(relayEnv) instanceof HttpRelayEmailSender, true);
  assert.throws(() => createEmailSenderFromEnv({ ...relayEnv, EMAIL_RELAY_URL: '' }), /EMAIL_RELAY_URL is required/);
  assert.throws(() => createEmailSenderFromEnv({ ...relayEnv, EMAIL_RELAY_URL: 'ftp://bad' }), /EMAIL_RELAY_URL must be an http\(s\) URL/);
  assert.throws(() => createEmailSenderFromEnv({ ...relayEnv, EMAIL_RELAY_SECRET: '' }), /EMAIL_RELAY_SECRET is required/);
  assert.throws(() => createEmailSenderFromEnv({ ...relayEnv, EMAIL_RELAY_SECRET: 'short' }), /at least 16 characters/);
  assert.equal(
    createEmailSenderFromEnv({ ...relayEnv, EMAIL_RELAY_SECRET: undefined, EMAIL_RELAY_URL: undefined, SMTP_HOST: 'smtp.gmail.com', SMTP_USER: 'bot@example.vn', SMTP_PASS: 'pass', EMAIL_PROVIDER: 'smtp' }) instanceof SmtpEmailSender,
    true,
  );
});

test('dispatch wraps promotional email links, adds an open pixel and List-Unsubscribe header only when tracking is configured', async () => {
  const tracking = { secret: 'tracking-secret-at-least-16-chars', baseUrl: 'https://api.example.vn/api/v1' };
  const promoPrisma = activeCouponPrisma(
    createFakePrisma([PROMO_EVENT], [{ id: 'u1', email: 'khach@example.vn', marketingEmail: true }]),
  );
  const sender = createEmailSender();
  assert.deepEqual(await dispatchOutbox(promoPrisma, 100, undefined, { emailSender: sender, tracking }), {
    pending: 1,
    processed: 1,
  });
  assert.equal(sender.messages.length, 1);
  assert.match(sender.messages[0].html, /https:\/\/api\.example\.vn\/api\/v1\/emails\/click\//);
  assert.match(sender.messages[0].html, /https:\/\/api\.example\.vn\/api\/v1\/emails\/open\//);
  assert.match(sender.messages[0].html, /emails\/unsubscribe\//);
  assert.match(sender.messages[0].text, /emails\/unsubscribe\//);
  assert.match(sender.messages[0].listUnsubscribeUrl, /^https:\/\/api\.example\.vn\/api\/v1\/emails\/unsubscribe\//);

  const orderPrisma = createFakePrisma([
    {
      id: 'e-order',
      type: 'ORDER_CREATED',
      payload: { userId: 'u1', orderId: 'ord-1', payableVnd: '1000' },
      status: 'PENDING',
    },
  ]);
  const orderSender = createEmailSender();
  assert.deepEqual(await dispatchOutbox(orderPrisma, 100, undefined, { emailSender: orderSender, tracking }), {
    pending: 1,
    processed: 1,
  });
  assert.equal(orderSender.messages.length, 1);
  assert.equal(orderSender.messages[0].html.includes('/emails/'), false);
  assert.equal(orderSender.messages[0].listUnsubscribeUrl, undefined);
});

test('a queued occasion promotion is skipped after opt-out or when its coupon is no longer active', async () => {
  const optedOut = activeCouponPrisma(
    createFakePrisma([PROMO_EVENT], [{ id: 'u1', email: 'khach@example.vn', marketingEmail: false }]),
  );
  const sender = createEmailSender();
  assert.deepEqual(await dispatch(optedOut, sender), { pending: 1, processed: 1 });
  assert.equal(sender.messages.length, 0);
  assert.equal(optedOut.__events.get(PROMO_EVENT.id).status, 'PROCESSED');

  for (const overrides of [{ status: 'DISABLED' }, { endsAt: new Date(Date.now() - 1000) }, { assignedUserId: 'someone-else' }]) {
    const prisma = activeCouponPrisma(
      createFakePrisma([PROMO_EVENT], [{ id: 'u1', email: 'khach@example.vn', marketingEmail: true }]),
      overrides,
    );
    const freshSender = createEmailSender();
    assert.deepEqual(await dispatch(prisma, freshSender), { pending: 1, processed: 1 });
    assert.equal(freshSender.messages.length, 0);
    assert.equal(prisma.__notifications.length, 0);
  }
});
