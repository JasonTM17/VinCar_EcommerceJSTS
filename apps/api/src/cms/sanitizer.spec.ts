import { BadRequestException } from '@nestjs/common';

import { CMS_LIMITS, sanitizeBlocks, sanitizeSeoText, sanitizeSlug } from './sanitizer';

const hero = {
  type: 'hero',
  eyebrow: 'New for 2026',
  title: 'Nova Sedan',
  subtitle: 'Electric, enfin',
  description: 'Long range description',
  vehicleSlug: 'nova-sedan',
  image: '/images/hero.png',
  primaryCta: { label: 'Configure', href: '/vehicles/nova-sedan' },
};

describe('sanitizeBlocks', () => {
  it('accepts a valid hero and strips unknown fields and event-handler keys', () => {
    const [block] = sanitizeBlocks([
      {
        ...hero,
        hacker: 'x',
        onClick: 'alert(1)',
        __proto__: { admin: true },
        primaryCta: { ...hero.primaryCta, evil: true },
      },
    ]);
    expect(block).toEqual(hero);
  });

  it('keeps the optional secondaryCta when valid', () => {
    const [block] = sanitizeBlocks([{ ...hero, secondaryCta: { label: 'Brochure', href: 'https://cdn.example.com/b.pdf' } }]);
    expect(block.type).toBe('hero');
    expect((block as typeof hero & { secondaryCta?: unknown }).secondaryCta).toEqual({ label: 'Brochure', href: 'https://cdn.example.com/b.pdf' });
  });

  it('rejects a non-array payload', () => {
    expect(() => sanitizeBlocks({ type: 'hero' })).toThrow(BadRequestException);
    expect(() => sanitizeBlocks('nope')).toThrow(BadRequestException);
  });

  it('rejects more than 30 blocks and accepts exactly 30', () => {
    const thirty = Array.from({ length: 30 }, () => ({ type: 'rich-text', text: 'x' }));
    expect(sanitizeBlocks(thirty)).toHaveLength(30);
    expect(() => sanitizeBlocks([...thirty, { type: 'rich-text', text: 'x' }])).toThrow(BadRequestException);
  });

  it('rejects unknown block types', () => {
    expect(() => sanitizeBlocks([{ type: 'video', url: '/x.mp4' }])).toThrow(BadRequestException);
    expect(() => sanitizeBlocks([{ title: 'no type' }])).toThrow(BadRequestException);
  });

  it('strips script tags and HTML from plain text, never storing markup', () => {
    const [block] = sanitizeBlocks([{ type: 'rich-text', heading: '<b>Hi</b>', text: '<script>alert(1)</script>Hello <img src=x onerror=alert(1)>world' }]);
    expect(block).toEqual({ type: 'rich-text', heading: 'Hi', text: 'Hello world' });
  });

  it('caps string lengths at the documented limits', () => {
    const [block] = sanitizeBlocks([
      { type: 'rich-text', text: 'a'.repeat(CMS_LIMITS.text + 500) },
    ]);
    expect((block as { text: string }).text).toHaveLength(CMS_LIMITS.text);

    const [heroBlock] = sanitizeBlocks([{ ...hero, title: 't'.repeat(500) }]);
    expect((heroBlock as { title: string }).title).toHaveLength(CMS_LIMITS.title);

    const longUrl = `https://example.com/${'p'.repeat(400)}`;
    const [cta] = sanitizeBlocks([{ type: 'cta', title: 'T', text: 'x', cta: { label: 'Go', href: longUrl } }]);
    expect((cta as { cta: { href: string } }).cta.href).toHaveLength(CMS_LIMITS.url);
  });

  it.each([
    ['javascript:alert(1)', 'javascript URL'],
    ['//evil.example.com/x', 'protocol-relative URL'],
    ['http://insecure.example.com/x', 'plain http URL'],
    ['data:text/html,<script>alert(1)</script>', 'data URL'],
  ])('rejects %s (%s)', (href) => {
    expect(() => sanitizeBlocks([{ ...hero, image: href }])).toThrow(BadRequestException);
    expect(() => sanitizeBlocks([{ type: 'cta', title: 'T', text: 'x', cta: { label: 'Go', href } }])).toThrow(BadRequestException);
  });

  it.each([
    ['/vehicles/nova-sedan'],
    ['https://cdn.example.com/a.png'],
    ['HTTPS://EXAMPLE.COM/a.png'],
  ])('accepts safe URL %s', (href) => {
    const [block] = sanitizeBlocks([{ type: 'image', url: href, alt: 'a car' }]);
    expect((block as { url: string }).url).toBe(href.startsWith('HTTPS') ? href : href);
  });

  it('requires the hero mandatory fields', () => {
    const { primaryCta, ...missing } = hero;
    expect(() => sanitizeBlocks([missing])).toThrow(BadRequestException);
    expect(() => sanitizeBlocks([{ ...hero, vehicleSlug: 'Nova_Sedan' }])).toThrow(BadRequestException);
  });

  it('bounds vehicle-grid arrays to 8 entries and validates item slugs', () => {
    const vehicles = Array.from({ length: 8 }, (_, i) => ({ slug: `car-${i}` }));
    const [grid] = sanitizeBlocks([{ type: 'vehicle-grid', heading: ' lineup ', vehicles }]);
    expect((grid as { vehicles: unknown[] }).vehicles).toHaveLength(8);
    expect(() => sanitizeBlocks([{ type: 'vehicle-grid', vehicles: [...vehicles, { slug: 'car-8' }] }])).toThrow(BadRequestException);
    expect(() => sanitizeBlocks([{ type: 'vehicle-grid', vehicles: [{ slug: 'Not A Slug' }] }])).toThrow(BadRequestException);
  });
});

describe('sanitizeSlug', () => {
  it('accepts lower-case kebab-case and rejects anything else', () => {
    expect(sanitizeSlug('home-page-2')).toBe('home-page-2');
    expect(() => sanitizeSlug('Home Page')).toThrow(BadRequestException);
    expect(() => sanitizeSlug('-leading')).toThrow(BadRequestException);
  });
});

describe('sanitizeSeoText', () => {
  it('keeps undefined, clears on null, sanitizes strings', () => {
    expect(sanitizeSeoText(undefined, 'seoTitle')).toBeUndefined();
    expect(sanitizeSeoText(null, 'seoTitle')).toBeNull();
    expect(sanitizeSeoText('<b>SEO</b> title', 'seoTitle')).toBe('SEO title');
  });
});
