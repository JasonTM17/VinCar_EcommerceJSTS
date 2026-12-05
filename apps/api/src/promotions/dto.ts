import { ArrayMaxSize, ArrayUnique, IsArray, IsDateString, IsIn, IsInt, IsOptional, IsString, Max, Min, MinLength, ValidateIf } from 'class-validator';
import { Type } from 'class-transformer';
import { PROMOTION_ERRORS } from './promotions.constants';

export class CreatePromotionDto {
  @IsString()
  @MinLength(3)
  code!: string;

  @IsString()
  name!: string;

  @IsString()
  description!: string;

  @IsIn(['PERCENTAGE', 'FIXED'])
  discountType!: 'PERCENTAGE' | 'FIXED';

  /** Basis points for PERCENTAGE, VND for FIXED. */
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  discountValue!: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  maxDiscountVnd?: number;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  minVehiclePriceVnd!: number;

  @IsDateString()
  startsAt!: string;

  @IsDateString()
  endsAt!: string;

  @IsIn(['EXCLUSIVE', 'STACKABLE'])
  stacking!: 'EXCLUSIVE' | 'STACKABLE';

  @IsArray()
  @IsString({ each: true })
  @ArrayUnique()
  @ArrayMaxSize(50)
  modelIds!: string[];

  @IsArray()
  @IsString({ each: true })
  @ArrayUnique()
  @ArrayMaxSize(50)
  excludedTrimIds!: string[];
}

/**
 * Partial admin edit mirroring CreatePromotionDto field-for-field, plus the
 * legacy `status` toggle. Every field is optional so older status-only
 * clients keep working; domain rules the DTO cannot express (merged date
 * window, id existence, empty patch) are enforced in PromotionsService.update.
 *
 * Nullability contract: `description` and `maxDiscountVnd` are the only two
 * nullable columns, so an explicit JSON null there means "clear the value";
 * null on any other field is rejected as invalid input.
 */
export class UpdatePromotionDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsString({ message: PROMOTION_ERRORS.codeInvalid })
  @MinLength(3, { message: PROMOTION_ERRORS.codeInvalid })
  code?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsString({ message: PROMOTION_ERRORS.nameInvalid })
  name?: string;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsString({ message: PROMOTION_ERRORS.descriptionInvalid })
  description?: string | null;

  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(['PERCENTAGE', 'FIXED'], { message: PROMOTION_ERRORS.discountTypeInvalid })
  discountType?: 'PERCENTAGE' | 'FIXED';

  /** Basis points for PERCENTAGE, VND for FIXED. */
  @ValidateIf((_object, value) => value !== undefined)
  @Type(() => Number)
  @IsInt({ message: PROMOTION_ERRORS.discountValueInvalid })
  @Min(0, { message: PROMOTION_ERRORS.discountValueInvalid })
  @Max(Number.MAX_SAFE_INTEGER, { message: PROMOTION_ERRORS.discountValueInvalid })
  discountValue?: number;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @Type(() => Number)
  @IsInt({ message: PROMOTION_ERRORS.maxDiscountInvalid })
  @Min(0, { message: PROMOTION_ERRORS.maxDiscountInvalid })
  @Max(Number.MAX_SAFE_INTEGER, { message: PROMOTION_ERRORS.maxDiscountInvalid })
  maxDiscountVnd?: number | null;

  @ValidateIf((_object, value) => value !== undefined)
  @Type(() => Number)
  @IsInt({ message: PROMOTION_ERRORS.minVehiclePriceInvalid })
  @Min(0, { message: PROMOTION_ERRORS.minVehiclePriceInvalid })
  @Max(Number.MAX_SAFE_INTEGER, { message: PROMOTION_ERRORS.minVehiclePriceInvalid })
  minVehiclePriceVnd?: number;

  @ValidateIf((_object, value) => value !== undefined)
  @IsDateString({}, { message: PROMOTION_ERRORS.startsAtInvalid })
  startsAt?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsDateString({}, { message: PROMOTION_ERRORS.endsAtInvalid })
  endsAt?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(['EXCLUSIVE', 'STACKABLE'], { message: PROMOTION_ERRORS.stackingInvalid })
  stacking?: 'EXCLUSIVE' | 'STACKABLE';

  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(['ACTIVE', 'DISABLED'], { message: PROMOTION_ERRORS.statusInvalid })
  status?: 'ACTIVE' | 'DISABLED';

  @ValidateIf((_object, value) => value !== undefined)
  @IsArray({ message: PROMOTION_ERRORS.modelIdsInvalid })
  @IsString({ each: true, message: PROMOTION_ERRORS.modelIdsInvalid })
  @ArrayUnique({ message: PROMOTION_ERRORS.modelIdsInvalid })
  @ArrayMaxSize(50, { message: PROMOTION_ERRORS.modelIdsInvalid })
  modelIds?: string[];

  @ValidateIf((_object, value) => value !== undefined)
  @IsArray({ message: PROMOTION_ERRORS.excludedTrimIdsInvalid })
  @IsString({ each: true, message: PROMOTION_ERRORS.excludedTrimIdsInvalid })
  @ArrayUnique({ message: PROMOTION_ERRORS.excludedTrimIdsInvalid })
  @ArrayMaxSize(50, { message: PROMOTION_ERRORS.excludedTrimIdsInvalid })
  excludedTrimIds?: string[];
}
