import { Transform } from 'class-transformer';
import { IsEmail, IsIn, IsString, Matches, MaxLength, MinLength, ValidateIf } from 'class-validator';
import { LOYALTY_ERRORS, LOYALTY_REWARD_KEYS, type LoyaltyRewardKey } from './loyalty.constants';
import { WAITLIST_EMAIL_MAX_LENGTH, WAITLIST_ERRORS, WAITLIST_MANUAL_STATUSES, WAITLIST_MODEL_ID_PATTERN, WAITLIST_NAME_MAX_LENGTH } from './waitlist.constants';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const normalizeEmail = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() : value);

export class JoinWaitlistDto {
  @Transform(normalizeEmail)
  @IsString({ message: WAITLIST_ERRORS.emailInvalid })
  @MaxLength(WAITLIST_EMAIL_MAX_LENGTH, { message: WAITLIST_ERRORS.emailInvalid })
  @IsEmail({}, { message: WAITLIST_ERRORS.emailInvalid })
  email!: string;

  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trim)
  @IsString({ message: WAITLIST_ERRORS.nameInvalid })
  @MinLength(1, { message: WAITLIST_ERRORS.nameInvalid })
  @MaxLength(WAITLIST_NAME_MAX_LENGTH, { message: WAITLIST_ERRORS.nameInvalid })
  name?: string;

  @IsString({ message: WAITLIST_ERRORS.modelIdInvalid })
  @Matches(WAITLIST_MODEL_ID_PATTERN, { message: WAITLIST_ERRORS.modelIdInvalid })
  modelId!: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsString({ message: WAITLIST_ERRORS.trimIdInvalid })
  @Matches(WAITLIST_MODEL_ID_PATTERN, { message: WAITLIST_ERRORS.trimIdInvalid })
  trimId?: string;
}

export class UpdateWaitlistStatusDto {
  @IsString({ message: WAITLIST_ERRORS.statusInvalid })
  @IsIn(WAITLIST_MANUAL_STATUSES as unknown as string[], { message: WAITLIST_ERRORS.statusInvalid })
  status!: (typeof WAITLIST_MANUAL_STATUSES)[number];
}

export class RedeemLoyaltyRewardDto {
  @IsString({ message: LOYALTY_ERRORS.rewardInvalid })
  @IsIn(LOYALTY_REWARD_KEYS as unknown as string[], { message: LOYALTY_ERRORS.rewardInvalid })
  rewardKey!: LoyaltyRewardKey;
}
