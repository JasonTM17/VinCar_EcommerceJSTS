#!/usr/bin/env node
/**
 * Adds demo customers and paid orders by driving the real checkout flow:
 * register -> POST /quotes -> POST /orders -> POST /payments/:id/mock-pay.
 *
 * Orders are never written row-by-row into the database: the service layer
 * computes the quote, the 10% deposit, the commission, the ledger accrual,
 * the inventory reservation and the payment event, so every money invariant
 * the audit cares about stays intact.
 *
 * Configuration comes from the same env files as the API seeder (only SEED_*
 * keys are read; nothing is printed except counts):
 *   SEED_API_URL                 default http://localhost:4000/api/v1
 *   SEED_ADMIN_EMAIL/PASSWORD    admin login, used to read real stock per dealer
 *   SEED_ORDERS_CUSTOMERS        default 20
 *   SEED_ORDERS_PER_CUSTOMER     default 3
 *   SEED_ORDERS_DRY_RUN=true     print the plan, write nothing
 *   SEED_CUSTOMER_PASSWORD       demo customer password (default SeedDemo123!)
 *
 * Idempotency: customers are fixed emails and every order carries the key
 * `seedorder-c<i>-k<k>`, so a rerun skips customers that already have their
 * orders instead of creating new quotes.
 *
 * Usage: pnpm seed:orders [--dry-run] [--customers=N] [--orders-per-customer=N]
 */
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadSeedEnvFiles } from "./lib/seed-env.mjs";
import { createApiClient, ok } from "./lib/seed-http.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const USAGE = `seed-production-orders - demo orders through the real checkout flow

  --dry-run                 print the plan, write nothing
  --customers=N             number of demo customers (default 20)
  --orders-per-customer=N   orders per customer (default 3)
  --api=URL                 override SEED_API_URL
  --env-file=PATH           read SEED_* keys from PATH
  -h, --help                show this help`;

function parseArgs(argv) {
  const options = { dryRun: false, help: false, customers: null, perCustomer: null, api: null, envFile: null, unknown: [] };
  for (const raw of argv) {
    const arg = raw.trim();
    if (arg === "--dry-run") options.dryRun = true;
    else if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg.startsWith("--customers=")) options.customers = Number(arg.slice("--customers=".length));
    else if (arg.startsWith("--orders-per-customer=")) options.perCustomer = Number(arg.slice("--orders-per-customer=".length));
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
const CUSTOMERS = Math.min(60, Math.max(1, Number(argv.customers ?? process.env.SEED_ORDERS_CUSTOMERS ?? 20) || 20));
const PER_CUSTOMER = Math.min(5, Math.max(1, Number(argv.perCustomer ?? process.env.SEED_ORDERS_PER_CUSTOMER ?? 3) || 3));
const CUSTOMER_PASSWORD = process.env.SEED_ORDERS_CUSTOMER_PASSWORD ?? process.env.SEED_CUSTOMER_PASSWORD ?? "SeedDemo123!";
const isLocalTarget = /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(API);
const LOGIN_DELAY_MS = Number(process.env.SEED_LOGIN_DELAY_MS ?? (isLocalTarget ? 0 : 1_100));
const sleep = (ms) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
const DRY = argv.dryRun || process.env.SEED_ORDERS_DRY_RUN === "true";

const api = createApiClient({
  baseUrl: API,
  timeoutMs: Number(process.env.SEED_HTTP_TIMEOUT_MS ?? 45_000),
  retries: Number(process.env.SEED_HTTP_RETRIES ?? 3),
});

const NAMES = [
  "Nguyễn Minh Anh",
  "Trần Quốc Bảo",
  "Lê Thu Hà",
  "Phạm Đức Huy",
  "Hoàng Mai Linh",
  "Vũ Tấn Phát",
  "Đặng Khánh Ly",
  "Bùi Trung Kiên",
  "Đỗ Ngọc Diệp",
  "Ngô Văn Lộc",
  "Trịnh Hải Yến",
  "Lý Gia Bảo",
  "Phan Thanh Tùng",
  "Đinh Thu Trang",
  "Tạ Hoài Nam",
  "Hồ Quỳnh Như",
  "Dương Anh Dũng",
  "Mai Phương Thảo",
  "Cao Xuân Trường",
  "Lâm Bích Ngọc",
];

const counters = { orders: 0, skippedOrders: 0, customersNew: 0, customersReused: 0, failed: 0 };
const failures = [];

function note(message) {
  console.log(message);
}

async function loginAs(email, password) {
  const response = await api("/auth/login", { method: "POST", body: { email, password } });
  if (ok(response) && response.data?.token) return { token: response.data.token, user: response.data.user };
  return { status: response.status, message: response.data?.message };
}

async function fail(scope, message) {
  counters.failed += 1;
  failures.push(`${scope}: ${message}`);
  console.log(`FAIL  ${scope}: ${message}`);
}

async function main() {
  console.log(`target ${API} dryRun=${DRY} customers=${CUSTOMERS} perCustomer=${PER_CUSTOMER}`);
  if (usedEnvFiles.length > 0) {
    console.log(`env file ${usedEnvFiles.map((entry) => `${entry.file} (${entry.keys} SEED_ keys)`).join(", ")}`);
  } else {
    console.log("env file none (values came from the shell)");
  }

  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
    console.error("SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD are required to read real dealer stock.");
    process.exit(2);
  }

  const admin = await loginAs(ADMIN_EMAIL, ADMIN_PASSWORD);
  if (!admin.token) {
    console.error(`admin login failed ${admin.status}${admin.message ? `: ${admin.message}` : ""}`);
    process.exit(1);
  }
  if (admin.user?.role !== "ADMIN") {
    console.error(`admin login role is ${admin.user?.role}, ADMIN required`);
    process.exit(1);
  }

  const catalog = await api("/vehicles?limit=100");
  const models = Array.isArray(catalog.data?.data) ? catalog.data.data : [];
  const dealersResponse = await api("/dealers");
  const dealers = Array.isArray(dealersResponse.data) ? dealersResponse.data : [];
  const inventoryResponse = await api("/admin/inventory", { token: admin.token });
  const inventory = Array.isArray(inventoryResponse.data) ? inventoryResponse.data : [];

  const modelById = new Map(models.map((model) => [model.id, model]));
  const dealerById = new Map(dealers.map((dealer) => [dealer.id, dealer]));
  const stock = new Map();
  for (const unit of inventory) {
    if (unit.status !== "IN_STOCK") continue;
    if (!modelById.has(unit.modelId) || !dealerById.has(unit.dealerId)) continue;
    const key = `${unit.dealerId}|${unit.modelId}`;
    stock.set(key, (stock.get(key) ?? 0) + 1);
  }
  const pairs = [...stock.entries()]
    .map(([key, count]) => {
      const [dealerId, modelId] = key.split("|");
      return { dealerId, modelId, count, trimId: modelById.get(modelId)?.trims?.[0]?.id };
    })
    .filter((pair) => pair.trimId && dealerById.has(pair.dealerId))
    .sort((a, b) => b.count - a.count || a.dealerId.localeCompare(b.dealerId));

  const availableStock = pairs.reduce((sum, pair) => sum + pair.count, 0);
  console.log(`catalog models=${models.length} dealers=${dealers.length} stockUnits=${availableStock} pairs=${pairs.length}`);

  // Pass 1 - what each customer still needs. Existing customers are checked
  // read-only, so a rerun whose customers are complete plans nothing instead
  // of tripping the stock guard, and a dry run stays accurate.
  const sessions = [];
  const deficits = [];
  let plannedTotal = 0;
  for (let index = 1; index <= CUSTOMERS; index++) {
    const email = `seed.customer.${String(index).padStart(2, "0")}@demo.lacviet.local`;
    const name = NAMES[(index - 1) % NAMES.length];
    if (index > 1 && LOGIN_DELAY_MS > 0) await sleep(LOGIN_DELAY_MS);
    const session = await loginAs(email, CUSTOMER_PASSWORD);
    if (!session.token) {
      sessions.push({ email, name, token: null, have: 0 });
      deficits.push(PER_CUSTOMER);
      plannedTotal += PER_CUSTOMER;
      continue;
    }
    const orders = await api("/orders", { token: session.token });
    if (!ok(orders)) {
      fail(email, `list orders ${orders.status}`);
      sessions.push({ email, name, token: session.token, have: null });
      deficits.push(-1);
      continue;
    }
    const have = Array.isArray(orders.data) ? orders.data.length : 0;
    const need = Math.max(0, PER_CUSTOMER - have);
    sessions.push({ email, name, token: session.token, have });
    deficits.push(need);
    plannedTotal += need;
  }

  if (availableStock < plannedTotal) {
    console.error(
      `Not enough IN_STOCK units: need ${plannedTotal}, found ${availableStock}. Run \`pnpm seed:api\` with a larger unit target first.`,
    );
    process.exit(1);
  }

  // Plan the dealer/model assignment up front so a dry run shows exactly what
  // a real run would create and the stock per pair is consumed in order.
  const remaining = new Map(pairs.map((pair) => [`${pair.dealerId}|${pair.modelId}`, pair.count]));
  const plan = [];
  for (let index = 0; index < plannedTotal; index++) {
    let assigned = null;
    for (const pair of pairs) {
      const key = `${pair.dealerId}|${pair.modelId}`;
      if ((remaining.get(key) ?? 0) > 0) {
        assigned = pair;
        remaining.set(key, remaining.get(key) - 1);
        break;
      }
    }
    if (!assigned) break;
    plan.push(assigned);
  }
  const usedPairs = pairs.filter((pair) => remaining.get(`${pair.dealerId}|${pair.modelId}`) < pair.count).length;
  console.log(`plan ${plan.length} orders across ${usedPairs} dealer/model pairs`);

  if (DRY) {
    console.log(`PLAN  ${plannedTotal} orders still needed for ${CUSTOMERS} customers, no writes`);
    return;
  }

  let cursor = 0;
  for (let index = 1; index <= CUSTOMERS; index++) {
    const need = deficits[index - 1];
    const customer = sessions[index - 1];
    if (need < 0) {
      note(`SKIP  ${customer.email} order list failed during planning`);
      continue;
    }
    if (need === 0) {
      counters.skippedOrders += PER_CUSTOMER;
      note(`SKIP  ${customer.email} already has ${customer.have} orders`);
      continue;
    }
    if (!customer.token) {
      const registration = await api("/auth/register", {
        method: "POST",
        body: { email: customer.email, password: CUSTOMER_PASSWORD, name: customer.name },
      });
      if (!ok(registration) || !registration.data?.token) {
        fail(customer.email, `register ${registration.status} ${String(registration.data?.message ?? "").slice(0, 80)}`);
        continue;
      }
      customer.token = registration.data.token;
      counters.customersNew += 1;
    } else {
      counters.customersReused += 1;
    }
    let have = customer.have;
    while (have < PER_CUSTOMER && cursor < plan.length) {
      const slot = plan[cursor];
      cursor += 1;
      const dealer = dealerById.get(slot.dealerId);
      const key = `seedorder-c${String(index).padStart(2, "0")}-k${have + 1}`;

      const quote = await api("/quotes", {
        method: "POST",
        token: customer.token,
        body: { trimId: slot.trimId, province: dealer.province },
      });
      // Pricing resolves on-road fees by province; a province outside the fee
      // table answers 400, so a quote falls back to the national default row.
      const fallback =
        ok(quote) || quote.status !== 400 || dealer.province === "Ho Chi Minh"
          ? quote
          : await api("/quotes", {
              method: "POST",
              token: customer.token,
              body: { trimId: slot.trimId, province: "Ho Chi Minh" },
            });
      if (!ok(fallback) || !fallback.data?.id) {
        fail(`${customer.email} ${key}`, `quote ${fallback.status} ${String(fallback.data?.message ?? "").slice(0, 90)}`);
        break;
      }

      const order = await api("/orders", {
        method: "POST",
        token: customer.token,
        body: { quoteId: fallback.data.id, dealerId: slot.dealerId, idempotencyKey: key },
      });
      if (!ok(order) || !order.data?.id) {
        fail(`${customer.email} ${key}`, `order ${order.status} ${String(order.data?.message ?? "").slice(0, 90)}`);
        break;
      }

      const payment = order.data.payments?.[0];
      if (!payment?.id) {
        fail(`${customer.email} ${key}`, "order has no payment row");
        break;
      }
      const paid = await api(`/payments/${payment.id}/mock-pay`, { method: "POST", token: customer.token });
      if (!ok(paid)) {
        fail(`${customer.email} ${key}`, `mock-pay ${paid.status} ${String(paid.data?.message ?? "").slice(0, 90)}`);
        break;
      }

      counters.orders += 1;
      have += 1;
      console.log(
        `CREATE order ${key} ${dealer.name} ${order.data.amountVnd} VND deposit=${order.data.depositVnd} status=${paid.data?.orderStatus ?? "?"}`,
      );
    }
  }

  const adminOrders = await api("/admin/orders", { token: admin.token });
  const recent = Array.isArray(adminOrders.data) ? adminOrders.data : [];
  const seeded = recent.filter((order) => String(order.idempotencyKey ?? "").startsWith("seedorder-"));
  const revenue = seeded.reduce((sum, order) => sum + BigInt(order.amountVnd ?? 0), 0n);
  const paidCount = seeded.filter((order) => order.status === "DEPOSIT_PAID").length;

  console.log("SUMMARY");
  console.log(`  orders created:      ${counters.orders}`);
  console.log(`  customers new:       ${counters.customersNew}`);
  console.log(`  customers reused:    ${counters.customersReused}`);
  console.log(`  failed:              ${counters.failed}`);
  console.log("VERIFY (admin /admin/orders, newest first, take 100)");
  console.log(`  seeded orders:       ${seeded.length}`);
  console.log(`  deposit paid:        ${paidCount}/${seeded.length}`);
  console.log(`  seeded revenue:      ${revenue} VND`);
  if (failures.length > 0) {
    console.log(`  first failure:       ${failures[0]}`);
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? (error.stack ?? error.message) : String(error));
  process.exit(1);
});
