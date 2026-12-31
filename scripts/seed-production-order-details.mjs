#!/usr/bin/env node
/**
 * Production-safe, idempotent order-detail enrichment seed.
 *
 * Creates deterministic synthetic demo orders (`seeddetail-*` idempotency keys,
 * `seed.detail.*@demo.lacviet.local` customers only) through the real HTTP API
 * so every invariant stays owned by the service layer:
 *
 *   login/register -> POST /quotes -> POST /orders -> POST /payments/:id/mock-pay
 *   -> admin allocate/deliver/cancel/refund approve/reject
 *   -> customer trade-in request -> admin review/offer -> customer accept
 *   -> referral code -> order -> qualified/rewarded
 *
 * The newest slots cover PENDING_DEPOSIT, DEPOSIT_PAID, ALLOCATED, DELIVERED
 * and CANCELLED with refunds, coupons, campaigns, referral and trade-in detail
 * so the first admin order page shows a rich spread.
 *
 * Configuration comes from the same env files as the other seeders (only
 * SEED_* keys are read; values are never printed):
 *   SEED_API_URL                  default http://localhost:4000/api/v1
 *   SEED_ADMIN_EMAIL/PASSWORD     required (ADMIN role)
 *   SEED_DETAIL_CUSTOMER_PASSWORD password for seed.detail.* accounts
 *                                 (fallback SEED_ORDERS_CUSTOMER_PASSWORD,
 *                                 SEED_CUSTOMER_PASSWORD, SeedDemo123!)
 *   SEED_DETAIL_DELAY_MS          pause between write requests
 *                                 (default 0 local, 120 non-local)
 *   SEED_DETAIL_LOGIN_DELAY_MS    pause around auth calls (default 1100)
 *   SEED_HTTP_TIMEOUT_MS, SEED_HTTP_RETRIES
 *   SEED_DETAIL_SCAN_MAX_PAGES    admin order scan cap (default 25)
 *
 * Writes to a non-local SEED_API_URL require ALLOW_NON_LOCAL_SEED=1; --dry-run
 * and --verify are read-only and do not require that opt-in.
 *
 * Usage: pnpm seed:order-details [--dry-run|--verify] [--api=URL] [--env-file=PATH]
 */
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadSeedEnvFiles } from "./lib/seed-env.mjs";
import { createApiClient, ok } from "./lib/seed-http.mjs";
import {
  ORDER_DETAIL_SLOTS,
  REFERRER_EMAIL,
  REFERRER_NAME,
  buildOrderDetailPlan,
  expectedPaymentStatus,
  isOwnOrderKey,
  isSyntheticDetailCustomer,
  isValidReferralCode,
  parseVnd,
  progressSteps,
  selectCampaignCode,
  selectCouponCandidates,
  summarizeOrderDetailPlan,
} from "./lib/seed-order-details.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const USAGE = `seed-order-details - deterministic rich demo orders through the real API

  --dry-run            print the plan (read-only), write nothing
  --verify             print a read-only verification snapshot
  --api=URL            override SEED_API_URL
  --env-file=PATH      read SEED_* keys from PATH
  -h, --help           show this help

Env keys: SEED_API_URL, SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD,
SEED_DETAIL_CUSTOMER_PASSWORD (fallback SEED_ORDERS_CUSTOMER_PASSWORD,
SEED_CUSTOMER_PASSWORD), SEED_DETAIL_DELAY_MS, SEED_DETAIL_LOGIN_DELAY_MS,
SEED_HTTP_TIMEOUT_MS, SEED_HTTP_RETRIES, SEED_DETAIL_SCAN_MAX_PAGES.
Non-local writes require ALLOW_NON_LOCAL_SEED=1 (dry-run/verify stay read-only).`;

function parseArgs(argv) {
  const options = {
    dryRun: false,
    verify: false,
    help: false,
    api: null,
    envFile: null,
    unknown: [],
  };
  for (const raw of argv) {
    const arg = raw.trim();
    if (!arg || arg === "--") continue;
    if (arg === "--dry-run") options.dryRun = true;
    else if (arg === "--verify") options.verify = true;
    else if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg.startsWith("--api=")) options.api = arg.slice("--api=".length);
    else if (arg.startsWith("--env-file=")) options.envFile = arg.slice("--env-file=".length);
    else options.unknown.push(arg);
  }
  return options;
}

const argv = parseArgs(process.argv.slice(2));
if (argv.help) {
  console.log(USAGE);
  process.exit(0);
}
if (argv.unknown.length > 0) {
  console.error(`Unknown argument(s): ${argv.unknown.join(" ")}\n\n${USAGE}`);
  process.exit(2);
}

const envFiles = argv.envFile
  ? [argv.envFile]
  : process.env.SEED_ENV_FILE
    ? [process.env.SEED_ENV_FILE]
    : [".env.seed", ".env", join("apps", "api", ".env")];
const usedEnvFiles = loadSeedEnvFiles({ root: ROOT, files: envFiles, env: process.env });

const API = (argv.api ?? process.env.SEED_API_URL ?? "http://localhost:4000/api/v1").replace(/\/+$/, "");
if (!/^https?:\/\//.test(API)) {
  console.error(`SEED_API_URL must start with http:// or https:// (got: ${API})`);
  process.exit(2);
}

const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD;
const DRY = argv.dryRun && !argv.verify;
const VERIFY = argv.verify;
const isLocalTarget = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(API);
const CUSTOMER_PASSWORD =
  process.env.SEED_DETAIL_CUSTOMER_PASSWORD ??
  process.env.SEED_ORDERS_CUSTOMER_PASSWORD ??
  process.env.SEED_CUSTOMER_PASSWORD ??
  "SeedDemo123!";
