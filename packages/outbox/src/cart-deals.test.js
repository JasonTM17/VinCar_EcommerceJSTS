const test = require('node:test');
const assert = require('node:assert/strict');

const {
  CART_DISCOUNT_ALERT_TYPE,
  computeCartDiscount,
  selectCartDeals,
  enqueueCartDeals,
  renderTransactionalEmail,
  dispatchOutbox,
} = require('../dist/index.js');

const NOW = new Date('2026-12-31T10:00:00.000Z');

function promotion(overrides = {}) {
  return {
    id: 'p1',
    code: 'TET2026',
    name: 'Tết 2026',
    status: 'ACTIVE',
    discountType: 'PERCENTAGE',
    discountValue: 1000n,
    maxDiscountVnd: 100_000_000n,
    minVehiclePriceVnd: 0n,
    stacking: 'EXCLUSIVE',
    startsAt: new Date('2026-12-01T00:00:00Z'),
    endsAt: new Date('2027-01-31T00:00:00Z'),
    models: [{ modelId: 'm1' }],
    excludedTrims: [],
    ...overrides,
  };
}

test('computeCartDiscount caps percentage discounts and full price', () => {
  assert.equal(computeCartDiscount({ discountType: 'PERCENTAGE', discountValue: 1000n, maxDiscountVnd: null }, 900_000_000n), 90_000_000n);
  assert.equal(computeCartDiscount({ discountType: 'PERCENTAGE', discountValue: 1000n, maxDiscountVnd: 50_000_000n }, 900_000_000n), 50_000_000n);
  assert.equal(computeCartDiscount({ discountType: 'FIXED', discountValue: 2_000_000_000n, maxDiscountVnd: null }, 900_000_000n), 900_000_000n);
  assert.equal(computeCartDiscount({ discountType: 'FIXED', discountValue: 0n, maxDiscountVnd: null }, 900_000_000n), 0n);
});

test('selectCartDeals mirrors best exclusive plus stackable and filters eligibility', () => {
  const promos = [
    promotion(),
    promotion({ id: 'p2', code: 'STACK', name: 'Phụ kiện', stacking: 'STACKABLE', discountType: 'FIXED', discountValue: 10_000_000n }),
    promotion({ id: 'p3', code: 'EXCLUDED', stacking: 'EXCLUSIVE', discountType: 'FIXED', discountValue: 200_000_000n, excludedTrims: [{ trimId: 't1' }] }),
    promotion({ id: 'p4', code: 'EXPIRED', endsAt: new Date('2026-12-01T00:00:00Z') }),
    promotion({ id: 'p5', code: 'OTHER_MODEL', models: [{ modelId: 'm2' }] }),
  ];
  const { selected, discountVnd } = selectCartDeals(900_000_000n, 'm1', 't1', promos, NOW);
  assert.deepEqual(selected.map((entry) => entry.promotion.code).sort(), ['STACK', 'TET2026']);
  assert.equal(discountVnd, 100_000_000n);
});

function matchesOutboxWhere(event, where) {
  if (where.id !== undefined && event.id !== where.id) return false;
  if (where.status !== undefined && event.status !== where.status) return false;
  if (where.processedAt !== undefined && where.processedAt !== null) {
    if (where.processedAt instanceof Date) {
      if (!(event.processedAt instanceof Date) || event.processedAt.getTime() !== where.processedAt.getTime()) return false;
    } else if (where.processedAt.lt instanceof Date) {
      if (!(event.processedAt instanceof Date && event.processedAt < where.processedAt.lt)) return false;
    } else {
      return false;
    }
  }
  return true;
}

