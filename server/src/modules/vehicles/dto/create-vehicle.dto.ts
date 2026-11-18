import { ApiProperty } from '@nestjs/swagger';
import { VehicleCategory, VehicleType } from '@prisma/client';
import { IsBoolean, IsEnum, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, Min } from 'class-validator';

export class CreateVehicleDto {
  @ApiProperty({ example: 'VinFast VF 7 EV' })
  @IsNotEmpty()
  @IsString()
  name: string;

  @ApiProperty({ example: 'vinfast-vf-7' })
  @IsNotEmpty()
  @IsString()
  slug: string;

  @ApiProperty({ enum: VehicleType, example: VehicleType.CAR })
  @IsEnum(VehicleType)
  type: VehicleType;

  @ApiProperty({ enum: VehicleCategory, example: VehicleCategory.EV_5P, required: false })
  @IsOptional()
  @IsEnum(VehicleCategory)
  category?: VehicleCategory;

  @ApiProperty({ example: 5, required: false })
  @IsOptional()
  @IsInt()
  @Min(1)
  passengerCapacity?: number;

  @ApiProperty({ example: 450, required: false })
  @IsOptional()
  @IsInt()
  @Min(50)
  payloadKg?: number;

  @ApiProperty({ example: 'Khởi đầu xu hướng xanh mới' })
  @IsOptional()
  @IsString()
  tagline?: string;

  @ApiProperty({ example: 'Chi tiết dòng xe VinFast VF 6...' })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiProperty({ example: 675000000 })
  @IsNotEmpty()
  @IsNumber()
  basePrice: number;

  @ApiProperty({ example: 'https://storage.googleapis.com/vinfast-data/vf6.png' })
  @IsNotEmpty()
  @IsString()
  thumbnailUrl: string;

  @ApiProperty({ example: true, required: false })
  @IsOptional()
  @IsBoolean()
  isFeatured?: boolean;
}
