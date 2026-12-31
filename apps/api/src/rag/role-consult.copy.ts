export type BuyerOrderBrief = {
  /** Short display suffix of the order id, never the full identifier. */
  orderCode?: string;
  vehicleName: string;
  trimName?: string | null;
  status: string;
  amountVnd: string;
  discountVnd?: string;
  depositVnd?: string;
  createdAt?: string;
  dealerName: string;
  couponCode?: string | null;
  paymentStatus?: string | null;
  paymentAmountVnd?: string | null;
  refundStatus?: string | null;
  refundAmountVnd?: string | null;
  reservationStatus?: string | null;
  vin?: string | null;
};

export type BuyerQuoteBrief = {
  vehicleName: string;
  totalVnd: string;
  expiresAt: string;
};

export type BuyerTestDriveBrief = {
  modelSlug: string;
  dealerName: string;
  date: string;
  startTime: string;
};

export type BuyerBrief = {
  audience: 'buyer';
  orderCount: number;
  openOrderCount: number;
  depositDueVnd: string;
  upcomingTestDrives: number;
  activeQuotes: number;
  /** Detailed rows so the consulting LLM can give personalized next-step
   * advice instead of reciting bare counts. Bounded: at most 5 orders,
   * 5 quotes, 8 saved vehicles, 5 test drives. */
  recentOrders: BuyerOrderBrief[];
  activeQuoteDetails: BuyerQuoteBrief[];
  savedVehicles: string[];
  upcomingTestDriveDetails: BuyerTestDriveBrief[];
};

export type SellerOrderBrief = {
  orderCode: string;
  status: string;
  vehicleName: string;
  trimName?: string | null;
  amountVnd: string;
  discountVnd: string;
  depositVnd: string;
  createdAt: string;
  couponCode?: string | null;
  campaignCode?: string | null;
  paymentStatus?: string | null;
  paymentAmountVnd?: string | null;
  refundStatus?: string | null;
  refundAmountVnd?: string | null;
};

export type SellerBreakdownRow = {
  status: string;
  count: number;
  valueVnd: string;
};

export type SellerBrief = {
  audience: 'seller';
  dealerName: string;
  orderCount: number;
  openOrderCount: number;
  gmvVnd: string;
  inStockUnits: number;
  upcomingTestDrives: number;
  pendingPayoutVnd: string;
  /** Dealer-scoped aggregate breakdowns (exact server-side groupBy/aggregate
   * over this showroom's rows only; never another dealer or customer data). */
  ordersByStatus?: Array<{ status: string; count: number; valueVnd: string; depositVnd?: string }>;
  paymentsByStatus?: Array<{ status: string; count: number; amountVnd: string }>;
  refundsByStatus?: Array<{ status: string; count: number; amountVnd: string }>;
  refundsRequested?: number;
  refundsRequestedVnd?: string;
  inventoryByStatus?: Array<{ status: string; count: number }>;
  testDriveByStatus?: Array<{ status: string; count: number }>;
  discountTotalVnd?: string;
  couponRedemptions?: number;
  couponDiscountVnd?: string;
  recentOrders?: SellerOrderBrief[];
};

const ORDER_STATUS_VI: Record<string, string> = {
  PENDING_DEPOSIT: 'chờ đặt cọc',
  DEPOSIT_PAID: 'đã đặt cọc',
  ALLOCATED: 'đã phân bổ xe',
  DELIVERED: 'đã bàn giao',
  CANCELLED: 'đã hủy',
};

const PAYMENT_STATUS_VI: Record<string, string> = {
  CREATED: 'chờ thanh toán/xác nhận',
  SUCCEEDED: 'thành công',
  FAILED: 'thất bại',
  REFUND_PENDING: 'chờ hoàn tiền',
  REFUNDED: 'đã hoàn tiền',
};

const REFUND_STATUS_VI: Record<string, string> = {
  REQUESTED: 'chờ duyệt',
  APPROVED: 'đã duyệt',
  PROCESSED: 'đã chi trả',
  REJECTED: 'bị từ chối',
};

const RESERVATION_STATUS_VI: Record<string, string> = {
  HELD: 'đang giữ',
  RELEASED: 'đã nhả',
  CONVERTED: 'đã chuyển thành phân bổ',
};

const INVENTORY_STATUS_VI: Record<string, string> = {
  IN_STOCK: 'sẵn trong kho',
  IN_TRANSIT: 'đang vận chuyển',
  PREORDER: 'đặt trước',
  RESERVED: 'đang giữ',
  ALLOCATED: 'đã phân bổ',
  SOLD: 'đã bán',
};

