/**
 * Pure helpers shared by the deep-insights acceptance scripts and their
 * self-tests. No network, filesystem or browser access here.
 */

export const ORDER_STATUSES = ["PENDING_DEPOSIT", "DEPOSIT_PAID", "ALLOCATED", "DELIVERED", "CANCELLED"];
export const ORDER_SORTS = [
  "createdAt_desc",
  "createdAt_asc",
  "amount_desc",
  "amount_asc",
  "deposit_desc",
  "deposit_asc",
];

export function isLoopback(url) {
  try {
    const host = new URL(url).hostname;
    return host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]";
  } catch {
    return false;
  }
}

export function isMoneyString(value) {
  return typeof value === "string" && /^-?\d+$/.test(value);
}

export function isNonNegativeMoneyString(value) {
  return typeof value === "string" && /^\d+$/.test(value);
}

export function isFiniteNumberOrNull(value) {
  return value === null || (typeof value === "number" && Number.isFinite(value));
}

export function isValidOrderStatus(status) {
  return typeof status === "string" && ORDER_STATUSES.includes(status);
}

export function isValidOrderSort(sort) {
  return typeof sort === "string" && ORDER_SORTS.includes(sort);
}

export function sumStatusCounts(byStatus) {
  if (!Array.isArray(byStatus)) return null;
  let total = 0;
  for (const row of byStatus) {
    if (!row || typeof row.status !== "string" || !Number.isInteger(row.count) || row.count < 0) return null;
    total += row.count;
  }
  return total;
}

export function statusCount(byStatus, status) {
  if (!Array.isArray(byStatus)) return 0;
  return byStatus
    .filter((row) => row && row.status === status && Number.isInteger(row.count))
    .reduce((sum, row) => sum + row.count, 0);
}

/** Exact decimal-string sum; returns null when any input is not an integer string. */
export function sumMoneyStrings(values) {
  let total = 0n;
  for (const value of values) {
    if (typeof value !== "string" || !/^-?\d+$/.test(value)) return null;
    total += BigInt(value);
  }
  return total.toString();
}

export function ordersMatchFilterShape(orders, filters = {}) {
  if (!Array.isArray(orders)) return false;
  return orders.every((order) => {
    if (!order || typeof order.id !== "string") return false;
    if (filters.status && order.status !== filters.status) return false;
    if (filters.dealerId) {
      const dealer = order.dealerId ?? order.dealer?.id;
      if (dealer !== filters.dealerId) return false;
    }
    if (filters.from || filters.to) {
      const created = Date.parse(order.createdAt);
      if (!Number.isFinite(created)) return false;
      if (filters.from && created < Date.parse(filters.from)) return false;
      if (filters.to && created > Date.parse(filters.to)) return false;
    }
    return true;
  });
}

/**
 * Checks the `/admin/orders/summary` contract and the internal consistency
 * between `total` and `byStatus` counts. Returns an array of human-readable
 * issues (empty means valid).
 */
export function checkOrderSummaryShape(summary) {
  const issues = [];
  if (!summary || typeof summary !== "object" || Array.isArray(summary)) return ["summary is not an object"];
  if (!Number.isInteger(summary.total) || summary.total < 0) issues.push("total must be a non-negative integer");
  if (typeof summary.scoped !== "boolean") issues.push("scoped must be boolean");
  for (const key of ["gmvVnd", "depositVnd", "discountVnd"]) {
    if (!isNonNegativeMoneyString(summary[key])) issues.push(`${key} must be a decimal money string`);
  }
  if (!Array.isArray(summary.byStatus)) {
    issues.push("byStatus must be an array");
  } else {
    for (const row of summary.byStatus) {
      if (!row || !isValidOrderStatus(row.status)) issues.push(`invalid byStatus.status ${row?.status}`);
      if (!row || !Number.isInteger(row.count) || row.count < 0) issues.push("byStatus.count must be integer");
    }
    const counted = sumStatusCounts(summary.byStatus);
    if (counted === null) issues.push("byStatus rows are malformed");
    else if (counted !== summary.total) issues.push(`byStatus sum ${counted} != total ${summary.total}`);
  }
  return issues;
}

/**
 * Validates the additive fields of `/admin/analytics/series`:
 * per-day `revenueVnd` strings, `previousPeriod` and `deltaPct`.
 */
