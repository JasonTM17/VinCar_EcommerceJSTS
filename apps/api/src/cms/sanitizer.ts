import { BadRequestException } from '@nestjs/common';

export const CMS_BLOCK_TYPES = ['hero', 'rich-text', 'faq', 'image', 'cta', 'vehicle-grid'] as const;

export type CmsBlockType = (typeof CMS_BLOCK_TYPES)[number];

export const CMS_LIMITS = {
  maxBlocks: 30,
  title: 120,
  subtitle: 200,
  text: 2000,
  label: 80,
  url: 300,
  note: 500,
  seoTitle: 160,
  seoDescription: 320,
  maxVehicles: 8,
  maxFaqItems: 20,
  slug: 100,
} as const;

export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const SCRIPT_BLOCKS = /<\s*script[\s\S]*?<\s*\/\s*script\s*>/gi;
const DANGEROUS_TAGS = /<\s*\/?\s*(script|iframe|object|embed|link|meta)[^>]*>/gi;
const HTML_TAGS = /<\/?[a-zA-Z][^>]*>/g;
const EVENT_HANDLER_KEY = /^on/i;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const JAVASCRIPT_URL = /^\s*javascript:/i;

export interface CtaLink {
  label: string;
  href: string;
}

export interface HeroBlock {
  type: 'hero';
  eyebrow: string;
  title: string;
  subtitle: string;
  description: string;
  vehicleSlug: string;
  image: string;
  primaryCta: CtaLink;
  secondaryCta?: CtaLink;
}

export interface RichTextBlock {
  type: 'rich-text';
  heading?: string;
  text: string;
}

export interface ImageBlock {
  type: 'image';
  url: string;
  alt: string;
  caption?: string;
}

export interface CtaBlock {
  type: 'cta';
  title: string;
  text: string;
  cta: CtaLink;
  backgroundImage?: string;
}

export interface VehicleGridItem {
  slug: string;
  label?: string;
}

export interface VehicleGridBlock {
  type: 'vehicle-grid';
  heading?: string;
  subheading?: string;
  vehicles: VehicleGridItem[];
}

export interface FaqItem {
  question: string;
  answer: string;
}

export interface FaqBlock {
  type: 'faq';
  heading?: string;
  items: FaqItem[];
}

export type CmsBlock = HeroBlock | RichTextBlock | FaqBlock | ImageBlock | CtaBlock | VehicleGridBlock;

function fail(message: string): never {
  throw new BadRequestException(message);
}

/** Removes control characters and active-content tags from a raw string. */
function cleanString(value: string): string {
  return value.replace(CONTROL_CHARS, '').replace(SCRIPT_BLOCKS, ' ').replace(DANGEROUS_TAGS, ' ');
}

/**
 * Deep-cleans arbitrary JSON before allowlisting: strips control characters and
 * script/iframe tags from every string, drops event-handler keys, prototype
 * pollution keys and javascript: URLs. Unknown keys are removed later per block.
 */
function deepClean(value: unknown): unknown {
  if (typeof value === 'string') return cleanString(value);
  if (Array.isArray(value)) return value.map(deepClean);
  if (typeof value === 'object' && value !== null) {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      if (FORBIDDEN_KEYS.has(key) || EVENT_HANDLER_KEY.test(key)) continue;
      if (typeof entry === 'string' && JAVASCRIPT_URL.test(entry)) continue;
      out[key] = deepClean(entry);
    }
    return out;
  }
  return value;
}

/** Plain-text field: HTML is never accepted, tags are stripped and the result is capped. */
export function sanitizeText(value: unknown, field: string, max: number, required: boolean): string | undefined {
  if (value === undefined || value === null) {
    if (required) fail(`"${field}" is required`);
    return undefined;
  }
  if (typeof value !== 'string') fail(`"${field}" must be a string`);
  const cleaned = cleanString(value).replace(HTML_TAGS, ' ').replace(/[ 	]+/g, ' ').trim().slice(0, max);
  if (required && cleaned.length === 0) fail(`"${field}" must not be empty`);
  return cleaned;
}

