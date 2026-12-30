import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import {
  REVIEW_BODY_MAX_LENGTH,
  REVIEW_ERRORS,
  REVIEW_MAX_PAGE_SIZE,
  REVIEW_MODEL_ID_PATTERN,
  REVIEW_MODERATION_STATUSES,
  REVIEW_REPLY_MAX_LENGTH,
  REVIEW_REPLY_MIN_LENGTH,
  REVIEW_SUMMARY_MAX_MODELS,
  REVIEW_TITLE_MAX_LENGTH,
} from './reviews.constants';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class CreateReviewDto {
  @IsInt({ message: REVIEW_ERRORS.ratingInvalid })
  @Min(1, { message: REVIEW_ERRORS.ratingInvalid })
  @Max(5, { message: REVIEW_ERRORS.ratingInvalid })
  rating!: number;

  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trim)
  @IsString({ message: REVIEW_ERRORS.titleInvalid })
  @MinLength(1, { message: REVIEW_ERRORS.titleInvalid })
  @MaxLength(REVIEW_TITLE_MAX_LENGTH, { message: REVIEW_ERRORS.titleInvalid })
  title?: string;

  @Transform(trim)
  @IsString({ message: REVIEW_ERRORS.bodyInvalid })
  @MinLength(1, { message: REVIEW_ERRORS.bodyInvalid })
  @MaxLength(REVIEW_BODY_MAX_LENGTH, { message: REVIEW_ERRORS.bodyInvalid })
  body!: string;
}

export class UpdateReviewDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsInt({ message: REVIEW_ERRORS.ratingInvalid })
  @Min(1, { message: REVIEW_ERRORS.ratingInvalid })
  @Max(5, { message: REVIEW_ERRORS.ratingInvalid })
  rating?: number;

  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trim)
  @IsString({ message: REVIEW_ERRORS.titleInvalid })
  @MinLength(1, { message: REVIEW_ERRORS.titleInvalid })
  @MaxLength(REVIEW_TITLE_MAX_LENGTH, { message: REVIEW_ERRORS.titleInvalid })
  title?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trim)
  @IsString({ message: REVIEW_ERRORS.bodyInvalid })
  @MinLength(1, { message: REVIEW_ERRORS.bodyInvalid })
  @MaxLength(REVIEW_BODY_MAX_LENGTH, { message: REVIEW_ERRORS.bodyInvalid })
  body?: string;
}

export class ListReviewsQueryDto {
  @ValidateIf((_object, value) => value !== undefined)
  @Type(() => Number)
  @IsInt({ message: REVIEW_ERRORS.paginationInvalid })
  @Min(1, { message: REVIEW_ERRORS.paginationInvalid })
  page?: number;

  @ValidateIf((_object, value) => value !== undefined)
  @Type(() => Number)
  @IsInt({ message: REVIEW_ERRORS.paginationInvalid })
  @Min(1, { message: REVIEW_ERRORS.paginationInvalid })
  @Max(REVIEW_MAX_PAGE_SIZE, { message: REVIEW_ERRORS.paginationInvalid })
  limit?: number;
}

/**
 * Official admin reply: plain text trimmed at the trust boundary, 3..1000
 * characters. HTML is stored verbatim as text and rendered as text by the
 * storefront, never as markup.
 */
export class ReplyReviewDto {
  @Transform(trim)
  @IsString({ message: REVIEW_ERRORS.replyInvalid })
  @MinLength(REVIEW_REPLY_MIN_LENGTH, { message: REVIEW_ERRORS.replyInvalid })
  @MaxLength(REVIEW_REPLY_MAX_LENGTH, { message: REVIEW_ERRORS.replyInvalid })
  reply!: string;
}

/** Admin moderation queue: same pagination contract as the public list plus an exact-status filter. */
export class ListAdminReviewsQueryDto extends ListReviewsQueryDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(REVIEW_MODERATION_STATUSES as unknown as string[], { message: REVIEW_ERRORS.statusFilterInvalid })
  status?: 'PUBLISHED' | 'HIDDEN';
}

/**
 * Public batch summary query: comma-separated allowlisted model ids, deduped and
 * capped at 20. Non-string values are wrapped so `each` validators reject them
 * instead of silently accepting repeated params or objects.
 */
export class ReviewSummaryQueryDto {
  @Transform(({ value }: { value: unknown }) => {
    if (typeof value !== 'string') return [value];
    const tokens = value.split(',').map((token) => token.trim());
    return [...new Set(tokens)];
  })
  @IsArray({ message: REVIEW_ERRORS.modelIdsInvalid })
  @ArrayMinSize(1, { message: REVIEW_ERRORS.modelIdsInvalid })
  @ArrayMaxSize(REVIEW_SUMMARY_MAX_MODELS, { message: REVIEW_ERRORS.modelIdsInvalid })
  @IsString({ each: true, message: REVIEW_ERRORS.modelIdsInvalid })
  @Matches(REVIEW_MODEL_ID_PATTERN, { each: true, message: REVIEW_ERRORS.modelIdsInvalid })
  modelIds!: string[];
}
