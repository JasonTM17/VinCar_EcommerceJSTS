import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class CreateTestDriveDto {
  @ApiProperty({ example: 'Nguyễn Văn An' })
  @IsNotEmpty({ message: 'Họ tên người lái thử không được để trống' })
  @IsString()
  customerName: string;

  @ApiProperty({ example: '0912345678' })
  @IsNotEmpty({ message: 'Số điện thoại không được để trống' })
  @IsString()
  customerPhone: string;

  @ApiProperty({ example: 'nguyenvanan@gmail.com' })
  @IsEmail({}, { message: 'Email không hợp lệ' })
  customerEmail: string;

  @ApiProperty({ example: 'B2-12345678', required: false })
  @IsOptional()
  @IsString()
  driverLicense?: string;

  @ApiProperty({ example: 'uuid-of-model-id' })
  @IsNotEmpty({ message: 'Mẫu xe lái thử không được để trống' })
  @IsString()
  modelId: string;

  @ApiProperty({ example: 'uuid-of-showroom-id' })
  @IsNotEmpty({ message: 'Showroom lái thử không được để trống' })
  @IsString()
  showroomId: string;

  @ApiProperty({ example: '2026-11-20T09:30:00.000Z' })
  @IsNotEmpty({ message: 'Ngày hẹn lái thử không được để trống' })
  preferredDate: string;

  @ApiProperty({ example: 'Muốn trải nghiệm tính năng ADAS trên cao tốc', required: false })
  @IsOptional()
  @IsString()
  notes?: string;
}
