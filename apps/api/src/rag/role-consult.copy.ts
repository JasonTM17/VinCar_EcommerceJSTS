import type { ConsultOrderFacts } from './rag-order-facts';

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
  /** Selected order (only when the caller named an owned orderId). */
  order?: ConsultOrderFacts;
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
  /** Selected order (only when the caller named an order in this dealer scope). */
  order?: ConsultOrderFacts;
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

function dateBrief(iso: string | null | undefined): string {
  return iso ? iso.slice(0, 10) : '';
}

function dateTimeBrief(iso: string | null | undefined): string {
  return iso ? `${iso.slice(0, 10)} ${iso.slice(11, 16)}`.trim() : '';
}

function selectedOrderVehicleText(order: ConsultOrderFacts): string {
  const parts = [order.vehicle.modelName];
  if (order.vehicle.trimName) parts.push(`bản ${order.vehicle.trimName}`);
  if (order.vehicle.colorName) parts.push(`màu ${order.vehicle.colorName}`);
  return parts.join(' ');
}

/**
 * Deterministic explanation of one selected order. Every number/status comes
 * straight from the bounded facts; nothing is estimated and no other account
 * data can enter because the fact object carries none.
 */
export function consultOrderText(order: ConsultOrderFacts, audience: 'buyer' | 'seller' | 'admin' = 'buyer'): string {
  const lines: string[] = [];
  const dealerLocation = order.dealer.city ? `, ${order.dealer.city}` : '';
  lines.push(
    `Mã đơn: ${order.orderId}${order.orderCode && order.orderCode !== order.orderId ? ` (mã ngắn ${order.orderCode})` : ''} — trạng thái ${statusVi(order.status)} (${order.status}), tạo ngày ${dateTimeBrief(order.createdAt) || 'không rõ'}.`,
  );
  lines.push(
    `Xe: ${selectedOrderVehicleText(order)}${order.vehicle.modelSlug ? ` (${order.vehicle.modelSlug})` : ''}; showroom ${order.dealer.name}${dealerLocation}.`,
  );
  lines.push(
    `Tiền: giá trị đơn ${formatVndBrief(order.amounts.amountVnd)}, giảm giá ${formatVndBrief(order.amounts.discountVnd)}, phải trả ${formatVndBrief(order.amounts.payableVnd)}, cọc ${formatVndBrief(order.amounts.depositVnd)}, đã thanh toán ${formatVndBrief(order.amounts.paidVnd)}, cọc còn thiếu ${formatVndBrief(order.amounts.outstandingDepositVnd)}.`,
  );
  if (hasAmount(order.amounts.quoteTotalVnd)) {
    lines.push(`Giá báo giá gốc: ${formatVndBrief(order.amounts.quoteTotalVnd)}.`);
  }
  if (order.coupon) {
    lines.push(
      `Coupon: ${order.coupon.code}${order.coupon.name ? ` (${order.coupon.name})` : ''} — giảm ${formatVndBrief(order.coupon.discountVnd)}.`,
    );
  }
  if (order.campaignCode) lines.push(`Chiến dịch: ${order.campaignCode}.`);
  if (order.referral) {
    lines.push(
      `Giới thiệu: mã ${order.referral.code}, trạng thái ${order.referral.status}, thưởng ${formatVndBrief(order.referral.rewardVnd)}${order.referral.rewardType ? ` (${order.referral.rewardType})` : ''}.`,
    );
  }
  if (order.tradeIn) {
    const vehicle = [order.tradeIn.brand, order.tradeIn.model, order.tradeIn.year ? String(order.tradeIn.year) : null]
      .filter((part): part is string => !!part)
      .join(' ');
    const mileage = order.tradeIn.mileageKm !== null ? `, ${order.tradeIn.mileageKm} km` : '';
    const status = order.tradeIn.status ? `, trạng thái ${order.tradeIn.status}` : '';
    const offer = hasAmount(order.tradeIn.offerVnd) ? `, định giá ${formatVndBrief(order.tradeIn.offerVnd)}` : '';
    const credit = hasAmount(order.tradeIn.creditVnd) ? `, khoản trừ ${formatVndBrief(order.tradeIn.creditVnd)}` : '';
    lines.push(`Thu cũ đổi mới: ${vehicle || 'xe cũ'}${mileage}${status}${offer}${credit}.`);
  }
  order.payments.forEach((payment, index) => {
    const events = payment.events.length > 0
      ? `; sự kiện: ${payment.events.map((event) => `${event.type}${event.createdAt ? ` lúc ${dateTimeBrief(event.createdAt)}` : ''}`).join(', ')}`
      : '';
    lines.push(
      `Thanh toán ${index + 1}: ${paymentStatusVi(payment.status)} ${formatVndBrief(payment.amountVnd)}${payment.createdAt ? ` ngày ${dateTimeBrief(payment.createdAt)}` : ''}${payment.provider ? ` qua ${payment.provider}` : ''}${events}.`,
    );
  });
  order.refunds.forEach((refund) => {
    lines.push(
      `Hoàn cọc: ${refundStatusVi(refund.status)} ${formatVndBrief(refund.amountVnd)}${refund.reason ? `, lý do: ${refund.reason}` : ''}${refund.createdAt ? `, tạo ngày ${dateBrief(refund.createdAt)}` : ''}.`,
    );
  });
  if (order.reservation) {
    const reservation = order.reservation;
    const unit = reservation.modelName
      ? `${reservation.modelName}${reservation.trimName ? ` ${reservation.trimName}` : ''}`
      : reservation.trimName
        ? reservation.trimName
        : 'xe';
    lines.push(
      `Giữ xe: ${reservationStatusVi(reservation.status)}${reservation.expiresAt ? `, hết hạn ${dateBrief(reservation.expiresAt)}` : ''}, VIN ${reservation.vin ?? 'chưa có'}, trạng thái xe ${reservation.unitStatus ?? 'không rõ'} (${unit}).`,
    );
  }
  if (order.timeline.length > 0) {
    const recent = order.timeline.slice(-8).map((entry) => {
      const label = entry.eventType ? `${entry.kind}(${entry.eventType})` : entry.kind;
      const detail = entry.detail ? ` ${entry.detail}` : '';
      return `${dateTimeBrief(entry.at)} ${label}${detail}${entry.status ? ` [${entry.status}]` : ''}${entry.amountVnd ? ` ${formatVndBrief(entry.amountVnd)}` : ''}`;
    });
    lines.push(`Dòng thời gian: ${recent.join(' → ')}.`);
  }
  if (audience === 'admin' && order.auditLogs && order.auditLogs.length > 0) {
    lines.push(
      `Kiểm toán: ${order.auditLogs
        .slice(-8)
        .map((audit) => `${audit.createdAt ? dateTimeBrief(audit.createdAt) : 'không rõ'} ${audit.action}${audit.resource ? ` (${audit.resource})` : ''}`)
        .join(', ')}.`,
    );
    if (order.commissionVnd) lines.push(`Hoa hồng nền tảng: ${formatVndBrief(order.commissionVnd)}.`);
  }
  lines.push(...selectedOrderAdvice(order));
  return lines.join('\n');
}

