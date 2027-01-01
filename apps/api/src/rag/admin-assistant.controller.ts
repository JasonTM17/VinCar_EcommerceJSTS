import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  NotFoundException,
  Post,
  Query,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AuthGuard } from '../auth/auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { UTF8_BOM } from '../common/csv';
import { ASSISTANT_CONSULT_RATE_LIMIT, RAG_ASSISTANT_FLAG } from './rag.constants';
import { ConsultQuestionDto } from './rag.dto';
import {
  ASSISTANT_DISABLED_MESSAGE,
  AssistantService,
  hasAssistantHistoryQuery,
  parseAssistantHistoryFilter,
  parseAssistantHistoryQuery,
} from './assistant.service';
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
  history(@CurrentUser() user: { role?: string }, @Query() query?: Record<string, unknown>) {
    this.requireAdmin(user);
    return this.historyWhenEnabled(query);
  }

  @Get('consults/export.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="assistant-consults.csv"')
  exportHistoryCsv(@CurrentUser() user: { role?: string }, @Query() query?: Record<string, unknown>) {
    this.requireAdmin(user);
    return this.exportHistoryWhenEnabled(query);
  }

  /** 404 rather than 503: while the assistant is disabled its history simply
   * does not exist. Stays behind the guard so role rejection remains synchronous. */
  private async historyWhenEnabled(query?: Record<string, unknown>) {
    const enabled = await this.flags
      .isEnabled(RAG_ASSISTANT_FLAG, process.env.RAG_ADMIN_ASSISTANT_ENABLED === 'true')
      .catch(() => false);
    if (!enabled) throw new NotFoundException();
    // No recognized params keeps the legacy bounded array contract for
    // existing clients; any q/mode/page/limit opts into the paged envelope.
    if (!hasAssistantHistoryQuery(query)) return this.assistant.history();
    return this.assistant.historyPage(parseAssistantHistoryQuery(query));
  }

  private async exportHistoryWhenEnabled(query?: Record<string, unknown>) {
    const enabled = await this.flags
      .isEnabled(RAG_ASSISTANT_FLAG, process.env.RAG_ADMIN_ASSISTANT_ENABLED === 'true')
      .catch(() => false);
    if (!enabled) throw new NotFoundException();
    const filter = parseAssistantHistoryFilter(query);
    const csv = await this.assistant.exportHistoryCsv(filter);
    return `${UTF8_BOM}${csv}`;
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
