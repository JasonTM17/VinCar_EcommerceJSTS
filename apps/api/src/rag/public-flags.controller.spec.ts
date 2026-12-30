import { PublicFeatureFlagsController } from './public-flags.controller';
import type { FeatureFlagService } from './feature-flag.service';

function makeController() {
  const flags = {
    list: jest.fn().mockResolvedValue([
      { key: 'RAG_CHAT_ENABLED', enabled: true, description: 'Chatbot RAG', updatedAt: new Date('2025-01-01') },
      { key: 'RAG_ADMIN_ASSISTANT_ENABLED', enabled: false, description: 'Admin assistant', updatedAt: new Date('2025-01-02') },
      { key: 'RAG_ROLE_CONSULT_ENABLED', enabled: true, description: 'Role consults', updatedAt: new Date('2025-01-03') },
      { key: 'growthEvents', enabled: true, description: 'Growth', updatedAt: new Date('2025-01-04') },
      { key: 'guidedFinder', enabled: false, description: 'Finder', updatedAt: new Date('2025-01-05') },
      { key: 'funnelDashboard', enabled: true, description: 'Admin only dashboard', updatedAt: new Date('2025-01-06') },
      { key: 'SOME_FUTURE_ADMIN_FLAG', enabled: true, description: 'Private', updatedAt: new Date('2025-01-07') },
    ]),
  };
  return { controller: new PublicFeatureFlagsController(flags as unknown as FeatureFlagService), flags };
}

describe('PublicFeatureFlagsController', () => {
  it('exposes only allowlisted UI flags as key + enabled without any auth', async () => {
    const { controller, flags } = makeController();
    const result = await controller.list();
    expect(flags.list).toHaveBeenCalledTimes(1);
    expect(result).toEqual([
      { key: 'RAG_CHAT_ENABLED', enabled: true },
      { key: 'RAG_ADMIN_ASSISTANT_ENABLED', enabled: false },
      { key: 'RAG_ROLE_CONSULT_ENABLED', enabled: true },
      { key: 'growthEvents', enabled: true },
      { key: 'guidedFinder', enabled: false },
    ]);
    // Admin-only and unknown future flags must not leak to public clients.
    expect(result.some((flag) => flag.key === 'funnelDashboard')).toBe(false);
    expect(result.some((flag) => flag.key === 'SOME_FUTURE_ADMIN_FLAG')).toBe(false);
    // descriptions/timestamps/actors must not leak through the public view
    expect(JSON.stringify(result)).not.toContain('description');
    expect(JSON.stringify(result)).not.toContain('updatedAt');
  });
});