/** URL field: only relative paths starting with "/" (never "//") or https:// URLs. */
export function sanitizeUrl(value: unknown, field: string, required: boolean): string | undefined {
  if (value === undefined || value === null) {
    if (required) fail(`"${field}" is required`);
    return undefined;
  }
  if (typeof value !== 'string') fail(`"${field}" must be a string`);
  const cleaned = cleanString(value).trim().slice(0, CMS_LIMITS.url);
  if (required && cleaned.length === 0) fail(`"${field}" must not be empty`);
  if (cleaned.startsWith('/')) {
    if (cleaned.startsWith('//')) fail(`"${field}" must not be a protocol-relative URL`);
    return cleaned;
  }
  if (/^https:\/\/\S+$/i.test(cleaned)) return cleaned;
  fail(`"${field}" must be a relative path starting with "/" or an https:// URL`);
}

export function sanitizeSlug(value: unknown, field = 'slug'): string {
  const cleaned = sanitizeText(value, field, CMS_LIMITS.slug, true)!;
  if (!SLUG_PATTERN.test(cleaned)) fail(`"${field}" must be a lower-case kebab-case slug`);
  return cleaned;
}

function ctaLink(value: unknown, field: string): CtaLink {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) fail(`"${field}" must be an object`);
  const raw = value as Record<string, unknown>;
  const label = sanitizeText(raw.label, `${field}.label`, CMS_LIMITS.label, true)!;
  const href = sanitizeUrl(raw.href, `${field}.href`, true)!;
  return { label, href };
}

