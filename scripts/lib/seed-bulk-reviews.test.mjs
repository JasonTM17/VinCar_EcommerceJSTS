import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BASE_TOTAL_REVIEWS,
  MAX_HISTORY_DAYS,
  OWN_LEDGER_ID_PREFIX,
  OWN_ORDER_ID_PREFIX,
  OWN_PAYMENT_ID_PREFIX,
  OWN_QUOTE_ID_PREFIX,
  OWN_REVIEW_ID_PREFIX,
  SEED_BULK_REVIEWS_PREFIX,
  applyDatabaseEnv,
  buildBulkReviewPlan,
  buildRatingSequence,
  bulkReviewRng,
  countWords,
  generateAdminReply,
  generateBulkReview,
  isOwnNamespaceId,
  isRepliedOrdinal,
  isSyntheticDemoCustomer,
  ledgerIdFor,
  loadDatabaseEnvFile,
  orderIdFor,
  orderIdempotencyKeyFor,
  parseDatabaseEnv,
  paymentIdFor,
  paymentRefFor,
  quoteIdFor,
  resolveCommissionRateBps,
  reviewIdFor,
  summarizeBulkReviewPlan,
  timestampsForOrdinal,
} from "./seed-bulk-reviews.mjs";

const DAY_MS = 86_400_000;
const NOW = Date.UTC(2026, 11, 30, 12, 0, 0);

function pad(value, width = 3) {
  return String(value).padStart(width, "0");
}

function makeOwners() {
  const owners = [];
  for (let index = 1; index <= 180; index += 1) {
    const suffix = pad(index, 3);
    owners.push({
      id: `demo-user-${suffix}`,
      email: `demo.customer${suffix}@autonova.local`,
      name: `Khách demo ${suffix}`,
    });
  }
  for (let index = 1; index <= 20; index += 1) {
    const suffix = pad(index, 2);
    owners.push({
      id: `seed-user-${suffix}`,
      email: `seed.customer.${suffix}@demo.lacviet.local`,
      name: `Khách seed ${suffix}`,
    });
  }
  owners.push({ id: "real-1", email: "real.buyer@example.com", name: "Real Buyer" });
  return owners;
}

const MODEL_SPECS = [
  ["lv-mini-m4", "LV-Mini M4", "Mini", 4, "do-thi"],
  ["lv-urban-c5", "LV-Urban C5", "Sedan", 5, "pho-thong"],
  ["lv-5-suv", "LV-5 SUV", "SUV", 5, "gia-dinh"],
  ["lv-sport-gt", "LV-Sport GT", "Coupe", 2, "hieu-nang"],
  ["lv-sedan-s8", "LV-Sedan S8", "SUV", 5, "pho-thong"],
  ["lv-7-mpv", "LV-7 MPV", "MPV", 7, "gia-dinh"],
  ["lv-cargo-v9", "LV-Cargo V9", "Van", 2, "doanh-nghiep"],
  ["lv-urban-c6", "LV-Urban C6", "Hatchback", 5, "do-thi"],
  ["lv-5-suv-plus", "LV-5 SUV Plus", "SUV", 5, "gia-dinh"],
  ["lv-6-crossover", "LV-6 Crossover", "SUV", 5, "pho-thong"],
  ["lv-8-mpv", "LV-8 MPV", "MPV", 7, "gia-dinh"],
  ["lv-cargo-v8", "LV-Cargo V8", "Van", 2, "doanh-nghiep"],
  ["lv-sport-gt-s", "LV-Sport GT S", "Coupe", 2, "hieu-nang"],
];

function makeCatalog() {
  const models = MODEL_SPECS.map(([slug, name, category, seats, segment], modelIndex) => ({
    id: `model-${pad(modelIndex + 1, 2)}`,
    name,
    slug,
    category,
    seats,
    segment,
    status: "PUBLISHED",
    trims: [
      {
        id: `trim-${pad(modelIndex + 1, 2)}-a`,
        name: "Thuê pin",
        basePriceVnd: BigInt(240_000_000 + modelIndex * 50_000_000),
        rangeKm: 235 + modelIndex * 25,
      },
      {
        id: `trim-${pad(modelIndex + 1, 2)}-b`,
        name: "Kèm pin",
        basePriceVnd: BigInt(320_000_000 + modelIndex * 60_000_000),
        rangeKm: 260 + modelIndex * 25,
      },
    ],
  }));
  models.push({
    id: "model-hidden",
    name: "LV Hidden",
    slug: "lv-hidden",
    category: "SUV",
    seats: 5,
    segment: "gia-dinh",
    status: "ARCHIVED",
    trims: [{ id: "trim-hidden", name: "Eco", basePriceVnd: 900_000_000n, rangeKm: 500 }],
  });
  models.push({
    id: "model-empty",
    name: "LV Empty",
    slug: "lv-empty",
    category: "SUV",
    seats: 5,
    segment: "gia-dinh",
    status: "PUBLISHED",
    trims: [],
  });
  return { models };
}

