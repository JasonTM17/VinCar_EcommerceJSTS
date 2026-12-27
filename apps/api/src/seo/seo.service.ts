import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export type SeoIssueSeverity = 'critical' | 'warning' | 'info';

export type SeoIssueCode =
  | 'MISSING_SEO_TITLE'
  | 'SEO_TITLE_TOO_LONG'
  | 'MISSING_SEO_DESCRIPTION'
  | 'SEO_DESCRIPTION_LENGTH'
  | 'DUPLICATE_SEO_TITLE'
  | 'DUPLICATE_SEO_DESCRIPTION'
  | 'MISSING_SOCIAL_IMAGE'
  | 'SHORT_CONTENT'
  | 'MISSING_PUBLISHED_AT'
  | 'INVALID_SLUG'
  | 'VEHICLE_NO_TRIMS'
  | 'VEHICLE_TRIM_INCOMPLETE'
  | 'VEHICLE_NO_IMAGE'
  | 'VEHICLE_NO_SPECS';

export interface SeoIssue {
  code: SeoIssueCode;
  severity: SeoIssueSeverity;
}

export interface SeoAuditPageRow {
  id: string;
  slug: string;
  title: string;
  effectiveTitle: string;
  effectiveDescription: string;
  seoTitleLength: number;
  seoDescriptionLength: number;
  issues: SeoIssue[];
  score: number;
  adminHref: string;
}

export interface SeoAuditVehicleRow {
  id: string;
  slug: string;
  name: string;
  issues: SeoIssue[];
  score: number;
  adminHref: string;
}

export interface SeoAuditResult {
  generatedAt: string;
  score: number;
  content: {
    score: number;
    publishedPages: number;
    pagesWithIssues: number;
    withSeoTitle: number;
    withSeoDescription: number;
    withSocialImage: number;
    withFaq: number;
  };
  catalog: {
    score: number;
    publishedVehicles: number;
    vehiclesWithIssues: number;
    totalTrims: number;
  };
  issueCounts: {
    critical: number;
    warning: number;
    info: number;
    total: number;
  };
  pages: SeoAuditPageRow[];
  vehicles: SeoAuditVehicleRow[];
}

export const SEO_AUDIT_THRESHOLDS = {
  titleMax: 60,
  descriptionMin: 50,
  descriptionMax: 160,
  minContentChars: 300,
} as const;

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SEVERITY_RANK: Record<SeoIssueSeverity, number> = { critical: 0, warning: 1, info: 2 };
const PENALTY: Record<SeoIssueSeverity, number> = { critical: 25, warning: 10, info: 3 };

type GenericBlock = Record<string, unknown>;

function blockType(block: unknown): string | null {
  if (!block || typeof block !== 'object') return null;
  const value = (block as { type?: unknown }).type;
  return typeof value === 'string' ? value : null;
}

function blockString(block: unknown, key: string): string {
  if (!block || typeof block !== 'object') return '';
  const value = (block as Record<string, unknown>)[key];
  return typeof value === 'string' ? value.trim() : '';
}

function collectText(value: unknown, out: string[]): void {
  if (typeof value === 'string') {
    out.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectText(item, out);
    return;
  }
  if (value && typeof value === 'object') {
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (key === 'url' || key === 'href' || key === 'slug' || key === 'vehicleSlug') continue;
      collectText(entry, out);
    }
  }
}

function contentLength(blocks: unknown): number {
  if (!Array.isArray(blocks)) return 0;
  const parts: string[] = [];
  collectText(blocks, parts);
  return parts.join(' ').replace(/\s+/g, ' ').trim().length;
}

function hasSocialImage(blocks: unknown): boolean {
  if (!Array.isArray(blocks)) return false;
  return blocks.some((block) => {
    const type = blockType(block);
    if (type === 'hero') {
      const image = (block as GenericBlock).image;
      return typeof image === 'string' && image.length > 0;
    }
    if (type === 'image') {
      const url = (block as GenericBlock).url;
      return typeof url === 'string' && url.length > 0;
    }
    return false;
  });
}

