/** Integer VND loan after a whole-percent prepayment. Returns null when the price is not an integer string. */
export function loanPrincipalVnd(priceVnd: string, prepaidPercent: number): string | null {
  if (!/^\d+$/.test(priceVnd)) return null;
  if (!Number.isInteger(prepaidPercent) || prepaidPercent < 0 || prepaidPercent > 100) return null;
  const price = BigInt(priceVnd);
  const prepaid = (price * BigInt(prepaidPercent)) / 100n;
  if (prepaid > price) return "0";
  return (price - prepaid).toString();
}

/** Schema.org Offer price. Only an integer VND string is published. */
export function schemaPrice(priceVnd: string | null | undefined): string | null {
  if (!priceVnd || !/^\d+$/.test(priceVnd) || priceVnd === "0") return null;
  return priceVnd;
}

/** Groups a whole-VND digit string. Rejects anything that is not an integer string. */
export function formatWholeVnd(priceVnd: string): string {
  if (!/^\d+$/.test(priceVnd)) return "";
  return `${new Intl.NumberFormat("vi-VN").format(BigInt(priceVnd))} ₫`;
}

export const PURCHASE_STEPS = [
  { href: "/vehicles", label: "Chọn xe" },
  { href: "/finance", label: "Trả góp" },
  { href: "/on-road", label: "Lăn bánh" },
  { href: "/test-drive", label: "Lái thử" },
  { href: "/configurator", label: "Đặt cọc" },
] as const;