function makeDealers() {
  return [
    { id: "dealer-hcm", name: "Lạc Việt EV Landmark 81", province: "Ho Chi Minh", city: "TP. Hồ Chí Minh", status: "ACTIVE" },
    { id: "dealer-timescity", name: "Lạc Việt EV Times City", province: "Ha Noi", city: "Hà Nội", status: "ACTIVE" },
    { id: "dealer-danang", name: "Lạc Việt EV Đà Nẵng", province: "Da Nang", city: "Đà Nẵng", status: "ACTIVE" },
    { id: "dealer-closed", name: "Đại lý đóng", province: "Ha Noi", city: "Hà Nội", status: "INACTIVE" },
  ];
}

function makeRules() {
  return [
    { id: "rule-global-all", dealerId: null, category: "ALL", rateBps: 300, status: "ACTIVE", createdAt: new Date(NOW - 10 * DAY_MS) },
    { id: "rule-global-suv", dealerId: null, category: "SUV", rateBps: 500, status: "ACTIVE", createdAt: new Date(NOW - 9 * DAY_MS) },
    { id: "rule-hcm-all", dealerId: "dealer-hcm", category: "ALL", rateBps: 250, status: "ACTIVE", createdAt: new Date(NOW - 8 * DAY_MS) },
    { id: "rule-timescity-suv", dealerId: "dealer-timescity", category: "SUV", rateBps: 550, status: "ACTIVE", createdAt: new Date(NOW - 7 * DAY_MS) },
    { id: "rule-inactive", dealerId: "dealer-danang", category: "SUV", rateBps: 999, status: "DISABLED", createdAt: new Date(NOW - 1 * DAY_MS) },
  ];
}

function fixtureOptions(overrides = {}) {
  return {
    owners: makeOwners(),
    catalog: makeCatalog(),
    dealers: makeDealers(),
    commissionRules: makeRules(),
    now: NOW,
    ...overrides,
  };
}

test("deterministic ids, idempotency keys and PRNG sequences", () => {
  assert.equal(SEED_BULK_REVIEWS_PREFIX, "seed-bulkrev-");
  assert.equal(reviewIdFor(1), `${OWN_REVIEW_ID_PREFIX}0001`);
  assert.equal(quoteIdFor(1), `${OWN_QUOTE_ID_PREFIX}0001`);
  assert.equal(orderIdFor(780), `${OWN_ORDER_ID_PREFIX}0780`);
  assert.equal(paymentIdFor(42), `${OWN_PAYMENT_ID_PREFIX}0042`);
  assert.equal(ledgerIdFor(9), `${OWN_LEDGER_ID_PREFIX}0009`);
  assert.equal(paymentRefFor(9), "seed-bulkrev-payref-0009");
  assert.equal(orderIdempotencyKeyFor(1), "seed-bulkrev:1");
  assert.equal(orderIdempotencyKeyFor(780), "seed-bulkrev:780");
  assert.equal(reviewIdFor(0), reviewIdFor(1));
  assert.equal(isOwnNamespaceId(reviewIdFor(5)), true);
  assert.equal(isOwnNamespaceId("seed-demo-order-001"), false);
  assert.equal(isOwnNamespaceId("real-review-id"), false);

  const a = bulkReviewRng("same");
  const b = bulkReviewRng("same");
  const c = bulkReviewRng("different");
  const first = [a(), a(), a(), a()];
  assert.deepEqual(first, [b(), b(), b(), b()]);
  assert.notDeepEqual(first, [c(), c(), c(), c()]);
  for (const value of first) assert.ok(value >= 0 && value < 1);

  assert.deepEqual(buildRatingSequence(0), []);
  for (let total = 1; total <= 40; total += 1) {
    assert.deepEqual(buildRatingSequence(total), buildRatingSequence(total));
  }
  const sequence780 = buildRatingSequence(BASE_TOTAL_REVIEWS);
  assert.equal(sequence780.length, BASE_TOTAL_REVIEWS);
  assert.deepEqual(
    [5, 4, 3, 2, 1].map((rating) => sequence780.filter((value) => value === rating).length),
    [359, 250, 93, 47, 31],
  );
  const average = sequence780.reduce((sum, value) => sum + value, 0) / sequence780.length;
  assert.ok(average > 4.05 && average < 4.15, `avg ${average}`);

  assert.equal(isRepliedOrdinal(3), true);
  assert.equal(isRepliedOrdinal(9), true);
  assert.equal(isRepliedOrdinal(0), false);
  assert.equal(isRepliedOrdinal(-1), false);
});

