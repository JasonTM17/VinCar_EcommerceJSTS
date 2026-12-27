import { Controller, ForbiddenException, Get, Post, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { RagIndexService } from './rag-index.service';

/** Operational visibility for the knowledge index behind the RAG answers. */
@Controller('admin/rag')
@UseGuards(AuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminRagController {
  constructor(private readonly index: RagIndexService) {}

  private requireAdmin(user: { role?: string }) {
    if (user?.role !== 'ADMIN') throw new ForbiddenException('Admin only');
  }

  @Get('status')
  status(@CurrentUser() user: { role?: string }) {
    this.requireAdmin(user);
    return this.index.status();
  }

  /** Manual full rebuild — the safety lever when a sync was missed. */
  @Post('reindex')
  async reindex(@CurrentUser() user: { role?: string }) {
    this.requireAdmin(user);
    await this.index.reindex();
    return this.index.status();
  }
}