const RAW_DELAY = Number(process.env.SEED_DETAIL_DELAY_MS ?? (isLocalTarget ? 0 : 120));
const DELAY_MS = Number.isFinite(RAW_DELAY) && RAW_DELAY >= 0 ? RAW_DELAY : 120;
const RAW_LOGIN_DELAY = Number(process.env.SEED_DETAIL_LOGIN_DELAY_MS ?? 1_100);
const LOGIN_DELAY_MS =
  Number.isFinite(RAW_LOGIN_DELAY) && RAW_LOGIN_DELAY >= 0 ? RAW_LOGIN_DELAY : 1_100;
const SCAN_MAX_PAGES = Math.max(
  1,
  Number(process.env.SEED_DETAIL_SCAN_MAX_PAGES ?? 25) || 25,
);
const ORDERS_PAGE = 200;
const DELAY_FOR_WRITES = DELAY_MS;
const sleep = (ms) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms));

if (!DRY && !VERIFY && !isLocalTarget && process.env.ALLOW_NON_LOCAL_SEED !== "1") {
  console.error(
    `Refusing to write to non-local API ${API} without ALLOW_NON_LOCAL_SEED=1. ` +
      "Set ALLOW_NON_LOCAL_SEED=1 intentionally for the deployed demo, or use --dry-run/--verify (read-only).",
  );
  process.exit(2);
}
if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
  console.error(
    "SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD are required (ADMIN role). Put them in .env.seed or the shell.",
  );
  process.exit(2);
}

const api = createApiClient({
  baseUrl: API,
  timeoutMs: Number(process.env.SEED_HTTP_TIMEOUT_MS ?? 45_000),
  retries: Number(process.env.SEED_HTTP_RETRIES ?? 3),
});

const counters = {
  created: 0,
  skipped: 0,
  paid: 0,
  cancelled: 0,
  allocated: 0,
  delivered: 0,
  refundApproved: 0,
  refundRejected: 0,
  lateCaptured: 0,
  rewards: 0,
  failed: 0,
  writes: 0,
};
const failures = [];

function note(message) {
  console.log(message);
}

function fail(scope, message) {
  counters.failed += 1;
  if (failures.length < 30) failures.push(`${scope}: ${message}`);
  console.log(`FAIL  ${scope}: ${message}`);
}

function asArray(data) {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.data)) return data.data;
  if (Array.isArray(data?.units)) return data.units;
  return [];
}

function messageOf(response) {
  const data = response?.data;
  if (typeof data === "string") return data.slice(0, 160);
  return String(data?.message ?? "").slice(0, 160);
}

async function writeRequest(path, options) {
  counters.writes += 1;
  const response = await api(path, options);
  if (DELAY_FOR_WRITES > 0) await sleep(DELAY_FOR_WRITES);
  return response;
}

async function loginRaw(email, password) {
  const response = await api("/auth/login", { method: "POST", body: { email, password } });
  if (LOGIN_DELAY_MS > 0) await sleep(LOGIN_DELAY_MS);
  if (ok(response) && response.data?.token) return { token: response.data.token, user: response.data.user };
  return { status: response.status, message: messageOf(response) };
}

const tokenCache = new Map();

async function ensureCustomer(email, name) {
  if (!isSyntheticDetailCustomer(email)) {
    throw new Error(`refusing non-synthetic customer ${email}`);
  }
  const cached = tokenCache.get(email);
  if (cached) return cached;
  const login = await loginRaw(email, CUSTOMER_PASSWORD);
  if (login.token) {
    tokenCache.set(email, login);
    return login;
  }
  if (login.status !== 401) {
    throw new Error(`login ${login.status}${login.message ? ` ${login.message}` : ""}`);
  }
  const registration = await writeRequest("/auth/register", {
    method: "POST",
    body: { email, password: CUSTOMER_PASSWORD, name },
  });
  if (LOGIN_DELAY_MS > 0) await sleep(LOGIN_DELAY_MS);
  if (ok(registration) && registration.data?.token) {
    const session = { token: registration.data.token, user: registration.data.user };
    tokenCache.set(email, session);
    return session;
  }
  if (registration.status === 409) {
    throw new Error("account already exists with a different password (check SEED_* CUSTOMER password)");
  }
  throw new Error(`register ${registration.status} ${messageOf(registration)}`);
}

let referrerCode = null;

async function ensureReferrerCode() {
  if (referrerCode) return referrerCode;
  const session = await ensureCustomer(REFERRER_EMAIL, REFERRER_NAME);
  const response = await api("/me/referral", { token: session.token });
  if (!ok(response) || !isValidReferralCode(response.data?.referralCode)) {
    throw new Error(`referral code ${response.status} ${messageOf(response)}`);
  }
  referrerCode = response.data.referralCode;
  return referrerCode;
}

async function fetchOwnOrder(customerToken, key) {
  const response = await api("/orders", { token: customerToken });
  if (!ok(response)) throw new Error(`list orders ${response.status} ${messageOf(response)}`);
  return asArray(response.data).find((order) => order.idempotencyKey === key) ?? null;
}

async function refreshOrder(customerToken, key) {
  const order = await fetchOwnOrder(customerToken, key);
  if (!order) throw new Error(`order ${key} not found after transition`);
  return order;
}

const adminLogin = await loginRaw(ADMIN_EMAIL, ADMIN_PASSWORD);
if (!adminLogin.token) {
  console.error(`admin login failed ${adminLogin.status}${adminLogin.message ? `: ${adminLogin.message}` : ""}`);
  process.exit(1);
}
if (adminLogin.user?.role !== "ADMIN") {
  console.error(`admin login role is ${adminLogin.user?.role}, ADMIN required`);
  process.exit(1);
}
const adminToken = adminLogin.token;