test("environment loader reads only database keys and never overrides the shell", () => {
  const parsed = parseDatabaseEnv(
    [
      "# deployed env",
      "RENDER_API_KEY=secret-token",
      "DATABASE_URL=postgresql://fixture:pass@127.0.0.1:55941/evtest",
      "export DATABASE_URL_UNPOOLED='postgresql://fixture:pass@127.0.0.1:55941/evtest'",
      "SEED_ADMIN_PASSWORD='nope'",
      "DATABASE_URL_EMPTY=",
    ].join("\n"),
  );
  assert.deepEqual(parsed, {
    DATABASE_URL: "postgresql://fixture:pass@127.0.0.1:55941/evtest",
    DATABASE_URL_UNPOOLED: "postgresql://fixture:pass@127.0.0.1:55941/evtest",
  });

  const env = { DATABASE_URL: "postgresql://shell/db" };
  const applied = applyDatabaseEnv(
    {
      DATABASE_URL: "postgresql://file/db",
      DATABASE_URL_UNPOOLED: "postgresql://file/direct",
      RENDER_API_KEY: "must-not-copy",
    },
    env,
  );
  assert.deepEqual(applied, ["DATABASE_URL_UNPOOLED"]);
  assert.equal(env.DATABASE_URL, "postgresql://shell/db");
  assert.equal(env.DATABASE_URL_UNPOOLED, "postgresql://file/direct");
  assert.equal(env.RENDER_API_KEY, undefined);

  const mockFs = {
    existsSync: (path) => String(path).endsWith("custom.env"),
    readFileSync: () => "DATABASE_URL=postgresql://file/db\nSEED_ADMIN_PASSWORD=secret\n",
  };
  const fileEnv = {};
  const loaded = loadDatabaseEnvFile({ root: "/repo", file: "custom.env", env: fileEnv, fs: mockFs });
  assert.equal(loaded.found, true);
  assert.deepEqual(loaded.applied, ["DATABASE_URL"]);
  assert.equal(fileEnv.DATABASE_URL, "postgresql://file/db");
  assert.equal(fileEnv.SEED_ADMIN_PASSWORD, undefined);
});

test("synthetic demo customer allowlist only accepts demo account families", () => {
  assert.equal(isSyntheticDemoCustomer("demo.customer001@autonova.local"), true);
  assert.equal(isSyntheticDemoCustomer("seed.customer.01@demo.lacviet.local"), true);
  assert.equal(isSyntheticDemoCustomer("real.buyer@example.com"), false);
  assert.equal(isSyntheticDemoCustomer("demo.customer001@evil.local"), false);
  assert.equal(isSyntheticDemoCustomer(null), false);
});

test("commission rule resolution mirrors most-specific active rule semantics", () => {
  const rules = makeRules();
  assert.equal(resolveCommissionRateBps(rules, "dealer-timescity", "SUV"), 550);
  assert.equal(resolveCommissionRateBps(rules, "dealer-hcm", "SUV"), 250);
  assert.equal(resolveCommissionRateBps(rules, "dealer-danang", "SUV"), 500);
  assert.equal(resolveCommissionRateBps(rules, "dealer-danang", "Sedan"), 300);
  assert.equal(resolveCommissionRateBps([], "dealer-hcm", "SUV"), 0);
  assert.equal(
    resolveCommissionRateBps(
      [
        { id: "old", dealerId: "d1", category: "ALL", rateBps: 100, status: "ACTIVE", createdAt: new Date(NOW - 5 * DAY_MS) },
        { id: "new", dealerId: "d1", category: "ALL", rateBps: 200, status: "ACTIVE", createdAt: new Date(NOW - 1 * DAY_MS) },
      ],
      "d1",
      "SUV",
    ),
    200,
  );
});

