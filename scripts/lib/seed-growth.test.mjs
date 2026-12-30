import assert from "node:assert/strict";
import { test } from "node:test";
import { resolve } from "node:path";
import {
  GARAGE_DRAFT_PREFIX,
  PRICE_WATCH_PREFIX,
  SESSION_BASE_COUNT,
  SEED_GROWTH_PREFIX,
  SESSION_SPAN_DAYS,
  applyDatabaseEnv,
  buildGarageDraftPlan,
  buildGrowthPlan,
  buildPriceWatchPlan,
  createRng,
  eventIdFor,
  loadDatabaseEnvFile,
  parseDatabaseEnv,
  sessionIdFor,
  sessionStartEventId,
  summarizeGrowthPlan,
} from "./seed-growth.mjs";

const DAY_MS = 86_400_000;
const NOW = Date.UTC(2026, 11, 30, 12, 0, 0);

const CATALOG = {
  models: [
    {
      id: "model-1",
      slug: "lv-5-suv",
      status: "PUBLISHED",
      trims: [
        {
          id: "trim-1a",
          name: "Plus",
          basePriceVnd: 600_000_000n,
          rangeKm: 420,
          colors: [{ id: "color-1a" }, { id: "color-1b" }],
          options: [
            { id: "opt-1a", category: "ACCESSORY" },
            { id: "opt-1b", category: "ACCESSORY" },
            { id: "opt-1-ins", category: "INSURANCE" },
          ],
        },
        {
          id: "trim-1b",
          name: "Premium",
          basePriceVnd: 700_000_000n,
          rangeKm: 520,
          colors: [{ id: "color-1c" }],
          options: [{ id: "opt-1c", category: "INSURANCE" }],
        },
      ],
    },
    {
      id: "model-2",
      slug: "lv-mini-m4",
      status: "PUBLISHED",
      trims: [
        {
          id: "trim-2a",
          name: "Base",
          basePriceVnd: 0n,
          rangeKm: 300,
          colors: [],
          options: [],
        },
      ],
    },
    {
      id: "model-hidden",
      slug: "lv-hidden",
      status: "HIDDEN",
      trims: [{ id: "trim-hidden", name: "Hidden", basePriceVnd: 500_000_000n, rangeKm: 400, colors: [], options: [] }],
    },
  ],
};

const RENTAL_PLANS = [
  { id: "plan-1", code: "THUEPIN-TIEU-CHUAN", status: "ACTIVE", minRangeKm: null, maxRangeKm: 350 },
  { id: "plan-2", code: "THUEPIN-MO-RONG", status: "ACTIVE", minRangeKm: 351, maxRangeKm: 500 },
  { id: "plan-3", code: "THUEPIN-CAO-CAP", status: "ACTIVE", minRangeKm: 501, maxRangeKm: null },
  { id: "plan-old", code: "THUEPIN-OLD", status: "INACTIVE", minRangeKm: null, maxRangeKm: null },
];

const owners = (count) => Array.from({ length: count }, (_, index) => ({ id: `owner-${index + 1}` }));

test("parseDatabaseEnv reads only DATABASE_URL and DATABASE_URL_UNPOOLED", () => {
  const parsed = parseDatabaseEnv(
    [
      "# deployed env",
      "RENDER_API_KEY=secret-token",
      "DATABASE_URL=postgresql://fixture:pass@127.0.0.1:55941/evtest",
      "export DATABASE_URL_UNPOOLED='postgresql://fixture:pass@127.0.0.1:55941/evtest'",
      "SEED_ADMIN_PASSWORD='nope'",
      "DATABASE_URL_EMPTY=",
      "UNUSED=value",
    ].join("\n"),
  );
  assert.deepEqual(parsed, {
    DATABASE_URL: "postgresql://fixture:pass@127.0.0.1:55941/evtest",
    DATABASE_URL_UNPOOLED: "postgresql://fixture:pass@127.0.0.1:55941/evtest",
  });
  assert.equal(parseDatabaseEnv("DATABASE_URL=\nOTHER=1\n").DATABASE_URL, undefined);
});

