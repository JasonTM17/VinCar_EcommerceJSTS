const API = process.env.API_URL ?? "http://127.0.0.1:4000/api/v1";

// Per-request timeout so a hung API fails fast instead of blocking the script.
const REQUEST_TIMEOUT_MS = Number(process.env.E2E_REQUEST_TIMEOUT_MS ?? 15_000);

let pass = 0;
let fail = 0;
function check(name, cond, detail = "") {
  if (cond) {
    pass++;
    console.log(`PASS  ${name}`);
  } else {
    fail++;
    console.log(`FAIL  ${name} ${detail}`);
  }
}

async function call(path, { method = "GET", token, body } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  let res;
  try {
    res = await fetch(`${API}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  } catch (err) {
    const reason = err?.cause?.message ?? err?.message ?? String(err);
    throw new Error(`e2e request failed: ${method} ${API}${path} (timeout ${REQUEST_TIMEOUT_MS}ms): ${reason}`);
  }
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, json };
}

const login = await call("/auth/login", { method: "POST", body: { email: "customer@autonova.local", password: "Customer123!" } });
const token = login.json.token;
check("login", [200, 201].includes(login.status) && !!token);

const catalog = await call("/vehicles?limit=100");
const vehicle = catalog.json.data.find((v) => v.slug === "lv-sedan-s8");
const trim = vehicle.trims[0];
const color = trim.colors[0];
const option = trim.options[0];

// --- configuration validation ---
const valid = await call("/configurations/validate", { method: "POST", body: { trimId: trim.id, colorId: color.id, optionIds: [option.id] } });
check("valid configuration accepted", [200, 201].includes(valid.status) && valid.json.valid === true, JSON.stringify(valid.json));

const invalid = await call("/configurations/validate", { method: "POST", body: { trimId: trim.id, colorId: "not-a-color", optionIds: ["not-an-option"] } });
check("invalid configuration rejected", [200, 201].includes(invalid.status) && invalid.json.valid === false, JSON.stringify(invalid.json));

// --- on-road cost ---
// lv-sedan-s8 Eco: 1,079,000,000 base + 0 color (first swatch) + 45,000,000 ADAS option
// = 1,124,000,000 vehicle price. LACVIET5 5% (56,200,000) caps at 50,000,000, then fees
// 10,000,000 + 500,000 + 1,000,000 => 1,124,000,000 - 50,000,000 + 11,500,000 = 1,085,500,000.
const provinces = await call("/on-road/provinces");
const hcmProvince = Array.isArray(provinces.json) ? provinces.json.find((p) => p.province === "Ho Chi Minh") : null;
check(
  "on-road province fee catalog lists active rules",
  provinces.status === 200 &&
    Array.isArray(provinces.json) &&
    hcmProvince?.registrationFeeVnd === "10000000" &&
    hcmProvince?.plateFeeVnd === "500000" &&
    hcmProvince?.otherFeesVnd === "1000000" &&
    hcmProvince?.totalFeeVnd === "11500000" &&
    hcmProvince?.ruleCount === 3,
  JSON.stringify(provinces.json).slice(0, 300),
);

const onRoad = await call("/on-road/simulate", { method: "POST", body: { trimId: trim.id, colorId: color.id, optionIds: [option.id], province: "Ho Chi Minh" } });
check("on-road total computed", [200, 201].includes(onRoad.status) && onRoad.json.breakdown.onRoadTotalVnd === "1085500000", JSON.stringify(onRoad.json).slice(0, 300));
check("on-road fees come from rules", onRoad.json?.fees?.ruleCount === 3, JSON.stringify(onRoad.json?.fees));
check(
  "on-road response exposes fee lines and total fee",
  onRoad.json?.fees?.registrationFeeVnd === "10000000" &&
    onRoad.json?.fees?.totalFeeVnd === "11500000" &&
    Array.isArray(onRoad.json?.fees?.lines) &&
    onRoad.json.fees.lines.length === 3 &&
    onRoad.json.fees.lines.some((line) => line.feeType === "REGISTRATION" && line.amountVnd === "10000000"),
  JSON.stringify(onRoad.json?.fees),
);

const onRoadNoRules = await call("/on-road/simulate", { method: "POST", body: { trimId: trim.id, province: "Da Nang" } });
check("province without fee rules rejected", onRoadNoRules.status === 400, String(onRoadNoRules.status));

// --- promotions (rules enforced server-side) ---
const promoAuto = await call("/on-road/simulate", { method: "POST", body: { trimId: trim.id, colorId: color.id, optionIds: [option.id], province: "Ho Chi Minh" } });
check("best eligible promotion auto-applied", [200, 201].includes(promoAuto.status) && promoAuto.json.promotions?.some((p) => p.code === "LACVIET5"), JSON.stringify(promoAuto.json.promotions));
check("promotion discount computed server-side", promoAuto.json?.promotions?.[0]?.discountVnd === "50000000", JSON.stringify(promoAuto.json?.promotions));

const promoExplicit = await call("/on-road/simulate", { method: "POST", body: { trimId: trim.id, colorId: color.id, optionIds: [option.id], province: "Ho Chi Minh", promotionCode: "LACVIET5" } });
check("explicit promotion applied", [200, 201].includes(promoExplicit.status) && promoExplicit.json.promotions?.length === 1, JSON.stringify(promoExplicit.json.promotions));
check("promotion reduces on-road total", promoExplicit.json?.breakdown?.onRoadTotalVnd === "1085500000", promoExplicit.json?.breakdown?.onRoadTotalVnd);

const promoExpired = await call("/on-road/simulate", { method: "POST", body: { trimId: trim.id, colorId: color.id, optionIds: [option.id], province: "Ho Chi Minh", promotionCode: "EXPIRED10" } });
check("expired promotion rejected", promoExpired.status === 400, String(promoExpired.status));

const promoExcluded = await call("/on-road/simulate", { method: "POST", body: { trimId: trim.id, colorId: color.id, optionIds: [option.id], province: "Ho Chi Minh", promotionCode: "ECOEXTRA" } });
check("excluded trim promotion rejected", promoExcluded.status === 400, String(promoExcluded.status));

const promoUnknown = await call("/on-road/simulate", { method: "POST", body: { trimId: trim.id, colorId: color.id, optionIds: [option.id], province: "Ho Chi Minh", promotionCode: "NOPE" } });
check("unknown promotion rejected", promoUnknown.status === 400, String(promoUnknown.status));

// --- finance ---
const finance = await call("/finance/simulate", { method: "POST", body: { principalVnd: "100000000", annualRateBps: 0, termMonths: 4, method: "EQUAL_PAYMENT" } });
check("finance zero-interest monthly", [200, 201].includes(finance.status) && finance.json.monthlyPaymentVnd === "25000000", JSON.stringify(finance.json).slice(0, 200));
check("finance zero-interest total", finance.json?.totalInterestVnd === "0", finance.json?.totalInterestVnd);

const financeRate = await call("/finance/simulate", { method: "POST", body: { principalVnd: "100000000", annualRateBps: 1200, termMonths: 12, method: "EQUAL_PRINCIPAL" } });
const sum = financeRate.json.schedule.reduce((acc, row) => acc + Number(row.principalVnd), 0);
check("finance schedule principal sums to loan", [200, 201].includes(financeRate.status) && sum === 100000000, String(sum));
check("finance last balance zero", financeRate.json?.schedule?.at(-1)?.balanceAfterVnd === "0", financeRate.json?.schedule?.at(-1)?.balanceAfterVnd);

const financeBad = await call("/finance/simulate", { method: "POST", body: { principalVnd: "100000000", annualRateBps: 1200, termMonths: 0, method: "EQUAL_PAYMENT" } });
check("finance invalid term rejected", financeBad.status === 400, String(financeBad.status));

const financePlan = await call("/finance/simulate", {
  method: "POST",
  body: {
    principalVnd: "12000000",
    annualRateBps: 0,
    termMonths: 12,
    method: "EQUAL_PAYMENT",
    extraMonthlyVnd: "500000",
    lumpSumVnd: "2000000",
    lumpSumMonth: 2,
    earlyRepaymentFeeBps: 200,
  },
});
check(
  "finance prepayment shortens schedule and charges lump-sum fee",
  [200, 201].includes(financePlan.status) &&
    financePlan.json.schedule.length === 7 &&
    financePlan.json.prepayment?.actualMonths === 7 &&
    financePlan.json.prepayment?.monthsSaved === 5 &&
    financePlan.json.prepayment?.earlyRepaymentFeeVnd === "40000" &&
    financePlan.json.totalPaymentVnd === "12040000" &&
    financePlan.json.schedule[1]?.feeVnd === "40000",
  JSON.stringify(financePlan.json?.prepayment),
);
const financePlanPrincipal = financePlan.json.schedule.reduce((acc, row) => acc + BigInt(row.principalVnd), 0n);
check(
  "finance prepayment schedule still sums to principal exactly",
  financePlanPrincipal === 12_000_000n && financePlan.json.schedule.at(-1)?.balanceAfterVnd === "0",
  financePlanPrincipal.toString(),
);

const financeCompare = await call("/finance/simulate", { method: "POST", body: { principalVnd: "300000000", annualRateBps: 900, termMonths: 60, method: "EQUAL_PAYMENT" } });
check(
  "finance response compares EQUAL_PAYMENT and EQUAL_PRINCIPAL",
  [200, 201].includes(financeCompare.status) &&
    financeCompare.json.comparison?.EQUAL_PAYMENT?.totalInterestVnd !== undefined &&
    financeCompare.json.comparison?.EQUAL_PRINCIPAL?.totalInterestVnd !== undefined &&
    BigInt(financeCompare.json.comparison.EQUAL_PRINCIPAL.totalInterestVnd) <
      BigInt(financeCompare.json.comparison.EQUAL_PAYMENT.totalInterestVnd),
  JSON.stringify(financeCompare.json?.comparison),
);

const financeLumpNoMonth = await call("/finance/simulate", {
  method: "POST",
  body: { principalVnd: "100000000", annualRateBps: 800, termMonths: 12, method: "EQUAL_PAYMENT", lumpSumVnd: "10000000" },
});
check("finance lump sum without month rejected", financeLumpNoMonth.status === 400, String(financeLumpNoMonth.status));
const financeFeeTooHigh = await call("/finance/simulate", {
  method: "POST",
  body: { principalVnd: "100000000", annualRateBps: 800, termMonths: 12, method: "EQUAL_PAYMENT", earlyRepaymentFeeBps: 10001 },
});
check("finance early repayment fee bound enforced", financeFeeTooHigh.status === 400, String(financeFeeTooHigh.status));

// --- test drive booking ---
const adminLogin = await call("/auth/login", { method: "POST", body: { email: "admin@autonova.local", password: "Admin123!" } });
const adminToken = adminLogin.json.token;
check("admin login", [200, 201].includes(adminLogin.status) && !!adminToken, JSON.stringify(adminLogin.json));

// --- admin on-road fee rules (ADMIN-only, overlap-safe, audited) ---
const feeRulesCustomer = await call("/admin/on-road-fee-rules", { token });
check("fee rules admin list is admin-only", feeRulesCustomer.status === 403, String(feeRulesCustomer.status));
const feeRulesAnon = await call("/admin/on-road-fee-rules");
check("fee rules admin list requires auth", feeRulesAnon.status === 401, String(feeRulesAnon.status));
const feeRulesAdmin = await call("/admin/on-road-fee-rules", { token: adminToken });
check(
  "admin lists fee rules with active seed rows",
  feeRulesAdmin.status === 200 &&
    Array.isArray(feeRulesAdmin.json) &&
    feeRulesAdmin.json.some((rule) => rule.province === "Ho Chi Minh" && rule.feeType === "REGISTRATION" && rule.status === "ACTIVE"),
  JSON.stringify(feeRulesAdmin.json).slice(0, 300),
);

const feeProvince = `E2E Fees ${Date.now()}`;
const feeFrom = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
const feeCreated = await call("/admin/on-road-fee-rules", {
  method: "POST",
  token: adminToken,
  body: { province: feeProvince, category: "ALL", feeType: "PLATE", amountVnd: "777000", effectiveFrom: feeFrom },
});
check(
  "admin creates effective-dated fee rule",
  [200, 201].includes(feeCreated.status) &&
    feeCreated.json.province === feeProvince &&
    feeCreated.json.amountVnd === "777000" &&
    feeCreated.json.status === "ACTIVE",
  JSON.stringify(feeCreated.json),
);
const feeOverlap = await call("/admin/on-road-fee-rules", {
  method: "POST",
  token: adminToken,
  body: { province: feeProvince, category: "ALL", feeType: "PLATE", amountVnd: "999000", effectiveFrom: feeFrom },
});
check("overlapping fee rule window rejected with 409", feeOverlap.status === 409, String(feeOverlap.status));
const feeInvalid = await call("/admin/on-road-fee-rules", {
  method: "POST",
  token: adminToken,
  body: { province: feeProvince, feeType: "PLATE", amountVnd: "12.5", effectiveFrom: feeFrom },
});
check("malformed fee rule amount rejected with 400", feeInvalid.status === 400, String(feeInvalid.status));
const feeUpdated = await call(`/admin/on-road-fee-rules/${feeCreated.json.id}`, {
  method: "PATCH",
  token: adminToken,
  body: { amountVnd: "888000" },
});
check(
  "admin updates fee rule amount",
  [200, 201].includes(feeUpdated.status) && feeUpdated.json.amountVnd === "888000",
  JSON.stringify(feeUpdated.json),
);
const provincesAfterFee = await call("/on-road/provinces");
const newProvince = Array.isArray(provincesAfterFee.json)
  ? provincesAfterFee.json.find((p) => p.province === feeProvince)
  : null;
check(
  "public province catalog reflects updated fee rule",
  newProvince?.plateFeeVnd === "888000" && newProvince?.totalFeeVnd === "888000" && newProvince?.ruleCount === 1,
  JSON.stringify(newProvince),
);

// --- admin referral operations console ---
const referralsCustomer = await call("/admin/referrals", { token });
check("referrals admin list is admin-only", referralsCustomer.status === 403, String(referralsCustomer.status));
const referralsAdmin = await call("/admin/referrals?page=1&limit=10", { token: adminToken });
check(
  "admin lists referrals with zero-filled summary",
  referralsAdmin.status === 200 &&
    Array.isArray(referralsAdmin.json?.data) &&
    ["PENDING", "QUALIFIED", "REWARDED", "CANCELLED"].every((key) => key in (referralsAdmin.json?.summary?.statuses ?? {})) &&
    referralsAdmin.json?.meta?.page === 1,
  JSON.stringify(referralsAdmin.json).slice(0, 300),
);
const referralsInvalidStatus = await call("/admin/referrals?status=NOPE", { token: adminToken });
check("referrals invalid status filter rejected", referralsInvalidStatus.status === 400, String(referralsInvalidStatus.status));
const rewardCustomer = await call("/admin/referrals/anything/reward", { method: "POST", token, body: { fulfilmentRef: "HD-TEST-0001" } });
check("referral reward mutation is admin-only", rewardCustomer.status === 403, String(rewardCustomer.status));
// A valid fulfilment reference must reach the lookup, otherwise DTO validation
// answers 400 before the missing id can surface as 404.
const rewardMissing = await call("/admin/referrals/missing-referral-id/reward", { method: "POST", token: adminToken, body: { fulfilmentRef: "HD-TEST-0001" } });
check("referral reward missing id returns 404", rewardMissing.status === 404, String(rewardMissing.status));

// Fresh slots per run keep this script idempotent; stay outside the seeded
// 30-day window so date-only slots never collide with seed times (10:00/14:00).
const slotDate = new Date(Date.now() + (31 + Math.floor(Math.random() * 4000)) * 86_400_000).toISOString().slice(0, 10);
const slotA = await call("/admin/test-drive-slots", { method: "POST", token: adminToken, body: { dealerId: "dealer-hcm", date: slotDate, startTime: "10:00", capacity: 3 } });
check("admin created slot", [200, 201].includes(slotA.status) && !!slotA.json.id, JSON.stringify(slotA.json));
const slotB = await call("/admin/test-drive-slots", { method: "POST", token: adminToken, body: { dealerId: "dealer-hcm", date: slotDate, startTime: "14:00", capacity: 1 } });
check("admin created race slot", [200, 201].includes(slotB.status) && !!slotB.json.id, JSON.stringify(slotB.json));

// catalog management
const newModel = await call("/admin/catalog/vehicle-models", { method: "POST", token: adminToken, body: { brandId: vehicle.brandId, name: "Nova Test", slug: `nova-test-${Date.now()}`, category: "SUV", seats: 5, powertrain: "Electric" } });
check("admin created vehicle model", [200, 201].includes(newModel.status) && !!newModel.json.id, JSON.stringify(newModel.json));
const newTrim = await call(`/admin/catalog/vehicle-models/${newModel.json.id}/trims`, { method: "POST", token: adminToken, body: { name: "Base", basePriceVnd: "500000000", rangeKm: 400 } });
check("admin created trim", [200, 201].includes(newTrim.status) && !!newTrim.json.id, JSON.stringify(newTrim.json));

const slots = await call(`/test-drive-slots?dealerId=dealer-hcm`);
check("slots listed", slots.status === 200 && slots.json.length >= 2, JSON.stringify(slots.json).slice(0, 200));
const slot = slotA.json;

const booking = await call("/test-drives", { method: "POST", token, body: { dealerId: "dealer-hcm", slotId: slot.id, modelSlug: "lv-sedan-s8" } });
check("test drive booked", [200, 201].includes(booking.status) && booking.json.status === "CONFIRMED", JSON.stringify(booking.json).slice(0, 300));

const duplicate = await call("/test-drives", { method: "POST", token, body: { dealerId: "dealer-hcm", slotId: slot.id, modelSlug: "lv-sedan-s8" } });
check("same user cannot double-book slot", duplicate.status === 409, String(duplicate.status));

const mine = await call("/me/test-drives", { token });
check("my bookings listed", mine.status === 200 && mine.json.some((b) => b.id === booking.json.id), JSON.stringify(mine.json).slice(0, 200));

const cancelled = await call(`/test-drives/${booking.json.id}/cancel`, { method: "POST", token });
check("booking cancelled", [200, 201].includes(cancelled.status) && cancelled.json.status === "CANCELLED", JSON.stringify(cancelled.json).slice(0, 200));

const slotsAfter = await call(`/test-drive-slots?dealerId=dealer-hcm`);
const slotAfter = slotsAfter.json.find((s) => s.id === slotA.json.id);
check("capacity released after cancel", slotAfter.booked === 0, String(slotAfter.booked));

// --- concurrency: 5 users race for a 1-seat slot ---
const users = await Promise.all(
  Array.from({ length: 5 }, (_, i) =>
    call("/auth/register", { method: "POST", body: { email: `race-${Date.now()}-${i}@example.com`, password: "Password123!", name: `Race ${i}` } }),
  ),
);
check("5 racing users registered", users.every((u) => [200, 201].includes(u.status)), JSON.stringify(users.map((u) => u.status)));

const raceSlot = slotB.json;
const results = await Promise.all(
  users.map((u) =>
    call("/test-drives", { method: "POST", token: u.json.token, body: { dealerId: "dealer-hcm", slotId: raceSlot.id, modelSlug: "lv-sedan-s8" } }),
  ),
);
const succeeded = results.filter((r) => [200, 201].includes(r.status));
const rejected = results.filter((r) => r.status === 409);
check("exactly one racer wins the last seat", succeeded.length === 1, JSON.stringify(results.map((r) => r.status)));
check("other racers rejected with 409", rejected.length === 4, JSON.stringify(results.map((r) => r.status)));

const raceSlotAfter = (await call(`/test-drive-slots?dealerId=dealer-hcm`)).json.find((s) => s.id === slotB.json.id);
check("slot booked count never exceeds capacity", raceSlotAfter.booked === 1 && raceSlotAfter.capacity === 1, JSON.stringify(raceSlotAfter));

// Drain the outbox so events raised by this run do not leak into later runs.
const finalDispatch = await call("/admin/outbox/dispatch", { method: "POST", token: adminToken });
check("dispatch drains remaining events", [200, 201].includes(finalDispatch.status), JSON.stringify(finalDispatch.json));

// GET /me/notifications is paginated: { data, unreadCount, meta }.
const bookingNotifications = await call("/me/notifications?limit=50", { token });
const bookingRows = bookingNotifications.json?.data ?? bookingNotifications.json;
check("booking notification delivered", bookingRows.some((n) => ["TEST_DRIVE_CONFIRMED", "TEST_DRIVE_BOOKED"].includes(n.type)), JSON.stringify(bookingRows.map((r) => r.type)).slice(0, 200));

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
