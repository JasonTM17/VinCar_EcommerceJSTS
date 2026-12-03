import { Body, Controller, Delete, Get, Param, Post, UseGuards } from '@nestjs/common';
import { IsString, Matches } from 'class-validator';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { ShortlistService } from './shortlist.service';

class SaveVehicleDto {
  @IsString()
  @Matches(/^[a-z0-9-]{1,80}$/i)
  slug!: string;
}

@Controller()
@UseGuards(AuthGuard)
export class ShortlistController {
  constructor(private readonly shortlist: ShortlistService) {}

  @Get('me/saves')
  list(@CurrentUser() user: { sub: string }) {
    return this.shortlist.list(user.sub);
  }

  @Post('me/saves')
  save(@CurrentUser() user: { sub: string }, @Body() dto: SaveVehicleDto) {
    return this.shortlist.save(user.sub, dto.slug);
  }

  @Delete('me/saves/:slug')
  remove(@CurrentUser() user: { sub: string }, @Param('slug') slug: string) {
    return this.shortlist.remove(user.sub, slug);
  }
}