test("applyDatabaseEnv fills only missing database keys and the shell wins", () => {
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
});

test("loadDatabaseEnvFile reports missing files and applies only allowed keys", () => {
  const root = process.cwd();
  const envPath = resolve(root, ".env");
  const files = {
    [envPath]: "DATABASE_URL=postgresql://file/db\nRENDER_API_KEY=secret\nSEED_ADMIN_PASSWORD=pw\n",
  };
  const fakeFs = {
    existsSync: (path) => path in files,
    readFileSync: (path) => files[path],
  };
  const env = {};
  const found = loadDatabaseEnvFile({ root, file: ".env", env, fs: fakeFs });
  assert.equal(found.found, true);
  assert.deepEqual(found.applied, ["DATABASE_URL"]);
  assert.equal(env.DATABASE_URL, "postgresql://file/db");
  assert.equal(env.RENDER_API_KEY, undefined);
  assert.equal(env.SEED_ADMIN_PASSWORD, undefined);

  const missing = loadDatabaseEnvFile({
    root,
    file: ".env.missing",
    env: {},
    fs: { existsSync: () => false, readFileSync: () => "" },
  });
  assert.equal(missing.found, false);
  assert.deepEqual(missing.applied, []);
});

test("session and event ids are deterministic and UUIDv4-formatted", () => {
  assert.equal(sessionIdFor(0), "49d16a73-ba5d-4037-b83e-45aa89346d5c");
  assert.equal(sessionIdFor(0), sessionIdFor(0));
  assert.notEqual(sessionIdFor(0), sessionIdFor(1));
  const v4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  const seen = new Set();
  for (let index = 0; index < 700; index += 1) {
    const id = sessionIdFor(index);
    assert.match(id, v4);
    assert.ok(!seen.has(id));
    seen.add(id);
  }
  assert.equal(eventIdFor(0, 1), `${SEED_GROWTH_PREFIX}ev-0-1`);
  assert.equal(eventIdFor(5, 3), `${SEED_GROWTH_PREFIX}ev-5-3`);
  assert.equal(sessionStartEventId("abc"), "start:abc");
});

test("createRng is deterministic and varies by seed", () => {
  const first = createRng(42);
  const second = createRng(42);
  const other = createRng(43);
  const values = Array.from({ length: 5 }, () => first());
  assert.deepEqual(values, Array.from({ length: 5 }, () => second()));
  assert.notDeepEqual(values, Array.from({ length: 5 }, () => other()));
  for (const value of values) assert.ok(value >= 0 && value < 1);
});

test("buildGrowthPlan is deterministic, chronological and strictly in the past", () => {
  const catalog = { models: CATALOG.models };
  const plan = buildGrowthPlan({ now: NOW, scale: 1, catalog });
  const again = buildGrowthPlan({ now: NOW, scale: 1, catalog });
  assert.deepEqual(plan, again);
  assert.deepEqual(summarizeGrowthPlan(plan), { sessions: plan.sessions.length, events: plan.events.length });

  assert.equal(plan.sessions.length, SESSION_BASE_COUNT);
  assert.equal(new Set(plan.sessions.map((session) => session.id)).size, plan.sessions.length);
  assert.equal(new Set(plan.events.map((event) => event.id)).size, plan.events.length);

  const eventsBySession = new Map(plan.sessions.map((session) => [session.id, []]));
  for (const event of plan.events) {
    assert.ok(eventsBySession.has(event.sessionId), "event belongs to a planned session");
    eventsBySession.get(event.sessionId).push(event);
    assert.ok(event.createdAt.getTime() <= NOW, "event is in the past");
    assert.notEqual(event.model, "lv-hidden");
  }
});

