import assert from "node:assert/strict";
import { test } from "node:test";
import {
  REVIEW_REPLY_BASE_COUNT,
  REVIEW_REPLY_MIN_BODY,
  REVIEW_REPLY_SIGNATURE,
  SEED_COMMUNITY_WAITLIST_PREFIX,
  WAITLIST_BASE_COUNT,
  WAITLIST_GUEST_BASE_COUNT,
  WAITLIST_SPAN_DAYS,
  WAITLIST_STATUS_PLAN,
  applyDatabaseEnv,
  buildReviewReplyPlan,
  buildWaitlistPlan,
  collectBlockingActiveWaitlist,
  guestEmailFor,
  isOwnWaitlistId,
  isSyntheticDemoCustomer,
  loadDatabaseEnvFile,
  parseDatabaseEnv,
  replyTextFor,
  replyTimestampFor,
  selectReviewReplyCandidates,
  selectSyntheticOwners,
  summarizeReviewReplyVerification,
  summarizeWaitlistStatuses,
  waitlistCleanupWhere,
  waitlistDedupeKey,
  waitlistIdFor,
  waitlistStatusForIndex,
  waitlistTimestampsFor,
} from "./seed-community.mjs";

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const NOW = Date.UTC(2026, 11, 30, 12, 0, 0);
const LONG_BODY =
  "Trải nghiệm sử dụng xe rất tốt, pin ổn định, nội thất thoải mái và đội ngũ hỗ trợ tận tâm trong suốt quá trình mua xe.";

const CATALOG = {
  models: [
    {
      id: "model-1",
      slug: "lv-5-suv",
      status: "PUBLISHED",
      trims: [{ id: "trim-1b" }, { id: "trim-1a" }],
    },
    {
      id: "model-2",
      slug: "lv-mini-m4",
      status: "PUBLISHED",
      trims: [{ id: "trim-2a" }],
    },
    {
      id: "model-hidden",
      slug: "lv-hidden",
      status: "HIDDEN",
      trims: [{ id: "trim-hidden" }],
    },
    {
      id: "model-empty",
      slug: "lv-empty",
      status: "PUBLISHED",
      trims: [],
    },
  ],
};

function demoOwners(count) {
  return Array.from({ length: count }, (_, index) => {
    const number = String(index + 1).padStart(3, "0");
    return {
      id: `owner-${number}`,
      email: `demo.customer${number}@autonova.local`,
      name: index % 4 === 0 ? null : `Khách demo ${number}`,
    };
  });
}

function makeReview(id, rating, daysAgo, overrides = {}) {
  return {
    id,
    rating,
    body: LONG_BODY,
    status: "PUBLISHED",
    adminReply: null,
    createdAt: new Date(NOW - daysAgo * DAY_MS),
    vehicleModel: { name: "LV 5 SUV", slug: "lv-5-suv" },
    ...overrides,
  };
}

test("env loader reads only database keys and never overrides the shell", () => {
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

  const missing = loadDatabaseEnvFile({
    root: "/repo",
    file: "missing.env",
    env: {},
    fs: { existsSync: () => false, readFileSync: () => "" },
  });
  assert.equal(missing.found, false);
});

test("synthetic owner allowlist and selection are filtered, sorted, deduped and lowercased", () => {
  assert.equal(isSyntheticDemoCustomer("demo.customer001@autonova.local"), true);
  assert.equal(isSyntheticDemoCustomer("seed.customer.01@demo.lacviet.local"), true);
  assert.equal(isSyntheticDemoCustomer("Demo.Customer002@AUTONOVA.LOCAL"), true);
  assert.equal(isSyntheticDemoCustomer("real.user@example.com"), false);
  assert.equal(isSyntheticDemoCustomer("demo.customer001@evil.local"), false);
  assert.equal(isSyntheticDemoCustomer(null), false);

  const selected = selectSyntheticOwners(
    [
      { id: "z", email: "demo.customer009@autonova.local", name: "  An  " },
      { id: "a", email: "real@example.com", name: "Real" },
      { id: "b", email: "demo.customer002@autonova.local", name: null },
      { id: "c", email: "Seed.Customer.01@demo.lacviet.local", name: "Bình" },
      { id: "b", email: "demo.customer002@autonova.local", name: "Dup" },
      { id: "d", email: "demo.customer002@autonova.local", name: "Same email" },
    ],
    10,
  );
  assert.deepEqual(
    selected.map((owner) => owner.id),
    ["b", "z", "c"],
  );
  assert.equal(selected[0].email, "demo.customer002@autonova.local");
  assert.equal(selected[0].name, null);
  assert.equal(selected[1].name, "An");
  assert.equal(selected[2].email, "seed.customer.01@demo.lacviet.local");
  assert.equal(selected[2].name, "Bình");
  assert.equal(selectSyntheticOwners(demoOwners(5), 2).length, 2);
});