async function loadReferenceData() {
  const [catalogRes, dealersRes, inventoryRes, couponsRes, campaignsRes] = await Promise.all([
    api("/vehicles?limit=100"),
    api("/dealers"),
    api("/admin/inventory", { token: adminToken }),
    api("/admin/coupons", { token: adminToken }),
    api("/admin/campaigns", { token: adminToken }),
  ]);
  if (!ok(catalogRes)) throw new Error(`catalog ${catalogRes.status}`);
  const models = asArray(catalogRes.data?.data ?? catalogRes.data);
  const dealers = asArray(dealersRes.data);
  const inventory = asArray(inventoryRes.data);
  const coupons = ok(couponsRes) ? asArray(couponsRes.data) : [];
  const campaigns = ok(campaignsRes) ? asArray(campaignsRes.data) : [];

  const modelById = new Map();
  const trimById = new Map();
  for (const model of models) {
    modelById.set(model.id, model);
    for (const trim of model.trims ?? []) {
      trimById.set(trim.id, {
        id: trim.id,
        name: trim.name,
        modelId: model.id,
        modelName: model.name,
      });
    }
  }
  const dealerById = new Map(dealers.map((dealer) => [dealer.id, dealer]));
  const stockCounts = new Map();
  for (const unit of inventory) {
    if (unit.status !== "IN_STOCK") continue;
    if (!modelById.has(unit.modelId) || !dealerById.has(unit.dealerId)) continue;
    const key = `${unit.dealerId}|${unit.modelId}`;
    stockCounts.set(key, (stockCounts.get(key) ?? 0) + 1);
  }
  const stockPairs = [];
  for (const [key, count] of stockCounts.entries()) {
    const [dealerId, modelId] = key.split("|");
    const model = modelById.get(modelId);
    const dealer = dealerById.get(dealerId);
    const trim = model?.trims?.[0];
    if (!model || !dealer || !trim) continue;
    stockPairs.push({
      dealerId,
      dealerName: dealer.name,
      dealerProvince: dealer.province ?? "Ho Chi Minh",
      modelId,
      modelName: model.name,
      trimId: trim.id,
      trimName: trim.name,
      count,
    });
  }
  return { models, dealers, inventory, coupons, campaigns, modelById, trimById, dealerById, stockPairs };
}

async function loadAdminOrdersByKeys(keys, { maxPages = SCAN_MAX_PAGES } = {}) {
  const wanted = new Set(keys);
  const byKey = new Map();
  let scanned = 0;
  let pages = 0;
  for (let page = 0; page < maxPages; page += 1) {
    const response = await api(`/admin/orders?skip=${page * ORDERS_PAGE}&take=${ORDERS_PAGE}`, {
      token: adminToken,
    });
    if (!ok(response)) throw new Error(`admin orders page ${page + 1} -> ${response.status}`);
    const rows = asArray(response.data);
    pages += 1;
    scanned += rows.length;
    for (const order of rows) {
      if (isOwnOrderKey(order.idempotencyKey) && wanted.has(order.idempotencyKey)) {
        byKey.set(order.idempotencyKey, order);
      }
    }
    if (rows.length < ORDERS_PAGE) break;
    if (byKey.size === wanted.size) break;
  }
  return { byKey, scanned, pages };
}

async function getAdminOrderDetail(orderId) {
  const response = await api(`/admin/orders/${encodeURIComponent(orderId)}`, { token: adminToken });
  return ok(response) && response.data?.id ? response.data : null;
}

async function getAdminOrderById(orderId) {
  const detail = await getAdminOrderDetail(orderId);
  if (detail) return detail;
  for (let page = 0; page < 10; page += 1) {
    const response = await api(`/admin/orders?skip=${page * ORDERS_PAGE}&take=${ORDERS_PAGE}`, {
      token: adminToken,
    });
    if (!ok(response)) break;
    const rows = asArray(response.data);
    const hit = rows.find((order) => order.id === orderId);
    if (hit) return hit;
    if (rows.length < ORDERS_PAGE) break;
  }
  throw new Error(`admin order ${orderId} not found`);
}

function bumpCouponUsage(coupons, code) {
  if (!code) return;
  const row = coupons.find((coupon) => coupon.code === code);
  if (!row) return;
  const current = Number(row._count?.redemptions ?? row.redemptions ?? 0);
  row._count = { ...(row._count ?? {}), redemptions: current + 1 };
}

async function ensureAcceptedTradeIn(customerToken, slot, pair) {
  const trade = slot.tradeIn;
  const listResponse = await api("/me/trade-in-requests", { token: customerToken });
  if (!ok(listResponse)) throw new Error(`trade-in list ${listResponse.status}`);
  let request = asArray(listResponse.data).find(
    (row) =>
      row.plate === trade.plate ||
      (typeof row.conditionNotes === "string" && row.conditionNotes.includes(trade.marker)),
  );
  if (request?.appliedOrderId) {
    throw new Error(`trade-in request already applied to order ${request.appliedOrderId}`);
  }
  if (!request) {
    const created = await writeRequest("/trade-in-requests", {
      method: "POST",
      token: customerToken,
      body: {
        dealerId: pair.dealerId,
        brand: trade.brand,
        model: trade.model,
        year: trade.year,
        mileageKm: trade.mileageKm,
        plate: trade.plate,
        conditionNotes: trade.conditionNotes,
      },
    });
    if (!ok(created) || !created.data?.id) {
      throw new Error(`trade-in create ${created.status} ${messageOf(created)}`);
    }
    request = created.data;
  }
  for (let attempt = 0; attempt < 6; attempt += 1) {
    if (request.status === "ACCEPTED" && !request.appliedOrderId) return request;
    if (request.status === "SUBMITTED") {
      const response = await writeRequest(`/admin/trade-in-requests/${request.id}`, {
        method: "PATCH",
        token: adminToken,
        body: { action: "START_REVIEW" },
      });
      if (!ok(response)) throw new Error(`trade-in review ${response.status} ${messageOf(response)}`);
      request = response.data;
      continue;
    }
    if (request.status === "REVIEWING") {
      const response = await writeRequest(`/admin/trade-in-requests/${request.id}`, {
        method: "PATCH",
        token: adminToken,
        body: { action: "MAKE_OFFER", offerVnd: trade.offerVnd, offerNote: trade.offerNote },
      });
      if (!ok(response)) throw new Error(`trade-in offer ${response.status} ${messageOf(response)}`);
      request = response.data;
      continue;
    }
    if (request.status === "OFFERED") {
      const response = await writeRequest(`/trade-in-requests/${request.id}/accept`, {
        method: "POST",
        token: customerToken,
      });
      if (!ok(response)) throw new Error(`trade-in accept ${response.status} ${messageOf(response)}`);
      request = response.data;
      continue;
    }
    throw new Error(`trade-in request is ${request.status}`);
  }
  throw new Error("trade-in request did not reach ACCEPTED");
}