test("plan covers all published models evenly with unique pairs and realistic mix", () => {
  const plan = buildBulkReviewPlan(fixtureOptions());
  const summary = summarizeBulkReviewPlan(plan);

  assert.equal(plan.items.length, BASE_TOTAL_REVIEWS);
  assert.equal(plan.reviews.length, BASE_TOTAL_REVIEWS);
  assert.equal(summary.models, 13);
  assert.equal(summary.byModel.length, 13);
  for (const model of summary.byModel) {
    assert.equal(model.count, 60, `${model.slug} count`);
    assert.equal(model.replies, 10, `${model.slug} replies`);
  }

  const pairs = new Set(plan.items.map((item) => `${item.ownerId}\u0000${item.modelId}`));
  assert.equal(pairs.size, BASE_TOTAL_REVIEWS);
  const ownersPerModel = new Map();
  for (const item of plan.items) {
    const list = ownersPerModel.get(item.modelId) ?? [];
    list.push(item.ownerId);
    ownersPerModel.set(item.modelId, list);
    assert.equal(isSyntheticDemoCustomer(item.ownerEmail), true);
    assert.ok(item.review.id.startsWith(OWN_REVIEW_ID_PREFIX));
    assert.equal(item.review.status, "PUBLISHED");
  }
  for (const [modelId, ownerIds] of ownersPerModel) {
    assert.equal(new Set(ownerIds).size, ownerIds.length, `${modelId} duplicate owner`);
  }

  assert.deepEqual(summary.ratings, { 1: 31, 2: 47, 3: 93, 4: 250, 5: 359 });
  assert.ok(summary.averageRating > 4.05 && summary.averageRating < 4.15);
  assert.ok(summary.ratings[5] > 0 && summary.ratings[1] > 0);
  assert.equal(summary.replies, 130);
  assert.ok(summary.replyShare >= 0.15 && summary.replyShare <= 0.2);
  assert.equal(summary.shortBodies, 0);
  assert.ok(summary.averageBodyWords >= 80 && summary.averageBodyWords <= 220);
  assert.equal(summary.needsOrders, BASE_TOTAL_REVIEWS);

  // Every published model is included; hidden/empty models are ignored.
  const slugs = new Set(plan.items.map((item) => item.modelSlug));
  assert.equal(slugs.has("lv-hidden"), false);
  assert.equal(slugs.has("lv-empty"), false);
  assert.equal(slugs.has("lv-7-mpv"), true);
  assert.equal(slugs.has("lv-cargo-v9"), true);
});