test("waitlist ids, cleanup namespace filter, and status cycle are deterministic", () => {
  assert.equal(SEED_COMMUNITY_WAITLIST_PREFIX, "seed-community-waitlist-");
  assert.equal(waitlistIdFor(1), `${SEED_COMMUNITY_WAITLIST_PREFIX}01`);
  assert.equal(waitlistIdFor(9), `${SEED_COMMUNITY_WAITLIST_PREFIX}09`);
  assert.equal(waitlistIdFor(18), `${SEED_COMMUNITY_WAITLIST_PREFIX}18`);
  assert.deepEqual(waitlistCleanupWhere(), { id: { startsWith: SEED_COMMUNITY_WAITLIST_PREFIX } });
  assert.equal(isOwnWaitlistId(waitlistIdFor(1)), true);
  assert.equal(isOwnWaitlistId("seed-growth-watch-1"), false);
  assert.equal(isOwnWaitlistId("real-waitlist-id"), false);
  assert.equal(isOwnWaitlistId("seed-community-waitlist"), false);

  const statuses = Array.from({ length: WAITLIST_BASE_COUNT }, (_, index) => waitlistStatusForIndex(index));
  assert.deepEqual(statuses, WAITLIST_STATUS_PLAN);
  assert.equal(WAITLIST_STATUS_PLAN.length, 18);
  assert.deepEqual(summarizeWaitlistStatuses(statuses), {
    WAITING: 8,
    NOTIFIED: 4,
    FULFILLED: 3,
    CANCELLED: 3,
    OTHER: 0,
    total: 18,
  });
  assert.deepEqual(summarizeWaitlistStatuses(["WAITING", "UNKNOWN"]), {
    WAITING: 1,
    NOTIFIED: 0,
    FULFILLED: 0,
    CANCELLED: 0,
    OTHER: 1,
    total: 2,
  });
  assert.equal(waitlistStatusForIndex(18), waitlistStatusForIndex(0));
  assert.equal(waitlistStatusForIndex(27), waitlistStatusForIndex(9));
});

test("waitlist timestamps are deterministic, recent, and consistent with status", () => {
  const created = waitlistTimestampsFor({ now: NOW, index: 3, status: "NOTIFIED" });
  const repeat = waitlistTimestampsFor({ now: new Date(NOW), index: 3, status: "NOTIFIED" });
  assert.deepEqual(created, repeat);
  assert.ok(created.createdAt.getTime() <= NOW);
  assert.ok(created.createdAt.getTime() > NOW - WAITLIST_SPAN_DAYS * DAY_MS);
  assert.ok(created.notifiedAt instanceof Date);
  assert.ok(created.notifiedAt.getTime() < NOW);
  assert.ok(created.notifiedAt.getTime() >= created.createdAt.getTime());
  assert.ok(created.updatedAt.getTime() >= created.createdAt.getTime());
  assert.ok(created.updatedAt.getTime() >= created.notifiedAt.getTime());
  assert.ok(created.updatedAt.getTime() <= NOW);

  const waiting = waitlistTimestampsFor({ now: NOW, index: 0, status: "WAITING" });
  assert.equal(waiting.notifiedAt, null);
  assert.ok(waiting.updatedAt.getTime() >= waiting.createdAt.getTime());

  const cancelled = waitlistTimestampsFor({ now: NOW, index: 17, status: "CANCELLED" });
  assert.equal(cancelled.notifiedAt, null);

  const fulfilled = waitlistTimestampsFor({ now: NOW, index: 13, status: "FULFILLED" });
  assert.ok(fulfilled.notifiedAt instanceof Date);
  assert.ok(fulfilled.notifiedAt.getTime() <= NOW);

  const laterNow = NOW + 3 * DAY_MS;
  const later = waitlistTimestampsFor({ now: laterNow, index: 0, status: "WAITING" });
  assert.ok(later.createdAt.getTime() > laterNow - WAITLIST_SPAN_DAYS * DAY_MS);
  assert.ok(later.createdAt.getTime() <= laterNow);
});