const TEST_DRIVE_STATUS_VI: Record<string, string> = {
  CONFIRMED: 'đã xác nhận',
  PENDING: 'chờ xác nhận',
  CANCELLED: 'đã hủy',
  COMPLETED: 'đã hoàn tất',
  ABSENT: 'không đến',
};

function statusVi(status: string): string {
  return ORDER_STATUS_VI[status] ?? status;
}

function paymentStatusVi(status: string | null | undefined): string {
  return status ? PAYMENT_STATUS_VI[status] ?? status : '';
}

function refundStatusVi(status: string | null | undefined): string {
  return status ? REFUND_STATUS_VI[status] ?? status : '';
}

function reservationStatusVi(status: string | null | undefined): string {
  return status ? RESERVATION_STATUS_VI[status] ?? status : '';
}

function labelVi(map: Readonly<Record<string, string>>, status: string): string {
  return map[status] ?? status;
}

function formatVndBrief(value: string): string {
  try {
    return `${BigInt(value).toLocaleString('vi-VN')} ₫`;
  } catch {
    return `${value} VND`;
  }
}

function hasAmount(value: string | null | undefined): value is string {
  if (!value) return false;
  try {
    return BigInt(value) !== 0n;
  } catch {
    return false;
  }
}

/** Deterministic status explanation for one order; copies only brief fields. */
function orderStatusExplanation(order: BuyerOrderBrief): string {
  const parts: string[] = [];
  switch (order.status) {
    case 'PENDING_DEPOSIT':
      parts.push(
        hasAmount(order.depositVnd)
          ? `Đơn đã tạo nhưng chưa nhận cọc; cần thanh toán cọc ${formatVndBrief(order.depositVnd)} để chuyển sang trạng thái đã đặt cọc.`
          : 'Đơn đã tạo nhưng chưa thanh toán cọc.',
      );
      break;
    case 'DEPOSIT_PAID':
      parts.push('Đơn đã nhận cọc; bước tiếp theo là phân bổ xe và thanh toán phần còn lại.');
      break;
    case 'ALLOCATED':
      parts.push(
        order.vin
          ? `Xe đã được phân bổ${order.trimName ? ` bản ${order.trimName}` : ''} với VIN ${order.vin}; chờ bàn giao.`
          : 'Xe đã được phân bổ; chờ bàn giao.',
      );
      break;
    case 'DELIVERED':
      parts.push('Đơn đã bàn giao xong.');
      break;
    case 'CANCELLED':
      parts.push('Đơn đã hủy.');
      break;
    default:
      parts.push(`Đơn đang ở trạng thái ${statusVi(order.status)}.`);
  }
  if (order.paymentStatus) {
    const amount = hasAmount(order.paymentAmountVnd) ? ` (${formatVndBrief(order.paymentAmountVnd)})` : '';
    parts.push(`Thanh toán gần nhất: ${paymentStatusVi(order.paymentStatus)}${amount}.`);
  }
  if (order.refundStatus) {
    const amount = hasAmount(order.refundAmountVnd) ? ` (${formatVndBrief(order.refundAmountVnd)})` : '';
    parts.push(`Hoàn cọc: ${refundStatusVi(order.refundStatus)}${amount}.`);
  }
  if (order.reservationStatus && order.status !== 'ALLOCATED') {
    parts.push(`Giữ xe: ${reservationStatusVi(order.reservationStatus)}.`);
  }
  return parts.join(' ');
}

function orderDetailsText(order: BuyerOrderBrief): string {
  const details: string[] = [];
  if (order.orderCode) details.push(`mã ${order.orderCode}`);
  if (order.trimName) details.push(`bản ${order.trimName}`);
  if (order.createdAt) details.push(`ngày ${order.createdAt}`);
  if (hasAmount(order.discountVnd)) details.push(`giảm ${formatVndBrief(order.discountVnd!)}`);
  if (hasAmount(order.depositVnd)) details.push(`cọc ${formatVndBrief(order.depositVnd!)}`);
  if (order.couponCode) details.push(`coupon ${order.couponCode}`);
  if (order.paymentStatus) {
    const amount = hasAmount(order.paymentAmountVnd) ? ` (${formatVndBrief(order.paymentAmountVnd)})` : '';
    details.push(`thanh toán ${paymentStatusVi(order.paymentStatus)}${amount}`);
  }
  if (order.refundStatus) {
    const amount = hasAmount(order.refundAmountVnd) ? ` (${formatVndBrief(order.refundAmountVnd)})` : '';
    details.push(`hoàn cọc ${refundStatusVi(order.refundStatus)}${amount}`);
  }
  if (order.reservationStatus) details.push(`giữ xe ${reservationStatusVi(order.reservationStatus)}`);
  if (order.vin) details.push(`VIN ${order.vin}`);
  return details.length > 0 ? ` (${details.join(', ')})` : '';
}

