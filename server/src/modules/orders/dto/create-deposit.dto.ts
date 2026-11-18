import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsNotEmpty, IsNumber, IsOptional, IsString } from 'class-validator';

export class CreateDepositDto {
  @ApiProperty({ example: 'Trần Thị Ngọc Quyên' })
  @IsNotEmpty({ message: 'Họ tên người đặt cọc không được để trống' })
  @IsString()
  customerName: string;

  @ApiProperty({ example: '0988776655' })
  @IsNotEmpty({ message: 'Số điện thoại không được để trống' })
  @IsString()
  customerPhone: string;

  @ApiProperty({ example: 'ngocquyen@gmail.com' })
  @IsEmail({}, { message: 'Email không hợp lệ' })
  customerEmail: string;

  @ApiProperty({ example: '079204012345', required: false })
  @IsOptional()
  @IsString()
  citizenId?: string;

  @ApiProperty({ example: 'uuid-of-model-id' })
  @IsNotEmpty({ message: 'Mẫu xe không được để trống' })
  @IsString()
  modelId: string;

  @ApiProperty({ example: 'uuid-of-variant-id' })
  @IsNotEmpty({ message: 'Phiên bản xe không được để trống' })
  @IsString()
  variantId: string;

  @ApiProperty({ example: 'uuid-of-color-id' })
  @IsNotEmpty({ message: 'Màu sắc xe không được để trống' })
  @IsString()
  colorId: string;

  @ApiProperty({ example: 'uuid-of-showroom-id' })
  @IsNotEmpty({ message: 'Showroom nhận xe không được để trống' })
  @IsString()
  showroomId: string;

  @ApiProperty({ example: 15000000, description: 'Số tiền đặt cọc (VNĐ)' })
  @IsNotEmpty()
  @IsNumber()
  depositAmount: number;

  @ApiProperty({ example: 'VNPAY', enum: ['VNPAY', 'MOMO', 'BANK_TRANSFER'] })
  @IsNotEmpty()
  @IsString()
  paymentMethod: string;
}