async function createOrderForSlot(slot, pair, customerToken, context) {
  let referral = null;
  if (slot.useReferral) referral = await ensureReferrerCode();
  let tradeInRequestId = null;
  if (slot.useTradeIn) {
    const accepted = await ensureAcceptedTradeIn(customerToken, slot, pair);
    tradeInRequestId = accepted.id;
  }
  let quote = await writeRequest("/quotes", {
    method: "POST",
    token: customerToken,
    body: { trimId: pair.trimId, province: pair.dealerProvince },
  });
  if (!ok(quote) && quote.status === 400 && pair.dealerProvince !== "Ho Chi Minh") {
    quote = await writeRequest("/quotes", {
      method: "POST",
      token: customerToken,
      body: { trimId: pair.trimId, province: "Ho Chi Minh" },
    });
  }
  if (!ok(quote) || !quote.data?.id) {
    throw new Error(`quote ${quote.status} ${messageOf(quote)}`);
  }
  const grossAmountVnd = parseVnd(quote.data.totalVnd);
  const couponCandidates = slot.useCoupon
    ? selectCouponCandidates(context.coupons, {
        grossAmountVnd,
        now: Date.now(),
        startIndex: slot.seq - 1,
      })
    : [];
  if (slot.useCoupon && couponCandidates.length === 0) {
    throw new Error("no eligible ACTIVE public coupon for quote total (run pnpm seed:api or add a coupon)");
  }
  const campaignCode = slot.useCampaign
    ? selectCampaignCode(context.campaigns, { now: Date.now(), startIndex: slot.seq - 1 })
    : null;
  const trials = slot.useCoupon ? couponCandidates : [null];
  let lastFailure = null;
  for (const couponCode of trials) {
    const body = {
      quoteId: quote.data.id,
      dealerId: pair.dealerId,
      idempotencyKey: slot.key,
      ...(couponCode ? { couponCode } : {}),
      ...(campaignCode ? { campaignCode } : {}),
      ...(referral ? { referralCode: referral } : {}),
      ...(tradeInRequestId ? { tradeInRequestId } : {}),
    };
    const response = await writeRequest("/orders", {
      method: "POST",
      token: customerToken,
      body,
    });
    if (ok(response) && response.data?.id) {
      if (couponCode) bumpCouponUsage(context.coupons, couponCode);
      return { order: response.data, couponCode, campaignCode };
    }
    const message = messageOf(response);
    if (slot.useCoupon && response.status === 400 && /coupon/i.test(message)) {
      lastFailure = response;
      continue;
    }
    throw new Error(`order ${response.status} ${message}`);
  }
  throw new Error(
    `order coupon failed ${lastFailure?.status ?? 400} ${messageOf(lastFailure)}`,
  );
}

async function allocateOrder(slot, order) {
  const adminOrder = await getAdminOrderById(order.id);
  const reservation = adminOrder.reservation;
  let vehicleUnitId = null;
  if (
    reservation?.vehicleUnitId &&
    (reservation.status === "HELD" || reservation.status === "CONVERTED") &&
    (!reservation.vehicleUnit || reservation.vehicleUnit.status === "RESERVED")
  ) {
    vehicleUnitId = reservation.vehicleUnitId;
  }
  if (!vehicleUnitId) {
    const trimId = adminOrder.quote?.config?.trimId;
    const trim = trimId ? TRIMMAP.get(trimId) : null;
    const modelId = trim?.modelId ?? null;
    const inventoryResponse = await api("/admin/inventory", { token: adminToken });
    const units = asArray(inventoryResponse.data).filter(
      (unit) =>
        unit.dealerId === order.dealerId &&
        unit.status === "IN_STOCK" &&
        (!modelId || unit.modelId === modelId),
    );
    units.sort((left, right) => String(left.id).localeCompare(String(right.id)));
    vehicleUnitId = units[0]?.id ?? null;
  }
  if (!vehicleUnitId) {
    throw new Error(
      `no reserved or IN_STOCK vehicle unit for dealer ${order.dealerId} (slot ${slot.seq})`,
    );
  }
  const response = await writeRequest(`/admin/orders/${order.id}/allocate`, {
    method: "POST",
    token: adminToken,
    body: { vehicleUnitId },
  });
  if (!ok(response)) throw new Error(`allocate ${response.status} ${messageOf(response)}`);
  return response.data;
}

let TRIMMAP = new Map();

