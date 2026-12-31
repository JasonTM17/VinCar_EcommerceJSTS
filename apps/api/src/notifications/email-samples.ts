/**
 * Representative sample payloads for admin template preview and test sends.
 * All values are synthetic; no customer data is read from the database.
 */
export function buildEmailSamplePayload(type: string): Record<string, unknown> {
  const futureEndsAt = new Date(Date.now() + 14 * 86400000).toISOString();
  const welcomeOffer = {
    couponCode: 'WELCOME500',
    couponName: 'Giảm 5 triệu cho đơn đầu tiên',
    description: 'Áp dụng cho đơn hàng từ 100 triệu VND.',
    discountType: 'FIXED',
    discountValue: '5000000',
    maxDiscountVnd: null,
    minOrderVnd: '100000000',
    endsAt: futureEndsAt,
  };
  const tetOffer = {
    couponCode: 'TET5PERCENT',
    couponName: 'Tết giảm 5%',
    description: 'Giảm 5% giá trị đơn.',
    discountType: 'PERCENTAGE',
    discountValue: '500',
    maxDiscountVnd: '30000000',
    minOrderVnd: '200000000',
    endsAt: futureEndsAt,
  };
  const dealer = {
    dealerName: 'Lạc Việt Hà Nội',
    dealerAddress: '1 Đường Láng',
    dealerCity: 'Hà Nội',
  };

  switch (type) {
    case 'ORDER_CREATED':
      return {
        userId: 'sample-user',
        orderId: 'ORD-0001',
        payableVnd: '850000000',
        depositVnd: '85000000',
        ...dealer,
      };
    case 'PAYMENT_SUCCEEDED':
      return { userId: 'sample-user', orderId: 'ORD-0001', amountVnd: '85000000' };
    case 'TEST_DRIVE_BOOKED':
      return {
        userId: 'sample-user',
        bookingId: 'TD-0001',
        modelSlug: 'lv-5-suv',
        ...dealer,
        slotDate: '2030-01-01T00:00:00.000Z',
        startTime: '09:00',
        deliveryMode: 'AT_DEALER',
      };
    case 'TEST_DRIVE_REMINDER':
      return {
        userId: 'sample-user',
        bookingId: 'TD-0001',
        modelSlug: 'lv-5-suv',
        ...dealer,
        slotDate: '2030-01-01T00:00:00.000Z',
        startTime: '09:00',
        deliveryMode: 'AT_HOME',
        homeAddress: '12 Nguyễn Huệ',
        homeWard: 'Phường Bến Nghé',
        homeDistrict: 'Quận 1',
        homeCity: 'Hồ Chí Minh',
      };
    case 'SERVICE_BOOKING_BOOKED':
      return {
        userId: 'sample-user',
        bookingId: 'SV-0001',
        serviceType: 'MAINTENANCE',
        vehiclePlate: '30A-123.45',
        modelSlug: 'lv-5-suv',
        ...dealer,
        slotDate: '2030-01-01T00:00:00.000Z',
        startTime: '09:00',
        note: 'Kiểm tra định kỳ',
      };
    case 'PRICE_DROP_ALERT':
      return {
        userId: 'sample-user',
        model: 'LV-5 SUV',
        trim: 'Plus',
        modelSlug: 'lv-5-suv',
        trimId: 'trim-1',
        old: '850000000',
        new: '800000000',
        href: '/vehicles/lv-5-suv?from=price-alert&trim=trim-1',
      };
    case 'CART_DISCOUNT_ALERT':
      return {
        userId: 'sample-user',
        model: 'LV-5 SUV',
        trim: 'Plus',
        modelSlug: 'lv-5-suv',
        promotionName: 'Ưu đãi mùa hè',
        promotionCode: 'SUMMER5',
        discountVnd: '25000000',
        finalPrice: '825000000',
        endsAt: futureEndsAt,
        href: '/cart',
      };
    case 'ORDER_CANCELLED':
      return { userId: 'sample-user', orderId: 'ORD-0001', refundVnd: '85000000' };
    case 'REFUND_REQUESTED':
    case 'REFUND_PROCESSED':
    case 'REFUND_REJECTED':
      return { userId: 'sample-user', orderId: 'ORD-0001', refundId: 'RF-0001', amountVnd: '85000000' };
    case 'PASSWORD_RESET':
      return {
        userId: 'sample-user',
        resetUrl: 'https://lacviet-ev.vercel.app/login?resetToken=sample-preview-only',
      };
    case 'USER_REGISTERED':
      return { userId: 'sample-user', displayName: 'Nguyễn Văn A', offer: welcomeOffer };
    case 'PROMOTION_OCCASION':
      return {
        userId: 'sample-user',
        displayName: 'Nguyễn Văn A',
        occasionCode: 'TET',
        occasionName: 'Tết Nguyên Đán',
        occasionTheme: 'tet',
        occasionEyebrow: 'Ưu đãi đầu xuân',
        occasionHeadline: 'Xuân an khang, vạn dặm bình an',
        occasionMessage:
          'Chúc bạn và gia đình một mùa Tết ấm áp, an khang. Lạc Việt EV gửi bạn ưu đãi đặc biệt để khởi đầu năm mới thật trọn vẹn.',
        offer: tetOffer,
        href: '/vehicles?utm_source=email&utm_medium=occasion&utm_campaign=tet',
      };
    default:
      return { userId: 'sample-user' };
  }
}