test("buildWaitlistPlan seeds 18 deterministic rows with owners, guests, statuses and unique pairs", () => {
  const owners = demoOwners(20);
  const plan = buildWaitlistPlan({ owners, catalog: CATALOG, existingWaitlist: [], now: NOW, scale: 1 });
  assert.equal(plan.target, WAITLIST_BASE_COUNT);
  assert.equal(plan.waitlist.length, WAITLIST_BASE_COUNT);
  assert.equal(plan.skipped, 0);
  assert.equal(plan.guestCount, WAITLIST_GUEST_BASE_COUNT);
  assert.equal(plan.models, 2);
  assert.equal(plan.ownersAvailable, 14);
  assert.equal(new Set(plan.waitlist.map((row) => row.id)).size, 18);

  const allowedTrims = new Set(["trim-1a", "trim-1b", "trim-2a"]);
  plan.waitlist.forEach((row, index) => {
    assert.equal(row.id, waitlistIdFor(index + 1));
    assert.ok(row.id.startsWith(SEED_COMMUNITY_WAITLIST_PREFIX));
    assert.equal(row.email, row.email.toLowerCase());
    assert.equal(typeof row.name, "string");
    assert.ok(row.name.length > 0);
    assert.ok(row.modelId === "model-1" || row.modelId === "model-2");
    if (row.trimId !== null) assert.ok(allowedTrims.has(row.trimId));
    assert.equal(row.status, waitlistStatusForIndex(index));
    assert.ok(row.createdAt.getTime() <= NOW);
    assert.ok(row.createdAt.getTime() > NOW - WAITLIST_SPAN_DAYS * DAY_MS);
    assert.ok(row.updatedAt.getTime() >= row.createdAt.getTime());
    assert.ok(row.updatedAt.getTime() <= NOW);
    if (row.status === "WAITING" || row.status === "CANCELLED") {
      assert.equal(row.notifiedAt, null);
    } else {
      assert.ok(row.notifiedAt instanceof Date);
      assert.ok(row.notifiedAt.getTime() <= NOW);
      assert.ok(row.notifiedAt.getTime() >= row.createdAt.getTime());
    }
  });

  const counts = summarizeWaitlistStatuses(plan.waitlist.map((row) => row.status));
  assert.equal(counts.WAITING, 8);
  assert.equal(counts.NOTIFIED, 4);
  assert.equal(counts.FULFILLED, 3);
  assert.equal(counts.CANCELLED, 3);

  const guests = plan.waitlist.filter((row) => row.userId === null);
  assert.equal(guests.length, 4);
  assert.deepEqual(
    guests.map((row) => row.email),
    [guestEmailFor(1), guestEmailFor(2), guestEmailFor(3), guestEmailFor(4)],
  );

  const uniqueModels = new Set(plan.waitlist.map((row) => row.modelId));
  assert.ok(uniqueModels.size >= 2);
  assert.ok(plan.waitlist.some((row) => row.trimId === null));
  assert.ok(plan.waitlist.some((row) => row.trimId !== null));

  const ownerByEmail = new Map(owners.map((owner) => [owner.email.toLowerCase(), owner]));
  for (const row of plan.waitlist) {
    if (row.userId === null) continue;
    const owner = ownerByEmail.get(row.email);
    assert.ok(owner);
    assert.equal(row.userId, owner.id);
    if (owner.name) assert.equal(row.name, owner.name);
    else assert.match(row.name, /^Khách hàng demo \d{2}$/);
  }

  const pairKeys = plan.waitlist.map((row) => waitlistDedupeKey(row));
  assert.equal(new Set(pairKeys).size, 18);
  const activeKeys = plan.waitlist
    .filter((row) => row.status === "WAITING" || row.status === "NOTIFIED")
    .map((row) => waitlistDedupeKey(row));
  assert.equal(activeKeys.length, 12);
  assert.equal(new Set(activeKeys).size, activeKeys.length);

  const repeat = buildWaitlistPlan({
    owners: owners.slice().reverse(),
    catalog: { models: CATALOG.models.slice().reverse() },
    existingWaitlist: [],
    now: NOW,
    scale: 1,
  });
  assert.deepEqual(repeat.waitlist, plan.waitlist);

  const later = buildWaitlistPlan({ owners, catalog: CATALOG, existingWaitlist: [], now: NOW + DAY_MS, scale: 1 });
  assert.deepEqual(
    later.waitlist.map((row) => row.id),
    plan.waitlist.map((row) => row.id),
  );
  assert.deepEqual(
    later.waitlist.map((row) => `${row.email}:${row.modelId}:${row.trimId ?? ""}:${row.status}`),
    plan.waitlist.map((row) => `${row.email}:${row.modelId}:${row.trimId ?? ""}:${row.status}`),
  );
});

