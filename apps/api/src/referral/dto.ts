import { IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { REFERRAL_CODE_INPUT_PATTERN, REFERRAL_ERRORS } from './referral.constants';

export { REFERRAL_CODE_INPUT_PATTERN } from './referral.constants';

export class ValidateReferralDto {
  @IsString()
  @Matches(REFERRAL_CODE_INPUT_PATTERN, { message: REFERRAL_ERRORS.invalidFormat })
  code!: string;
}

/**
 * Manual credit fulfilment. `fulfilmentRef` is the operator's proof of the
 * off-system credit (transfer id, voucher serial, ticket number) and is
 * required: without it a REWARDED row could not be reconciled or reversed.
 */
export class MarkReferralRewardedDto {
  @IsString()
  @MinLength(3, { message: REFERRAL_ERRORS.fulfilmentRefRequired })
  @MaxLength(120, { message: REFERRAL_ERRORS.fulfilmentRefRequired })
  fulfilmentRef!: string;
}
