import { Body, Controller, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IsObject, ValidateIf, IsString, MaxLength, MinLength } from 'class-validator';
import { MAX_NEED_LENGTH } from './preferences';
import { RecommendationsService } from './recommendations.service';

export class RecommendationRequestDto {
  @ValidateIf(o=>o.filters!==undefined)
  @IsObject()
  filters?:Record<string,unknown>;
  @ValidateIf(o=>o.filters===undefined||o.need!==undefined)
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_NEED_LENGTH)
  need!: string;
}

@Controller('recommendations')
export class RecommendationsController {
  constructor(private readonly recommendations: RecommendationsService) {}

  @Post()
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  recommend(@Body() request: RecommendationRequestDto) {
    return this.recommendations.recommend(request.need,request.filters);
  }
}
