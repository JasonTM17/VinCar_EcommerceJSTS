import { Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { ListNotificationsQueryDto } from './dto';
import { NotificationsService } from './notifications.service';

@Controller()
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get('me/notifications')
  @UseGuards(AuthGuard)
  list(@CurrentUser() user: { sub: string }, @Query() query: ListNotificationsQueryDto) {
    return this.notifications.listForUser(user.sub, query.page, query.limit);
  }

  @Post('me/notifications/:id/read')
  @UseGuards(AuthGuard)
  read(@CurrentUser() user: { sub: string }, @Param('id') id: string) {
    return this.notifications.markRead(user.sub, id);
  }

  @Post('me/notifications/read-all')
  @UseGuards(AuthGuard)
  readAll(@CurrentUser() user: { sub: string }) {
    return this.notifications.markAllRead(user.sub);
  }
}