test("review text is deterministic, 80-220 words, covers all aspects and respects seat count", () => {
  const model = { id: "model-03", name: "LV-5 SUV", slug: "lv-5-suv", category: "SUV", seats: 5, segment: "gia-dinh" };
  const trim = { id: "trim-03-a", name: "Thuê pin", rangeKm: 420, basePriceVnd: 675_000_000n };
  const first = generateBulkReview({ ordinal: 7, model, trim, rating: 4 });
  const second = generateBulkReview({ ordinal: 7, model, trim, rating: 4 });
  assert.deepEqual(first, second);
  assert.equal(first.rating, 4);
  for (const rating of [1, 2, 3, 4, 5]) {
    for (let ordinal = 0; ordinal < 25; ordinal += 1) {
      const review = generateBulkReview({ ordinal, model, trim, rating });
      const words = countWords(review.body);
      assert.ok(words >= 80 && words <= 220, `rating ${rating} ordinal ${ordinal} words ${words}`);
      assert.ok(review.body.length >= 300 && review.body.length <= 2000);
      assert.ok(review.title.length >= 1 && review.title.length <= 120);
      assert.match(review.body, /LV-5 SUV/);
      assert.ok(!review.body.includes("undefined"));
      assert.ok(!review.title.includes("undefined"));
      assert.equal(review.rating, rating);
    }
  }

  const five = generateBulkReview({ ordinal: 1, model, trim, rating: 5 }).body;
  const one = generateBulkReview({ ordinal: 1, model, trim, rating: 1 }).body;
  assert.match(five, /(hài lòng|đáng tiền|xứng đáng|giới thiệu)/i);
  assert.match(one, /(không hài lòng|thất vọng|cân nhắc|chưa xứng)/i);
  assert.doesNotMatch(one, /Tôi không hối tiếc/);

  const mpvModel = { id: "model-06", name: "LV-7 MPV", slug: "lv-7-mpv", category: "MPV", seats: 7, segment: "gia-dinh" };
  const plan = buildBulkReviewPlan(fixtureOptions());
  const allBodies = plan.items.map((item) => item.review.body).join(" ");
  const topicCues = [
    ["giá", /giá/i],
    ["pin/range", /pin/i],
    ["sạc", /sạc/i],
    ["thuê pin", /thuê pin/i],
    ["không gian/gia đình", /(không gian|gia đình)/i],
    ["an toàn", /an toàn/i],
    ["tăng tốc", /tăng tốc/i],
    ["nội thất", /nội thất/i],
    ["chất lượng", /chất lượng/i],
    ["đại lý/dịch vụ", /(đại lý|dịch vụ)/i],
    ["bàn giao/giao xe", /(bàn giao|giao xe)/i],
    ["bảo hành", /bảo hành/i],
    ["phụ kiện", /phụ kiện/i],
  ];
  for (const [label, pattern] of topicCues) {
    assert.match(allBodies, pattern, `corpus missing aspect cue: ${label}`);
  }

  for (const item of plan.items) {
    const seats = MODEL_SPECS.find(([slug]) => slug === item.modelSlug)?.[3] ?? 5;
    if (seats < 7) {
      assert.ok(!/ghế thứ ba|ba hàng ghế/.test(item.review.body), `${item.modelSlug} mentions third row`);
    }
  }
  const mpvBodies = plan.items.filter((item) => item.modelSlug === "lv-7-mpv").map((item) => item.review.body);
  assert.ok(mpvBodies.some((body) => /(ghế thứ ba|ba hàng ghế|không gian rộng)/i.test(body)));

  const again = generateBulkReview({ ordinal: 0, model: mpvModel, trim, rating: 5 });
  assert.match(again.body, /LV-7 MPV/);
});

test("optional admin replies are deterministic, official and within limits", () => {
  const plan = buildBulkReviewPlan(fixtureOptions());
  for (const item of plan.items) {
    const review = item.review;
    if (item.replied) {
      assert.ok(typeof review.adminReply === "string" && review.adminReply.length >= 3 && review.adminReply.length <= 1000);
      assert.match(review.adminReply, /Đội ngũ Lạc Việt EV/);
      assert.ok(review.adminReply.includes(item.modelName));
      assert.ok(review.adminRepliedAt instanceof Date);
      assert.ok(review.adminRepliedAt.getTime() >= review.createdAt.getTime());
      assert.ok(review.adminRepliedAt.getTime() <= review.updatedAt.getTime());
      assert.ok(review.updatedAt.getTime() <= NOW);
    } else {
      assert.equal(review.adminReply, null);
      assert.equal(review.adminRepliedAt, null);
      assert.equal(review.updatedAt.getTime(), review.createdAt.getTime());
    }
  }
  const positive = generateAdminReply({ rating: 5, modelName: "LV-5 SUV", variant: 1 });
  const negative = generateAdminReply({ rating: 1, modelName: "LV-5 SUV", variant: 1 });
  assert.deepEqual(positive, generateAdminReply({ rating: 5, modelName: "LV-5 SUV", variant: 1 }));
  assert.notEqual(positive, negative);
  assert.match(negative, /xin lỗi/i);
});

