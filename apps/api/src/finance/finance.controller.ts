import { Body, Controller, Post } from '@nestjs/common';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  registerDecorator,
  type ValidationOptions,
} from 'class-validator';
import { FinanceService } from './finance.service';

export type FinanceMethod = 'EQUAL_PAYMENT' | 'EQUAL_PRINCIPAL';

export const MIN_PRINCIPAL_VND = 10_000_000n;
export const MAX_PRINCIPAL_VND = 100_000_000_000n;

/**
 * Integer-VND amount within [MIN_PRINCIPAL_VND, MAX_PRINCIPAL_VND], compared as bigint so
 * no magnitude or fractional string ever slips through float conversion. Violations are
 * class-validator failures, so the global ValidationPipe answers 400 — never a TypeError.
 */
function IsVndPrincipalInRange(options?: ValidationOptions) {
  return (object: object, propertyName: string) => {
    registerDecorator({
      name: 'isVndPrincipalInRange',
      target: object.constructor,
      propertyName,
      options,
      validator: {
        validate(value: unknown) {
          if (typeof value !== 'string' || !/^\d+$/.test(value)) return false;
          const amount = BigInt(value);
          return amount >= MIN_PRINCIPAL_VND && amount <= MAX_PRINCIPAL_VND;
        },
        defaultMessage() {
          return `principalVnd must be an integer VND amount between ${MIN_PRINCIPAL_VND.toString()} and ${MAX_PRINCIPAL_VND.toString()}`;
        },
      },
    });
  };
}

export class SimulateFinanceDto {
  /** Loan principal in VND. Sent as a string so no precision is lost in JSON. */
  @IsString()
  @IsVndPrincipalInRange()
  principalVnd!: string;

  /** Annual interest rate in basis points, e.g. 750 = 7.5%. */
  @IsInt()
  @Min(0)
  @Max(100000)
  annualRateBps!: number;

  @IsInt()
  @Min(1)
  @Max(120)
  termMonths!: number;

  @IsIn(['EQUAL_PAYMENT', 'EQUAL_PRINCIPAL'])
  method!: FinanceMethod;

  /** Optional extra principal paid every month (non-negative integer VND string). */
  @IsOptional()
  @IsString()
  @MaxLength(15)
  @Matches(/^\d+$/, { message: 'extraMonthlyVnd must be a non-negative integer string' })
  extraMonthlyVnd?: string;

  /** Optional one-time lump-sum principal payment (non-negative integer VND string). */
  @IsOptional()
  @IsString()
  @MaxLength(15)
  @Matches(/^\d+$/, { message: 'lumpSumVnd must be a non-negative integer string' })
  lumpSumVnd?: string;

  /** 1-based month of the lump-sum payment; required when lumpSumVnd > 0. */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(120)
  lumpSumMonth?: number;

  /** Early-repayment fee on the actual lump-sum principal in basis points (0-10000). */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10_000)
  earlyRepaymentFeeBps?: number;
}

@Controller('finance')
export class FinanceController {
  constructor(private readonly finance: FinanceService) {}

  @Post('simulate')
  simulate(@Body() dto: SimulateFinanceDto) {
    return this.finance.simulate(dto);
  }
}