test("buildWaitlistPlan supports scale multiplier and preserves base 18 rows", () => {
  const owners = demoOwners(40);
  const one = buildWaitlistPlan({ owners, catalog: CATALOG, now: NOW, scale: 1 });
  const two = buildWaitlistPlan({ owners, catalog: CATALOG, now: NOW, scale: 2 });
  assert.equal(two.target, 36);
  assert.equal(two.waitlist.length, 36);
  assert.equal(two.guestCount, 8);
  assert.equal(two.skipped, 0);
  assert.deepEqual(two.waitlist.slice(0, 18), one.waitlist);
  assert.equal(new Set(two.waitlist.map((row) => row.id)).size, 36);
  assert.equal(new Set(two.waitlist.map((row) => waitlistDedupeKey(row))).size, 36);
  const guestEmails = two.waitlist.filter((row) => row.userId === null).map((row) => row.email);
  assert.equal(guestEmails.length, 8);
  assert.equal(new Set(guestEmails).size, 8);
  assert.equal(summarizeWaitlistStatuses(two.waitlist.map((row) => row.status)).WAITING, 16);
});

test("buildWaitlistPlan seeds fewer rows honestly when owners or catalog are missing", () => {
  const fewOwners = demoOwners(2);
  const plan = buildWaitlistPlan({
    owners: [...fewOwners, { id: "real", email: "real@example.com", name: "Real" }],
    catalog: CATALOG,
    now: NOW,
    scale: 1,
  });
  assert.equal(plan.ownersAvailable, 2);
  assert.equal(plan.waitlist.length, 6);
  assert.equal(plan.skipped, 12);
  assert.equal(plan.target, 18);
  const linked = plan.waitlist.filter((row) => row.userId !== null);
  assert.equal(linked.length, 2);
  assert.ok(linked.every((row) => row.userId === "owner-001" || row.userId === "owner-002"));
  assert.ok(plan.waitlist.every((row) => row.email !== "real@example.com"));
  assert.equal(new Set(plan.waitlist.map((row) => row.id)).size, plan.waitlist.length);
  assert.deepEqual(
    plan.waitlist.map((row) => row.id),
    plan.waitlist.map((_, index) => waitlistIdFor(index + 1)),
  );

  const emptyOwners = buildWaitlistPlan({ owners: [], catalog: CATALOG, now: NOW, scale: 1 });
  assert.equal(emptyOwners.waitlist.length, 4);
  assert.equal(emptyOwners.skipped, 14);
  assert.ok(emptyOwners.waitlist.every((row) => row.userId === null));

  const noCatalog = buildWaitlistPlan({ owners: demoOwners(20), catalog: { models: [] }, now: NOW, scale: 1 });
  assert.equal(noCatalog.waitlist.length, 0);
  assert.equal(noCatalog.skipped, 18);

  const hiddenOnly = buildWaitlistPlan({
    owners: demoOwners(20),
    catalog: { models: [CATALOG.models[2]] },
    now: NOW,
    scale: 1,
  });
  assert.equal(hiddenOnly.waitlist.length, 0);
  assert.equal(hiddenOnly.models, 0);
  assert.equal(hiddenOnly.skipped, 18);
});

