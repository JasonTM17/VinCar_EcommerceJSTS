import { IsString, Matches } from 'class-validator';
import { REFERRAL_CODE_INPUT_PATTERN, REFERRAL_ERRORS } from './referral.constants';

export { REFERRAL_CODE_INPUT_PATTERN } from './referral.constants';

export class ValidateReferralDto {
  @IsString()
  @Matches(REFERRAL_CODE_INPUT_PATTERN, { message: REFERRAL_ERRORS.invalidFormat })
  code!: string;
}
