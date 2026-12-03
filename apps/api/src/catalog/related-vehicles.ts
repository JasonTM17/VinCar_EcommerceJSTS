export type RelatedCandidate = {
  slug: string;
  name: string;
  status: string;
  category: string;
  segment?: string | null;
  lowestPriceVnd: bigint | string | null;
};

export type RelatedVehicle = {
  slug: string;
  name: string;
  priceVnd: string;
};

/** At most four other published vehicles. Same category or segment first, then nearer stored price. */
export function selectRelatedVehicles(sourceSlug: string, rows: readonly RelatedCandidate[]): RelatedVehicle[] {
  const source = rows.find((row) => row.slug === sourceSlug && row.status === 'PUBLISHED');
  if (!source) return [];
  const sourcePrice = wholePrice(source.lowestPriceVnd);
  const priced = rows.flatMap((row) => {
    if (row.slug === source.slug || row.status !== 'PUBLISHED') return [];
    const price = wholePrice(row.lowestPriceVnd);
    if (price === null) return [];
    return [{ row, price }];
  });
  const preferred = priced.filter((item) => sameGroup(source, item.row));
  const rest = priced.filter((item) => !sameGroup(source, item.row));
  return [...sortByPrice(preferred, sourcePrice), ...sortByPrice(rest, sourcePrice)].slice(0, 4).map((item) => ({
    slug: item.row.slug,
    name: item.row.name,
    priceVnd: item.price.toString(),
  }));
}

function sameGroup(source: RelatedCandidate, row: RelatedCandidate): boolean {
  if (row.category === source.category) return true;
  return Boolean(source.segment && row.segment && row.segment === source.segment);
}

function sortByPrice(items: Array<{ row: RelatedCandidate; price: bigint }>, sourcePrice: bigint | null) {
  return [...items].sort((left, right) => {
    const distance = priceDistance(left.price, sourcePrice) - priceDistance(right.price, sourcePrice);
    if (distance !== 0n) return distance < 0n ? -1 : 1;
    return left.row.slug < right.row.slug ? -1 : left.row.slug > right.row.slug ? 1 : 0;
  });
}

function priceDistance(price: bigint, sourcePrice: bigint | null): bigint {
  if (sourcePrice === null) return 0n;
  return price > sourcePrice ? price - sourcePrice : sourcePrice - price;
}

function wholePrice(value: bigint | string | null | undefined): bigint | null {
  if (typeof value === 'bigint') return value >= 0n ? value : null;
  if (typeof value === 'string' && /^\d+$/.test(value)) return BigInt(value);
  return null;
}
