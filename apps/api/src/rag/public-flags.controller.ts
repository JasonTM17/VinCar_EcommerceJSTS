import { Controller, Get } from '@nestjs/common';
import { FeatureFlagService } from './feature-flag.service';

/**
 * Public read-only view of the runtime feature flags so storefront/portal UIs
 * can hide surfaces whose backend flag is off (chatbot, role consults, admin
 * assistant). Only the toggle state is exposed — never descriptions or actors.
 * Writes stay admin-only on /admin/feature-flags.
 */
@Controller('feature-flags')
export class PublicFeatureFlagsController {
  constructor(private readonly flags: FeatureFlagService) {}

  @Get()
  async list() {
    const all = await this.flags.list();
    return all.map((flag) => ({ key: flag.key, enabled: flag.enabled }));
  }
}
