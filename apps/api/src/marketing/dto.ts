import { IsDateString, IsEmail, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { Transform } from 'class-transformer';

const CODE_PATTERN = /^[A-Z0-9_-]+$/;
/** Money always travels as a decimal string so no precision is lost in JSON; parsed to BigInt in the service. */
const MONEY_PATTERN = /^\d{1,15}$/;
const POSITIVE_MONEY_PATTERN = /^[1-9]\d{0,14}$/;
/**
 * Banner image/link URLs are rendered straight into src/href attributes, so only a
 * relative path ("/..." but never "//...") or an absolute http(s):// URL may pass.
 * javascript:, data:, vbscript: and protocol-relative URLs are rejected — the same
 * policy as the CMS sanitizeUrl.
 */
const SAFE_URL_PATTERN = /^(?:\/(?!\/)\S*|https?:\/\/\S+)$/i;
const SAFE_URL_MESSAGE = 'must be a relative path starting with "/" or an absolute http(s):// URL';

const upper = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value);

export class CreateCouponDto {
  @Transform(upper)
  @IsString()
  @MinLength(3)
  @MaxLength(32)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @Matches(CODE_PATTERN, { message: 'code may only contain uppercase letters, digits, "_" and "-"' })
  code!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(160)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsIn(['PERCENTAGE', 'FIXED'])
  discountType!: 'PERCENTAGE' | 'FIXED';

  /** Basis points when PERCENTAGE, VND when FIXED. */
  @IsString()
  @Matches(MONEY_PATTERN, { message: 'discountValue must be a non-negative integer string' })
  discountValue!: string;

  @IsOptional()
  @IsString()
  @Matches(MONEY_PATTERN, { message: 'maxDiscountVnd must be a non-negative integer string' })
  maxDiscountVnd?: string;

  @IsOptional()
  @IsString()
  @Matches(MONEY_PATTERN, { message: 'minOrderVnd must be a non-negative integer string' })
  minOrderVnd?: string;

  @IsDateString()
  startsAt!: string;

  @IsDateString()
  endsAt!: string;

  /** Total redemptions allowed across all users; absent means unlimited. */
  @IsOptional()
  @IsInt()
  @Min(1)
  usageLimit?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  perUserLimit?: number;
}

export class UpdateCouponStatusDto {
  @IsIn(['ACTIVE', 'DISABLED'])
  status!: 'ACTIVE' | 'DISABLED';
}

export class CreateCampaignDto {
  @Transform(upper)
  @IsString()
  @MinLength(3)
  @MaxLength(32)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @Matches(CODE_PATTERN, { message: 'code may only contain uppercase letters, digits, "_" and "-"' })
  code!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(160)
  name!: string;

  @IsIn(['EMAIL', 'SMS', 'PUSH', 'BANNER', 'SOCIAL', 'AFFILIATE'])
  channel!: 'EMAIL' | 'SMS' | 'PUSH' | 'BANNER' | 'SOCIAL' | 'AFFILIATE';

  @IsOptional()
  @IsIn(['AWARENESS', 'TRAFFIC', 'LEADS', 'SALES'])
  objective?: 'AWARENESS' | 'TRAFFIC' | 'LEADS' | 'SALES';

  @IsString()
  @Matches(MONEY_PATTERN, { message: 'budgetVnd must be a non-negative integer string' })
  budgetVnd!: string;

  @IsDateString()
  startsAt!: string;

  @IsDateString()
  endsAt!: string;
}

export class UpdateCampaignStatusDto {
  @IsIn(['DRAFT', 'RUNNING', 'PAUSED', 'COMPLETED'])
  status!: 'DRAFT' | 'RUNNING' | 'PAUSED' | 'COMPLETED';
}

/** Budget and flight-window edits — the two levers the pacing console tells an operator to pull. */
export class UpdateCampaignDto {
  @IsOptional()
  @IsString()
  @Matches(MONEY_PATTERN, { message: 'budgetVnd must be a non-negative integer string' })
  budgetVnd?: string;

  @IsOptional()
  @IsDateString({}, { message: 'startsAt must be an ISO-8601 datetime' })
  startsAt?: string;

  @IsOptional()
  @IsDateString({}, { message: 'endsAt must be an ISO-8601 datetime' })
  endsAt?: string;
}

export class AddCampaignSpendDto {
  @IsString()
  @Matches(POSITIVE_MONEY_PATTERN, { message: 'amountVnd must be a positive integer string (up to 15 digits)' })
  amountVnd!: string;

  /** Accepted for API compatibility; MarketingEvent has no free-text column to persist it. */
  @IsOptional()
  @IsString()
  note?: string;

  /** Optional client key so a retried request cannot append a second SPEND row. */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  idempotencyKey?: string;
}

export class RecordCampaignEventDto {
  @IsIn(['SENT', 'OPENED', 'CLICKED', 'SUBSCRIBED'])
  type!: 'SENT' | 'OPENED' | 'CLICKED' | 'SUBSCRIBED';

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100000)
  count?: number;

  /** Optional client key so a retried batch cannot be recorded twice. */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  idempotencyKey?: string;
}

export class SubscribeNewsletterDto {
  @IsEmail()
  @MaxLength(320)
  email!: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  campaignCode?: string;
}

export class UnsubscribeNewsletterDto {
  @IsEmail()
  @MaxLength(320)
  email!: string;
}

export class TrackCampaignEventDto {
  @IsString()
  @MaxLength(64)
  campaignCode!: string;

  /** CONVERTED and SPEND are server-generated only; the public route never accepts them. */
  @IsIn(['OPENED', 'CLICKED'])
  type!: 'OPENED' | 'CLICKED';
}

const BANNER_PLACEMENTS = ['HOME_HERO', 'HOME_STRIP', 'VEHICLE_DETAIL', 'CHECKOUT'] as const;

export class CreateBannerDto {
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(240)
  subtitle?: string;

  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  @Matches(SAFE_URL_PATTERN, { message: `imageUrl ${SAFE_URL_MESSAGE}` })
  imageUrl!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  @Matches(SAFE_URL_PATTERN, { message: `linkUrl ${SAFE_URL_MESSAGE}` })
  linkUrl?: string;

  @IsOptional()
  @IsIn(BANNER_PLACEMENTS)
  placement?: (typeof BANNER_PLACEMENTS)[number];

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10_000)
  priority?: number;

  @IsOptional()
  @IsDateString()
  startsAt?: string | null;

  @IsOptional()
  @IsDateString()
  endsAt?: string | null;
}

export class UpdateBannerDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(240)
  subtitle?: string | null;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  @Matches(SAFE_URL_PATTERN, { message: `imageUrl ${SAFE_URL_MESSAGE}` })
  imageUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  @Matches(SAFE_URL_PATTERN, { message: `linkUrl ${SAFE_URL_MESSAGE}` })
  linkUrl?: string | null;

  @IsOptional()
  @IsIn(BANNER_PLACEMENTS)
  placement?: (typeof BANNER_PLACEMENTS)[number];

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10_000)
  priority?: number;

  @IsOptional()
  @IsDateString()
  startsAt?: string | null;

  @IsOptional()
  @IsDateString()
  endsAt?: string | null;
}

export class UpdateBannerStatusDto {
  @IsIn(['ACTIVE', 'HIDDEN'])
  status!: 'ACTIVE' | 'HIDDEN';
}

export class ValidateCouponDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsString()
  @MaxLength(32)
  code!: string;

  @IsString()
  @MaxLength(64)
  quoteId!: string;
}