test("buildWaitlistPlan never collides with active non-seed rows and ignores non-active or own rows", () => {
  const owners = demoOwners(20);
  const base = buildWaitlistPlan({ owners, catalog: CATALOG, now: NOW, scale: 1 });
  const firstActive = base.waitlist.find((row) => row.status === "WAITING" && row.userId !== null);
  assert.ok(firstActive);

  const blocking = [
    {
      id: "real-active",
      email: firstActive.email,
      modelId: firstActive.modelId,
      trimId: firstActive.trimId,
      status: "WAITING",
    },
    {
      id: "real-cancelled",
      email: base.waitlist[1].email,
      modelId: base.waitlist[1].modelId,
      trimId: base.waitlist[1].trimId,
      status: "CANCELLED",
    },
    {
      id: waitlistIdFor(1),
      email: base.waitlist[0].email,
      modelId: base.waitlist[0].modelId,
      trimId: base.waitlist[0].trimId,
      status: "WAITING",
    },
  ];
  const blockingKeys = collectBlockingActiveWaitlist(blocking);
  assert.equal(blockingKeys.size, 1);
  assert.ok(blockingKeys.has(waitlistDedupeKey(firstActive)));

  const plan = buildWaitlistPlan({
    owners,
    catalog: CATALOG,
    existingWaitlist: blocking,
    now: NOW,
    scale: 1,
  });
  assert.equal(plan.waitlist.length, 18);
  assert.equal(plan.skipped, 0);
  const activeKeys = plan.waitlist
    .filter((row) => row.status === "WAITING" || row.status === "NOTIFIED")
    .map((row) => waitlistDedupeKey(row));
  for (const key of activeKeys) assert.ok(!blockingKeys.has(key));
  assert.equal(new Set(plan.waitlist.map((row) => waitlistDedupeKey(row))).size, 18);

  const singleCatalog = {
    models: [{ id: "model-only", slug: "lv-only", status: "PUBLISHED", trims: [{ id: "trim-only" }] }],
  };
  const singleBase = buildWaitlistPlan({ owners, catalog: singleCatalog, now: NOW, scale: 1 });
  const first = singleBase.waitlist[0];
  const blockedSingle = buildWaitlistPlan({
    owners,
    catalog: singleCatalog,
    now: NOW,
    scale: 1,
    existingWaitlist: [
      { id: "real", email: first.email, modelId: first.modelId, trimId: first.trimId, status: "NOTIFIED" },
    ],
  });
  assert.equal(blockedSingle.skipped, 1);
  assert.equal(blockedSingle.waitlist.length, 17);
  assert.ok(
    !blockedSingle.waitlist.some(
      (row) =>
        (row.status === "WAITING" || row.status === "NOTIFIED") &&
        row.email === first.email &&
        row.modelId === first.modelId &&
        (row.trimId ?? "") === (first.trimId ?? ""),
    ),
  );
});

test("selectReviewReplyCandidates picks stable PUBLISHED reviews with long bodies", () => {
  const valid = [
    makeReview("r-10", 5, 10),
    makeReview("r-09", 4, 9),
    makeReview("r-08b", 4, 8),
    makeReview("r-08a", 4, 8),
    makeReview("r-07", 3, 7),
    makeReview("r-06", 2, 6),
    makeReview("r-05", 1, 5),
    makeReview("r-04", 5, 4),
    makeReview("r-03", 4, 3),
    makeReview("r-01", 5, 1),
  ];
  const invalid = [
    makeReview("r-hidden", 5, 20, { status: "HIDDEN" }),
    makeReview("r-short", 5, 20, { body: ` ${"a".repeat(REVIEW_REPLY_MIN_BODY - 1)} ` }),
    makeReview("r-empty", 5, 20, { body: "" }),
    makeReview("r-blank", 5, 20, { body: "   \n\t " }),
  ];
  const selected = selectReviewReplyCandidates([...invalid, ...valid.slice().reverse()], REVIEW_REPLY_BASE_COUNT);
  assert.equal(selected.length, 8);
  assert.deepEqual(
    selected.map((review) => review.id),
    ["r-10", "r-09", "r-08a", "r-08b", "r-07", "r-06", "r-05", "r-04"],
  );

  const edge = selectReviewReplyCandidates(
    [
      makeReview("edge", 4, 0, { body: `  ${"a".repeat(REVIEW_REPLY_MIN_BODY)}  ` }),
      makeReview("short", 4, 0, { body: `  ${"a".repeat(REVIEW_REPLY_MIN_BODY - 1)}  ` }),
    ],
    8,
  );
  assert.deepEqual(
    edge.map((review) => review.id),
    ["edge"],
  );

  const withReplies = valid.map((review, index) => ({
    ...review,
    adminReply: index % 2 === 0 ? "Phản hồi hiện có" : null,
  }));
  const withoutReplies = valid.map((review) => ({ ...review, adminReply: null }));
  assert.deepEqual(
    selectReviewReplyCandidates(withReplies, 8).map((review) => review.id),
    selectReviewReplyCandidates(withoutReplies, 8).map((review) => review.id),
  );
});

