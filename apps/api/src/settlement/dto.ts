import { IsDateString, IsIn, IsInt, IsOptional, IsString, Matches, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';

export class CreateCommissionRuleDto {
  /** When omitted the rule is global (applies to every dealer). */
  @IsOptional()
  @IsString()
  dealerId?: string;

  /** Vehicle category the rule applies to; 'ALL' is the catch-all level. */
  @IsOptional()
  @IsString()
  category?: string;

  /** Commission in basis points: 100 bps = 1% of the net order amount. */
  @IsInt()
  @Min(0)
  @Max(10_000)
  @Type(() => Number)
  rateBps!: number;
}

export class CreatePayoutDto {
  @IsString()
  dealerId!: string;

  @IsDateString()
  periodStart!: string;

  @IsDateString()
  periodEnd!: string;

  @IsOptional()
  @IsString()
  note?: string;
}

export class RejectPayoutDto {
  @IsOptional()
  @IsString()
  note?: string;
}

export class AdjustLedgerDto {
  @IsString()
  dealerId!: string;

  @IsIn(['CREDIT', 'DEBIT'])
  direction!: 'CREDIT' | 'DEBIT';

  /** Money arrives ONLY as a decimal string; a JSON number would lose precision. */
  @IsString()
  @Matches(/^[1-9]\d{0,14}$/, { message: 'amountVnd must be a positive integer string (up to 15 digits)' })
  amountVnd!: string;

  @IsString()
  note!: string;
}
