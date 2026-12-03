export type WindowedMoneyEvent = {
  type: string;
  valueVnd: bigint;
  createdAt: Date;
};

export type WindowedMarketingTotals = {
  spendVnd: bigint;
  attributedValueVnd: bigint;
  /** Attributed value / spend, two decimals. Null when spend is 0. */
  roas: number | null;
};

/**
 * Spend and attributed conversion value for a labeled day window.
 * Only SPEND and CONVERTED rows with createdAt >= since count. ROAS matches
 * the campaign-stats scale (two decimals) and is null when spend is 0.
 */
export function windowedMarketingTotals(events: readonly WindowedMoneyEvent[], since: Date): WindowedMarketingTotals {
  let spendVnd = 0n;
  let attributedValueVnd = 0n;
  const sinceMs = since.getTime();
  for (const event of events) {
    if (event.createdAt.getTime() < sinceMs) continue;
    if (event.type === 'SPEND') spendVnd += event.valueVnd;
    else if (event.type === 'CONVERTED') attributedValueVnd += event.valueVnd;
  }
  const roas = spendVnd === 0n ? null : Number((attributedValueVnd * 100n) / spendVnd) / 100;
  return { spendVnd, attributedValueVnd, roas };
}