function selectedOrderAdvice(order: ConsultOrderFacts): string[] {
  const lines: string[] = [];
  const latestPayment = order.payments[order.payments.length - 1];
  const latestRefund = order.refunds[order.refunds.length - 1];
  switch (order.status) {
    case 'PENDING_DEPOSIT':
      lines.push(
        `Lý do trạng thái: đơn đã tạo nhưng chưa nhận cọc${hasAmount(order.amounts.depositVnd) ? ` ${formatVndBrief(order.amounts.depositVnd)}` : ''}.`,
      );
      lines.push(
        `Bước tiếp theo: thanh toán cọc${hasAmount(order.amounts.outstandingDepositVnd) ? ` còn thiếu ${formatVndBrief(order.amounts.outstandingDepositVnd)}` : hasAmount(order.amounts.depositVnd) ? ` ${formatVndBrief(order.amounts.depositVnd)}` : ''} để chuyển sang đã đặt cọc; nếu giao dịch thất bại hoặc đang chờ xác nhận, thử lại hoặc chờ xác nhận.`,
      );
      break;
    case 'DEPOSIT_PAID':
      lines.push(
        `Lý do trạng thái: đơn đã nhận cọc${hasAmount(order.amounts.depositVnd) ? ` ${formatVndBrief(order.amounts.depositVnd)}` : ''}.`,
      );
      lines.push(
        `Bước tiếp theo: showroom phân bổ xe${order.reservation?.vin ? ` với VIN ${order.reservation.vin}` : ''} và thu phần còn lại trước khi bàn giao.`,
      );
      break;
    case 'ALLOCATED':
      lines.push(
        `Lý do trạng thái: xe đã được phân bổ${order.reservation?.vin ? ` với VIN ${order.reservation.vin}` : ''}${order.vehicle.trimName ? ` bản ${order.vehicle.trimName}` : ''}.`,
      );
      lines.push(
        `Bước tiếp theo: hoàn tất thanh toán phần còn lại (phải trả ${formatVndBrief(order.amounts.payableVnd)}, đã thanh toán ${formatVndBrief(order.amounts.paidVnd)}) và nhận xe/bàn giao.`,
      );
      break;
    case 'DELIVERED':
      lines.push('Lý do trạng thái: đơn đã bàn giao xong.');
      lines.push('Bước tiếp theo: theo dõi bảo hành/bảo dưỡng; nếu có hoàn cọc cần kiểm tra mục hoàn cọc.');
      break;
    case 'CANCELLED':
      lines.push('Lý do trạng thái: đơn đã hủy.');
      lines.push(
        latestRefund
          ? `Bước tiếp theo: theo dõi yêu cầu hoàn cọc ${refundStatusVi(latestRefund.status)}${hasAmount(latestRefund.amountVnd) ? ` ${formatVndBrief(latestRefund.amountVnd)}` : ''}; nếu bị từ chối, xem lý do và liên hệ showroom.`
          : 'Bước tiếp theo: nếu đã đặt cọc, liên hệ showroom để tạo yêu cầu hoàn cọc.',
      );
      break;
    default:
      lines.push(`Lý do trạng thái: đơn đang ở trạng thái ${statusVi(order.status)}.`);
      lines.push('Bước tiếp theo: kiểm tra thanh toán, hoàn cọc và liên hệ showroom nếu cần hỗ trợ.');
  }
  if (latestPayment) {
    let note = 'kiểm tra lại trạng thái giao dịch';
    if (latestPayment.status === 'SUCCEEDED') note = 'đã thanh toán thành công';
    else if (latestPayment.status === 'CREATED') note = 'đang chờ thanh toán/xác nhận';
    else if (latestPayment.status === 'FAILED') note = 'thất bại, cần thanh toán lại';
    else if (latestPayment.status === 'REFUND_PENDING') note = 'đang chờ hoàn tiền';
    else if (latestPayment.status === 'REFUNDED') note = 'đã hoàn tiền';
    lines.push(
      `Giải thích thanh toán: giao dịch gần nhất ${paymentStatusVi(latestPayment.status)} ${formatVndBrief(latestPayment.amountVnd)} (${note})${latestPayment.events.length > 0 ? `; sự kiện gần nhất: ${latestPayment.events[latestPayment.events.length - 1].type}` : ''}.`,
    );
  }
  if (latestRefund) {
    lines.push(
      `Giải thích hoàn cọc: yêu cầu ${refundStatusVi(latestRefund.status)} ${formatVndBrief(latestRefund.amountVnd)}${latestRefund.reason ? `, lý do: ${latestRefund.reason}` : ''}.`,
    );
  }
  return lines;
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
  if (brief.order) {
    lines.push('Đơn đang xem:');
    lines.push(consultOrderText(brief.order, 'buyer'));
  }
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
  if (brief.order) {
    lines.push('Đơn đang xem của showroom:');
    lines.push(consultOrderText(brief.order, 'seller'));
  }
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
