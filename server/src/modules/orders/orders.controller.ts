import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { OrderStatus, Role } from '@prisma/client';
import { Request } from 'express';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CreateDepositDto } from './dto/create-deposit.dto';
import { OrdersService } from './orders.service';

@ApiTags('Orders & Deposits (Đặt cọc xe)')
@Controller('orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Post('deposit')
  @ApiOperation({ summary: 'Tạo đơn đặt cọc xe trực tuyến và nhận URL thanh toán VNPay' })
  createDeposit(@Body() dto: CreateDepositDto, @Req() req: Request) {
    const clientIp = (req.headers['x-forwarded-for'] as string) || req.socket.remoteAddress || '127.0.0.1';
    return this.ordersService.createDeposit(dto, undefined, clientIp);
  }

  @Get('payment-return')
  @ApiOperation({ summary: 'Endpoint tiếp nhận kết quả trả về từ cổng thanh toán VNPay' })
  handlePaymentReturn(@Query() query: Record<string, string>) {
    return this.ordersService.handlePaymentReturn(query);
  }

  @Get('my-orders')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Lấy danh sách các đơn đặt cọc của người dùng đang đăng nhập' })
  getMyOrders(@CurrentUser() user: any) {
    return this.ordersService.getMyOrders(user.id);
  }

  @Get(':orderNumber')
  @ApiOperation({ summary: 'Tra cứu thông tin đơn cọc qua mã đơn hàng (VF-YYYYMMDD-XXXX)' })
  getOrderByNumber(@Param('orderNumber') orderNumber: string) {
    return this.ordersService.getOrderByNumber(orderNumber);
  }

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.STAFF)
  @ApiBearerAuth()
  @ApiOperation({ summary: '[Staff/Admin] Danh sách tất cả đơn đặt cọc' })
  @ApiQuery({ name: 'status', enum: OrderStatus, required: false })
  findAll(@Query('status') status?: OrderStatus) {
    return this.ordersService.findAll(status);
  }
}