test("buildReviewReplyPlan updates only empty replies and preserves existing admin replies", () => {
  const reviews = [
    makeReview("r-10", 5, 10, { adminReply: "Phản hồi thật từ quản trị viên" }),
    makeReview("r-09", 4, 9),
    makeReview("r-08b", 4, 8),
    makeReview("r-08a", 4, 8, { adminReply: "   " }),
    makeReview("r-07", 3, 7),
    makeReview("r-06", 2, 6),
    makeReview("r-05", 1, 5),
    makeReview("r-04", 5, 4),
    makeReview("r-03", 4, 3),
    makeReview("r-01", 5, 1),
  ];
  const plan = buildReviewReplyPlan({ reviews, now: NOW });
  assert.equal(plan.selected.length, 8);
  assert.deepEqual(
    plan.selected.map((row) => row.id),
    ["r-10", "r-09", "r-08a", "r-08b", "r-07", "r-06", "r-05", "r-04"],
  );
  assert.equal(plan.skippedExisting, 1);
  assert.equal(plan.updates.length, 7);
  assert.equal(plan.shortfall, 0);
  assert.ok(!plan.updates.some((update) => update.id === "r-10"));
  const existing = plan.selected.find((row) => row.id === "r-10");
  assert.equal(existing.hasExistingReply, true);
  assert.equal(existing.action, "skip_existing");
  assert.equal(existing.existingReplyRaw, "Phản hồi thật từ quản trị viên");

  for (const update of plan.updates) {
    assert.deepEqual(Object.keys(update).sort(), ["adminRepliedAt", "adminReply", "expectedAdminReply", "id"]);
    assert.ok(!("rating" in update));
    assert.ok(!("body" in update));
    assert.ok(!("status" in update));
    assert.ok(update.adminReply.startsWith("Cảm ơn bạn đã chia sẻ"));
    assert.ok(update.adminReply.includes(REVIEW_REPLY_SIGNATURE));
    assert.ok(update.adminRepliedAt instanceof Date);
    assert.ok(update.adminRepliedAt.getTime() <= NOW);
  }
  assert.equal(plan.updates.find((update) => update.id === "r-08a").expectedAdminReply, "   ");
  assert.equal(plan.updates.find((update) => update.id === "r-07").expectedAdminReply, null);

  const firstEight = new Set(plan.selected.map((row) => row.id));
  const allReplied = reviews.map((review) => {
    if (!firstEight.has(review.id)) return review;
    const existingReply = typeof review.adminReply === "string" ? review.adminReply.trim() : "";
    if (existingReply !== "") return review;
    return {
      ...review,
      adminReply: replyTextFor({ rating: review.rating, modelName: "LV 5 SUV", variant: 0 }),
    };
  });
  const rerun = buildReviewReplyPlan({ reviews: allReplied, now: NOW + DAY_MS });
  assert.deepEqual(
    rerun.selected.map((row) => row.id),
    plan.selected.map((row) => row.id),
  );
  assert.equal(rerun.updates.length, 0);
  assert.equal(rerun.skippedExisting, 8);
  assert.ok(!rerun.selected.some((row) => row.id === "r-03"));
});