function fakeOutboxPrisma() {
  const events = [];
  let idSeq = 0;
  const items = [
    {
      id: 'cart-1',
      ownerId: 'u1',
      modelId: 'm1',
      trimId: 't1',
      trim: { id: 't1', name: 'Plus', basePriceVnd: 900_000_000n, model: { slug: 'lv-5-suv', name: 'LV 5', status: 'PUBLISHED' } },
    },
  ];
  const users = new Map([
    ['u1', { id: 'u1', email: 'khach@example.vn', cartDealEmail: true, priceAlertEmail: false, marketingEmail: false }],
    ['u2', { id: 'u2', email: 'off@example.vn', cartDealEmail: false, priceAlertEmail: false, marketingEmail: false }],
  ]);
  const promos = [promotion()];
  let notificationCreates = 0;
  const prisma = {
    __events: events,
    __items: items,
    __users: users,
    __promotions: promos,
    get __notificationCreates() {
      return notificationCreates;
    },
    cartItem: {
      findFirst: async ({ where }) => {
        if (where.id !== undefined) {
          const item = items.find((row) => row.id === where.id && row.ownerId === where.ownerId);
          return item
            ? { ...item, trim: { ...item.trim, model: { ...item.trim.model } } }
            : null;
        }
        if (where.ownerId !== undefined) return items.find((row) => row.ownerId === where.ownerId) ?? null;
        return items[0] ?? null;
      },
      findMany: async () => items.map((item) => ({ ...item, trim: { ...item.trim, model: { ...item.trim.model } } })),
    },
    promotion: {
      findMany: async ({ where } = {}) => {
        let rows = promos.slice();
        if (where?.status !== undefined) rows = rows.filter((row) => row.status === where.status);
        if (where?.startsAt?.lte !== undefined) rows = rows.filter((row) => row.startsAt <= where.startsAt.lte);
        if (where?.endsAt?.gte !== undefined) rows = rows.filter((row) => row.endsAt >= where.endsAt.gte);
        if (where?.id?.in !== undefined) rows = rows.filter((row) => where.id.in.includes(row.id));
        if (where?.code?.in !== undefined) rows = rows.filter((row) => where.code.in.includes(row.code));
        return rows;
      },
      findUnique: async ({ where }) => {
        if (where.code === 'TET2026') {
          return { status: 'ACTIVE', startsAt: new Date('2026-12-01T00:00:00Z'), endsAt: new Date('2027-01-31T00:00:00Z') };
        }
        if (where.code === 'STACK') {
          return { status: 'ACTIVE', startsAt: new Date('2026-12-01T00:00:00Z'), endsAt: new Date('2027-01-31T00:00:00Z') };
        }
        return null;
      },
    },
    user: { findUnique: async ({ where }) => users.get(where.id) ?? null },
    outboxEvent: {
      createMany: async ({ data, skipDuplicates }) => {
        let count = 0;
        for (const row of data) {
          if (skipDuplicates && events.some((event) => event.id === row.id)) continue;
          events.push({ attempts: 0, processedAt: null, createdAt: new Date(), ...row });
          count += 1;
        }
        return { count };
      },
      findMany: async () => events.filter((event) => event.status === 'PENDING').map((event) => ({ ...event })),
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const event of events) {
          if (matchesOutboxWhere(event, where)) {
            Object.assign(event, data);
            count += 1;
          }
        }
        return { count };
      },
      update: async ({ where, data }) => {
        const event = events.find((row) => row.id === where.id);
        if (!event) throw new Error('missing event');
        Object.assign(event, data);
        return event;
      },
      deleteMany: async ({ where } = {}) => {
        let count = 0;
        for (let index = events.length - 1; index >= 0; index -= 1) {
          if (matchesOutboxWhere(events[index], where)) {
            events.splice(index, 1);
            count += 1;
          }
        }
        return { count };
      },
    },
    notification: {
      create: async () => {
        notificationCreates += 1;
        return { id: `n${++idSeq}` };
      },
    },
    $transaction: async (ops) => {
      if (typeof ops === 'function') return ops(prisma);
      return Promise.all(ops);
    },
  };
  return prisma;
}

