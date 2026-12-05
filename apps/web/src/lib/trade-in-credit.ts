export type TradeInCreditRequest = {
  id: string;
  brand?: string;
  model?: string;
  year?: number;
  status?: string;
  offerVnd?: string | null;
  appliedOrderId?: string | null;
};

export type EligibleTradeInCredit = TradeInCreditRequest & {
  creditVnd: bigint;
};

/** Parses a positive integer-VND decimal string without ever using a float. */
export function positiveVndOrNull(value: unknown): bigint | null {
  if (typeof value !== "string" || !/^\d+$/.test(value)) return null;
  const amount = BigInt(value);
  return amount > 0n ? amount : null;
}

/**
 * Display-side eligibility mirror of the server rule: accepted, positive and
 * not currently consumed. POST /orders remains authoritative because the row
 * can be consumed by another checkout after this list was loaded.
 */
export function eligibleTradeInCredits(requests: readonly TradeInCreditRequest[]): EligibleTradeInCredit[] {
  if (!Array.isArray(requests)) return [];
  return requests.flatMap((request) => {
    if (!request || typeof request.id !== "string" || request.id.length === 0) return [];
    if (request.status !== "ACCEPTED" || request.appliedOrderId != null) return [];
    const creditVnd = positiveVndOrNull(request.offerVnd);
    return creditVnd === null ? [] : [{ ...request, creditVnd }];
  });
}

/** Exact checkout arithmetic for the optional credit; equality may make both totals zero. */
export function applyTradeInCreditVnd(totalBeforeCreditVnd: bigint, creditVnd: bigint | null | undefined) {
  const credit = creditVnd && creditVnd > 0n ? creditVnd : 0n;
  const exceedsOrder = credit > totalBeforeCreditVnd;
  const totalAfterCreditVnd = exceedsOrder ? null : totalBeforeCreditVnd - credit;
  return {
    creditVnd: credit,
    exceedsOrder,
    totalAfterCreditVnd,
    depositVnd: totalAfterCreditVnd === null ? null : (totalAfterCreditVnd * 10n) / 100n,
  };
}
