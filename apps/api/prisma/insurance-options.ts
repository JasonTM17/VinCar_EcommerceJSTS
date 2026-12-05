import type { PrismaClient } from '@prisma/client';
import { TRIM_OPTION_CATEGORY_INSURANCE } from '../src/catalog/trim-option-categories';

export const INSURANCE_OPTION_CATEGORY = TRIM_OPTION_CATEGORY_INSURANCE;

const BASIC_BODY_RATE_BPS = 150n; // 1.50% of the trim price
const COMPREHENSIVE_RATE_BPS = 210n; // 2.10% of the trim price
const BPS_DENOMINATOR = 10_000n;
const HALF_BPS_DENOMINATOR = 5_000n;

/** Exact round-half-up percentage in integer VND; no float ever enters seed pricing. */
function percentageOfVnd(amountVnd: bigint, rateBps: bigint): bigint {
  return (amountVnd * rateBps + HALF_BPS_DENOMINATOR) / BPS_DENOMINATOR;
}

/**
 * Demo business data, not committed commercial insurance pricing: the first-year
 * premium scales with the trim price because Vietnamese body/comprehensive cover
 * is normally quoted as a percentage of vehicle value. The fixed machine code is
 * embedded in the deterministic row id because TrimOption intentionally has no
 * separate product-code column.
 */
export function insuranceOptionsForTrim(basePriceVnd: bigint) {
  return [
    {
      code: 'BAOHIEM-THANXE-CB',
      name: 'Bảo hiểm thân xe cơ bản',
      priceVnd: percentageOfVnd(basePriceVnd, BASIC_BODY_RATE_BPS),
    },
    {
      code: 'BAOHIEM-TOANDIEN',
      name: 'Bảo hiểm toàn diện',
      priceVnd: percentageOfVnd(basePriceVnd, COMPREHENSIVE_RATE_BPS),
    },
  ] as const;
}

export function insuranceOptionId(trimId: string, code: string): string {
  return `${trimId}-${code}`;
}

/**
 * Idempotently converges the two insurance choices for one trim. The upsert key
 * is deterministic (`<trimId>-<BAOHIEM code>`), following the same update-or-
 * create convergence pattern as the THUEPIN-* battery-plan seed without adding
 * a redundant code column to TrimOption.
 */
export async function upsertInsuranceOptions(
  prisma: Pick<PrismaClient, 'trimOption'>,
  trim: { id: string; basePriceVnd: bigint },
) {
  for (const option of insuranceOptionsForTrim(trim.basePriceVnd)) {
    const id = insuranceOptionId(trim.id, option.code);
    await prisma.trimOption.upsert({
      where: { id },
      update: {
        name: option.name,
        priceVnd: option.priceVnd,
        category: INSURANCE_OPTION_CATEGORY,
      },
      create: {
        id,
        trimId: trim.id,
        name: option.name,
        priceVnd: option.priceVnd,
        category: INSURANCE_OPTION_CATEGORY,
      },
    });
  }
}
