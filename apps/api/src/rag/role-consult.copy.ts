export type BuyerOrderBrief = {
  vehicleName: string;
  status: string;
  amountVnd: string;
  dealerName: string;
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

export type SellerBrief = {
  audience: 'seller';
  dealerName: string;
  orderCount: number;
  openOrderCount: number;
  gmvVnd: string;
  inStockUnits: number;
  upcomingTestDrives: number;
  pendingPayoutVnd: string;
};

const ORDER_STATUS_VI: Record<string, string> = {
  PENDING_DEPOSIT: 'chờ đặt cọc',
  DEPOSIT_PAID: 'đã đặt cọc',
  ALLOCATED: 'đã phân bổ xe',
  DELIVERED: 'đã bàn giao',
  CANCELLED: 'đã hủy',
};

function statusVi(status: string): string {
  return ORDER_STATUS_VI[status] ?? status;
}

function formatVndBrief(value: string): string {
  try {
    return `${BigInt(value).toLocaleString('vi-VN')} ₫`;
  } catch {
    return `${value} VND`;
  }
}

/** Deterministic advice. Every figure is copied from the brief; nothing is estimated here. */
export function buyerConsultText(brief: BuyerBrief): string {
  const lines: string[] = ['Tư vấn theo hồ sơ của anh/chị:'];
  lines.push(`• Đơn đã tạo: ${brief.orderCount}, trong đó đang xử lý: ${brief.openOrderCount}.`);
  lines.push(`• Cọc còn phải thanh toán: ${formatVndBrief(brief.depositDueVnd)}.`);
  lines.push(`• Lịch lái thử đã xác nhận: ${brief.upcomingTestDrives}.`);
  lines.push(`• Báo giá còn hiệu lực: ${brief.activeQuotes}.`);

  if (brief.recentOrders.length > 0) {
    lines.push('Đơn gần đây:');
    for (const order of brief.recentOrders) {
      lines.push(`  - ${order.vehicleName} (${statusVi(order.status)}) — ${formatVndBrief(order.amountVnd)} tại ${order.dealerName}.`);
    }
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
  return [
    `Tư vấn vận hành showroom ${brief.dealerName}:`,
    `• Đơn của showroom: ${brief.orderCount}, đang xử lý: ${brief.openOrderCount}.`,
    `• GMV đơn chưa hủy: ${brief.gmvVnd} VND.`,
    `• Xe đang có trong kho: ${brief.inStockUnits}.`,
    `• Lịch lái thử từ hôm nay: ${brief.upcomingTestDrives}.`,
    `• Payout đang chờ: ${brief.pendingPayoutVnd} VND.`,
    'Chỉ dùng số của showroom này. Không suy ra dữ liệu đại lý khác.',
  ].join('\n');
}