function findMentionedBuyerOrder(question: string | undefined, orders: readonly BuyerOrderBrief[]): BuyerOrderBrief | null {
  if (!question) return null;
  const upper = question.toUpperCase();
  return (
    orders.find((order) => {
      const code = order.orderCode?.trim().toUpperCase();
      return !!code && code.length >= 4 && upper.includes(code);
    }) ?? null
  );
}

/** Deterministic advice. Every figure is copied from the brief; nothing is estimated here. */
export function buyerConsultText(brief: BuyerBrief, question?: string): string {
  const lines: string[] = ['Tư vấn theo hồ sơ của anh/chị:'];
  const mentioned = findMentionedBuyerOrder(question, brief.recentOrders);
  if (mentioned) {
    lines.push(`Đơn ${mentioned.orderCode}: ${orderStatusExplanation(mentioned)}`);
  }
  lines.push(`• Đơn đã tạo: ${brief.orderCount}, trong đó đang xử lý: ${brief.openOrderCount}.`);
  lines.push(`• Cọc còn phải thanh toán: ${formatVndBrief(brief.depositDueVnd)}.`);
  lines.push(`• Lịch lái thử đã xác nhận: ${brief.upcomingTestDrives}.`);
  lines.push(`• Báo giá còn hiệu lực: ${brief.activeQuotes}.`);

  if (brief.recentOrders.length > 0) {
    lines.push('Đơn gần đây:');
    for (const order of brief.recentOrders) {
      lines.push(
        `  - ${order.vehicleName} (${statusVi(order.status)}) — ${formatVndBrief(order.amountVnd)} tại ${order.dealerName}${orderDetailsText(order)}.`,
      );
    }
  }
  const pendingDeposit = brief.recentOrders.find((order) => order.status === 'PENDING_DEPOSIT');
  if (pendingDeposit) {
    const deposit = hasAmount(pendingDeposit.depositVnd) ? ` ${formatVndBrief(pendingDeposit.depositVnd)}` : '';
    lines.push(
      `• Cần làm ngay: thanh toán cọc${deposit} cho đơn ${pendingDeposit.orderCode ?? pendingDeposit.vehicleName} để chuyển sang đã đặt cọc.`,
    );
  }
  const pendingRefund = brief.recentOrders.find((order) => order.refundStatus === 'REQUESTED');
  if (pendingRefund) {
    const amount = hasAmount(pendingRefund.refundAmountVnd) ? ` ${formatVndBrief(pendingRefund.refundAmountVnd)}` : '';
    lines.push(
      `• Yêu cầu hoàn cọc${amount} cho đơn ${pendingRefund.orderCode ?? pendingRefund.vehicleName} đang chờ duyệt.`,
    );
  }
  if (brief.activeQuoteDetails.length > 0) {
    lines.push('Báo giá đang còn hiệu lực:');
    for (const quote of brief.activeQuoteDetails) {
      lines.push(`  - ${quote.vehicleName}: ${formatVndBrief(quote.totalVnd)}, hết hạn ${quote.expiresAt}.`);
    }
  }
  if (brief.savedVehicles.length > 0) {
    lines.push(`Xe đã lưu quan tâm: ${brief.savedVehicles.join(', ')}.`);
  }
  if (brief.upcomingTestDriveDetails.length > 0) {
    lines.push('Lịch lái thử sắp tới:');
    for (const td of brief.upcomingTestDriveDetails) {
      lines.push(`  - ${td.modelSlug} tại ${td.dealerName}, ${td.date} lúc ${td.startTime}.`);
    }
  }
  lines.push('Đây là mô phỏng theo dữ liệu tài khoản, không phải phê duyệt tín dụng.');
  return lines.join('\n');
}

