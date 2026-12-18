import { COLOR_IMAGE_OVERRIDES, colorImageOverride } from '../../prisma/color-image-overrides';

describe('LV-5 per-color catalog imagery', () => {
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

  it('does not invent imagery for other models or unknown color names', () => {
    expect(colorImageOverride('lv-sport-gt', 'Đen Jet Black')).toBeUndefined();
    expect(colorImageOverride('lv-5-suv', 'Unknown paint')).toBeUndefined();
  });
});
