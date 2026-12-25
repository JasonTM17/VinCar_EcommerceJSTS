import { Body, Controller, Get, Post } from '@nestjs/common';
import { ArrayMaxSize, IsArray, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { PricingService } from './pricing.service';

export class ConfigurationDto {
  @IsString()
  @MaxLength(64)
  trimId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  colorId?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  optionIds?: string[];
}

/** Intersection types erase to Object at runtime, which the ValidationPipe skips — so on-road gets its own DTO. */
export class OnRoadDto extends ConfigurationDto {
  @IsString()
  @MaxLength(64)
  province!: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  promotionCode?: string;

  @IsOptional()
  @IsIn(['PURCHASE', 'RENTAL'])
  batteryMode?: 'PURCHASE' | 'RENTAL';

  @IsOptional()
  @IsString()
  @MaxLength(64)
  batteryRentalPlanId?: string;
}

@Controller()
export class PricingController {
  constructor(private readonly pricing: PricingService) {}

  @Post('configurations/validate')
  async validate(@Body() dto: ConfigurationDto) {
    const { config, errors } = await this.pricing.resolve(dto.trimId, dto.colorId, dto.optionIds ?? []);
    return {
      valid: errors.length === 0,
      errors,
      normalized: errors.length === 0
        ? {
            trimId: config.trim.id,
            colorId: config.color?.id ?? null,
            optionIds: config.options.map((o) => o.id),
          }
        : null,
    };
  }

  @Get('on-road/provinces')
  provinces() {
    return this.pricing.listProvinces();
  }

  @Post('on-road/simulate')
  onRoad(@Body() dto: OnRoadDto) {
    return this.pricing.onRoad(dto);
  }
}
