import { Controller, Get, Param } from '@nestjs/common';

import { CmsService } from './cms.service';

@Controller('cms')
export class CmsPublicController {
  constructor(private readonly cms: CmsService) {}

  /** Storefront read model: only PUBLISHED pages are ever served. */
  @Get('pages/:slug')
  getPublishedPage(@Param('slug') slug: string) {
    return this.cms.getPublishedPageBySlug(slug);
  }
}