test("replyTextFor is deterministic, rating-aware, signed, and model-specific", () => {
  const highA = replyTextFor({ rating: 5, modelName: "LV 5 SUV", variant: 0 });
  assert.equal(highA, replyTextFor({ rating: 5, modelName: "  LV  5 SUV ", variant: 0 }));
  assert.ok(highA.startsWith("Cảm ơn bạn đã chia sẻ"));
  assert.ok(highA.includes("LV 5 SUV"));
  assert.ok(highA.includes(REVIEW_REPLY_SIGNATURE));
  const highB = replyTextFor({ rating: 4, modelName: "LV 5 SUV", variant: 1 });
  assert.notEqual(highA, highB);
  assert.ok(highB.includes("LV 5 SUV"));

  const neutral = replyTextFor({ rating: 3, modelName: "LV Mini M4", variant: 0 });
  assert.ok(neutral.startsWith("Cảm ơn bạn đã chia sẻ"));
  assert.ok(neutral.includes("LV Mini M4"));
  assert.ok(/trung thực|quan điểm/.test(neutral));

  const low = replyTextFor({ rating: 1, modelName: "LV Mini M4", variant: 0 });
  assert.ok(low.startsWith("Cảm ơn bạn đã chia sẻ"));
  assert.ok(low.includes("LV Mini M4"));
  assert.ok(/xin lỗi/i.test(low));
  assert.ok(/hỗ trợ|chăm sóc khách hàng/.test(low));
  const low2 = replyTextFor({ rating: 2, modelName: "LV Mini M4", variant: 1 });
  assert.ok(/xin lỗi/i.test(low2));
  assert.ok(/liên hệ/.test(low2));

  for (const text of [highA, highB, neutral, low, low2]) {
    assert.ok(text.includes(REVIEW_REPLY_SIGNATURE));
    assert.ok(!/giảm giá|voucher|khuyến mãi|miễn phí/i.test(text));
  }
  const fallback = replyTextFor({ rating: 4, modelName: "", variant: 0 });
  assert.ok(fallback.includes("mẫu xe Lạc Việt EV"));
});

test("replyTimestampFor and verification summarize replied, exact, planned and published counts", () => {
  const early = replyTimestampFor({ now: NOW, createdAt: new Date(NOW - 5 * DAY_MS), index: 0 });
  assert.deepEqual(early, replyTimestampFor({ now: new Date(NOW), createdAt: NOW - 5 * DAY_MS, index: 0 }));
  assert.ok(early.getTime() <= NOW);
  assert.ok(early.getTime() >= NOW - 5 * DAY_MS);
  assert.equal(early.getTime(), NOW - DAY_MS);

  const recent = replyTimestampFor({ now: NOW, createdAt: new Date(NOW - 2 * HOUR_MS), index: 5 });
  assert.ok(recent.getTime() <= NOW);
  assert.ok(recent.getTime() >= NOW - 2 * HOUR_MS);

  const reviews = Array.from({ length: 10 }, (_, index) =>
    makeReview(
      `v-${String(index + 1).padStart(2, "0")}`,
      index === 0 ? 5 : index === 1 ? 3 : 4,
      10 - index,
    ),
  );
  const targetIds = reviews.slice(0, 8).map((review) => review.id);
  reviews[0].adminReply = replyTextFor({ rating: reviews[0].rating, modelName: "LV 5 SUV", variant: 0 });
  reviews[1].adminReply = "Phản hồi thật";
  reviews[2].adminReply = replyTextFor({ rating: reviews[2].rating, modelName: "LV 5 SUV", variant: 2 });
  reviews[9].adminReply = "Phản hồi cho review ngoài target";

  const summary = summarizeReviewReplyVerification({ reviews, now: NOW });
  assert.deepEqual(summary.targetIds, targetIds);
  assert.equal(summary.limit, 8);
  assert.equal(summary.selected, 8);
  assert.equal(summary.replied, 3);
  assert.equal(summary.exact, 2);
  assert.equal(summary.plannedUpdates, 5);
  assert.equal(summary.shortfall, 0);
  assert.equal(summary.published, 10);
  assert.equal(summary.publishedReplies, 4);

  const short = summarizeReviewReplyVerification({ reviews: reviews.slice(0, 2), now: NOW });
  assert.equal(short.selected, 2);
  assert.equal(short.shortfall, 6);
  assert.equal(short.publishedReplies, 2);
});