export function sellerConsultText(brief: SellerBrief): string {
  const lines: string[] = [
    `Tư vấn vận hành showroom ${brief.dealerName}:`,
    `• Đơn của showroom: ${brief.orderCount}, đang xử lý: ${brief.openOrderCount}.`,
    `• GMV đơn chưa hủy: ${brief.gmvVnd} VND.`,
    `• Xe đang có trong kho: ${brief.inStockUnits}.`,
    `• Lịch lái thử từ hôm nay: ${brief.upcomingTestDrives}.`,
    `• Payout đang chờ: ${brief.pendingPayoutVnd} VND.`,
  ];
  if (brief.ordersByStatus && brief.ordersByStatus.length > 0) {
    lines.push(
      `• Đơn theo trạng thái: ${brief.ordersByStatus
        .filter((row) => row.count > 0)
        .map((row) => `${statusVi(row.status)} ${row.count} (${formatVndBrief(row.valueVnd)})`)
        .join('; ')}.`,
    );
  }
  if (brief.paymentsByStatus && brief.paymentsByStatus.length > 0) {
    lines.push(
      `• Thanh toán theo trạng thái: ${brief.paymentsByStatus
        .map((row) => `${paymentStatusVi(row.status)} ${row.count} (${formatVndBrief(row.amountVnd)})`)
        .join('; ')}.`,
    );
  }
  if (brief.refundsByStatus && brief.refundsByStatus.length > 0) {
    lines.push(
      `• Hoàn cọc theo trạng thái: ${brief.refundsByStatus
        .map((row) => `${refundStatusVi(row.status)} ${row.count} (${formatVndBrief(row.amountVnd)})`)
        .join('; ')}.`,
    );
  }
  if (brief.inventoryByStatus && brief.inventoryByStatus.length > 0) {
    lines.push(
      `• Tồn kho theo trạng thái: ${brief.inventoryByStatus
        .map((row) => `${labelVi(INVENTORY_STATUS_VI, row.status)} ${row.count}`)
        .join('; ')}.`,
    );
  }
  if (brief.testDriveByStatus && brief.testDriveByStatus.length > 0) {
    lines.push(
      `• Lái thử từ hôm nay theo trạng thái: ${brief.testDriveByStatus
        .map((row) => `${labelVi(TEST_DRIVE_STATUS_VI, row.status)} ${row.count}`)
        .join('; ')}.`,
    );
  }
  if (hasAmount(brief.discountTotalVnd) || hasAmount(brief.couponDiscountVnd)) {
    const parts: string[] = [];
    if (hasAmount(brief.discountTotalVnd)) parts.push(`tổng giảm giá đơn ${formatVndBrief(brief.discountTotalVnd)}`);
    if (brief.couponRedemptions) parts.push(`${brief.couponRedemptions} lượt coupon`);
    if (hasAmount(brief.couponDiscountVnd)) parts.push(`giảm từ coupon ${formatVndBrief(brief.couponDiscountVnd)}`);
    if (parts.length > 0) lines.push(`• Khuyến mãi: ${parts.join(', ')}.`);
  }
  if (brief.recentOrders && brief.recentOrders.length > 0) {
    lines.push('Đơn gần đây của showroom:');
    for (const order of brief.recentOrders) {
      const details: string[] = [];
      details.push(`mã ${order.orderCode}`);
      if (order.trimName) details.push(`bản ${order.trimName}`);
      if (hasAmount(order.discountVnd)) details.push(`giảm ${formatVndBrief(order.discountVnd)}`);
      if (hasAmount(order.depositVnd)) details.push(`cọc ${formatVndBrief(order.depositVnd)}`);
      if (order.couponCode) details.push(`coupon ${order.couponCode}`);
      if (order.campaignCode) details.push(`chiến dịch ${order.campaignCode}`);
      if (order.paymentStatus) {
        const amount = hasAmount(order.paymentAmountVnd) ? ` (${formatVndBrief(order.paymentAmountVnd)})` : '';
        details.push(`thanh toán ${paymentStatusVi(order.paymentStatus)}${amount}`);
      }
      if (order.refundStatus) {
        const amount = hasAmount(order.refundAmountVnd) ? ` (${formatVndBrief(order.refundAmountVnd)})` : '';
        details.push(`hoàn cọc ${refundStatusVi(order.refundStatus)}${amount}`);
      }
      lines.push(
        `  - ${order.vehicleName} (${statusVi(order.status)}) — ${formatVndBrief(order.amountVnd)} ngày ${order.createdAt}; ${details.join(', ')}.`,
      );
    }
  }
  lines.push('Chỉ dùng số của showroom này. Không suy ra dữ liệu đại lý khác.');
  return lines.join('\n');
}
