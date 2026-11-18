import { Injectable, NotFoundException } from '@nestjs/common';
import { OrderStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateDepositDto } from './dto/create-deposit.dto';
import { VnpayService } from './vnpay.service';

@Injectable()
export class OrdersService {
  constructor(
    private prisma: PrismaService,
    private vnpayService: VnpayService,
  ) {}

  async createDeposit(dto: CreateDepositDto, userId?: string, clientIp: string = '127.0.0.1') {
    // 1. Kiểm tra tồn tại của các thành phần xe
    const [model, variant, color, showroom] = await Promise.all([
      this.prisma.vehicleModel.findUnique({ where: { id: dto.modelId } }),
      this.prisma.vehicleVariant.findUnique({ where: { id: dto.variantId } }),
      this.prisma.vehicleColor.findUnique({ where: { id: dto.colorId } }),
      this.prisma.showroom.findUnique({ where: { id: dto.showroomId } }),
    ]);

    if (!model || !variant || !color || !showroom) {
      throw new NotFoundException('Thông tin xe, phiên bản, màu sắc hoặc showroom không hợp lệ');
    }

    // 2. Tính tổng giá xe
    const totalCarPrice = Number(variant.price) + Number(color.extraPrice);

    // 3. Sinh mã đơn hàng duy nhất: VF-YYYYMMDD-XXXX
    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const orderNumber = `VF-${dateStr}-${randomSuffix}`;

    // 4. Lưu đơn hàng vào cơ sở dữ liệu
    const order = await this.prisma.order.create({
      data: {
        orderNumber,
        userId,
        customerName: dto.customerName,
        customerPhone: dto.customerPhone,
        customerEmail: dto.customerEmail,
        citizenId: dto.citizenId,
        modelId: dto.modelId,
        variantId: dto.variantId,
        colorId: dto.colorId,
        showroomId: dto.showroomId,
        depositAmount: dto.depositAmount,
        totalCarPrice,
        status: OrderStatus.AWAITING_PAYMENT,
        paymentMethod: dto.paymentMethod,
      },
      include: {
        model: { select: { name: true, thumbnailUrl: true } },
        variant: { select: { name: true, batteryOption: true } },
        color: { select: { colorName: true, imageUrl: true } },
        showroom: { select: { name: true, address: true } },
      },
    });

    // 5. Nếu chọn VNPay thì tạo đường dẫn thanh toán trực tuyến
    let paymentUrl: string | null = null;
    if (dto.paymentMethod === 'VNPAY') {
      paymentUrl = this.vnpayService.createPaymentUrl(orderNumber, dto.depositAmount, clientIp);
    }

    return {
      message: 'Tạo đơn đặt cọc thành công',
      orderNumber,
      order,
      paymentUrl,
    };
  }

  async handlePaymentReturn(query: Record<string, string>) {
    const { isSuccess, orderNumber } = this.vnpayService.verifyReturnUrl(query);

    const order = await this.prisma.order.findUnique({
      where: { orderNumber },
    });

    if (!order) {
      throw new NotFoundException(`Không tìm thấy đơn hàng ${orderNumber}`);
    }

    if (isSuccess && order.status === OrderStatus.AWAITING_PAYMENT) {
      await this.prisma.order.update({
        where: { orderNumber },
        data: {
          status: OrderStatus.PAID,
          transactionId: query['vnp_TransactionNo'] || 'VNPAY_' + Date.now(),
          paidAt: new Date(),
        },
      });
    }

    return {
      success: isSuccess,
      orderNumber,
      transactionId: query['vnp_TransactionNo'],
      message: isSuccess
        ? 'Thanh toán tiền đặt cọc thành công! VinFast trân trọng cảm ơn quý khách.'
        : 'Thanh toán không thành công hoặc đã bị hủy bỏ.',
    };
  }

  async getOrderByNumber(orderNumber: string) {
    const order = await this.prisma.order.findUnique({
      where: { orderNumber },
      include: {
        model: true,
        variant: true,
        color: true,
        showroom: true,
      },
    });

    if (!order) {
      throw new NotFoundException(`Không tìm thấy đơn hàng: ${orderNumber}`);
    }

    return order;
  }

  async getMyOrders(userId: string) {
    return this.prisma.order.findMany({
      where: { userId },
      include: {
        model: true,
        variant: true,
        color: true,
        showroom: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findAll(status?: OrderStatus) {
    const where: any = {};
    if (status) where.status = status;

    return this.prisma.order.findMany({
      where,
      include: {
        model: true,
        variant: true,
        color: true,
        showroom: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }
}