async function ensureReferralReward(slot, orderId) {
  const listResponse = await api("/admin/referrals?limit=100", { token: adminToken });
  if (!ok(listResponse)) throw new Error(`admin referrals ${listResponse.status}`);
  let row = asArray(listResponse.data).find((entry) => entry.orderId === orderId);
  if (!row) {
    const qualified = await api("/admin/referrals?status=QUALIFIED&limit=100", { token: adminToken });
    row = ok(qualified)
      ? asArray(qualified.data).find((entry) => entry.orderId === orderId)
      : null;
  }
  if (!row) throw new Error(`referral for order ${orderId} not found`);
  if (row.status === "REWARDED") return "already";
  if (row.status !== "QUALIFIED") throw new Error(`referral status is ${row.status}, expected QUALIFIED`);
  const response = await writeRequest(`/admin/referrals/${row.id}/reward`, {
    method: "POST",
    token: adminToken,
    body: { fulfilmentRef: slot.key },
  });
  if (!ok(response)) throw new Error(`reward referral ${response.status} ${messageOf(response)}`);
  return "rewarded";
}

function statusSatisfied(slot, order) {
  if (!order) return false;
  if (slot.desiredStatus === "CANCELLED") return order.status === "CANCELLED";
  const rank = { PENDING_DEPOSIT: 1, DEPOSIT_PAID: 2, ALLOCATED: 3, DELIVERED: 4 };
  return (rank[order.status] ?? 0) >= (rank[slot.desiredStatus] ?? 0);
}

function expectedReferralStatus(slot) {
  if (slot.rewardReferral) return "REWARDED";
  if (slot.desiredStatus === "PENDING_DEPOSIT") return "PENDING";
  return "QUALIFIED";
}

function printPlan(context, plan, existingByKey) {
  const summary = summarizeOrderDetailPlan(plan);
  console.log(
    `catalog models=${context.modelById.size} dealers=${context.dealerById.size} ` +
      `stockUnits=${plan.stockUnits} coupons=${context.coupons.length} campaigns=${context.campaigns.length}`,
  );
  for (const slot of ORDER_DETAIL_SLOTS) {
    const existing = existingByKey.get(slot.key);
    if (existing) {
      console.log(
        `EXISTS ${slot.key} status=${existing.status} discount=${existing.discountVnd ?? "0"}`,
      );
    }
  }
  for (const entry of plan.missing) {
    const { slot, pair } = entry;
    const parts = [
      `PLAN ${slot.key}`,
      `customer=${slot.customerEmail}`,
      `status=${slot.desiredStatus}`,
      `payment=${expectedPaymentStatus(slot)}`,
      pair ? `dealer=${pair.dealerName || pair.dealerId}` : "dealer=NONE",
      pair ? `vehicle=${pair.modelName}/${pair.trimName}` : "vehicle=NONE",
      slot.useCoupon ? "coupon=yes" : null,
      slot.useCampaign ? "campaign=yes" : null,
      slot.useReferral ? "referral=yes" : null,
      slot.useTradeIn ? "tradein=yes" : null,
      slot.refundOutcome ? `refund=${slot.refundOutcome}` : null,
    ].filter(Boolean);
    console.log(parts.join(" "));
  }
  console.log(
    `PLAN total=${summary.total} existing=${summary.existing} missing=${summary.missing} ` +
      `shortfall=${summary.shortfall} coupons=${summary.coupons} campaigns=${summary.campaigns} ` +
      `referrals=${summary.referrals} tradeIns=${summary.tradeIns} refunds=${summary.refunds} ` +
      `statuses=${JSON.stringify(summary.statuses)} payments=${JSON.stringify(summary.paymentStatuses)}`,
  );
}

function hasUsablePublicCoupon(coupons) {
  return selectCouponCandidates(coupons, {
    grossAmountVnd: 10n ** 18n,
    now: Date.now(),
    startIndex: 0,
  }).length > 0;
}