function hasFaq(blocks: unknown): boolean {
  if (!Array.isArray(blocks)) return false;
  return blocks.some((block) => blockType(block) === 'faq');
}

function heroDescription(blocks: unknown): string {
  if (!Array.isArray(blocks)) return '';
  const hero = blocks.find((block) => blockType(block) === 'hero');
  return blockString(hero, 'description') || blockString(hero, 'subtitle');
}

function firstContentFallback(blocks: unknown): string {
  if (!Array.isArray(blocks)) return '';
  for (const block of blocks) {
    if (blockType(block) === 'rich-text') {
      const text = blockString(block, 'text');
      if (text) return text;
    }
    if (blockType(block) === 'faq') {
      const items = (block as GenericBlock).items;
      if (Array.isArray(items) && items[0] && typeof items[0] === 'object') {
        const answer = (items[0] as Record<string, unknown>).answer;
        if (typeof answer === 'string' && answer.trim()) return answer.trim();
      }
    }
  }
  return '';
}

function effectiveDescription(page: {
  title: string;
  seoDescription: string | null;
  blocks: unknown;
}): string {
  const explicit = page.seoDescription?.trim();
  if (explicit) return explicit;
  const fromHero = heroDescription(page.blocks);
  if (fromHero) return fromHero;
  const fallback = firstContentFallback(page.blocks);
  if (fallback) return fallback.length > 160 ? `${fallback.slice(0, 157)}...` : fallback;
  return `${page.title} — Thông tin chi tiết từ Lạc Việt EV.`;
}

function makeIssue(code: SeoIssueCode, severity: SeoIssueSeverity): SeoIssue {
  return { code, severity };
}

function sortIssues(issues: SeoIssue[]): SeoIssue[] {
  const seen = new Set<string>();
  const unique: SeoIssue[] = [];
  for (const issue of issues) {
    if (seen.has(issue.code)) continue;
    seen.add(issue.code);
    unique.push(issue);
  }
  return unique.sort(
    (left, right) =>
      SEVERITY_RANK[left.severity] - SEVERITY_RANK[right.severity] || left.code.localeCompare(right.code),
  );
}

function scoreFor(issues: SeoIssue[]): number {
  return Math.max(
    0,
    100 - issues.reduce((sum, issue) => sum + PENALTY[issue.severity], 0),
  );
}

function averageScore(rows: Array<{ score: number }>): number {
  if (rows.length === 0) return 0;
  return Math.round(rows.reduce((sum, row) => sum + row.score, 0) / rows.length);
}

