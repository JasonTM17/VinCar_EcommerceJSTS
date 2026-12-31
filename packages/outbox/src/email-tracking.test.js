// Signed email tracking + one-click unsubscribe helper tests.
const test = require('node:test');
const assert = require('node:assert/strict');

const {
  HttpRelayEmailSender,
  ResendEmailSender,
  SmtpEmailSender,
  createClickTrackingToken,
  createOpenTrackingToken,
  createUnsubscribeToken,
  emailTrackingConfigFromEnv,
  injectEmailTracking,
  renderTransactionalEmail,
  rewriteUnsubscribeLinks,
  verifyTrackingToken,
  verifyUnsubscribeToken,
} = require('../dist/index.js');

const config = {
  secret: 'tracking-secret-at-least-16-chars',
  baseUrl: 'https://api.example.vn/api/v1/',
};

const promoPayload = {
  displayName: 'Khách Hàng',
  occasionName: 'Tết Nguyên Đán',
  occasionTheme: 'tet',
  occasionHeadline: 'Xuân an khang',
  occasionMessage: 'Chúc bạn một mùa Tết ấm áp.',
  offer: {
    couponCode: 'TET5PERCENT',
    couponName: 'Tết giảm 5%',
    discountType: 'PERCENTAGE',
    discountValue: '500',
    maxDiscountVnd: '30000000',
    minOrderVnd: '200000000',
    endsAt: '2030-02-06T00:00:00.000Z',
  },
  href: '/vehicles?utm_source=email&utm_medium=occasion&utm_campaign=tet',
};

test('signed tracking and unsubscribe tokens verify, reject tampering, and require a strong secret', () => {
  const openToken = createOpenTrackingToken('e1', 'PROMOTION_OCCASION', config.secret);
  assert.deepEqual(verifyTrackingToken(openToken, config.secret), {
    kind: 'open',
    eventId: 'e1',
    eventType: 'PROMOTION_OCCASION',
  });

  const target = 'https://lacviet-ev.vercel.app/vehicles?utm_source=email';
  const clickToken = createClickTrackingToken('e1', 'PROMOTION_OCCASION', target, config.secret);
  assert.deepEqual(verifyTrackingToken(clickToken, config.secret), {
    kind: 'click',
    eventId: 'e1',
    eventType: 'PROMOTION_OCCASION',
    targetUrl: target,
  });

  const unsubToken = createUnsubscribeToken('user-1', config.secret);
  assert.deepEqual(verifyUnsubscribeToken(unsubToken, config.secret), { userId: 'user-1' });

  assert.equal(verifyTrackingToken(`${openToken}x`, config.secret), null);
  assert.equal(verifyTrackingToken(openToken, 'another-secret-at-least-16'), null);
  assert.equal(verifyTrackingToken(openToken, 'short'), null);
  assert.equal(verifyUnsubscribeToken(`${unsubToken}x`, config.secret), null);
  assert.equal(verifyTrackingToken(createClickTrackingToken('e1', 'PROMOTION_OCCASION', 'javascript:alert(1)', config.secret), config.secret), null);
});