async function runVerify(context, knownOrders) {
  const keys = ORDER_DETAIL_SLOTS.map((slot) => slot.key);
  const scan = knownOrders ?? await loadAdminOrdersByKeys(keys);
  const found = scan.byKey;

  const detailByKey = new Map();
  for (const slot of ORDER_DETAIL_SLOTS) {
    const order = found.get(slot.key);
    if (!order) continue;
    const detail = await getAdminOrderDetail(order.id);
    if (detail) detailByKey.set(slot.key, detail);
  }
  const detailAvailable = detailByKey.size;

  // Fallback coupon lookup for older APIs without GET /admin/orders/:id.
  const couponFallback = new Map();
  if (detailAvailable < found.size) {
    const dealerIds = [
      ...new Set(
        [...found.values()].map((order) => order.dealerId).filter(Boolean),
      ),
    ];
    for (const dealerId of dealerIds) {
      const response = await api(`/selling/orders?dealerId=${encodeURIComponent(dealerId)}`, {
        token: adminToken,
      });
      if (!ok(response)) continue;
      for (const row of asArray(response.data)) {
        if (isOwnOrderKey(row.idempotencyKey)) {
          couponFallback.set(row.id, row.couponRedemption?.coupon?.code ?? null);
        }
      }
    }
  }

  // Fallback referral/trade-in maps when detail is not exposed.
  let referralRows = [];
  let tradeInRows = [];
  if (detailAvailable < found.size) {
    const [refRes, tiRes] = await Promise.all([
      api("/admin/referrals?limit=100", { token: adminToken }),
      api("/admin/trade-in-requests?limit=100", { token: adminToken }),
    ]);
    if (ok(refRes)) referralRows = asArray(refRes.data);
    if (ok(tiRes)) tradeInRows = asArray(tiRes.data);
  }

  const stats = {
    found: 0,
    missing: 0,
    statusOk: 0,
    paymentOk: 0,
    refundOk: 0,
    discountOk: 0,
    couponOk: 0,
    campaignOk: 0,
    referralOk: 0,
    tradeInOk: 0,
    reservationOk: 0,
    deliveryOk: 0,
    paymentEventsOk: 0,
    ledgerOk: 0,
    auditOk: 0,
    expectedDiscounts: 0,
    expectedCoupons: 0,
    expectedCampaigns: 0,
    expectedReferrals: 0,
    expectedTradeIns: 0,
    expectedReservations: 0,
  };
  const mismatches = [];
  const mismatch = (scope, message) => {
    if (mismatches.length < 20) mismatches.push(`${scope}: ${message}`);
  };

  for (const slot of ORDER_DETAIL_SLOTS) {
    const order = found.get(slot.key);
    if (!order) {
      stats.missing += 1;
      mismatch(slot.key, "missing order");
      continue;
    }
    stats.found += 1;
    const detail = detailByKey.get(slot.key) ?? null;
    const merged = detail ?? {
      ...order,
      couponRedemption: couponFallback.has(order.id)
        ? { coupon: { code: couponFallback.get(order.id) } }
        : null,
      referral: referralRows.find((row) => row.orderId === order.id) ?? null,
      appliedTradeInRequest:
        tradeInRows.find((row) => row.appliedOrderId === order.id) ?? null,
    };

    if (merged.status === slot.desiredStatus) stats.statusOk += 1;
    else mismatch(slot.key, `status ${merged.status} != ${slot.desiredStatus}`);

    const expectedPayment = expectedPaymentStatus(slot);
    const paymentStatuses = (merged.payments ?? []).map((payment) => payment.status);
    if (paymentStatuses.includes(expectedPayment)) stats.paymentOk += 1;
    else mismatch(slot.key, `payment ${paymentStatuses.join(",") || "none"} != ${expectedPayment}`);

    const refunds = merged.refunds ?? [];
    const refundStatus = refunds[0]?.status ?? null;
    const refundOk = slot.refundOutcome
      ? refundStatus === slot.refundOutcome
      : refunds.length === 0;
    if (refundOk) stats.refundOk += 1;
    else mismatch(slot.key, `refund ${refundStatus ?? "none"} != ${slot.refundOutcome ?? "none"}`);

    if (slot.useCoupon) {
      stats.expectedDiscounts += 1;
      if (parseVnd(merged.discountVnd) > 0n) stats.discountOk += 1;
      else mismatch(slot.key, "discountVnd is 0");
      if (slot.desiredStatus !== "CANCELLED") {
        stats.expectedCoupons += 1;
        const couponCode = merged.couponRedemption?.coupon?.code ?? null;
        if (couponCode) stats.couponOk += 1;
        else mismatch(slot.key, "missing couponRedemption");
      }
    }

    if (slot.useCampaign) {
      stats.expectedCampaigns += 1;
      if (merged.campaignCode) stats.campaignOk += 1;
      else mismatch(slot.key, "missing campaignCode");
    }

    if (slot.useReferral) {
      stats.expectedReferrals += 1;
      const codeOk = isValidReferralCode(merged.referralCode);
      const expected = expectedReferralStatus(slot);
      const actual = merged.referral?.status ?? null;
      if (codeOk && actual === expected) stats.referralOk += 1;
      else mismatch(slot.key, `referral ${actual ?? "none"} != ${expected}`);
    }

    if (slot.useTradeIn) {
      stats.expectedTradeIns += 1;
      const credit = parseVnd(merged.tradeInCreditVnd);
      const tradeIn = merged.appliedTradeInRequest ?? merged.tradeInRequest;
      const okTradeIn =
        credit > 0n &&
        merged.tradeInRequestId &&
        tradeIn?.status === "ACCEPTED" &&
        tradeIn?.appliedOrderId === merged.id;
      if (okTradeIn) stats.tradeInOk += 1;
      else mismatch(slot.key, "trade-in credit/request not applied");
    }

    {
      stats.expectedReservations += 1;
      const reservation = merged.reservation;
      if (slot.desiredStatus === "CANCELLED") {
        // The released unit may legitimately be re-reserved by a newer order,
        // so only the reservation state is asserted here.
        if (reservation?.status === "RELEASED") {
          stats.reservationOk += 1;
        } else {
          mismatch(slot.key, `reservation ${reservation?.status ?? "none"} != RELEASED`);
        }
      } else if (slot.desiredStatus === "PENDING_DEPOSIT" || slot.desiredStatus === "DEPOSIT_PAID") {
        if (reservation?.status === "HELD") stats.reservationOk += 1;
        else mismatch(slot.key, `reservation ${reservation?.status ?? "none"} != HELD`);
      } else if (slot.desiredStatus === "ALLOCATED") {
        const unitStatus = reservation?.vehicleUnit?.status;
        if (reservation?.status === "CONVERTED" && unitStatus === "ALLOCATED") {
          stats.reservationOk += 1;
        } else {
          mismatch(
            slot.key,
            `reservation ${reservation?.status ?? "none"}/${unitStatus ?? "none"} != CONVERTED/ALLOCATED`,
          );
        }
      } else {
        const unitStatus = reservation?.vehicleUnit?.status;
        if (reservation?.status === "CONVERTED" && unitStatus === "SOLD") {
          stats.reservationOk += 1;
          stats.deliveryOk += 1;
        } else {
          mismatch(
            slot.key,
            `reservation ${reservation?.status ?? "none"}/${unitStatus ?? "none"} != CONVERTED/SOLD`,
          );
        }
      }
    }

    if (detail) {
      const expectsPaymentEvent = !["NONE", "CANCEL_BEFORE_PAY"].includes(slot.paymentPlan);
      if (expectsPaymentEvent) {
        const events = (detail.payments ?? []).reduce(
          (sum, payment) => sum + (payment.events?.length ?? 0),
          0,
        );
        if (events > 0) stats.paymentEventsOk += 1;
        else mismatch(slot.key, "payment event trail is empty");
      }
      // Late capture never reached DEPOSIT_PAID, so no commission accrual exists.
      const expectsLedger = ["PAY", "CANCEL_AFTER_PAY"].includes(slot.paymentPlan);
      if (expectsLedger) {
        const ledgerCount = detail.ledgerEntries?.length ?? 0;
        if (ledgerCount > 0) stats.ledgerOk += 1;
        else mismatch(slot.key, "ledger entries missing");
      }
      const auditActions = new Set((detail.auditLogs ?? []).map((row) => row.action));
      if (auditActions.has("ORDER_CREATED")) stats.auditOk += 1;
      else mismatch(slot.key, "ORDER_CREATED audit missing");
    }
  }

  console.log(
    `VERIFY found=${stats.found}/${ORDER_DETAIL_SLOTS.length} missing=${stats.missing} ` +
      `scanned=${scan.scanned} detailEndpoint=${detailAvailable}/${stats.found}`,
  );
  const expectedDelivered = ORDER_DETAIL_SLOTS.filter(
    (slot) => slot.desiredStatus === "DELIVERED",
  ).length;
  console.log(
    `  lifecycle status=${stats.statusOk}/${stats.found} payment=${stats.paymentOk}/${stats.found} ` +
      `refund=${stats.refundOk}/${stats.found} reservation=${stats.reservationOk}/${stats.expectedReservations} ` +
      `delivery=${stats.deliveryOk}/${expectedDelivered}`,
  );
  console.log(
    `  discount=${stats.discountOk}/${stats.expectedDiscounts} couponRedemption=${stats.couponOk}/${stats.expectedCoupons} ` +
      `campaign=${stats.campaignOk}/${stats.expectedCampaigns} referral=${stats.referralOk}/${stats.expectedReferrals} ` +
      `tradeIn=${stats.tradeInOk}/${stats.expectedTradeIns}`,
  );
  if (detailAvailable > 0) {
    console.log(
      `  paymentEvents=${stats.paymentEventsOk} ledger=${stats.ledgerOk} audit=${stats.auditOk}`,
    );
  }
  if (mismatches.length > 0) {
    console.log("  mismatches:");
    for (const line of mismatches) console.log(`    ${line}`);
  }
  return { stats, mismatches, scan };
}

