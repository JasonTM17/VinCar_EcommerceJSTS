import { PublicFeatureFlagsController } from './public-flags.controller';
import type { FeatureFlagService } from './feature-flag.service';

function makeController() {
  const flags = {
    list: jest.fn().mockResolvedValue([
      { key: 'RAG_CHAT_ENABLED', enabled: true, description: 'Chatbot RAG', updatedAt: new Date('2025-01-01') },
      { key: 'RAG_ADMIN_ASSISTANT_ENABLED', enabled: false, description: 'Admin assistant', updatedAt: new Date('2025-01-02') },
      { key: 'RAG_ROLE_CONSULT_ENABLED', enabled: true, description: 'Role consults', updatedAt: new Date('2025-01-03') },
    ]),
  };
  return { controller: new PublicFeatureFlagsController(flags as unknown as FeatureFlagService), flags };
}

describe('PublicFeatureFlagsController', () => {
  it('exposes only key + enabled without any auth (UI gating reads it anonymously)', async () => {
    const { controller, flags } = makeController();
    const result = await controller.list();
    expect(flags.list).toHaveBeenCalledTimes(1);
    expect(result).toEqual([
      { key: 'RAG_CHAT_ENABLED', enabled: true },
      { key: 'RAG_ADMIN_ASSISTANT_ENABLED', enabled: false },
      { key: 'RAG_ROLE_CONSULT_ENABLED', enabled: true },
    ]);
    // descriptions/timestamps/actors must not leak through the public view
    expect(JSON.stringify(result)).not.toContain('description');
    expect(JSON.stringify(result)).not.toContain('updatedAt');
  });
});
