import { Body, Controller, ForbiddenException, Get, NotFoundException, Post, ServiceUnavailableException, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AuthGuard } from '../auth/auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { ASSISTANT_CONSULT_RATE_LIMIT, RAG_ASSISTANT_FLAG } from './rag.constants';
import { ConsultQuestionDto } from './rag.dto';
import { ASSISTANT_DISABLED_MESSAGE, AssistantService } from './assistant.service';
import { FeatureFlagService } from './feature-flag.service';

/**
 * Deep-consulting endpoint for admins. ADMIN only: the snapshot aggregates
 * platform-wide money figures, which dealer managers must not see. Both the
 * consult and the snapshot read honor RAG_ADMIN_ASSISTANT_ENABLED, so the
 * disabled state is consistent instead of half-live.
 */
@Controller('admin/assistant')
@UseGuards(AuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminAssistantController {
  constructor(
    private readonly assistant: AssistantService,
    private readonly flags: FeatureFlagService,
  ) {}

  private requireAdmin(user: { role?: string }) {
    if (user?.role !== 'ADMIN') throw new ForbiddenException('Admin only');
  }

  @Post('consult')
  @Throttle({ default: { limit: ASSISTANT_CONSULT_RATE_LIMIT, ttl: 60_000 } })
  consult(@CurrentUser() user: { sub: string; role: string }, @Body() dto: ConsultQuestionDto) {
    this.requireAdmin(user);
    return dto.orderId === undefined
      ? this.assistant.consult(user.sub, dto.question)
      : this.assistant.consult(user.sub, dto.question, dto.orderId);
  }

  @Get('consults')
  history(@CurrentUser() user: { role?: string }) {
    this.requireAdmin(user);
    return this.historyWhenEnabled();
  }

  /** 404 rather than 503: while the assistant is disabled its history simply
   * does not exist. Stays behind the guard so role rejection remains synchronous. */
  private async historyWhenEnabled() {
    const enabled = await this.flags
      .isEnabled(RAG_ASSISTANT_FLAG, process.env.RAG_ADMIN_ASSISTANT_ENABLED === 'true')
      .catch(() => false);
    if (!enabled) throw new NotFoundException();
    return this.assistant.history();
  }

  @Get('snapshot')
  async snapshot(@CurrentUser() user: { role?: string }) {
    this.requireAdmin(user);
    // Fail closed: an unreadable flag renders the assistant disabled (503),
    // never an opaque 500 from the snapshot endpoint.
    const enabled = await this.flags
      .isEnabled(RAG_ASSISTANT_FLAG, process.env.RAG_ADMIN_ASSISTANT_ENABLED === 'true')
      .catch(() => false);
    if (!enabled) throw new ServiceUnavailableException(ASSISTANT_DISABLED_MESSAGE);
    return this.assistant.buildSnapshot();
  }
}
