import { Body, Controller, Delete, Get, Header, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { CreateReviewDto, ListReviewsQueryDto, ReviewSummaryQueryDto, UpdateReviewDto } from './dto';
import { ReviewsService } from './reviews.service';

@Controller()
export class ReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Post('vehicles/:modelId/reviews')
  @UseGuards(AuthGuard)
  create(@CurrentUser() user: { sub: string }, @Param('modelId') modelId: string, @Body() dto: CreateReviewDto) {
    return this.reviews.create(user.sub, modelId, dto);
  }

  /**
   * Public batch review summaries for storefront cards/JSON-LD. Three path
   * segments (`vehicles/reviews/summary`) cannot collide with `GET vehicles/:slug`
   * (one segment) or `GET vehicles/:modelId/reviews` (literal `reviews` tail).
   */
  @Get('vehicles/reviews/summary')
  @Header('Cache-Control', 'public, max-age=30, stale-while-revalidate=60')
  summary(@Query() query: ReviewSummaryQueryDto) {
    return this.reviews.modelSummaries(query.modelIds);
  }

  @Get('vehicles/:modelId/reviews')
  listPublic(@Param('modelId') modelId: string, @Query() query: ListReviewsQueryDto) {
    return this.reviews.listPublic(modelId, query.page, query.limit);
  }

  @Get('me/reviews')
  @UseGuards(AuthGuard)
  listOwn(@CurrentUser() user: { sub: string }) {
    return this.reviews.listOwn(user.sub);
  }

  @Patch('reviews/:id')
  @UseGuards(AuthGuard)
  updateOwn(@CurrentUser() user: { sub: string }, @Param('id') id: string, @Body() dto: UpdateReviewDto) {
    return this.reviews.updateOwn(user.sub, id, dto);
  }

  @Delete('reviews/:id')
  @UseGuards(AuthGuard)
  deleteOwn(@CurrentUser() user: { sub: string }, @Param('id') id: string) {
    return this.reviews.deleteOwn(user.sub, id);
  }
}
