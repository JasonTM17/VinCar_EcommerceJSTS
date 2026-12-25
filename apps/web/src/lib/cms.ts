export type CmsCtaLink = { label: string; href: string };

export type CmsBlock =
  | {
      type: "hero";
      eyebrow: string;
      title: string;
      subtitle: string;
      description: string;
      vehicleSlug: string;
      image: string;
      primaryCta: CmsCtaLink;
      secondaryCta?: CmsCtaLink;
    }
  | { type: "rich-text"; heading?: string; text: string }
  | {
      type: "faq";
      heading?: string;
      items: Array<{ question: string; answer: string }>;
    }
  | { type: "image"; url: string; alt: string; caption?: string }
  | { type: "cta"; title: string; text: string; cta: CmsCtaLink; backgroundImage?: string }
  | {
      type: "vehicle-grid";
      heading?: string;
      subheading?: string;
      vehicles: Array<{ slug: string; label?: string }>;
    };

export type CmsPage = {
  id: string;
  slug: string;
  title: string;
  seoTitle: string | null;
  seoDescription: string | null;
  blocks: CmsBlock[];
  publishedVersion: number | null;
  publishedAt: string | null;
  updatedAt?: string | null;
};

export type AdminCmsPageSummary = {
  id: string;
  slug: string;
  title: string;
  status: "DRAFT" | "PUBLISHED" | "ARCHIVED";
  publishedVersion: number | null;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type AdminCmsRevisionMeta = {
  id: string;
  version: number;
  note: string | null;
  createdAt: string;
  createdById: string | null;
};

export type AdminCmsPageDetail = AdminCmsPageSummary & {
  seoTitle: string | null;
  seoDescription: string | null;
  blocks: CmsBlock[];
  revisions: AdminCmsRevisionMeta[];
};
