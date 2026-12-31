import { Controller, Get, Param } from '@nestjs/common';

import { CachePublic } from '../common/response-cache';
import { CmsService } from './cms.service';

@Controller('cms')
export class CmsPublicController {
  constructor(private readonly cms: CmsService) {}

  /** Sitemap/SEO surface: slugs of published pages only (no block content). */
  @Get('pages')
  @CachePublic(60)
  listPublished() {
    return this.cms.listPublishedPages();
  }

  /** Storefront read model: only PUBLISHED pages are ever served. */
  @Get('pages/:slug')
  @CachePublic(60)
  getPublishedPage(@Param('slug') slug: string) {
    return this.cms.getPublishedPageBySlug(slug);
  }
}
