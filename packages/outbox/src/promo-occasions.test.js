// Tests for the occasion-based promotional email sweep and Vietnam calendar.
const test = require('node:test');
const assert = require('node:assert/strict');

const {
  BIRTHDAY_OCCASION,
  findActivePublicCoupon,
  occasionForVietnamDate,
  promotionBirthdayEventId,
  promotionOccasionEventId,
  sendBirthdayPromotions,
  sendOccasionPromotions,
  startOfVietnamDayUtc,
} = require('../dist/index.js');

const DAY_MS = 24 * 60 * 60 * 1000;

function coupon(overrides = {}) {
  const now = new Date('2027-02-06T03:00:00.000Z');
  return {
    id: 'coupon-1',
    code: 'WELCOME500',
    name: 'Giảm 5 triệu cho đơn đầu tiên',
    description: 'Áp dụng cho đơn hàng từ 100 triệu VND.',
    discountType: 'FIXED',
    discountValue: 5_000_000n,
    maxDiscountVnd: null,
    minOrderVnd: 100_000_000n,
    startsAt: new Date(now.getTime() - DAY_MS),
    endsAt: new Date(now.getTime() + 10 * DAY_MS),
    usageLimit: 1000,
    status: 'ACTIVE',
    assignedUserId: null,
    ...overrides,
  };
}

function fakeDb(now, { users = [], coupons = [], redemptions = {} } = {}) {
  const events = [];
  return {
    events,
    coupon: {
      findMany: async ({ where, take }) =>
        coupons
          .filter(
            (row) =>
              row.status === where.status &&
              row.assignedUserId === where.assignedUserId &&
              row.startsAt <= where.startsAt.lte &&
              row.endsAt >= where.endsAt.gte,
          )
          .sort((a, b) => a.endsAt - b.endsAt || a.code.localeCompare(b.code))
          .slice(0, take),
    },
    couponRedemption: {
      count: async ({ where }) => redemptions[where.couponId] ?? 0,
    },
    outboxEvent: {
      findMany: async ({ where }) =>
        events
          .filter((event) => event.type === where.type && (!where.createdAt?.gte || event.createdAt >= where.createdAt.gte))
          .map((event) => ({ id: event.id })),
      createMany: async ({ data, skipDuplicates }) => {
        let count = 0;
        for (const row of data) {
          if (events.some((event) => event.id === row.id)) {
            if (skipDuplicates) continue;
            throw new Error(`duplicate outbox id ${row.id}`);
          }
          events.push({ ...row, createdAt: now });
          count += 1;
        }
        return { count };
      },
    },
    user: {
      findMany: async ({ where, take }) =>
        users
          .filter(
            (user) =>
              user.role === where.role &&
              user.marketingEmail === where.marketingEmail &&
              (!where.createdAt?.lt || user.createdAt < where.createdAt.lt) &&
              (!where.dateOfBirth || (where.dateOfBirth.not === null && user.dateOfBirth != null) || user.dateOfBirth != null) &&
              (!where.id?.gt || user.id > where.id.gt),
          )
          .sort((a, b) => a.id.localeCompare(b.id))
          .slice(0, take),
    },
  };
}

test('Vietnam occasion calendar resolves fixed holidays, Tết and Black Friday in Asia/Ho_Chi_Minh time', () => {
  assert.equal(occasionForVietnamDate(new Date('2027-02-06T03:00:00.000Z'))?.code, 'TET');
  assert.equal(occasionForVietnamDate(new Date('2026-02-17T00:00:00.000Z'))?.code, 'TET');
  // 17:30 UTC on Dec 31 is already 00:30 Jan 1 in Vietnam.
  assert.equal(occasionForVietnamDate(new Date('2026-12-31T17:30:00.000Z'))?.code, 'NEW_YEAR');
  assert.equal(occasionForVietnamDate(new Date('2026-11-27T05:00:00.000Z'))?.code, 'BLACK_FRIDAY');
  assert.equal(occasionForVietnamDate(new Date('2026-11-20T05:00:00.000Z')), null);
  assert.equal(occasionForVietnamDate(new Date('2026-12-25T05:00:00.000Z'))?.code, 'CHRISTMAS');
  assert.equal(occasionForVietnamDate(new Date('2026-12-31T05:00:00.000Z')), null);
  // Tết dates outside the tabulated years are skipped rather than guessed.
  assert.equal(occasionForVietnamDate(new Date('2031-02-03T05:00:00.000Z')), null);
  assert.equal(
    startOfVietnamDayUtc(new Date('2027-02-06T03:00:00.000Z')).toISOString(),
    '2027-02-05T17:00:00.000Z',
  );
});