test("timestamps spread over the past ~12-18 months and never exceed now", () => {
  const plan = buildBulkReviewPlan(fixtureOptions());
  let oldestReviewAge = 0;
  let newestReviewAge = Infinity;
  const months = new Set();
  const maxAgeMs = MAX_HISTORY_DAYS * DAY_MS;

  for (const item of plan.items) {
    const review = item.review;
    const created = review.createdAt.getTime();
    const updated = review.updatedAt.getTime();
    assert.ok(created <= NOW, "review createdAt future");
    assert.ok(updated <= NOW, "review updatedAt future");
    assert.ok(updated >= created, "updatedAt before createdAt");
    const age = NOW - created;
    oldestReviewAge = Math.max(oldestReviewAge, age);
    newestReviewAge = Math.min(newestReviewAge, age);
    const date = new Date(created);
    months.add(`${date.getUTCFullYear()}-${date.getUTCMonth() + 1}`);

    const ts = item.timestamps;
    assert.ok(ts.quoteCreatedAt.getTime() <= ts.orderCreatedAt.getTime(), "quote after order");
    assert.ok(ts.quoteExpiresAt.getTime() > ts.orderCreatedAt.getTime(), "quote expired before order");
    assert.ok(ts.orderCreatedAt.getTime() < created, "order after review");
    assert.ok(ts.paymentCreatedAt.getTime() >= ts.orderCreatedAt.getTime(), "payment before order");
    assert.ok(ts.paymentCreatedAt.getTime() <= created, "payment after review");
    assert.ok(ts.quoteCreatedAt.getTime() >= NOW - maxAgeMs, "quote older than 18 months");
    assert.ok(ts.orderCreatedAt.getTime() >= NOW - maxAgeMs, "order older than 18 months");
    assert.ok(ts.paymentCreatedAt.getTime() >= NOW - maxAgeMs, "payment older than 18 months");
    assert.ok(age >= 0 && age <= maxAgeMs, "review outside history window");
    if (item.replied) {
      assert.ok(ts.adminRepliedAt.getTime() >= created);
      assert.ok(ts.adminRepliedAt.getTime() <= updated);
      assert.ok(ts.adminRepliedAt.getTime() <= NOW);
    }
  }

  assert.ok(newestReviewAge < 60 * DAY_MS, `newest review age ${newestReviewAge / DAY_MS}d`);
  assert.ok(oldestReviewAge > 330 * DAY_MS, `oldest review age ${oldestReviewAge / DAY_MS}d`);
  assert.ok(oldestReviewAge < MAX_HISTORY_DAYS * DAY_MS);
  assert.ok(months.size >= 12, `distinct months ${months.size}`);
  assert.deepEqual(timestampsForOrdinal(12, NOW), timestampsForOrdinal(12, new Date(NOW)));
});

test("synthetic quote/order/payment/ledger bundle satisfies eligibility and finance invariants", () => {
  const catalog = makeCatalog();
  const trimById = new Map();
  for (const model of catalog.models) {
    for (const trim of model.trims) trimById.set(trim.id, { trim, model });
  }
  const plan = buildBulkReviewPlan(fixtureOptions());
  assert.equal(plan.quotes.length, BASE_TOTAL_REVIEWS);
  assert.equal(plan.orders.length, BASE_TOTAL_REVIEWS);
  assert.equal(plan.payments.length, BASE_TOTAL_REVIEWS);
  assert.equal(plan.ledgerEntries.length, BASE_TOTAL_REVIEWS);

  const orderKeys = new Set();
  const providerRefs = new Set();
  const markers = new Set();
  const activeDealerIds = new Set(["dealer-hcm", "dealer-timescity", "dealer-danang"]);

  for (const item of plan.items) {
    assert.equal(item.needsOrder, true);
    const { review, quote, order, payment, ledgerEntry } = item;
    assert.equal(order.userId, review.userId);
    assert.equal(order.status, "DELIVERED");
    assert.equal(order.discountVnd, 0n);
    assert.ok(order.amountVnd > 0n);
    assert.equal(order.depositVnd, (order.amountVnd * 10n) / 100n);
    assert.ok(order.depositVnd > 0n);
    assert.equal(order.quoteId, quote.id);
    assert.equal(order.idempotencyKey, orderIdempotencyKeyFor(item.index));
    orderKeys.add(order.idempotencyKey);
    assert.ok(activeDealerIds.has(order.dealerId));
    assert.equal(item.dealerId, order.dealerId);

    const config = quote.config;
    assert.equal(config.trimId, quote.snapshot.configuration.trimId);
    const entry = trimById.get(config.trimId);
    assert.ok(entry, "quote trim must exist in catalog");
    assert.equal(entry.model.id, item.modelId);
    assert.equal(quote.snapshot.configuration.modelSlug, item.modelSlug);
    assert.equal(quote.snapshot.configuration.modelName, item.modelName);
    assert.equal(quote.totalVnd, order.amountVnd);
    assert.equal(entry.trim.basePriceVnd, order.amountVnd);
    assert.equal(quote.snapshot.breakdown.onRoadTotalVnd, order.amountVnd.toString());
    assert.equal(quote.snapshot.breakdown.discountVnd, "0");
    assert.ok(quote.createdAt.getTime() < order.createdAt.getTime());
    assert.ok(quote.expiresAt.getTime() > order.createdAt.getTime());

    const expectedRate = resolveCommissionRateBps(makeRules(), order.dealerId, entry.model.category);
    assert.equal(order.commissionRateBps, expectedRate);
    assert.equal(order.commissionVnd, (order.amountVnd * BigInt(expectedRate)) / 10_000n);

    assert.equal(payment.orderId, order.id);
    assert.equal(payment.status, "SUCCEEDED");
    assert.equal(payment.amountVnd, order.depositVnd);
    assert.equal(payment.provider, "mock");
    providerRefs.add(payment.providerRef);

    assert.equal(ledgerEntry.orderId, order.id);
    assert.equal(ledgerEntry.dealerId, order.dealerId);
    assert.equal(ledgerEntry.type, "COMMISSION_ACCRUAL");
    assert.equal(ledgerEntry.direction, "CREDIT");
    assert.equal(ledgerEntry.marker, `ACCRUAL:${order.id}`);
    assert.equal(ledgerEntry.amountVnd, order.amountVnd - order.commissionVnd);
    assert.equal(ledgerEntry.createdAt.getTime(), payment.createdAt.getTime());
    markers.add(ledgerEntry.marker);

    for (const id of [review.id, quote.id, order.id, payment.id, ledgerEntry.id]) {
      assert.equal(isOwnNamespaceId(id), true, `foreign namespace id ${id}`);
    }
  }
  assert.equal(orderKeys.size, BASE_TOTAL_REVIEWS);
  assert.equal(providerRefs.size, BASE_TOTAL_REVIEWS);
  assert.equal(markers.size, BASE_TOTAL_REVIEWS);
});

