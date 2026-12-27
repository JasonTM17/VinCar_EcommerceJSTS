import { Controller, Get, Param, Patch, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { ListAdminReviewsQueryDto } from './dto';
import { ReviewsService, type AuthUser } from './reviews.service';

@Controller('admin/reviews')
@UseGuards(AuthGuard)
export class AdminReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query() query: ListAdminReviewsQueryDto) {
    return this.reviews.listForAdmin(user, query);
  }

  /** Deep customer-psychology synthesis over published verified reviews. */
  @Get('psychology')
  psychology(@CurrentUser() user: AuthUser) {
    return this.reviews.psychologyReport(user);
  }

  @Patch(':id/hide')
  hide(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.reviews.hideForAdmin(user, id);
  }

  @Patch(':id/publish')
  publish(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.reviews.publishForAdmin(user, id);
  }
}
