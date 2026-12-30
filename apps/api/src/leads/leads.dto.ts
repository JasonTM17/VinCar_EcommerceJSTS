import { BadRequestException } from '@nestjs/common';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  Validate,
  ValidateIf,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import { stripControlCharacters } from '../chat/chat-nlu';
import {
  LEAD_DEALER_ID_PATTERN,
  LEAD_EMAIL_MAX_LENGTH,
  LEAD_ERRORS,
  LEAD_MESSAGE_MAX_LENGTH,
  LEAD_MODEL_SLUG_PATTERN,
  LEAD_NAME_MAX_LENGTH,
  LEAD_NAME_MIN_LENGTH,
  LEAD_NOTE_MAX_LENGTH,
  LEAD_PHONE_ALLOWED_PATTERN,
  LEAD_PHONE_MAX_DIGITS,
  LEAD_PHONE_MAX_LENGTH,
  LEAD_PHONE_MIN_DIGITS,
  LEAD_SESSION_ID_PATTERN,
  LEAD_STATUSES,
  type LeadStatus,
} from './leads.constants';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function cleanSingleLine(value: unknown): unknown {
  return typeof value === 'string' ? stripControlCharacters(value).replace(/\s+/g, ' ').trim() : value;
}

function cleanEmail(value: unknown): unknown {
  return typeof value === 'string' ? stripControlCharacters(value).trim().toLowerCase() : value;
}

function cleanMessage(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const cleaned = stripControlCharacters(value).replace(/\s+/g, ' ').trim();
  return cleaned.length > 0 ? cleaned : null;
}

function trimOnly(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

/** Plain multiline text: normalized newlines, control chars neutralized, no trailing spaces. */
export function cleanLeadNoteText(value: string): string {
  return value
    .replace(/\r\n?/g, '\n')
    .replace(/[\p{Cc}\p{Cf}]/gu, (char) => (char === '\n' ? '\n' : ' '))
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function cleanNote(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const cleaned = cleanLeadNoteText(value);
  return cleaned.length > 0 ? cleaned : null;
}

function cleanDealerId(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

@ValidatorConstraint({ name: 'leadPhoneDigits', async: false })
class LeadPhoneDigitsConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    if (typeof value !== 'string') return false;
    const digits = value.replace(/\D/g, '');
    return digits.length >= LEAD_PHONE_MIN_DIGITS && digits.length <= LEAD_PHONE_MAX_DIGITS;
  }

  defaultMessage(): string {
    return LEAD_ERRORS.phoneInvalid;
  }
}

@ValidatorConstraint({ name: 'leadConsent', async: false })
class LeadConsentConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    return value === true;
  }

  defaultMessage(): string {
    return LEAD_ERRORS.consentRequired;
  }
}

export class CreateLeadDto {
  @Transform(({ value }) => cleanSingleLine(value))
  @IsString({ message: LEAD_ERRORS.nameInvalid })
  @MinLength(LEAD_NAME_MIN_LENGTH, { message: LEAD_ERRORS.nameInvalid })
  @MaxLength(LEAD_NAME_MAX_LENGTH, { message: LEAD_ERRORS.nameInvalid })
  name!: string;

  @Transform(({ value }) => cleanSingleLine(value))
  @IsString({ message: LEAD_ERRORS.phoneInvalid })
  @MaxLength(LEAD_PHONE_MAX_LENGTH, { message: LEAD_ERRORS.phoneInvalid })
  @Matches(LEAD_PHONE_ALLOWED_PATTERN, { message: LEAD_ERRORS.phoneInvalid })
  @Validate(LeadPhoneDigitsConstraint, { message: LEAD_ERRORS.phoneInvalid })
  phone!: string;

  @ValidateIf((_object, value) => value !== undefined)
  @Transform(({ value }) => cleanEmail(value))
  @IsString({ message: LEAD_ERRORS.emailInvalid })
  @MaxLength(LEAD_EMAIL_MAX_LENGTH, { message: LEAD_ERRORS.emailInvalid })
  @IsEmail({}, { message: LEAD_ERRORS.emailInvalid })
  email?: string;

  @IsOptional()
  @Transform(({ value }) => cleanMessage(value))
  @IsString({ message: LEAD_ERRORS.messageInvalid })
  @MaxLength(LEAD_MESSAGE_MAX_LENGTH, { message: LEAD_ERRORS.messageInvalid })
  message?: string | null;

  @ValidateIf((_object, value) => value !== undefined)
  @Transform(({ value }) => trimOnly(value))
  @IsString({ message: LEAD_ERRORS.modelInvalid })
  @Matches(LEAD_MODEL_SLUG_PATTERN, { message: LEAD_ERRORS.modelInvalid })
  modelSlug?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @Transform(({ value }) => trimOnly(value))
  @IsString({ message: LEAD_ERRORS.sessionInvalid })
  @Matches(LEAD_SESSION_ID_PATTERN, { message: LEAD_ERRORS.sessionInvalid })
  sessionId?: string;

  @IsBoolean({ message: LEAD_ERRORS.consentRequired })
  @Validate(LeadConsentConstraint, { message: LEAD_ERRORS.consentRequired })
  consent!: boolean;
}

