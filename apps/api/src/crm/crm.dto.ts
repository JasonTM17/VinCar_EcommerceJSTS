import { Transform } from 'class-transformer';
import { IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

/** Coupon codes are stored upper-cased at creation; keep the offer DTO aligned. */
export const CRM_COUPON_CODE_PATTERN = /^[A-Z0-9_-]{3,32}$/;

const upperTrim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value);
const trimString = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class SendOfferDto {
  @IsOptional()
  @Transform(upperTrim)
  @IsString()
  @MinLength(3)
  @MaxLength(32)
  @Matches(CRM_COUPON_CODE_PATTERN, { message: 'couponCode may only contain uppercase letters, digits, "_" and "-"' })
  couponCode?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(3)
  @MaxLength(280)
  message?: string;
}
