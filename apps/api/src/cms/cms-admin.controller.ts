import { Body, Controller, ForbiddenException, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';

import { AuthGuard } from '../auth/auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';

import { CurrentUser } from '../auth/current-user.decorator';

import { CmsService } from './cms.service';

import { CreatePageDto, SaveDraftDto } from './dto';

@Controller('admin/cms')
@UseGuards(AuthGuard, RolesGuard)
@Roles('ADMIN')
export class CmsAdminController {
  constructor(private readonly cms: CmsService) {}

  private requireAdmin(user: { role?: string }) {
    if (user?.role !== 'ADMIN') throw new ForbiddenException('Admin only');
  }

  @Get('pages')
  listPages(@CurrentUser() user: any, @Query('status') status?: string, @Query('page') page?: string, @Query('limit') limit?: string) {
    this.requireAdmin(user);
    return this.cms.listPages({ status, page, limit });
  }

  @Post('pages')
  createPage(@CurrentUser() user: any, @Body() dto: CreatePageDto) {
    this.requireAdmin(user);
    return this.cms.createPage(user.sub, dto);
  }

  @Get('pages/:id')
  getPage(@CurrentUser() user: any, @Param('id') id: string) {
    this.requireAdmin(user);
    return this.cms.getPageDetail(id);
  }

  @Patch('pages/:id')
  saveDraft(@CurrentUser() user: any, @Param('id') id: string, @Body() dto: SaveDraftDto) {
    this.requireAdmin(user);
    return this.cms.saveDraft(user.sub, id, dto);
  }

  @Post('pages/:id/publish')
  publish(@CurrentUser() user: any, @Param('id') id: string) {
    this.requireAdmin(user);
    return this.cms.publish(user.sub, id);
  }

  @Post('pages/:id/unpublish')
  unpublish(@CurrentUser() user: any, @Param('id') id: string) {
    this.requireAdmin(user);
    return this.cms.unpublish(user.sub, id);
  }

  @Post('pages/:id/archive')
  archive(@CurrentUser() user: any, @Param('id') id: string) {
    this.requireAdmin(user);
    return this.cms.archive(user.sub, id);
  }

  @Get('pages/:id/revisions')
  listRevisions(@CurrentUser() user: any, @Param('id') id: string, @Query('page') page?: string, @Query('limit') limit?: string) {
    this.requireAdmin(user);
    return this.cms.listRevisions(id, page, limit);
  }

  @Post('pages/:id/revisions/:revisionId/restore')
  restore(@CurrentUser() user: any, @Param('id') id: string, @Param('revisionId') revisionId: string) {
    this.requireAdmin(user);
    return this.cms.restore(user.sub, id, revisionId);
  }
}