export class UpdateLeadDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsString({ message: LEAD_ERRORS.statusInvalid })
  @IsIn(LEAD_STATUSES as unknown as string[], { message: LEAD_ERRORS.statusInvalid })
  status?: LeadStatus;

  @IsOptional()
  @Transform(({ value }) => cleanNote(value))
  @IsString({ message: LEAD_ERRORS.noteInvalid })
  @MaxLength(LEAD_NOTE_MAX_LENGTH, { message: LEAD_ERRORS.noteInvalid })
  note?: string | null;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @Transform(({ value }) => cleanDealerId(value))
  @IsString({ message: LEAD_ERRORS.dealerInvalid })
  @MaxLength(64, { message: LEAD_ERRORS.dealerInvalid })
  @Matches(LEAD_DEALER_ID_PATTERN, { message: LEAD_ERRORS.dealerInvalid })
  dealerId?: string | null;
}

export function normalizeLeadName(value: unknown): string {
  if (typeof value !== 'string') throw new BadRequestException(LEAD_ERRORS.nameInvalid);
  const cleaned = stripControlCharacters(value).replace(/\s+/g, ' ').trim();
  if (cleaned.length < LEAD_NAME_MIN_LENGTH || cleaned.length > LEAD_NAME_MAX_LENGTH) {
    throw new BadRequestException(LEAD_ERRORS.nameInvalid);
  }
  return cleaned;
}

export function phoneDedupeKey(phone: string): string {
  return phone.replace(/\D/g, '');
}

export function normalizeLeadPhone(value: unknown): string {
  if (typeof value !== 'string') throw new BadRequestException(LEAD_ERRORS.phoneInvalid);
  const cleaned = stripControlCharacters(value).replace(/\s+/g, ' ').trim();
  if (cleaned.length > LEAD_PHONE_MAX_LENGTH || !LEAD_PHONE_ALLOWED_PATTERN.test(cleaned)) {
    throw new BadRequestException(LEAD_ERRORS.phoneInvalid);
  }
  const digits = phoneDedupeKey(cleaned);
  if (digits.length < LEAD_PHONE_MIN_DIGITS || digits.length > LEAD_PHONE_MAX_DIGITS) {
    throw new BadRequestException(LEAD_ERRORS.phoneInvalid);
  }
  return cleaned;
}

export function normalizeLeadEmail(value: unknown): string | null {
  if (value === undefined) return null;
  if (typeof value !== 'string') throw new BadRequestException(LEAD_ERRORS.emailInvalid);
  const normalized = stripControlCharacters(value).trim().toLowerCase();
  if (!normalized || normalized.length > LEAD_EMAIL_MAX_LENGTH || !EMAIL_PATTERN.test(normalized)) {
    throw new BadRequestException(LEAD_ERRORS.emailInvalid);
  }
  return normalized;
}

export function normalizeLeadMessage(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw new BadRequestException(LEAD_ERRORS.messageInvalid);
  const cleaned = stripControlCharacters(value).replace(/\s+/g, ' ').trim();
  if (cleaned.length > LEAD_MESSAGE_MAX_LENGTH) throw new BadRequestException(LEAD_ERRORS.messageInvalid);
  return cleaned.length > 0 ? cleaned : null;
}

export function normalizeLeadModelSlug(value: unknown): string | null {
  if (value === undefined) return null;
  if (typeof value !== 'string') throw new BadRequestException(LEAD_ERRORS.modelInvalid);
  const trimmed = value.trim();
  if (!LEAD_MODEL_SLUG_PATTERN.test(trimmed)) throw new BadRequestException(LEAD_ERRORS.modelInvalid);
  return trimmed;
}

export function normalizeLeadSessionId(value: unknown): string | null {
  if (value === undefined) return null;
  if (typeof value !== 'string') throw new BadRequestException(LEAD_ERRORS.sessionInvalid);
  const trimmed = value.trim();
  if (!LEAD_SESSION_ID_PATTERN.test(trimmed)) throw new BadRequestException(LEAD_ERRORS.sessionInvalid);
  return trimmed;
}

export function assertLeadConsent(value: unknown): true {
  if (value !== true) throw new BadRequestException(LEAD_ERRORS.consentRequired);
  return true;
}

export function normalizeLeadStatus(value: unknown): LeadStatus {
  if (typeof value !== 'string' || !(LEAD_STATUSES as readonly string[]).includes(value)) {
    throw new BadRequestException(LEAD_ERRORS.statusInvalid);
  }
  return value as LeadStatus;
}

export function normalizeLeadNote(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== 'string') throw new BadRequestException(LEAD_ERRORS.noteInvalid);
  const cleaned = cleanLeadNoteText(value);
  if (cleaned.length > LEAD_NOTE_MAX_LENGTH) throw new BadRequestException(LEAD_ERRORS.noteInvalid);
  return cleaned.length > 0 ? cleaned : null;
}

export function normalizeLeadDealerId(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== 'string') throw new BadRequestException(LEAD_ERRORS.dealerInvalid);
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.length > 64 || !LEAD_DEALER_ID_PATTERN.test(trimmed)) {
    throw new BadRequestException(LEAD_ERRORS.dealerInvalid);
  }
  return trimmed;
}