function sanitizeBlock(raw: unknown, index: number): CmsBlock {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) fail(`blocks[${index}] must be an object`);
  const b = raw as Record<string, unknown>;
  const type = b.type as CmsBlockType;
  if (typeof type !== 'string' || !(CMS_BLOCK_TYPES as readonly string[]).includes(type)) {
    fail(`blocks[${index}].type must be one of: ${CMS_BLOCK_TYPES.join(', ')}`);
  }
  const at = (field: string) => `blocks[${index}].${field}`;
  switch (type) {
    case 'hero':
      return {
        type,
        eyebrow: sanitizeText(b.eyebrow, at('eyebrow'), CMS_LIMITS.label, true)!,
        title: sanitizeText(b.title, at('title'), CMS_LIMITS.title, true)!,
        subtitle: sanitizeText(b.subtitle, at('subtitle'), CMS_LIMITS.subtitle, true)!,
        description: sanitizeText(b.description, at('description'), CMS_LIMITS.text, true)!,
        vehicleSlug: sanitizeSlug(b.vehicleSlug, at('vehicleSlug')),
        image: sanitizeUrl(b.image, at('image'), true)!,
        primaryCta: ctaLink(b.primaryCta, at('primaryCta')),
        ...(b.secondaryCta !== undefined && b.secondaryCta !== null ? { secondaryCta: ctaLink(b.secondaryCta, at('secondaryCta')) } : {}),
      };
    case 'rich-text':
      return {
        type,
        ...(b.heading !== undefined && b.heading !== null ? { heading: sanitizeText(b.heading, at('heading'), CMS_LIMITS.title, false)! } : {}),
        text: sanitizeText(b.text, at('text'), CMS_LIMITS.text, true)!,
      };
    case 'faq': {
      if (!Array.isArray(b.items)) fail(`"${at('items')}" must be an array`);
      if (b.items.length === 0) fail(`"${at('items')}" must contain at least 1 entry`);
      if (b.items.length > CMS_LIMITS.maxFaqItems) fail(`"${at('items')}" must contain at most ${CMS_LIMITS.maxFaqItems} entries`);
      return {
        type,
        ...(b.heading !== undefined && b.heading !== null ? { heading: sanitizeText(b.heading, at('heading'), CMS_LIMITS.title, false)! } : {}),
        items: b.items.map((item, i) => {
          if (typeof item !== 'object' || item === null || Array.isArray(item)) fail(`blocks[${index}].items[${i}] must be an object`);
          const f = item as Record<string, unknown>;
          return {
            question: sanitizeText(f.question, `blocks[${index}].items[${i}].question`, CMS_LIMITS.title, true)!,
            answer: sanitizeText(f.answer, `blocks[${index}].items[${i}].answer`, CMS_LIMITS.text, true)!,
          };
        }),
      };
    }
    case 'image':
      return {
        type,
        url: sanitizeUrl(b.url, at('url'), true)!,
        alt: sanitizeText(b.alt, at('alt'), CMS_LIMITS.subtitle, true)!,
        ...(b.caption !== undefined && b.caption !== null ? { caption: sanitizeText(b.caption, at('caption'), CMS_LIMITS.subtitle, false)! } : {}),
      };
    case 'cta':
      return {
        type,
        title: sanitizeText(b.title, at('title'), CMS_LIMITS.title, true)!,
        text: sanitizeText(b.text, at('text'), CMS_LIMITS.text, true)!,
        cta: ctaLink(b.cta, at('cta')),
        ...(b.backgroundImage !== undefined && b.backgroundImage !== null ? { backgroundImage: sanitizeUrl(b.backgroundImage, at('backgroundImage'), false)! } : {}),
      };
    case 'vehicle-grid': {
      if (!Array.isArray(b.vehicles)) fail(`"${at('vehicles')}" must be an array`);
      if (b.vehicles.length > CMS_LIMITS.maxVehicles) fail(`"${at('vehicles')}" must contain at most ${CMS_LIMITS.maxVehicles} entries`);
      return {
        type,
        ...(b.heading !== undefined && b.heading !== null ? { heading: sanitizeText(b.heading, at('heading'), CMS_LIMITS.title, false)! } : {}),
        ...(b.subheading !== undefined && b.subheading !== null ? { subheading: sanitizeText(b.subheading, at('subheading'), CMS_LIMITS.subtitle, false)! } : {}),
        vehicles: b.vehicles.map((item, i) => {
          if (typeof item !== 'object' || item === null || Array.isArray(item)) fail(`blocks[${index}].vehicles[${i}] must be an object`);
          const v = item as Record<string, unknown>;
          return {
            slug: sanitizeSlug(v.slug, `blocks[${index}].vehicles[${i}].slug`),
            ...(v.label !== undefined && v.label !== null ? { label: sanitizeText(v.label, `blocks[${index}].vehicles[${i}].label`, CMS_LIMITS.label, false)! } : {}),
          };
        }),
      };
    }
    default:
      return fail(`blocks[${index}].type must be one of: ${CMS_BLOCK_TYPES.join(', ')}`);
  }
}

/**
 * Validates the blocks payload at the trust boundary. Returns a new array of
 * allowlisted block objects; unknown fields and dangerous content are stripped
 * or rejected, never stored.
 */
export function sanitizeBlocks(input: unknown): CmsBlock[] {
  if (!Array.isArray(input)) fail('blocks must be a JSON array');
  if (input.length > CMS_LIMITS.maxBlocks) fail(`blocks must contain at most ${CMS_LIMITS.maxBlocks} entries`);
  return input.map((raw, index) => sanitizeBlock(deepClean(raw), index));
}

export function sanitizeNote(value: string | undefined): string | null {
  if (value === undefined) return null;
  return sanitizeText(value, 'note', CMS_LIMITS.note, false) ?? null;
}

/** undefined keeps the current value, null clears it, a string is sanitized. */
export function sanitizeSeoText(value: string | null | undefined, field: 'seoTitle' | 'seoDescription'): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  return sanitizeText(value, field, CMS_LIMITS[field], false) ?? null;
}
