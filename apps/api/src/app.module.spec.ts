import { readFileSync } from 'node:fs';
import { join } from 'node:path';

describe('AppModule platform guards', () => {
  it('registers the throttler globally so unauthenticated write endpoints are not unlimited', () => {
    const source = readFileSync(join(__dirname, 'app.module.ts'), 'utf8');
    expect(source).toContain('provide: APP_GUARD');
    expect(source).toContain('useClass: ThrottlerGuard');
  });
});