export function checkSeriesShape(payload) {
  const issues = [];
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return ["series payload is not an object"];
  const { days, series, previousPeriod, deltaPct, definitions } = payload;
  if (!Number.isInteger(days) || days < 1 || days > 90) issues.push("days must be an integer 1..90");
  if (!Array.isArray(series) || series.length !== days) issues.push("series length must equal days");
  if (Array.isArray(series)) {
    for (const point of series) {
      if (!point || typeof point !== "object") {
        issues.push("series point must be object");
        continue;
      }
      if (typeof point.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(point.date)) issues.push("series date invalid");
      if (!Number.isInteger(point.orders) || point.orders < 0) issues.push("series orders invalid");
      for (const key of ["revenueVnd", "discountsVnd", "depositsVnd", "refundsVnd"]) {
        if (!isNonNegativeMoneyString(point[key])) issues.push(`series ${key} must be decimal string`);
      }
    }
  }
  if (!previousPeriod || typeof previousPeriod !== "object") {
    issues.push("previousPeriod must be an object");
  } else {
    for (const key of ["from", "to"]) {
      if (typeof previousPeriod[key] !== "string" || Number.isNaN(Date.parse(previousPeriod[key]))) {
        issues.push(`previousPeriod.${key} must be ISO date`);
      }
    }
    if (!Number.isInteger(previousPeriod.orderCount) || previousPeriod.orderCount < 0) {
      issues.push("previousPeriod.orderCount invalid");
    }
    if (!Number.isInteger(previousPeriod.newCustomers) || previousPeriod.newCustomers < 0) {
      issues.push("previousPeriod.newCustomers invalid");
    }
    for (const key of ["revenueVnd", "depositsVnd"]) {
      if (!isNonNegativeMoneyString(previousPeriod[key])) {
        issues.push(`previousPeriod.${key} must be decimal string`);
      }
    }
  }
  if (!deltaPct || typeof deltaPct !== "object") {
    issues.push("deltaPct must be an object");
  } else {
    for (const key of ["orderCount", "revenueVnd", "depositsVnd", "newCustomers"]) {
      if (!isFiniteNumberOrNull(deltaPct[key])) issues.push(`deltaPct.${key} must be number or null`);
    }
  }
  if (!definitions || typeof definitions !== "object") {
    issues.push("definitions must be an object");
  } else {
    for (const key of ["previousPeriod", "deltaPct"]) {
      if (typeof definitions[key] !== "string" || definitions[key].length === 0) {
        issues.push(`definitions.${key} missing`);
      }
    }
  }
  if (previousPeriod && typeof previousPeriod.to === "string" && typeof payload.from === "string") {
    if (Date.parse(previousPeriod.to) !== Date.parse(payload.from)) {
      issues.push("previousPeriod.to must equal series from");
    }
  }
  if (previousPeriod && Number.isInteger(days)) {
    const span = Date.parse(previousPeriod.to) - Date.parse(previousPeriod.from);
    if (span !== days * 86_400_000) issues.push("previousPeriod must be an equal-length window");
  }
  return issues;
}

/** Recursively finds a forbidden key (e.g. passwordHash) in a JSON value. */
export function findForbiddenKey(value, forbidden = ["passwordHash"], depth = 0) {
  if (depth > 30 || value === null || typeof value !== "object") return null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const hit = findForbiddenKey(item, forbidden, depth + 1);
      if (hit) return hit;
    }
    return null;
  }
  for (const key of Object.keys(value)) {
    if (forbidden.includes(key)) return key;
    const hit = findForbiddenKey(value[key], forbidden, depth + 1);
    if (hit) return hit;
  }
  return null;
}

export function parseFlagMap(rows) {
  const map = {};
  for (const row of Array.isArray(rows) ? rows : []) {
    if (row && typeof row.key === "string" && typeof row.enabled === "boolean") map[row.key] = row.enabled;
  }
  return map;
}

export function hasHorizontalOverflow(scrollWidth, innerWidth, tolerance = 2) {
  return !Number.isFinite(scrollWidth) || !Number.isFinite(innerWidth) || scrollWidth > innerWidth + tolerance;
}

/** LocalStorage payload that authenticates the browser without a UI login. */
export function storageSeed(token, user) {
  return {
    tokenKey: "lacviet_token",
    userKey: "lacviet_user",
    values: {
      lacviet_token: token,
      lacviet_user: JSON.stringify(user ?? {}),
    },
  };
}

export function forbiddenOrderId(value) {
  return typeof value !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(value);
}

const PII_KEY =
  /^(email|phone|phonekey|password|passwordhash|name|fullname|user|customer|address|homeaddress|homeward|homedistrict|homecity|token|tokenversion|authorization)$/i;
const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;

/** Redacts personal data from failure diagnostics before they reach logs. */
export function redactForLog(value, depth = 0) {
  if (depth > 20) return "[truncated]";
  if (typeof value === "string") return value.replace(EMAIL_PATTERN, "[email]");
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((item) => redactForLog(item, depth + 1));
  const output = {};
  for (const [key, item] of Object.entries(value)) {
    output[key] = PII_KEY.test(key) ? "[redacted]" : redactForLog(item, depth + 1);
  }
  return output;
}