test('enqueueCartDeals queues one deterministic email event for an opted-in cart item', async () => {
  const prisma = fakeOutboxPrisma();
  const queued = await enqueueCartDeals(prisma, NOW);
  assert.equal(queued, 1);
  assert.equal(prisma.__events.length, 1);
  const event = prisma.__events[0];
  assert.equal(event.type, CART_DISCOUNT_ALERT_TYPE);
  assert.equal(event.id, 'cart-deal:u1:t1:p1');
  assert.deepEqual(event.payload.promotionIds, ['p1']);
  assert.equal(event.payload.discountVnd, '90000000');
  assert.equal(event.payload.finalPrice, '810000000');
  assert.deepEqual(event.payload.channels, ['email']);
  assert.equal(event.payload.model, 'LV 5');
  assert.equal(event.payload.href, '/cart');

  // A second sweep cannot mint a duplicate email event.
  assert.equal(await enqueueCartDeals(prisma, NOW), 0);
  assert.equal(prisma.__events.length, 1);
});

test('cart discount template renders Vietnamese copy and escapes dynamic values', () => {
  const rendered = renderTransactionalEmail(CART_DISCOUNT_ALERT_TYPE, {
    model: 'LV 5',
    trim: 'Plus',
    promotionName: 'Tết <script>',
    promotionCode: 'TET2026',
    discountVnd: '90000000',
    finalPrice: '810000000',
    endsAt: '2027-01-31T00:00:00.000Z',
    href: '/cart',
  });
  assert.ok(rendered);
  assert.match(rendered.subject, /LV 5 · Plus/);
  assert.match(rendered.text, /90\.000\.000 ₫/);
  assert.match(rendered.text, /810\.000\.000 ₫/);
  assert.match(rendered.html, /&lt;script&gt;/);
  assert.doesNotMatch(rendered.html, /<script>/);
  assert.match(rendered.html, /https:\/\/lacviet-ev\.vercel\.app\/cart/);
  assert.match(rendered.html, /https:\/\/lacviet-ev\.vercel\.app\/unsubscribe/);
  assert.match(rendered.text, /Hủy nhận email khuyến mãi/);
});