async function runMutations(context, plan, existingByKey) {
  const pairByKey = new Map(
    plan.missing.filter((entry) => entry.pair).map((entry) => [entry.slot.key, entry.pair]),
  );
  for (const slot of ORDER_DETAIL_SLOTS) {
    const known = existingByKey.get(slot.key) ?? null;
    if (known && progressSteps(slot, known).length === 0) {
      if (slot.rewardReferral) {
        try {
          const rewardResult = await ensureReferralReward(slot, known.id);
          if (rewardResult === "rewarded") {
            counters.rewards += 1;
            note(`REWARD ${slot.key} referral`);
          }
        } catch (error) {
          fail(slot.key, error.message);
        }
      }
      counters.skipped += 1;
      note(`SKIP  ${slot.key} status=${known.status}`);
      continue;
    }
    try {
      const customer = await ensureCustomer(slot.customerEmail, slot.customerName);
      let order = await fetchOwnOrder(customer.token, slot.key);
      let iteration = 0;
      while (iteration < 30) {
        iteration += 1;
        const steps = progressSteps(slot, order);
        if (steps.length === 0) break;
        const step = steps[0];
        if (step === "CREATE") {
          const pair = pairByKey.get(slot.key);
          if (!pair) throw new Error("no stock pair assigned; rerun planning after adding stock");
          const created = await createOrderForSlot(slot, pair, customer.token, context);
          counters.created += 1;
          order = await refreshOrder(customer.token, slot.key);
          note(
            `CREATE ${slot.key} id=${order.id} dealer=${pair.dealerName || pair.dealerId} ` +
              `model=${pair.modelName}/${pair.trimName} amount=${order.amountVnd} ` +
              `discount=${order.discountVnd} coupon=${created.couponCode ?? "-"} ` +
              `campaign=${created.campaignCode ?? "-"}`,
          );
          continue;
        }
        if (step === "PAY") {
          const payment = (order.payments ?? []).find((row) => row.status === "CREATED") ??
            (order.payments ?? [])[0];
          if (!payment?.id) throw new Error("order has no payment row");
          const response = await writeRequest(`/payments/${payment.id}/mock-pay`, {
            method: "POST",
            token: customer.token,
          });
          if (!ok(response)) throw new Error(`mock-pay ${response.status} ${messageOf(response)}`);
          counters.paid += 1;
          order = await refreshOrder(customer.token, slot.key);
          note(`PAY   ${slot.key} payment=${payment.id} orderStatus=${order.status}`);
          continue;
        }
        if (step === "CANCEL") {
          const response = await writeRequest(`/orders/${order.id}/cancel`, {
            method: "POST",
            token: customer.token,
            body: { reason: slot.cancelReason ?? "Hủy đơn demo seed chi tiết." },
          });
          if (!ok(response)) throw new Error(`cancel ${response.status} ${messageOf(response)}`);
          counters.cancelled += 1;
          order = await refreshOrder(customer.token, slot.key);
          note(`CANCEL ${slot.key} refund=${order.refunds?.[0]?.status ?? "none"}`);
          continue;
        }
        if (step === "LATE_PAY") {
          const payment = (order.payments ?? []).find((row) => row.status === "CREATED");
          if (!payment?.id) throw new Error("late-capture payment (CREATED) not found");
          const response = await writeRequest(`/payments/${payment.id}/mock-pay`, {
            method: "POST",
            token: customer.token,
          });
          if (!ok(response)) throw new Error(`late mock-pay ${response.status} ${messageOf(response)}`);
          counters.lateCaptured += 1;
          order = await refreshOrder(customer.token, slot.key);
          note(
            `LATE  ${slot.key} payment=${payment.id} refund=${
              order.refunds?.[0]?.status ?? "none"
            }`,
          );
          continue;
        }
        if (step === "ALLOCATE") {
          const response = await allocateOrder(slot, order);
          counters.allocated += 1;
          order = await refreshOrder(customer.token, slot.key);
          const vin = response?.reservation?.vehicleUnit?.vin ?? order.status;
          note(`ALLOCATE ${slot.key} unitVin=${vin}`);
          continue;
        }
        if (step === "DELIVER") {
          const response = await writeRequest(
            `/selling/orders/${order.id}/deliver?dealerId=${encodeURIComponent(order.dealerId)}`,
            {
              method: "POST",
              token: adminToken,
              body: { note: slot.deliverNote ?? "Bàn giao xe demo seed chi tiết." },
            },
          );
          if (!ok(response)) throw new Error(`deliver ${response.status} ${messageOf(response)}`);
          counters.delivered += 1;
          order = await refreshOrder(customer.token, slot.key);
          note(`DELIVER ${slot.key} orderStatus=${order.status}`);
          continue;
        }
        if (step === "APPROVE_REFUND" || step === "REJECT_REFUND") {
          const refund = (order.refunds ?? [])[0];
          if (!refund?.id) throw new Error("refund request not found on order");
          const action = step === "APPROVE_REFUND" ? "approve" : "reject";
          const response = await writeRequest(`/admin/refunds/${refund.id}/${action}`, {
            method: "POST",
            token: adminToken,
            body: {
              note:
                action === "approve"
                  ? "Seed detail: duyệt hoàn cọc demo."
                  : "Seed detail: từ chối hoàn cọc demo.",
            },
          });
          if (!ok(response)) throw new Error(`refund ${action} ${response.status} ${messageOf(response)}`);
          if (action === "approve") counters.refundApproved += 1;
          else counters.refundRejected += 1;
          order = await refreshOrder(customer.token, slot.key);
          note(`REFUND ${action.toUpperCase()} ${slot.key} refund=${refund.id} status=${response.data?.status}`);
          continue;
        }
        throw new Error(`unknown step ${step}`);
      }
      if (iteration >= 30) throw new Error("transition loop exceeded 30 steps");
      if (!statusSatisfied(slot, order)) {
        throw new Error(`final status ${order?.status ?? "none"} does not satisfy ${slot.desiredStatus}`);
      }
      if (slot.rewardReferral) {
        const rewardResult = await ensureReferralReward(slot, order.id);
        if (rewardResult === "rewarded") {
          counters.rewards += 1;
          note(`REWARD ${slot.key} referral reward`);
        }
      }
    } catch (error) {
      fail(slot.key, error instanceof Error ? error.message : String(error));
    }
  }
}