test("existing review pairs/ids are excluded and own rows keep stable allocation on rerun", () => {
  const base = buildBulkReviewPlan(fixtureOptions());

  // First 30 own seeded rows already exist: remaining slots keep the same ids/pairs.
  const ownExisting = base.items.slice(0, 30).map((item) => ({
    id: item.review.id,
    userId: item.review.userId,
    vehicleModelId: item.review.vehicleModelId,
  }));
  const partial = buildBulkReviewPlan(fixtureOptions({ existingReviews: ownExisting }));
  assert.equal(partial.items.length, BASE_TOTAL_REVIEWS - 30);
  assert.equal(partial.summary.skippedExisting, 30);
  assert.deepEqual(
    partial.items.map((item) => item.review.id),
    base.items.slice(30).map((item) => item.review.id),
  );
  assert.deepEqual(
    partial.items.map((item) => `${item.review.userId}|${item.review.vehicleModelId}`),
    base.items.slice(30).map((item) => `${item.review.userId}|${item.review.vehicleModelId}`),
  );

  // All own rows exist: rerun converges to zero writes.
  const allExisting = base.items.map((item) => ({
    id: item.review.id,
    userId: item.review.userId,
    vehicleModelId: item.review.vehicleModelId,
  }));
  const rerun = buildBulkReviewPlan(fixtureOptions({ existingReviews: allExisting }));
  assert.equal(rerun.items.length, 0);
  assert.equal(rerun.summary.skippedExisting, BASE_TOTAL_REVIEWS);
  assert.equal(summarizeBulkReviewPlan(rerun).planned, 0);

  // Existing real review for the first slot's pair blocks that exact pair; the
  // model still gets 60 reviews from other owners and no pair duplicates.
  const blockedItem = base.items[0];
  const blocked = buildBulkReviewPlan(
    fixtureOptions({
      existingReviews: [
        {
          id: "real-review-1",
          userId: blockedItem.review.userId,
          vehicleModelId: blockedItem.review.vehicleModelId,
        },
      ],
    }),
  );
  assert.equal(blocked.items.length, BASE_TOTAL_REVIEWS);
  const blockedKey = `${blockedItem.review.userId}\u0000${blockedItem.review.vehicleModelId}`;
  assert.ok(!blocked.items.some((item) => `${item.review.userId}\u0000${item.review.vehicleModelId}` === blockedKey));
  assert.equal(new Set(blocked.items.map((item) => `${item.review.userId}\u0000${item.review.vehicleModelId}`)).size, BASE_TOTAL_REVIEWS);
  assert.equal(blocked.items.filter((item) => item.modelId === blockedItem.modelId).length, 60);
});