test("growth sessions cover sources, devices, campaigns, mediums and 45 days", () => {
  const plan = buildGrowthPlan({ now: NOW, scale: 1, catalog: { models: CATALOG.models } });
  assert.deepEqual(new Set(plan.sessions.map((row) => row.source)), new Set(["facebook", "google", "direct", "zalo"]));
  assert.deepEqual(new Set(plan.sessions.map((row) => row.device)), new Set(["mobile", "desktop"]));
  assert.ok(new Set(plan.sessions.map((row) => row.campaign)).size >= 3);
  assert.ok(new Set(plan.sessions.map((row) => row.medium)).size >= 5);
  for (const session of plan.sessions) {
    assert.match(session.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    assert.ok(session.createdAt.getTime() <= NOW);
    assert.ok(session.createdAt.getTime() >= NOW - SESSION_SPAN_DAYS * DAY_MS);
    assert.ok(session.lastSeen.getTime() < NOW);
    assert.ok(session.lastSeen.getTime() >= session.createdAt.getTime());
  }
  const oldest = Math.min(...plan.sessions.map((row) => row.createdAt.getTime()));
  const newest = Math.max(...plan.sessions.map((row) => row.createdAt.getTime()));
  assert.ok(NOW - oldest > 40 * DAY_MS);
  assert.ok(NOW - newest < 2 * DAY_MS);
});

test("growth events are chronological and include the full funnel", () => {
  const plan = buildGrowthPlan({ now: NOW, scale: 1, catalog: { models: CATALOG.models } });
  const byKind = {};
  const eventsBySession = new Map();
  for (const event of plan.events) {
    byKind[event.kind] = (byKind[event.kind] ?? 0) + 1;
    if (!eventsBySession.has(event.sessionId)) eventsBySession.set(event.sessionId, []);
    eventsBySession.get(event.sessionId).push(event);
  }

  for (const session of plan.sessions) {
    const events = eventsBySession.get(session.id);
    assert.ok(events && events.length > 0);
    assert.equal(events[0].kind, "session_start");
    assert.equal(events[0].id, `start:${session.id}`);
    assert.equal(events[0].createdAt.getTime(), session.createdAt.getTime());
    assert.equal(events[events.length - 1].createdAt.getTime(), session.lastSeen.getTime());
    for (let index = 1; index < events.length; index += 1) {
      assert.ok(events[index].createdAt.getTime() > events[index - 1].createdAt.getTime());
      assert.ok(!events[index].id.startsWith("start:"));
      assert.ok(events[index].id.startsWith(SEED_GROWTH_PREFIX));
    }
  }

  assert.equal(byKind.session_start, plan.sessions.length);
  assert.ok(byKind.vehicle_view / plan.sessions.length > 0.6 && byKind.vehicle_view / plan.sessions.length < 0.8);
  assert.ok(byKind.finder_start > 0 && byKind.finder_step > byKind.finder_start && byKind.finder_complete > 0);
  const starts = byKind.test_drive_start / plan.sessions.length;
  assert.ok(starts > 0.12 && starts < 0.28, `test_drive_start share was ${starts}`);
  assert.ok(byKind.test_drive_booked > 0 && byKind.test_drive_booked <= byKind.test_drive_start);
  assert.ok(byKind.order_created > 0 && byKind.deposit_paid > 0 && byKind.deposit_paid <= byKind.order_created);

  const orderById = new Map(
    plan.events.filter((event) => event.kind === "order_created").map((event) => [event.id, event]),
  );
  for (const event of plan.events.filter((row) => row.kind === "deposit_paid")) {
    const parent = orderById.get(event.detail.parent);
    assert.ok(parent, "deposit_paid detail.parent matches an order_created event");
    assert.equal(parent.sessionId, event.sessionId);
    assert.ok(event.createdAt.getTime() >= parent.createdAt.getTime());
    assert.ok(event.createdAt.getTime() - parent.createdAt.getTime() <= 7 * DAY_MS);
  }
  for (const event of plan.events.filter((row) => ["order_cancelled", "refund_processed"].includes(row.kind))) {
    assert.ok(orderById.has(event.detail.parent));
    assert.equal(orderById.get(event.detail.parent).sessionId, event.sessionId);
  }
  for (const event of plan.events.filter((row) => row.kind === "booking_cancelled")) {
    assert.ok(event.detail.parent);
    const booked = plan.events.find((row) => row.id === event.detail.parent);
    assert.ok(booked && booked.kind === "test_drive_booked" && booked.sessionId === event.sessionId);
  }
});

test("all three experiments emit both arms with allowlisted details and click subsets", () => {
  const plan = buildGrowthPlan({ now: NOW, scale: 1, catalog: { models: CATALOG.models } });
  const publishedSlugs = new Set(["lv-5-suv", "lv-mini-m4"]);
  const resumeImpressions = new Map();
  const home = { control: { impressions: 0, clicks: 0 }, personal: { impressions: 0, clicks: 0 } };
  const pdp = { control: { impressions: 0, clicks: 0 }, variant: { impressions: 0, clicks: 0 } };
  const voucher = { control: { impressions: 0, clicks: 0 }, variant: { impressions: 0, clicks: 0 } };

  for (const event of plan.events) {
    assert.ok(!["lv-hidden"].includes(event.model));
    if (event.model) assert.ok(publishedSlugs.has(event.model) || event.model === null, `unexpected model ${event.model}`);
    if (event.kind.startsWith("resume_")) {
      const { group, result } = event.detail;
      assert.ok(group === "control" || group === "personal");
      assert.ok(["draft", "compare", "recent", "default"].includes(result));
      assert.ok(publishedSlugs.has(event.model));
      home[group][event.kind === "resume_impression" ? "impressions" : "clicks"] += 1;
      if (event.kind === "resume_impression") {
        assert.equal(result, group === "control" ? "default" : result);
        if (group === "personal") assert.notEqual(result, "default");
        resumeImpressions.set(`${event.sessionId}:${group}`, result);
      } else {
        assert.equal(resumeImpressions.get(`${event.sessionId}:${group}`), result);
      }
    }
    if (event.kind.startsWith("pdp_cta_")) {
      assert.deepEqual(Object.keys(event.detail), ["group"]);
      assert.ok(event.detail.group === "control" || event.detail.group === "variant");
      assert.ok(event.model);
      pdp[event.detail.group][event.kind === "pdp_cta_impression" ? "impressions" : "clicks"] += 1;
    }
    if (event.kind.startsWith("voucher_offer_")) {
      assert.deepEqual(Object.keys(event.detail), ["group"]);
      assert.ok(event.detail.group === "control" || event.detail.group === "variant");
      assert.equal(event.model, null);
      voucher[event.detail.group][event.kind === "voucher_offer_impression" ? "impressions" : "clicks"] += 1;
    }
  }

  assert.ok(home.control.impressions >= 250);
  assert.ok(home.personal.impressions >= 250);
  for (const arm of ["control", "personal"]) {
    assert.ok(home[arm].clicks > 0 && home[arm].clicks < home[arm].impressions);
    const rate = home[arm].clicks / home[arm].impressions;
    assert.ok(rate > 0.02 && rate < 0.35, `home_resume ${arm} click rate ${rate}`);
  }
  assert.ok(pdp.control.impressions > 0 && pdp.variant.impressions > 0);
  assert.equal(pdp.control.impressions, pdp.variant.impressions);
  for (const arm of ["control", "variant"]) {
    assert.ok(pdp[arm].clicks > 0 && pdp[arm].clicks < pdp[arm].impressions);
    assert.ok(voucher[arm].clicks > 0 && voucher[arm].clicks < voucher[arm].impressions);
    assert.ok(voucher[arm].impressions > 0);
  }
  assert.equal(voucher.control.impressions, voucher.variant.impressions);
});

test("growth event details stay inside the ingestion allowlist", () => {
  const plan = buildGrowthPlan({ now: NOW, scale: 1, catalog: { models: CATALOG.models } });
  const kinds = new Set([
    "session_start",
    "vehicle_view",
    "finder_start",
    "finder_complete",
    "finder_step",
    "finder_result_click",
    "garage_saved",
    "alert_enabled",
    "test_drive_start",
    "test_drive_booked",
    "order_created",
    "deposit_paid",
    "order_cancelled",
    "booking_cancelled",
    "refund_processed",
    "resume_impression",
    "resume_click",
    "pdp_cta_impression",
    "pdp_cta_click",
    "voucher_offer_impression",
    "voucher_offer_click",
  ]);
  const detailKeys = new Set(["position", "duration", "count", "result", "group", "parent"]);
  const results = new Set(["draft", "compare", "recent", "default", "guided", "text", "control", "personal"]);
  const groups = new Set(["control", "personal", "variant"]);
  for (const event of plan.events) {
    assert.ok(kinds.has(event.kind), `unexpected kind ${event.kind}`);
    for (const [key, value] of Object.entries(event.detail)) {
      assert.ok(detailKeys.has(key), `unexpected detail key ${key}`);
      if (key === "position") assert.ok(Number.isInteger(value) && value >= 0 && value <= 100);
      if (key === "duration") assert.ok(Number.isInteger(value) && value >= 0 && value <= 3_600_000);
      if (key === "count") assert.ok(Number.isInteger(value) && value >= 0 && value <= 100);
      if (key === "result") assert.ok(results.has(value));
      if (key === "group") assert.ok(groups.has(value));
      if (key === "parent") assert.equal(typeof value, "string");
    }
  }
});

test("scale multiplies sessions while keeping the first 600 deterministic", () => {
  const catalog = { models: CATALOG.models };
  const one = buildGrowthPlan({ now: NOW, scale: 1, catalog });
  const two = buildGrowthPlan({ now: NOW, scale: 2, catalog });
  assert.equal(two.sessions.length, SESSION_BASE_COUNT * 2);
  assert.deepEqual(two.sessions.slice(0, SESSION_BASE_COUNT), one.sessions);
  assert.equal(new Set(two.events.map((event) => event.id)).size, two.events.length);
  assert.ok(two.events.length > one.events.length);
});

test("growth plan works without a catalog and never uses hidden models", () => {
  const empty = buildGrowthPlan({ now: NOW, scale: 1, catalog: { models: [] } });
  assert.equal(empty.sessions.length, SESSION_BASE_COUNT);
  assert.equal(empty.events.filter((event) => event.kind === "vehicle_view" && event.model === null).length > 0, true);
  assert.equal(empty.events.findIndex((event) => event.model !== null), -1);
  const hiddenOnly = buildGrowthPlan({
    now: NOW,
    scale: 1,
    catalog: { models: CATALOG.models.filter((model) => model.status === "HIDDEN") },
  });
  assert.equal(hiddenOnly.events.findIndex((event) => event.model !== null), -1);
});

test("buildGarageDraftPlan creates valid, available drafts for existing owners/trims", () => {
  const ownersInput = [...owners(14), { id: "owner-1" }, { id: "" }, { id: "owner-1" }];
  const plan = buildGarageDraftPlan({
    owners: ownersInput,
    catalog: CATALOG,
    rentalPlans: RENTAL_PLANS,
    now: NOW,
    limit: 12,
  });
  assert.equal(plan.drafts.length, 12);
  assert.equal(plan.skipped, 0);
  assert.equal(new Set(plan.drafts.map((draft) => draft.id)).size, 12);
  assert.equal(new Set(plan.drafts.map((draft) => draft.ownerId)).size, 12);
  assert.deepEqual(
    plan.drafts.slice(0, 3).map((draft) => draft.id),
    [`${GARAGE_DRAFT_PREFIX}1`, `${GARAGE_DRAFT_PREFIX}2`, `${GARAGE_DRAFT_PREFIX}3`],
  );

  const modelBySlug = new Map(CATALOG.models.filter((model) => model.status === "PUBLISHED").map((m) => [m.slug, m]));
  const activePlans = RENTAL_PLANS.filter((row) => row.status === "ACTIVE");
  let rentalDrafts = 0;
  let loanDrafts = 0;
  plan.drafts.forEach((draft, index) => {
    assert.equal(draft.name, `Cấu hình demo ${String(index + 1).padStart(2, "0")}`);
    assert.ok(draft.updatedAt.getTime() <= NOW);
    assert.ok(draft.updatedAt.getTime() >= NOW - 7 * DAY_MS);
    const model = modelBySlug.get(draft.selections.model);
    assert.ok(model, "draft model is published");
    assert.equal(draft.modelId, model.id);
    const trim = model.trims.find((row) => row.id === draft.selections.trimId);
    assert.ok(trim, "draft trim belongs to model");
    assert.equal(draft.trimId, trim.id);
    const color = draft.selections.colorId;
    if (color !== null) assert.ok(trim.colors.some((row) => row.id === color));
    const options = draft.selections.optionIds;
    assert.equal(new Set(options).size, options.length);
    assert.ok(options.length <= 2);
    for (const optionId of options) {
      const option = trim.options.find((row) => row.id === optionId);
      assert.ok(option && option.category !== "INSURANCE");
    }
    const insuranceCount = options.filter((id) =>
      trim.options.some((row) => row.id === id && row.category === "INSURANCE"),
    ).length;
    assert.ok(insuranceCount <= 1);
    if (draft.selections.batteryMode === "RENTAL") {
      rentalDrafts += 1;
      assert.ok(draft.selections.rentalPlanKey);
      const planRow = activePlans.find((row) => row.code === draft.selections.rentalPlanKey);
      assert.ok(planRow);
      assert.ok(trim.rangeKm >= (planRow.minRangeKm ?? 0));
      assert.ok(trim.rangeKm <= (planRow.maxRangeKm ?? Number.POSITIVE_INFINITY));
    } else {
      assert.equal(draft.selections.batteryMode, "PURCHASE");
      assert.equal(draft.selections.rentalPlanKey, null);
    }
    if (draft.selections.loan) {
      loanDrafts += 1;
      assert.ok(Number.isInteger(draft.selections.loan.months));
      assert.ok(draft.selections.loan.months >= 1 && draft.selections.loan.months <= 120);
      assert.ok(Number.isInteger(draft.selections.loan.downPercent));
      assert.ok(draft.selections.loan.downPercent >= 0 && draft.selections.loan.downPercent <= 100);
    }
    assert.deepEqual(
      Object.keys(draft.selections).sort(),
      ["batteryMode", ...(draft.selections.loan ? ["loan"] : []), "colorId", "model", "optionIds", "rentalPlanKey", "trimId"].sort(),
    );
  });
  assert.ok(rentalDrafts > 0);
  assert.ok(loanDrafts > 0);
});

test("buildGarageDraftPlan skips when owners or published trims are absent", () => {
  assert.equal(buildGarageDraftPlan({ owners: owners(3), catalog: { models: [] }, rentalPlans: RENTAL_PLANS, now: NOW }).drafts.length, 0);
  assert.equal(buildGarageDraftPlan({ owners: [], catalog: CATALOG, rentalPlans: RENTAL_PLANS, now: NOW }).drafts.length, 0);
  const hiddenOnly = {
    models: CATALOG.models.filter((model) => model.status === "HIDDEN"),
  };
  assert.equal(buildGarageDraftPlan({ owners: owners(3), catalog: hiddenOnly, rentalPlans: RENTAL_PLANS, now: NOW }).drafts.length, 0);
});

test("buildPriceWatchPlan seeds up to 15 unique priced trims and skips real watches", () => {
  const trims = [
    { id: "trim-1a", basePriceVnd: 600_000_000n, model: { status: "PUBLISHED" } },
    { id: "trim-1b", basePriceVnd: 700_000_000n, model: { status: "PUBLISHED" } },
    { id: "trim-free", basePriceVnd: 0n, model: { status: "PUBLISHED" } },
    { id: "trim-hidden", basePriceVnd: 500_000_000n, model: { status: "HIDDEN" } },
  ];
  const ownersInput = [...owners(20), { id: "owner-1" }];
  const clean = buildPriceWatchPlan({ owners: ownersInput, trims, existingWatches: [], now: NOW, limit: 15 });
  assert.equal(clean.watches.length, 15);
  assert.equal(clean.skipped, 0);
  assert.equal(new Set(clean.watches.map((watch) => watch.id)).size, 15);
  assert.equal(new Set(clean.watches.map((watch) => watch.ownerId)).size, 15);
  assert.equal(new Set(clean.watches.map((watch) => `${watch.ownerId}:${watch.trimId}`)).size, 15);
  clean.watches.forEach((watch, index) => {
    assert.equal(watch.id, `${PRICE_WATCH_PREFIX}${index + 1}`);
    assert.ok(watch.id.startsWith(SEED_GROWTH_PREFIX));
    assert.equal(watch.enabled, true);
    assert.equal(watch.paused, false);
    assert.equal(watch.version, 1);
    assert.notEqual(watch.trimId, "trim-free");
    assert.notEqual(watch.trimId, "trim-hidden");
    const source = trims.find((trim) => trim.id === watch.trimId);
    assert.equal(watch.baselineVnd, source.basePriceVnd);
    assert.equal(watch.lastObservedVnd, source.basePriceVnd);
    assert.ok(watch.updatedAt.getTime() <= NOW);
    assert.ok(watch.updatedAt.getTime() >= NOW - 7 * DAY_MS);
  });

  // A real watch on owner-1/trim-1a blocks that pair (slot 1), never overwritten.
  const blocked = buildPriceWatchPlan({
    owners: ownersInput,
    trims,
    existingWatches: [{ id: "real-watch", ownerId: "owner-1", trimId: "trim-1a" }],
    now: NOW,
    limit: 15,
  });
  assert.equal(blocked.skipped, 1);
  assert.equal(blocked.watches.length, 14);
  assert.ok(!blocked.watches.some((watch) => watch.id === `${PRICE_WATCH_PREFIX}1`));
  assert.ok(blocked.watches.some((watch) => watch.id === `${PRICE_WATCH_PREFIX}2`));

  // Own seeded rows are deleted before reinsert, so they must not block themselves.
  const own = buildPriceWatchPlan({
    owners: ownersInput,
    trims,
    existingWatches: [{ id: `${PRICE_WATCH_PREFIX}1`, ownerId: "owner-1", trimId: "trim-1a" }],
    now: NOW,
    limit: 15,
  });
  assert.equal(own.skipped, 0);
  assert.equal(own.watches.length, 15);
  assert.ok(own.watches.some((watch) => watch.id === `${PRICE_WATCH_PREFIX}1` && watch.trimId === "trim-1a"));
});

test("buildPriceWatchPlan ignores zero-priced or unpublished trims", () => {
  const plan = buildPriceWatchPlan({
    owners: owners(4),
    trims: [
      { id: "trim-free", basePriceVnd: 0n, model: { status: "PUBLISHED" } },
      { id: "trim-hidden", basePriceVnd: 500_000_000n, model: { status: "HIDDEN" } },
    ],
    now: NOW,
  });
  assert.equal(plan.watches.length, 0);
  assert.equal(plan.skipped, 0);
});
