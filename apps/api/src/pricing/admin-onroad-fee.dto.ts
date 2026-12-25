import { IsDateString, IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export const ONROAD_FEE_TYPES = ['REGISTRATION', 'PLATE', 'OTHER'] as const;
export type OnRoadFeeType = (typeof ONROAD_FEE_TYPES)[number];

const CATEGORY_PATTERN = /^[A-Z0-9_]+$/;
const MONEY_PATTERN = /^\d+$/;

export class CreateOnRoadFeeRuleDto {
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  province!: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  @Matches(CATEGORY_PATTERN, { message: 'category may only contain uppercase letters, digits and "_"' })
  category?: string;

  @IsIn(ONROAD_FEE_TYPES)
  feeType!: OnRoadFeeType;

  @IsString()
  @MaxLength(15)
  @Matches(MONEY_PATTERN, { message: 'amountVnd must be a non-negative integer string' })
  amountVnd!: string;

  @IsDateString()
  effectiveFrom!: string;

  @IsOptional()
  @IsDateString()
  effectiveTo?: string | null;
}

export class UpdateOnRoadFeeRuleDto {
  @IsOptional()
  @IsString()
  @MaxLength(15)
  @Matches(MONEY_PATTERN, { message: 'amountVnd must be a non-negative integer string' })
  amountVnd?: string;

  @IsOptional()
  @IsDateString()
  effectiveFrom?: string;

  @IsOptional()
  @IsDateString()
  effectiveTo?: string | null;
}