test('dispatch sends the cart discount email only while opted in and the item/promotion are still valid', async () => {
  const prisma = fakeOutboxPrisma();
  await enqueueCartDeals(prisma, NOW);
  const sent = [];
  const sender = {
    send: async (message) => {
      sent.push(message);
      return { provider: 'test' };
    },
  };
  const result = await dispatchOutbox(prisma, 100, undefined, { emailSender: sender });
  assert.equal(result.processed, 1);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'khach@example.vn');
  assert.match(sent[0].subject, /Ưu đãi cho LV 5 · Plus/);
  assert.equal(prisma.__events[0].status, 'PROCESSED');
  assert.equal(prisma.__notificationCreates, 0);
  assert.match(sent[0].html, /https:\/\/lacviet-ev\.vercel\.app\/unsubscribe/);

  // If consent is withdrawn before dispatch, the queued email is skipped and
  // the deterministic event id is released for a later re-opt-in.
  const prisma2 = fakeOutboxPrisma();
  await enqueueCartDeals(prisma2, NOW);
  prisma2.__users.get('u1').cartDealEmail = false;
  const sent2 = [];
  const skipped2 = await dispatchOutbox(prisma2, 100, undefined, {
    emailSender: { send: async (message) => { sent2.push(message); return { provider: 'test' }; } },
  });
  assert.equal(sent2.length, 0);
  assert.equal(skipped2.processed, 0);
  assert.equal(prisma2.__events.length, 0);
  assert.equal(prisma2.__notificationCreates, 0);

  // A removed cart item skips the email too and releases the id.
  const prisma3 = fakeOutboxPrisma();
  await enqueueCartDeals(prisma3, NOW);
  prisma3.__items.length = 0;
  const sent3 = [];
  await dispatchOutbox(prisma3, 100, undefined, {
    emailSender: { send: async (message) => { sent3.push(message); return { provider: 'test' }; } },
  });
  assert.equal(sent3.length, 0);
  assert.equal(prisma3.__events.length, 0);

  // A queued event whose promotion no longer matches the live price is skipped.
  const prisma4 = fakeOutboxPrisma();
  await enqueueCartDeals(prisma4, NOW);
  prisma4.__items[0].trim.basePriceVnd = 800_000_000n;
  const sent4 = [];
  await dispatchOutbox(prisma4, 100, undefined, {
    emailSender: { send: async (message) => { sent4.push(message); return { provider: 'test' }; } },
  });
  assert.equal(sent4.length, 0);
  assert.equal(prisma4.__events.length, 0);

  // Legacy/malformed payloads without promotion ids/codes fail closed.
  const prisma5 = fakeOutboxPrisma();
  await enqueueCartDeals(prisma5, NOW);
  prisma5.__events[0].payload = { ...prisma5.__events[0].payload, promotionIds: [], promotionCode: '' };
  const sent5 = [];
  await dispatchOutbox(prisma5, 100, undefined, {
    emailSender: { send: async (message) => { sent5.push(message); return { provider: 'test' }; } },
  });
  assert.equal(sent5.length, 0);
  assert.equal(prisma5.__events.length, 0);

  // Display metadata changed after enqueue (promotion code/name/deadline or
  // model/trim rename) skips instead of sending stale copy.
  const prisma6 = fakeOutboxPrisma();
  await enqueueCartDeals(prisma6, NOW);
  prisma6.__promotions[0].code = 'TET2026-NEW';
  const sent6 = [];
  await dispatchOutbox(prisma6, 100, undefined, {
    emailSender: { send: async (message) => { sent6.push(message); return { provider: 'test' }; } },
  });
  assert.equal(sent6.length, 0);
  assert.equal(prisma6.__events.length, 0);

  const prisma7 = fakeOutboxPrisma();
  await enqueueCartDeals(prisma7, NOW);
  prisma7.__items[0].trim.model.name = 'LV 5 facelift';
  const sent7 = [];
  await dispatchOutbox(prisma7, 100, undefined, {
    emailSender: { send: async (message) => { sent7.push(message); return { provider: 'test' }; } },
  });
  assert.equal(sent7.length, 0);
  assert.equal(prisma7.__events.length, 0);
});

test('skipped cart-deal event releases deterministic id so re-opt-in and re-enqueue sends', async () => {
  const prisma = fakeOutboxPrisma();
  assert.equal(await enqueueCartDeals(prisma, NOW), 1);
  const deterministicId = prisma.__events[0].id;
  assert.equal(deterministicId, 'cart-deal:u1:t1:p1');

  prisma.__users.get('u1').cartDealEmail = false;
  const sent = [];
  const sender = {
    send: async (message) => {
      sent.push(message);
      return { provider: 'test' };
    },
  };
  const skipped = await dispatchOutbox(prisma, 100, undefined, { emailSender: sender });
  assert.equal(skipped.processed, 0);
  assert.equal(sent.length, 0);
  assert.equal(prisma.__events.length, 0);
  assert.equal(prisma.__notificationCreates, 0);

  // Re-enabling consent and enqueuing the same item/promotion set can mint the
  // same deterministic id again because the skipped row was released.
  prisma.__users.get('u1').cartDealEmail = true;
  assert.equal(await enqueueCartDeals(prisma, NOW), 1);
  assert.equal(prisma.__events.length, 1);
  assert.equal(prisma.__events[0].id, deterministicId);
  assert.equal(prisma.__events[0].status, 'PENDING');

  const result = await dispatchOutbox(prisma, 100, undefined, { emailSender: sender });
  assert.equal(result.processed, 1);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'khach@example.vn');
  assert.equal(prisma.__events[0].status, 'PROCESSED');
  assert.equal(prisma.__notificationCreates, 0);
});

