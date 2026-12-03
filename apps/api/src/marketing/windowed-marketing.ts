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

export const MARKETING_EVENT_TYPES = ['SENT', 'OPENED', 'CLICKED', 'SUBSCRIBED', 'CONVERTED', 'SPEND'] as const;

/**
 * Batch size a funnel event row represents. Blasts larger than 50 collapse
 * into ONE row carrying the count in `metadata.batchCount` (see
 * MarketingService.recordCampaignEvents); anything malformed counts as one.
 * Shared by the campaign stats and the analytics series so both count alike.
 */
export function eventBatchCount(metadata: unknown): number {
  if (typeof metadata !== 'object' || metadata === null || Array.isArray(metadata)) return 1;
  const batchCount = (metadata as { batchCount?: unknown }).batchCount;
  return typeof batchCount === 'number' && Number.isInteger(batchCount) && batchCount > 0 ? batchCount : 1;
}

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
