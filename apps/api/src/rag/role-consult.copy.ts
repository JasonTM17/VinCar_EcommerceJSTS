export type BuyerBrief = {
  audience: 'buyer';
  orderCount: number;
  openOrderCount: number;
  depositDueVnd: string;
  upcomingTestDrives: number;
  activeQuotes: number;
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

/** Deterministic advice. Every figure is copied from the brief; nothing is estimated here. */
export function buyerConsultText(brief: BuyerBrief): string {
  return [
    'Tư vấn theo hồ sơ của anh/chị:',
    `• Đơn đã tạo: ${brief.orderCount}, trong đó đang xử lý: ${brief.openOrderCount}.`,
    `• Cọc còn phải thanh toán: ${brief.depositDueVnd} VND.`,
    `• Lịch lái thử đã xác nhận: ${brief.upcomingTestDrives}.`,
    `• Báo giá còn hiệu lực: ${brief.activeQuotes}.`,
    'Đây là mô phỏng theo dữ liệu tài khoản, không phải phê duyệt tín dụng.',
  ].join('\n');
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