test("existing eligible purchase reuses the order instead of creating a synthetic bundle", () => {
  const base = buildBulkReviewPlan(fixtureOptions());
  const first = base.items[0];
  const second = base.items[1];
  const plan = buildBulkReviewPlan(
    fixtureOptions({
      existingEligibleOrders: [
        { userId: first.ownerId, modelId: first.modelId },
        { userId: second.ownerId, modelId: second.modelId },
      ],
    }),
  );
  const firstAfter = plan.items.find((item) => item.index === first.index);
  const secondAfter = plan.items.find((item) => item.index === second.index);
  assert.equal(firstAfter.needsOrder, false);
  assert.equal(firstAfter.order, null);
  assert.equal(firstAfter.quote, null);
  assert.equal(firstAfter.payment, null);
  assert.equal(firstAfter.ledgerEntry, null);
  assert.equal(secondAfter.needsOrder, false);
  assert.equal(plan.orders.length, BASE_TOTAL_REVIEWS - 2);
  assert.equal(plan.quotes.length, BASE_TOTAL_REVIEWS - 2);
  assert.equal(plan.payments.length, BASE_TOTAL_REVIEWS - 2);
  assert.equal(plan.ledgerEntries.length, BASE_TOTAL_REVIEWS - 2);
  assert.equal(plan.reviews.length, BASE_TOTAL_REVIEWS);
  const summary = summarizeBulkReviewPlan(plan);
  assert.equal(summary.needsOrders, BASE_TOTAL_REVIEWS - 2);
  assert.equal(summary.reusedExistingOrders, 2);
});

test("plan allocation is deterministic, supports limit/scale and respects owner capacity", () => {
  const first = buildBulkReviewPlan(fixtureOptions());
  const second = buildBulkReviewPlan(fixtureOptions());
  assert.deepEqual(first.items, second.items);

  const limited = buildBulkReviewPlan(fixtureOptions({ limit: 50 }));
  assert.equal(limited.items.length, 50);
  assert.deepEqual(
    limited.items.map((item) => item.review.id),
    first.items.slice(0, 50).map((item) => item.review.id),
  );

  // Limit applies to new rows after existing ones are skipped.
  const existingFirst10 = first.items.slice(0, 10).map((item) => ({
    id: item.review.id,
    userId: item.review.userId,
    vehicleModelId: item.review.vehicleModelId,
  }));
  const resumed = buildBulkReviewPlan(fixtureOptions({ existingReviews: existingFirst10, limit: 50 }));
  assert.equal(resumed.items.length, 50);
  assert.deepEqual(
    resumed.items.map((item) => item.review.id),
    first.items.slice(10, 60).map((item) => item.review.id),
  );

  const scaled = buildBulkReviewPlan(fixtureOptions({ scale: 2 }));
  assert.equal(scaled.items.length, BASE_TOTAL_REVIEWS * 2);
  assert.equal(summarizeBulkReviewPlan(scaled).byModel.every((model) => model.count === 120), true);

  // More slots than owners per model: capped at 200 unique owners per model.
  const capped = buildBulkReviewPlan(fixtureOptions({ scale: 4 }));
  assert.equal(summarizeBulkReviewPlan(capped).byModel.every((model) => model.count === 200), true);
  assert.ok(capped.summary.skippedNoOwner > 0);
});

test("missing owners, catalog or dealers produce an honest empty plan", () => {
  const noOwners = buildBulkReviewPlan(fixtureOptions({ owners: [] }));
  assert.equal(noOwners.items.length, 0);
  assert.equal(noOwners.summary.skippedNoOwner, BASE_TOTAL_REVIEWS);

  const noDealers = buildBulkReviewPlan(fixtureOptions({ dealers: [] }));
  assert.equal(noDealers.items.length, 0);
  assert.equal(noDealers.summary.dealersAvailable, 0);

  const noModels = buildBulkReviewPlan(fixtureOptions({ catalog: { models: [] } }));
  assert.equal(noModels.items.length, 0);
  assert.equal(noModels.summary.models, 0);
});
