import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  registerDecorator,
  type ValidationOptions,
} from 'class-validator';
import {
  TRADE_IN_ERRORS,
  TRADE_IN_MAX_MILEAGE_KM,
  TRADE_IN_MAX_OFFER_VND,
  TRADE_IN_MAX_PHOTOS,
  TRADE_IN_MAX_VEHICLE_YEAR,
  TRADE_IN_MIN_VEHICLE_YEAR,
  TRADE_IN_STAFF_ACTIONS,
  TRADE_IN_STATUSES,
  type TradeInRequestStatus,
  type TradeInStaffAction,
} from './trade-in.constants';

/** Broad Vietnam plate shape (for example 30A-123.45 or 29-C1 123.45) without rejecting valid regional variants. */
const VEHICLE_PLATE_PATTERN = /^[0-9A-Z][0-9A-Z .-]{2,19}$/i;

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const trimUpper = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value);
const trimPhotos = ({ value }: { value: unknown }) =>
  Array.isArray(value) ? value.map((item) => (typeof item === 'string' ? item.trim() : item)) : value;

/**
 * Integer-VND offer compared as bigint. The API accepts a decimal string for the
 * same reason finance principal does: a JSON number would silently round large
 * monetary values before validation could reject them.
 */
function IsVndOfferAmount(options?: ValidationOptions) {
  return (object: object, propertyName: string) => {
    registerDecorator({
      name: 'isVndOfferAmount',
      target: object.constructor,
      propertyName,
      options,
      validator: {
        validate(value: unknown) {
          if (typeof value !== 'string' || value.length > 19 || !/^\d+$/.test(value)) return false;
          const amount = BigInt(value);
          return amount >= 1n && amount <= TRADE_IN_MAX_OFFER_VND;
        },
        defaultMessage: () => TRADE_IN_ERRORS.offerInvalid,
      },
    });
  };
}

export class CreateTradeInRequestDto {
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  brand!: string;

  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  model!: string;

  @Type(() => Number)
  @IsInt()
  @Min(TRADE_IN_MIN_VEHICLE_YEAR)
  @Max(TRADE_IN_MAX_VEHICLE_YEAR)
  year!: number;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(TRADE_IN_MAX_MILEAGE_KM)
  mileageKm!: number;

  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trimUpper)
  @IsString()
  @MinLength(4)
  @MaxLength(20)
  @Matches(VEHICLE_PLATE_PATTERN, { message: 'plate must look like a Vietnamese license plate' })
  plate?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  conditionNotes?: string;

  /** URLs only in this slice: binary upload/storage is intentionally out of scope. */
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trimPhotos)
  @IsArray()
  @ArrayMaxSize(TRADE_IN_MAX_PHOTOS)
  @ArrayUnique()
  @IsString({ each: true })
  @MaxLength(2048, { each: true })
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true, require_tld: false }, { each: true })
  photos?: string[];

  /** Optional customer-selected dealer; staff can assign one later when omitted. */
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  dealerId?: string;
}

export class PatchTradeInRequestDto {
  @IsIn([...TRADE_IN_STAFF_ACTIONS], { message: TRADE_IN_ERRORS.actionInvalid })
  action!: TradeInStaffAction;

  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  dealerId?: string;

  /** Decimal integer-VND string; the service converts it to BigInt before persistence. */
  @ValidateIf((_object, value) => value !== undefined)
  @IsString({ message: TRADE_IN_ERRORS.offerInvalid })
  @IsVndOfferAmount()
  offerVnd?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  offerNote?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  reason?: string;
}

export class ListTradeInRequestsQueryDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn([...TRADE_IN_STATUSES])
  status?: TradeInRequestStatus;

  /** ADMIN must name this on selling-scoped routes; SELLER/DEALER_MANAGER are pinned server-side. */
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  dealerId?: string;

  /** 1-based page; the admin queue is paged so requests older than the newest 100 stay reachable. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class TradeInDealerScopeQueryDto {
  /** Required for ADMIN mutations on selling routes; ignored/pinned for SELLER and DEALER_MANAGER. */
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  dealerId?: string;
}
