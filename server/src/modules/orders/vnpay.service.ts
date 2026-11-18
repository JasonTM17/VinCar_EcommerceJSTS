import { Injectable } from '@nestjs/common';
import * as crypto from 'crypto';

@Injectable()
export class VnpayService {
  private tmnCode = process.env.VNPAY_TMN_CODE || '2QXUI4J4';
  private hashSecret = process.env.VNPAY_HASH_SECRET || 'RAOQZYVTBXENWFZEKLTOWY52DDUW5WVO';
  private vnpUrl = process.env.VNPAY_URL || 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html';
  private returnUrl = process.env.VNPAY_RETURN_URL || 'http://localhost:3000/payment-result';

  createPaymentUrl(orderNumber: string, amount: number, ipAddr: string = '127.0.0.1'): string {
    const date = new Date();
    const createDate = this.formatDate(date);

    // Chuẩn bị tham số theo đúng chuẩn tài liệu VNPay
    const vnpParams: Record<string, string> = {
      vnp_Version: '2.1.0',
      vnp_Command: 'pay',
      vnp_TmnCode: this.tmnCode,
      vnp_Locale: 'vn',
      vnp_CurrCode: 'VND',
      vnp_TxnRef: orderNumber,
      vnp_OrderInfo: `Dat coc xe VinFast ${orderNumber}`,
      vnp_OrderType: 'other',
      vnp_Amount: (amount * 100).toString(), // VNPay tính bằng đơn vị xu (nhân 100)
      vnp_ReturnUrl: this.returnUrl,
      vnp_IpAddr: ipAddr,
      vnp_CreateDate: createDate,
    };

    // Sắp xếp tham số theo alphabet
    const sortedParams = this.sortObject(vnpParams);

    const signData = Object.keys(sortedParams)
      .map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(sortedParams[key])}`)
      .join('&');

    const hmac = crypto.createHmac('sha512', this.hashSecret);
    const signed = hmac.update(Buffer.from(signData, 'utf-8')).digest('hex');

    const paymentUrl = `${this.vnpUrl}?${signData}&vnp_SecureHash=${signed}`;
    return paymentUrl;
  }

  verifyReturnUrl(query: Record<string, string>): { isSuccess: boolean; orderNumber: string } {
    const secureHash = query['vnp_SecureHash'];
    const vnpParams = { ...query };
    delete vnpParams['vnp_SecureHash'];
    delete vnpParams['vnp_SecureHashType'];

    const sortedParams = this.sortObject(vnpParams);
    const signData = Object.keys(sortedParams)
      .map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(sortedParams[key])}`)
      .join('&');

    const hmac = crypto.createHmac('sha512', this.hashSecret);
    const signed = hmac.update(Buffer.from(signData, 'utf-8')).digest('hex');

    const isMatch = secureHash === signed;
    const isSuccess = isMatch && query['vnp_ResponseCode'] === '00';

    return {
      isSuccess,
      orderNumber: query['vnp_TxnRef'],
    };
  }

  private sortObject(obj: Record<string, string>): Record<string, string> {
    const sorted: Record<string, string> = {};
    const keys = Object.keys(obj).sort();
    for (const key of keys) {
      sorted[key] = obj[key];
    }
    return sorted;
  }

  private formatDate(date: Date): string {
    const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
    const year = date.getFullYear();
    const month = pad(date.getMonth() + 1);
    const day = pad(date.getDate());
    const hours = pad(date.getHours());
    const minutes = pad(date.getMinutes());
    const seconds = pad(date.getSeconds());
    return `${year}${month}${day}${hours}${minutes}${seconds}`;
  }
}
