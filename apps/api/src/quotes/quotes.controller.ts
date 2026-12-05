import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { ArrayMaxSize, IsArray, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { QuotesService } from './quotes.service';
class QuoteDto {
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

  @IsString()
  @MaxLength(64)
  province!: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  promotionCode?: string;

  @IsOptional()
  @IsIn(['PURCHASE', 'RENTAL'])
  batteryMode?: 'PURCHASE' | 'RENTAL';

  @IsOptional()
  @IsString()
  @MaxLength(64)
  batteryRentalPlanId?: string;
}
@Controller('quotes')
export class QuotesController {
  constructor(private readonly quotes: QuotesService) {}
  @Post() @UseGuards(AuthGuard) create(@CurrentUser() user: any, @Body() dto: QuoteDto) { return this.quotes.create(user.sub, dto); }
}