test('expired or inactive promotions skip and release the deterministic cart-deal id', async () => {
  const mutations = [
    (promo) => { promo.endsAt = new Date('2026-01-01T00:00:00.000Z'); },
    (promo) => { promo.status = 'DISABLED'; },
    (promo) => { promo.startsAt = new Date('2027-06-01T00:00:00.000Z'); },
  ];
  for (const mutate of mutations) {
    const prisma = fakeOutboxPrisma();
    await enqueueCartDeals(prisma, NOW);
    mutate(prisma.__promotions[0]);
    const sent = [];
    const result = await dispatchOutbox(prisma, 100, undefined, {
      emailSender: { send: async (message) => { sent.push(message); return { provider: 'test' }; } },
    });
    assert.equal(sent.length, 0);
    assert.equal(result.processed, 0);
    assert.equal(prisma.__events.length, 0);
    assert.equal(prisma.__notificationCreates, 0);
  }
});

test('promotions that no longer apply to the cart item skip and release the id', async () => {
  const mutations = [
    (promo) => { promo.models = [{ modelId: 'm2' }]; },
    (promo) => { promo.excludedTrims = [{ trimId: 't1' }]; },
    (promo) => { promo.minVehiclePriceVnd = 950_000_000n; },
  ];
  for (const mutate of mutations) {
    const prisma = fakeOutboxPrisma();
    await enqueueCartDeals(prisma, NOW);
    mutate(prisma.__promotions[0]);
    const sent = [];
    const result = await dispatchOutbox(prisma, 100, undefined, {
      emailSender: { send: async (message) => { sent.push(message); return { provider: 'test' }; } },
    });
    assert.equal(sent.length, 0);
    assert.equal(result.processed, 0);
    assert.equal(prisma.__events.length, 0);
    assert.equal(prisma.__notificationCreates, 0);
  }
});

test('legacy cart-deal payload with only promotionCode still re-checks promotions by code', async () => {
  const prisma = fakeOutboxPrisma();
  await enqueueCartDeals(prisma, NOW);
  const legacyPayload = { ...prisma.__events[0].payload };
  delete legacyPayload.promotionIds;
  prisma.__events[0].payload = legacyPayload;

  const sent = [];
  const result = await dispatchOutbox(prisma, 100, undefined, {
    emailSender: { send: async (message) => { sent.push(message); return { provider: 'test' }; } },
  });
  assert.equal(result.processed, 1);
  assert.equal(sent.length, 1);
  assert.equal(prisma.__events[0].status, 'PROCESSED');

  // A legacy payload whose code expired is skipped like the id-based path.
  const expired = fakeOutboxPrisma();
  await enqueueCartDeals(expired, NOW);
  const expiredPayload = { ...expired.__events[0].payload };
  delete expiredPayload.promotionIds;
  expired.__events[0].payload = expiredPayload;
  expired.__promotions[0].endsAt = new Date('2026-01-01T00:00:00.000Z');
  const sentExpired = [];
  await dispatchOutbox(expired, 100, undefined, {
    emailSender: { send: async (message) => { sentExpired.push(message); return { provider: 'test' }; } },
  });
  assert.equal(sentExpired.length, 0);
  assert.equal(expired.__events.length, 0);
});

test('malformed promotionIds fail closed and release the deterministic id', async () => {
  const malformed = [['p1', 'p1;DROP'], [123], [''], 'p1'];
  for (const ids of malformed) {
    const prisma = fakeOutboxPrisma();
    await enqueueCartDeals(prisma, NOW);
    prisma.__events[0].payload = { ...prisma.__events[0].payload, promotionIds: ids };
    const sent = [];
    const result = await dispatchOutbox(prisma, 100, undefined, {
      emailSender: { send: async (message) => { sent.push(message); return { provider: 'test' }; } },
    });
    assert.equal(sent.length, 0);
    assert.equal(result.processed, 0);
    assert.equal(prisma.__events.length, 0);
  }
});
