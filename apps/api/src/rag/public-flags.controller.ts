import { Controller, Get, Header } from '@nestjs/common';
import { growthKeys } from '../analytics/growth-events';
import { FEATURE_FLAG_KEYS, FeatureFlagService } from './feature-flag.service';

/**
 * Public read-only view of the runtime feature flags so storefront/portal UIs
 * can hide surfaces whose backend flag is off (chatbot, role consults,
 * personalised growth features). Only the toggle state is exposed - never
 * descriptions or actors. Admin-only flags stay private. Writes stay
 * admin-only on /admin/feature-flags.
 */
@Controller('feature-flags')
export class PublicFeatureFlagsController {
  private readonly publicKeys = new Set<string>([
    ...FEATURE_FLAG_KEYS,
    ...growthKeys.filter((key) => key !== 'funnelDashboard'),
  ]);

  constructor(private readonly flags: FeatureFlagService) {}

  @Get()
  @Header('Cache-Control', 'public, max-age=10, stale-while-revalidate=30')
  async list() {
    const all = await this.flags.list();
    return all
      .filter((flag) => this.publicKeys.has(flag.key))
      .map((flag) => ({ key: flag.key, enabled: flag.enabled }));
  }
}