test('occasion sweep queues one deterministic email for opted-in customers only and is idempotent', async () => {
  const now = new Date('2027-02-06T03:00:00.000Z');
  const db = fakeDb(now, {
    users: [
      { id: 'u1', name: 'Khách Thân Thiết', role: 'CUSTOMER', marketingEmail: true, createdAt: new Date('2026-01-01T00:00:00.000Z') },
      { id: 'u2', name: 'Chưa đồng ý', role: 'CUSTOMER', marketingEmail: false, createdAt: new Date('2026-01-01T00:00:00.000Z') },
      { id: 'u3', name: 'Đăng ký hôm nay', role: 'CUSTOMER', marketingEmail: true, createdAt: new Date('2027-02-06T01:00:00.000Z') },
      { id: 'a1', name: 'Quản trị', role: 'ADMIN', marketingEmail: true, createdAt: new Date('2026-01-01T00:00:00.000Z') },
    ],
    coupons: [coupon()],
  });

  assert.deepEqual(await sendOccasionPromotions(db, now), { occasionCode: 'TET', queued: 1 });
  assert.equal(db.events.length, 1);
  const [event] = db.events;
  assert.equal(event.id, promotionOccasionEventId('u1', 'TET', 2027));
  assert.equal(event.id, 'promo_occasion:TET:2027:u1');
  assert.equal(event.type, 'PROMOTION_OCCASION');
  assert.equal(event.status, 'PENDING');
  assert.equal(event.payload.userId, 'u1');
  assert.equal(event.payload.occasionCode, 'TET');
  assert.equal(event.payload.occasionTheme, 'tet');
  assert.equal(event.payload.offer.couponCode, 'WELCOME500');
  assert.equal(event.payload.offer.discountValue, '5000000');
  assert.deepEqual(event.payload.channels, ['email']);
  assert.match(event.payload.href, /^\/vehicles\?utm_source=email&utm_medium=occasion&utm_campaign=tet$/);

  assert.deepEqual(await sendOccasionPromotions(db, now), { occasionCode: 'TET', queued: 0 });
  assert.equal(db.events.length, 1);
});

test('occasion sweep does nothing without an active public coupon or on an ordinary day', async () => {
  const now = new Date('2027-02-06T03:00:00.000Z');
  const users = [
    { id: 'u1', name: 'Khách', role: 'CUSTOMER', marketingEmail: true, createdAt: new Date('2026-01-01T00:00:00.000Z') },
  ];

  const noCoupon = fakeDb(now, { users, coupons: [] });
  assert.deepEqual(await sendOccasionPromotions(noCoupon, now), { occasionCode: 'TET', queued: 0 });
  assert.equal(noCoupon.events.length, 0);

  const exhausted = fakeDb(now, {
    users,
    coupons: [coupon({ usageLimit: 1 })],
    redemptions: { 'coupon-1': 1 },
  });
  assert.deepEqual(await sendOccasionPromotions(exhausted, now), { occasionCode: 'TET', queued: 0 });
  assert.equal(exhausted.events.length, 0);

  const ordinaryDay = fakeDb(new Date('2026-12-31T05:00:00.000Z'), { users, coupons: [coupon()] });
  assert.deepEqual(await sendOccasionPromotions(ordinaryDay, new Date('2026-12-31T05:00:00.000Z')), {
    occasionCode: null,
    queued: 0,
  });
  assert.equal(ordinaryDay.events.length, 0);
});