async function main() {
  console.log(
    `target ${API} dryRun=${DRY} verify=${VERIFY} delay=${DELAY_MS}ms loginDelay=${LOGIN_DELAY_MS}ms ` +
      `slots=${ORDER_DETAIL_SLOTS.length} local=${isLocalTarget}`,
  );
  if (usedEnvFiles.length > 0) {
    console.log(
      `env file ${usedEnvFiles
        .map((entry) => `${entry.file} (${entry.keys} SEED_ keys)`)
        .join(", ")}`,
    );
  } else {
    console.log("env file none (values came from the shell)");
  }
  console.log(`login ok role=${adminLogin.user.role}`);

  const context = await loadReferenceData();
  TRIMMAP = context.trimById;

  const keys = ORDER_DETAIL_SLOTS.map((slot) => slot.key);
  const scan = await loadAdminOrdersByKeys(keys);
  const existingByKey = scan.byKey;
  const plan = buildOrderDetailPlan({
    existingKeys: [...existingByKey.keys()],
    stockPairs: context.stockPairs,
  });

  if (VERIFY) {
    const result = await runVerify(context, scan);
    if (result.stats.found < ORDER_DETAIL_SLOTS.length || result.mismatches.length > 0) {
      process.exitCode = 1;
    }
    return;
  }

  printPlan(context, plan, existingByKey);

  if (plan.missing.some((entry) => entry.slot.useCoupon) && !hasUsablePublicCoupon(context.coupons)) {
    console.error(
      "No active public coupon is currently usable. Run `pnpm seed:api` first or add an active public coupon.",
    );
    process.exit(1);
  }
  if (plan.shortfall.length > 0) {
    const available = context.inventory.filter((unit) => unit.status === "IN_STOCK").length;
    console.error(
      `Not enough IN_STOCK units for ${plan.missing.length} missing orders ` +
        `(shortfall ${plan.shortfall.length}, available ${available}). ` +
        "Run `pnpm seed:api --scale=2` or free stock first.",
    );
    process.exit(1);
  }

  if (DRY) {
    console.log(
      `PLAN  ${plan.missingCount} orders still needed, ${plan.existingCount} already exist; no writes`,
    );
    return;
  }

  await runMutations(context, plan, existingByKey);

  console.log("SUMMARY");
  console.log(`  orders created:      ${counters.created}`);
  console.log(`  slots skipped:       ${counters.skipped}`);
  console.log(`  payments succeeded:  ${counters.paid}`);
  console.log(`  late captures:       ${counters.lateCaptured}`);
  console.log(`  cancellations:       ${counters.cancelled}`);
  console.log(`  allocations:         ${counters.allocated}`);
  console.log(`  deliveries:          ${counters.delivered}`);
  console.log(`  refunds approved:    ${counters.refundApproved}`);
  console.log(`  refunds rejected:    ${counters.refundRejected}`);
  console.log(`  referral rewards:    ${counters.rewards}`);
  console.log(`  write requests:      ${counters.writes}`);
  console.log(`  failed:              ${counters.failed}`);
  if (failures.length > 0) {
    for (const line of failures) console.log(`  FAIL ${line}`);
  }

  const freshScan = await loadAdminOrdersByKeys(keys);
  const verifyResult = await runVerify(context, freshScan);
  if (counters.failed > 0 || verifyResult.stats.missing > 0 || verifyResult.mismatches.length > 0) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? (error.stack ?? error.message) : String(error));
  process.exit(1);
});
