export type FinanceOrderStatusRow = {
  status: string;
  orders: number;
  amountVnd: string;
};

export type FinancePaymentProviderRow = {
  provider: string;
  payments: number;
  amountVnd: string;
  succeededVnd: string;
  refundedVnd: string;
};

export type FinancePaymentStatusRow = {
  provider: string;
  status: string;
  payments: number;
  amountVnd: string;
};

export type FinanceStatusMoneyRow = {
  status: string;
  count: number;
  amountVnd: string;
};

export type FinanceLedgerRow = {
  type: string;
  direction: string;
  count: number;
  amountVnd: string;
};

export type FinanceCouponRow = {
  couponId: string;
  code: string;
  name: string;
  redemptions: number;
  discountVnd: string;
  gmvVnd: string;
  netRevenueVnd: string;
};

export type FinanceCampaignRow = {
  campaignCode: string;
  campaignName: string;
  channel: string;
  orders: number;
  gmvVnd: string;
  netRevenueVnd: string;
  commissionVnd: string;
};

export type FinanceReferralRow = {
  status: string;
  count: number;
  rewardVnd: string;
};

export type FinanceVehicleModelRow = {
  modelName: string;
  orders: number;
  gmvVnd: string;
  netRevenueVnd: string;
  commissionVnd: string;
};

export type FinanceVehicleTrimRow = FinanceVehicleModelRow & {
  trimName: string;
};

export type FinanceBatteryModeRow = {
  mode: string;
  orders: number;
  gmvVnd: string;
  netRevenueVnd: string;
};

export type FinanceInsights = {
  from: string;
  to: string;
  ordersByStatus: FinanceOrderStatusRow[];
  paymentProviders: FinancePaymentProviderRow[];
  paymentStatuses: FinancePaymentStatusRow[];
  refundsByStatus: FinanceStatusMoneyRow[];
  refundQueue: {
    requestedCount: number;
    requestedVnd: string;
    oldestRequestedAt: string | null;
  };
  payoutsByStatus: FinanceStatusMoneyRow[];
  payoutQueue: {
    pendingCount: number;
    pendingVnd: string;
    oldestPendingAt: string | null;
    approvedCount: number;
    approvedVnd: string;
    oldestApprovedAt: string | null;
  };
  ledgerEntries: FinanceLedgerRow[];
  ledgerNetVnd: string;
  coupons: FinanceCouponRow[];
  campaigns: FinanceCampaignRow[];
  referrals: FinanceReferralRow[];
  vehicleModels: FinanceVehicleModelRow[];
  vehicleTrims: FinanceVehicleTrimRow[];
  batteryModes: FinanceBatteryModeRow[];
  tradeIn: {
    creditedOrders: number;
    creditVnd: string;
    requestsByStatus: FinanceStatusMoneyRow[];
  };
};

/** BigInt-safe VND display: integer digit strings are parsed via BigInt, never through float. */
export function formatVnd(value: string | number | bigint | null | undefined): string {
  if (value === null || value === undefined || value === "") return "0 ₫";
  let amount: bigint;
  if (typeof value === "bigint") amount = value;
  else if (typeof value === "number") amount = BigInt(Math.trunc(value));
  else if (/^-?\d+$/.test(value.trim())) amount = BigInt(value.trim());
  else {
    const parsed = Number(value);
    amount = Number.isFinite(parsed) ? BigInt(Math.trunc(parsed)) : 0n;
  }
  return `${new Intl.NumberFormat("vi-VN").format(amount)} ₫`;
}

export function formatCount(value: number | null | undefined): string {
  return Number(value ?? 0).toLocaleString("vi-VN");
}

/** Exact integer-VND addition for small admin-side summary groups. */
export function sumVndStrings(values: Array<string | null | undefined>): string {
  return values.reduce((sum, value) => sum + (value && /^-?\d+$/.test(value) ? BigInt(value) : 0n), 0n).toString();
}

export function paymentProviderLabel(provider: string | null | undefined): string {
  const key = (provider ?? "").trim().toLowerCase();
  if (!key) return "Không xác định";
  if (key === "mock") return "Mock checkout";
  if (key === "vnpay") return "VNPAY";
  if (key === "vietqr") return "VietQR";
  return provider ?? key;
}

export function batteryModeLabel(mode: string | null | undefined): string {
  const key = (mode ?? "").trim().toUpperCase();
  if (key === "RENTAL") return "Thuê pin";
  if (key === "PURCHASE") return "Mua pin";
  return key || "Không xác định";
}

export function ledgerTypeLabel(type: string | null | undefined): string {
  const key = (type ?? "").trim().toUpperCase();
  if (key === "COMMISSION_ACCRUAL") return "Ghi nhận hoa hồng";
  if (key === "PAYOUT") return "Chi trả đại lý";
  if (key === "ADJUSTMENT") return "Điều chỉnh";
  return key || "Không xác định";
}

export function shortDateTimeVi(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" });
}
