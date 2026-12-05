/** Integer-VND formatting for customer-facing notification copy. */
export function formatVndVi(amountVnd: bigint | string): string {
  const amount = typeof amountVnd === 'bigint' ? amountVnd : BigInt(amountVnd);
  return `${amount.toLocaleString('vi-VN')} ₫`;
}
