import { Body, Controller, Post, Query, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthUser } from '../selling/selling.service';
import { ASSISTANT_CONSULT_RATE_LIMIT } from './rag.constants';
import { ConsultQuestionDto } from './rag.dto';
import { RoleConsultService } from './role-consult.service';

@Controller('consult')
@UseGuards(AuthGuard, ThrottlerGuard)
export class RoleConsultController {
  constructor(private readonly consult: RoleConsultService) {}

  @Post('buyer')
  @Throttle({ default: { limit: ASSISTANT_CONSULT_RATE_LIMIT, ttl: 60_000 } })
  buyer(@CurrentUser() user: AuthUser, @Body() dto: ConsultQuestionDto) {
    return this.consult.buyer(user.sub, dto.question);
  }

  @Post('seller')
  @Throttle({ default: { limit: ASSISTANT_CONSULT_RATE_LIMIT, ttl: 60_000 } })
  seller(@CurrentUser() user: AuthUser, @Body() dto: ConsultQuestionDto, @Query('dealerId') dealerId?: string) {
    return this.consult.seller(user, dto.question, dealerId);
  }
}
