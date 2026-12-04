import { Body, Controller, Post } from '@nestjs/common';
import { IsIn, IsInt, IsString, Max, Min, registerDecorator, type ValidationOptions } from 'class-validator';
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
}

@Controller('finance')
export class FinanceController {
  constructor(private readonly finance: FinanceService) {}

  @Post('simulate')
  simulate(@Body() dto: SimulateFinanceDto) {
    return this.finance.simulate(dto);
  }
}
