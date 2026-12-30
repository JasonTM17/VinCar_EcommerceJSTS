import { Body, Controller, Header, Post, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../auth/current-user.decorator';
import { OptionalAuthGuard } from '../auth/optional-auth.guard';
import { LEAD_RATE_LIMIT, LEAD_RATE_TTL_MS } from './leads.constants';
import { CreateLeadDto } from './leads.dto';
import { LeadsService, type LeadAuthUser } from './leads.service';

@Controller()
export class LeadsController {
  constructor(private readonly leads: LeadsService) {}

  /** Public callback capture; optionally links the signed-in account when a valid bearer is present. */
  @Post('chat/leads')
  @Header('Cache-Control', 'no-store')
  @UseGuards(OptionalAuthGuard)
  @Throttle({ default: { limit: LEAD_RATE_LIMIT, ttl: LEAD_RATE_TTL_MS } })
  create(@CurrentUser() user: LeadAuthUser | null | undefined, @Body() dto: CreateLeadDto) {
    return this.leads.submit(dto, user ?? null);
  }
}