@Injectable()
export class SeoService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Deterministic content/catalog SEO audit for operators. Reads published CMS
   * pages and published vehicle models only (bounded), flags metadata,
   * duplicate, social-image, thin-content and catalog-completeness issues, and
   * returns per-entity and overall 0-100 scores. No customer data is touched.
   */
  async audit(): Promise<SeoAuditResult> {
    const [rawCmsPages, vehicles] = await Promise.all([
      this.prisma.cmsPage.findMany({
        where: { status: 'PUBLISHED', publishedVersion: { not: null } },
        select: {
          id: true,
          slug: true,
          title: true,
          seoTitle: true,
          seoDescription: true,
          blocks: true,
          publishedVersion: true,
          publishedAt: true,
          updatedAt: true,
        },
        orderBy: { publishedAt: 'desc' },
        take: 500,
      }),
      this.prisma.vehicleModel.findMany({
        where: { status: 'PUBLISHED' },
        select: {
          id: true,
          name: true,
          slug: true,
          heroImage: true,
          cardImage: true,
          gallery: true,
          specGroups: true,
          trims: {
            select: {
              id: true,
              basePriceVnd: true,
              rangeKm: true,
            },
          },
        },
        orderBy: { name: 'asc' },
        take: 200,
      }),
    ]);

    // The audit must describe what is live: the immutable published revision,
    // not the mutable working copy that a later draft may have overwritten.
    const publishedRevisions =
      rawCmsPages.length === 0
        ? []
        : await this.prisma.cmsRevision.findMany({
            where: {
              OR: rawCmsPages.map((page) => ({ pageId: page.id, version: page.publishedVersion as number })),
            },
            select: { pageId: true, title: true, blocks: true, seoTitle: true, seoDescription: true },
          });
    const revisionByPage = new Map(publishedRevisions.map((revision) => [revision.pageId, revision]));
    const cmsPages = rawCmsPages.flatMap((page) => {
      const revision = revisionByPage.get(page.id);
      if (!revision) return [];
      return [
        {
          ...page,
          title: revision.title,
          blocks: revision.blocks,
          seoTitle: revision.seoTitle,
          seoDescription: revision.seoDescription,
        },
      ];
    });

    const titleCounts = new Map<string, number>();
    const descriptionCounts = new Map<string, number>();

    const pageBasics = cmsPages.map((page) => {
      const explicitTitle = page.seoTitle?.trim() ?? '';
      const effectiveTitle = explicitTitle || page.title.trim();
      const description = effectiveDescription({
        title: page.title,
        seoDescription: page.seoDescription,
        blocks: page.blocks,
      });
      const normalizedTitle = effectiveTitle.toLowerCase();
      const normalizedDescription = description.toLowerCase();
      titleCounts.set(normalizedTitle, (titleCounts.get(normalizedTitle) ?? 0) + 1);
      descriptionCounts.set(normalizedDescription, (descriptionCounts.get(normalizedDescription) ?? 0) + 1);
      return {
        page,
        explicitTitle,
        effectiveTitle,
        description,
        normalizedTitle,
        normalizedDescription,
      };
    });

    const pages: SeoAuditPageRow[] = pageBasics.map(({ page, explicitTitle, effectiveTitle, description, normalizedTitle, normalizedDescription }) => {
      const issues: SeoIssue[] = [];
      const titleLength = Array.from(effectiveTitle).length;
      const descriptionLength = Array.from(description).length;
      if (!explicitTitle) issues.push(makeIssue('MISSING_SEO_TITLE', 'warning'));
      if (titleLength > SEO_AUDIT_THRESHOLDS.titleMax) issues.push(makeIssue('SEO_TITLE_TOO_LONG', 'warning'));
      if (!page.seoDescription?.trim()) issues.push(makeIssue('MISSING_SEO_DESCRIPTION', 'warning'));
      if (
        page.seoDescription?.trim() &&
        (descriptionLength < SEO_AUDIT_THRESHOLDS.descriptionMin ||
          descriptionLength > SEO_AUDIT_THRESHOLDS.descriptionMax)
      ) {
        issues.push(makeIssue('SEO_DESCRIPTION_LENGTH', 'warning'));
      }
      if ((titleCounts.get(normalizedTitle) ?? 0) > 1) issues.push(makeIssue('DUPLICATE_SEO_TITLE', 'warning'));
      if ((descriptionCounts.get(normalizedDescription) ?? 0) > 1) {
        issues.push(makeIssue('DUPLICATE_SEO_DESCRIPTION', 'warning'));
      }
      if (!hasSocialImage(page.blocks)) issues.push(makeIssue('MISSING_SOCIAL_IMAGE', 'info'));
      if (contentLength(page.blocks) < SEO_AUDIT_THRESHOLDS.minContentChars) {
        issues.push(makeIssue('SHORT_CONTENT', 'warning'));
      }
      if (!page.publishedAt) issues.push(makeIssue('MISSING_PUBLISHED_AT', 'warning'));
      if (!SLUG_PATTERN.test(page.slug)) issues.push(makeIssue('INVALID_SLUG', 'critical'));
      const sorted = sortIssues(issues);
      return {
        id: page.id,
        slug: page.slug,
        title: page.title,
        effectiveTitle,
        effectiveDescription: description,
        seoTitleLength: titleLength,
        seoDescriptionLength: descriptionLength,
        issues: sorted,
        score: scoreFor(sorted),
        adminHref: `/admin/cms/${page.id}`,
      };
    });

    const vehicleRows: SeoAuditVehicleRow[] = vehicles.map((vehicle) => {
      const issues: SeoIssue[] = [];
      if (vehicle.trims.length === 0) {
        issues.push(makeIssue('VEHICLE_NO_TRIMS', 'critical'));
      } else if (vehicle.trims.some((trim) => trim.basePriceVnd <= 0n || trim.rangeKm <= 0)) {
        issues.push(makeIssue('VEHICLE_TRIM_INCOMPLETE', 'critical'));
      }
      const gallery = Array.isArray(vehicle.gallery) ? vehicle.gallery : [];
      if (!vehicle.heroImage && !vehicle.cardImage && gallery.length === 0) {
        issues.push(makeIssue('VEHICLE_NO_IMAGE', 'warning'));
      }
      const specs = Array.isArray(vehicle.specGroups) ? vehicle.specGroups : [];
      if (specs.length === 0) issues.push(makeIssue('VEHICLE_NO_SPECS', 'warning'));
      const sorted = sortIssues(issues);
      return {
        id: vehicle.id,
        slug: vehicle.slug,
        name: vehicle.name,
        issues: sorted,
        score: scoreFor(sorted),
        adminHref: '/admin/catalog',
      };
    });

    const sortEntity = <T extends { issues: SeoIssue[]; score: number }>(rows: T[], label: (row: T) => string) =>
      [...rows].sort(
        (left, right) =>
          left.score - right.score ||
          SEVERITY_RANK[left.issues[0]?.severity ?? 'info'] - SEVERITY_RANK[right.issues[0]?.severity ?? 'info'] ||
          label(left).localeCompare(label(right)),
      );

    const sortedPages = sortEntity(pages, (row) => row.title);
    const sortedVehicles = sortEntity(vehicleRows, (row) => row.name);
    const issueCounts = { critical: 0, warning: 0, info: 0, total: 0 };
    for (const issue of [...sortedPages, ...sortedVehicles].flatMap((row) => row.issues)) {
      issueCounts[issue.severity] += 1;
      issueCounts.total += 1;
    }

    return {
      generatedAt: new Date().toISOString(),
      score: averageScore([...sortedPages, ...sortedVehicles]),
      content: {
        score: averageScore(sortedPages),
        publishedPages: sortedPages.length,
        pagesWithIssues: sortedPages.filter((page) => page.issues.length > 0).length,
        withSeoTitle: sortedPages.filter((page) =>
          cmsPages.some((row) => row.id === page.id && Boolean(row.seoTitle?.trim())),
        ).length,
        withSeoDescription: sortedPages.filter((page) =>
          cmsPages.some((row) => row.id === page.id && Boolean(row.seoDescription?.trim())),
        ).length,
        withSocialImage: sortedPages.filter((page) =>
          cmsPages.some((row) => row.id === page.id && hasSocialImage(row.blocks)),
        ).length,
        withFaq: sortedPages.filter((page) => cmsPages.some((row) => row.id === page.id && hasFaq(row.blocks))).length,
      },
      catalog: {
        score: averageScore(sortedVehicles),
        publishedVehicles: sortedVehicles.length,
        vehiclesWithIssues: sortedVehicles.filter((vehicle) => vehicle.issues.length > 0).length,
        totalTrims: vehicles.reduce((sum, vehicle) => sum + vehicle.trims.length, 0),
      },
      issueCounts,
      pages: sortedPages,
      vehicles: sortedVehicles,
    };
  }
}
