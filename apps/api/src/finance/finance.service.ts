import { Injectable } from '@nestjs/common';
import type { SimulateFinanceDto } from './finance.controller';
import { simulateFinance } from './finance-simulate';

@Injectable()
export class FinanceService {
  simulate(dto: SimulateFinanceDto) {
    return simulateFinance(dto);
  }
}
