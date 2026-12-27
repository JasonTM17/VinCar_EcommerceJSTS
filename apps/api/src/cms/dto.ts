import { ArrayMaxSize, IsArray, IsInt, IsOptional, IsString, Matches, MaxLength, Min, MinLength } from 'class-validator';

import { CMS_LIMITS, SLUG_PATTERN } from './sanitizer';

export class CreatePageDto {
  @Matches(SLUG_PATTERN)
  @MaxLength(CMS_LIMITS.slug)
  slug!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(CMS_LIMITS.title)
  title!: string;

  /** Deep-validated and sanitized by sanitizeBlocks() in the service layer. */
  @IsArray()
  @ArrayMaxSize(CMS_LIMITS.maxBlocks)
  blocks!: unknown[];

  @IsOptional()
  @IsString()
  @MaxLength(CMS_LIMITS.seoTitle)
  seoTitle?: string;

  @IsOptional()
  @IsString()
  @MaxLength(CMS_LIMITS.seoDescription)
  seoDescription?: string;
}

export class SaveDraftDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(CMS_LIMITS.title)
  title?: string;

  /** Deep-validated and sanitized by sanitizeBlocks() in the service layer. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(CMS_LIMITS.maxBlocks)
  blocks?: unknown[];

  /** null clears the field, undefined keeps the current value. */
  @IsOptional()
  @IsString()
  @MaxLength(CMS_LIMITS.seoTitle)
  seoTitle?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(CMS_LIMITS.seoDescription)
  seoDescription?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(CMS_LIMITS.note)
  note?: string;

  /**
   * Optimistic-concurrency precondition: the revision version this editor
   * loaded. A mismatch means someone else saved in between → 409 instead of
   * silently overwriting their blocks with a stale copy.
   */
  @IsOptional()
  @IsInt()
  @Min(0)
  baseVersion?: number;
}
