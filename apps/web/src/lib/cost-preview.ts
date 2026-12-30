export const DEFAULTS = {
  annualKm: 20_000,
  years: 5,
  electricityVndPerKwh: 3_000,
  evKwhPer100Km: 15,
  gasolineVndPerLiter: 25_000,
  gasLitersPer100Km: 7,
  evMaintenanceVndPerYear: 2_000_000n,
  gasMaintenanceVndPerYear: 5_000_000n,
  evInsuranceRateBps: 150,
  gasInsuranceRateBps: 150,
  evResaleRateBps: 5_000,
  gasResaleRateBps: 4_000,
  evFinancingInterestVnd: 0n,
  gasFinancingInterestVnd: 0n,
};

const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const MAX_PRICE_VND = 100_000_000_000;

/** Reads only the allowlisted, bounded public cost assumptions from a share
 * query. Prices, loans, identifiers and malformed values are ignored. */
export function readCost(query: string) {
  const p = new URLSearchParams(query);
  const get = (key: string, fallback: number, max: number, decimal = false) => {
    const text = p.get(key) || "";
    const value = Number(text);
    if (p.get("v") !== "1" || !/^\d+(?:\.\d{1,2})?$/.test(text)) return fallback;
    if (!Number.isFinite(value) || value <= 0 || value > max) return fallback;
    return decimal || Number.isInteger(value) ? value : fallback;
  };
  return {
    annualKm: get("km", DEFAULTS.annualKm, 365000),
    years: get("years", DEFAULTS.years, 20),
    ev: get("ev", DEFAULTS.evKwhPer100Km, 200, true),
    gas: get("gas", DEFAULTS.gasLitersPer100Km, 200, true),
    electricity: get("electricity", DEFAULTS.electricityVndPerKwh, 1_000_000),
    petrol: get("petrol", DEFAULTS.gasolineVndPerLiter, 1_000_000),
    gasPrice: get("gasPrice", 620_000_000, MAX_PRICE_VND),
  };
}

export function annualDistance(km: number, daily: boolean) {
  if (!Number.isFinite(km) || km <= 0) throw new RangeError();
  const value = Math.round(daily ? km * 365 : km);
  if (!Number.isSafeInteger(value) || value < 1 || value > 365000) throw new RangeError();
  return value;
}

/** Share link: only validated public catalog identifiers and bounded cost
 * assumptions (including the comparison gasoline car price, which is a public
 * assumption, not the customer's EV price). It never carries the EV price,
 * loans, tokens or session identifiers. */
export function costLink(model: string, trimId: string, cost: ReturnType<typeof readCost>) {
  const p = new URLSearchParams({ v: "1" });
  if (SLUG_PATTERN.test(model)) p.set("model", model);
  if (ID_PATTERN.test(trimId)) p.set("trimId", trimId);
  p.set("km", String(cost.annualKm));
  for (const key of ["years", "ev", "gas", "electricity", "petrol", "gasPrice"] as const) {
    p.set(key, String(cost[key]));
  }
  return "/finance?" + p.toString() + "#cost";
}