test('promotional HTML wraps storefront links, appends an open pixel, and leaves transactional mail untouched', () => {
  const rendered = renderTransactionalEmail('PROMOTION_OCCASION', promoPayload);
  const tracked = injectEmailTracking(rendered.html, {
    eventId: 'event-1',
    eventType: 'PROMOTION_OCCASION',
    config,
  });

  assert.match(tracked, /https:\/\/api\.example\.vn\/api\/v1\/emails\/click\//);
  assert.match(tracked, /https:\/\/api\.example\.vn\/api\/v1\/emails\/open\//);
  assert.doesNotMatch(tracked, /href="https:\/\/lacviet-ev\.vercel\.app\/vehicles\?utm_source=email/);
  // The unsubscribe footer stays the public page until rewriteUnsubscribeLinks runs.
  assert.match(tracked, /href="https:\/\/lacviet-ev\.vercel\.app\/unsubscribe"/);
  // Footer brand link has no trailing slash and is not click-wrapped.
  assert.match(tracked, /href="https:\/\/lacviet-ev\.vercel\.app"/);

  const clickMatch = /https:\/\/api\.example\.vn\/api\/v1\/emails\/click\/([^"]+)/.exec(tracked);
  assert.ok(clickMatch);
  const verified = verifyTrackingToken(decodeURIComponent(clickMatch[1]), config.secret);
  assert.equal(verified.kind, 'click');
  assert.match(verified.targetUrl, /^https:\/\/lacviet-ev\.vercel\.app\/vehicles\?utm_source=email&utm_medium=occasion/);

  const openMatch = /https:\/\/api\.example\.vn\/api\/v1\/emails\/open\/([^"]+)/.exec(tracked);
  assert.ok(openMatch);
  assert.equal(verifyTrackingToken(decodeURIComponent(openMatch[1]), config.secret).kind, 'open');

  const transactional = renderTransactionalEmail('ORDER_CREATED', { orderId: 'ord-1', payableVnd: '1000' });
  assert.equal(
    injectEmailTracking(transactional.html, { eventId: 'event-2', eventType: 'ORDER_CREATED', config }),
    transactional.html,
  );
  assert.equal(injectEmailTracking(rendered.html, { eventId: 'event-1', eventType: 'PROMOTION_OCCASION', config: null }), rendered.html);
});

test('rewriteUnsubscribeLinks swaps both HTML and text links to the signed one-click endpoint', () => {
  const rendered = renderTransactionalEmail('USER_REGISTERED', { displayName: 'Khách' });
  const rewritten = rewriteUnsubscribeLinks(
    { html: rendered.html, text: rendered.text },
    { userId: 'user-1', config },
  );
  assert.match(rewritten.unsubscribeUrl, /^https:\/\/api\.example\.vn\/api\/v1\/emails\/unsubscribe\//);
  assert.match(rewritten.html, /emails\/unsubscribe\//);
  assert.match(rewritten.text, /emails\/unsubscribe\//);
  assert.equal(rewritten.html.includes('https://lacviet-ev.vercel.app/unsubscribe'), false);
  const token = rewritten.unsubscribeUrl.split('/').pop();
  assert.deepEqual(verifyUnsubscribeToken(decodeURIComponent(token), config.secret), { userId: 'user-1' });
});

test('all email senders forward one-click unsubscribe headers when listUnsubscribeUrl is provided', async () => {
  const unsubscribe = 'https://api.example.vn/api/v1/emails/unsubscribe/token-1';
  const message = {
    to: 'khach@example.vn',
    subject: 'Ưu đãi',
    html: '<p>Xin chào</p>',
    text: 'Xin chào',
    idempotencyKey: 'lacviet-outbox/e1',
    listUnsubscribeUrl: unsubscribe,
  };

  let resendBody;
  const resend = new ResendEmailSender({
    apiKey: 're_test_secret',
    from: 'Lạc Việt EV <bot@example.vn>',
    fetchImpl: async (_url, init) => {
      resendBody = JSON.parse(init.body);
      return { ok: true, status: 200, text: async () => '{"id":"re-1"}' };
    },
  });
  await resend.send(message);
  assert.deepEqual(resendBody.headers, {
    'List-Unsubscribe': `<${unsubscribe}>`,
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  });

  let smtpMail;
  const smtp = new SmtpEmailSender({
    host: 'smtp.gmail.com',
    port: 465,
    user: 'bot@example.vn',
    pass: 'pass',
    from: 'Lạc Việt EV <bot@example.vn>',
    transport: {
      sendMail: async (mail) => {
        smtpMail = mail;
        return { messageId: '<id@example.vn>' };
      },
    },
  });
  await smtp.send(message);
  assert.equal(smtpMail.headers['List-Unsubscribe'], `<${unsubscribe}>`);
  assert.equal(smtpMail.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');

  let relayBody;
  const relay = new HttpRelayEmailSender({
    url: 'https://api.example.vn/api/v1/relay',
    secret: 'relay-secret-at-least-16-chars',
    from: 'Lạc Việt EV <bot@example.vn>',
    fetchImpl: async (_url, init) => {
      relayBody = JSON.parse(init.body);
      return { ok: true, status: 200, text: async () => '{"providerId":"smtp-1"}' };
    },
  });
  await relay.send(message);
  assert.equal(relayBody.listUnsubscribeUrl, unsubscribe);
});

test('tracking config is disabled without an explicit secret and normalizes the base URL', () => {
  assert.equal(emailTrackingConfigFromEnv({ NODE_ENV: 'production' }), null);
  assert.equal(emailTrackingConfigFromEnv({ EMAIL_TRACKING_SECRET: 'short' }), null);
  assert.deepEqual(
    emailTrackingConfigFromEnv({
      EMAIL_TRACKING_SECRET: config.secret,
      EMAIL_TRACKING_BASE_URL: 'https://api.example.vn/api/v1///',
    }),
    { secret: config.secret, baseUrl: 'https://api.example.vn/api/v1' },
  );
  assert.deepEqual(
    emailTrackingConfigFromEnv({ EMAIL_TRACKING_SECRET: config.secret, PUBLIC_API_URL: 'https://public.example.vn/api/v1' }),
    { secret: config.secret, baseUrl: 'https://public.example.vn/api/v1' },
  );
});