test('birthday sweep queues one deterministic email for opted-in customers on their birthday only', async () => {
  const now = new Date('2027-06-15T03:00:00.000Z');
  const db = fakeDb(now, {
    users: [
      {
        id: 'u1',
        name: 'Khách Sinh Nhật',
        role: 'CUSTOMER',
        marketingEmail: true,
        dateOfBirth: new Date('1995-06-15T00:00:00.000Z'),
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
      },
      {
        id: 'u2',
        name: 'Khách Khác Ngày',
        role: 'CUSTOMER',
        marketingEmail: true,
        dateOfBirth: new Date('1995-06-16T00:00:00.000Z'),
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
      },
      {
        id: 'u3',
        name: 'Chưa Đồng Ý',
        role: 'CUSTOMER',
        marketingEmail: false,
        dateOfBirth: new Date('1995-06-15T00:00:00.000Z'),
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
      },
      {
        id: 'u4',
        name: 'Không Có Ngày Sinh',
        role: 'CUSTOMER',
        marketingEmail: true,
        dateOfBirth: null,
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
      },
    ],
    coupons: [
      coupon({
        startsAt: new Date(now.getTime() - DAY_MS),
        endsAt: new Date(now.getTime() + 10 * DAY_MS),
      }),
    ],
  });

  assert.deepEqual(await sendBirthdayPromotions(db, now), { occasionCode: 'BIRTHDAY', queued: 1 });
  assert.equal(db.events.length, 1);
  const [event] = db.events;
  assert.equal(event.id, promotionBirthdayEventId('u1', 2027));
  assert.equal(event.id, 'promo_birthday:2027:u1');
  assert.equal(event.type, 'PROMOTION_OCCASION');
  assert.equal(event.payload.occasionCode, BIRTHDAY_OCCASION.code);
  assert.equal(event.payload.occasionTheme, 'birthday');
  assert.equal(event.payload.occasionName, 'Sinh nhật');
  assert.equal(event.payload.offer.couponCode, 'WELCOME500');
  assert.match(event.payload.href, /utm_medium=birthday/);
  assert.deepEqual(event.payload.channels, ['email']);

  assert.deepEqual(await sendBirthdayPromotions(db, now), { occasionCode: 'BIRTHDAY', queued: 0 });
  assert.equal(db.events.length, 1);
});

test('birthday sweep skips when no active public coupon is available', async () => {
  const now = new Date('2027-06-15T03:00:00.000Z');
  const db = fakeDb(now, {
    users: [
      {
        id: 'u1',
        name: 'Khách Sinh Nhật',
        role: 'CUSTOMER',
        marketingEmail: true,
        dateOfBirth: new Date('1995-06-15T00:00:00.000Z'),
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
      },
    ],
    coupons: [],
  });
  assert.deepEqual(await sendBirthdayPromotions(db, now), { occasionCode: 'BIRTHDAY', queued: 0 });
  assert.equal(db.events.length, 0);
});

test('active public coupon picker skips personal and exhausted coupons and snapshots JSON-safe fields', async () => {
  const now = new Date('2027-02-06T03:00:00.000Z');
  const db = fakeDb(now, {
    coupons: [
      coupon({ id: 'personal', code: 'PERSONAL', assignedUserId: 'u9' }),
      coupon({ id: 'exhausted', code: 'EXHAUSTED', usageLimit: 2 }),
      coupon({
        id: 'percent',
        code: 'TET5PERCENT',
        name: 'Tết giảm 5%',
        discountType: 'PERCENTAGE',
        discountValue: 500n,
        maxDiscountVnd: 30_000_000n,
        minOrderVnd: 200_000_000n,
        usageLimit: null,
        endsAt: new Date(now.getTime() + 5 * DAY_MS),
      }),
    ],
    redemptions: { exhausted: 2 },
  });

  const offer = await findActivePublicCoupon(db, now);
  assert.deepEqual(offer, {
    couponCode: 'TET5PERCENT',
    couponName: 'Tết giảm 5%',
    description: 'Áp dụng cho đơn hàng từ 100 triệu VND.',
    discountType: 'PERCENTAGE',
    discountValue: '500',
    maxDiscountVnd: '30000000',
    minOrderVnd: '200000000',
    endsAt: new Date(now.getTime() + 5 * DAY_MS).toISOString(),
  });
});
