import { Controller, Param, Patch, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { ReviewsService, type AuthUser } from './reviews.service';

@Controller('admin/reviews')
@UseGuards(AuthGuard)
export class AdminReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Patch(':id/hide')
  hide(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.reviews.hideForAdmin(user, id);
  }

  @Patch(':id/publish')
  publish(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.reviews.publishForAdmin(user, id);
  }
}
