import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { COLOR_IMAGE_OVERRIDES, colorImageOverride } from '../../prisma/color-image-overrides';

const WEB_PUBLIC = join(__dirname, '../../../web/public');

describe('per-color catalog imagery overrides', () => {
  it('maps every seeded LV-5 color to a distinct, intentional photo', () => {
    const colors = COLOR_IMAGE_OVERRIDES['lv-5-suv'];
    expect(Object.keys(colors)).toEqual([
      'Xanh Rêu (Deep Ocean)',
      'Trắng Brahminy',
      'Đen Jet Black',
      'Xám Neptune Grey',
      'Đỏ Crimson Red',
    ]);
    expect(new Set(Object.values(colors)).size).toBe(Object.values(colors).length);
    expect(colorImageOverride('lv-5-suv', 'Trắng Brahminy')).toBe('/assets/cars/studio-4k/lv-5-suv-pearl.webp');
    for (const name of ['Xanh Rêu (Deep Ocean)', 'Đen Jet Black', 'Xám Neptune Grey', 'Đỏ Crimson Red']) {
      expect(colorImageOverride('lv-5-suv', name)).toMatch(/^\/assets\/cars\/color-illustrations\/lv-5-suv-.+\.webp$/);
    }
  });

  it('gives every overridden catalog model unique existing local files per color', () => {
    for (const slug of ['lv-mini-m4', 'lv-urban-c5', 'lv-5-suv', 'lv-sport-gt', 'lv-7-mpv', 'lv-cargo-v9', 'lv-sedan-s8', 'lv-trail-x7']) {
      const colors = COLOR_IMAGE_OVERRIDES[slug];
      expect(colors).toBeDefined();
      const urls = Object.values(colors);
      expect(new Set(urls).size).toBe(urls.length);
      for (const url of urls) {
        expect(existsSync(join(WEB_PUBLIC, url))).toBe(true);
      }
    }
  });

  it('does not invent imagery for unknown models or unknown color names', () => {
    expect(colorImageOverride('lv-unknown', 'Đen Jet Black')).toBeUndefined();
    expect(colorImageOverride('lv-5-suv', 'Unknown paint')).toBeUndefined();
  });
});
