export type SeoIssueSeverity = "critical" | "warning" | "info";

export type SeoIssueCode =
  | "MISSING_SEO_TITLE"
  | "SEO_TITLE_TOO_LONG"
  | "MISSING_SEO_DESCRIPTION"
  | "SEO_DESCRIPTION_LENGTH"
  | "DUPLICATE_SEO_TITLE"
  | "DUPLICATE_SEO_DESCRIPTION"
  | "MISSING_SOCIAL_IMAGE"
  | "SHORT_CONTENT"
  | "MISSING_PUBLISHED_AT"
  | "INVALID_SLUG"
  | "VEHICLE_NO_TRIMS"
  | "VEHICLE_TRIM_INCOMPLETE"
  | "VEHICLE_NO_IMAGE"
  | "VEHICLE_NO_SPECS";

export type SeoIssue = { code: SeoIssueCode; severity: SeoIssueSeverity };

export type SeoAuditPageRow = {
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
};

export type SeoAuditVehicleRow = {
  id: string;
  slug: string;
  name: string;
  issues: SeoIssue[];
  score: number;
  adminHref: string;
};

export type SeoAuditResult = {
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
  issueCounts: { critical: number; warning: number; info: number; total: number };
  pages: SeoAuditPageRow[];
  vehicles: SeoAuditVehicleRow[];
};

const ISSUE_LABELS: Record<SeoIssueCode, string> = {
  MISSING_SEO_TITLE: "Thiếu tiêu đề SEO",
  SEO_TITLE_TOO_LONG: "Tiêu đề SEO quá dài (>60 ký tự)",
  MISSING_SEO_DESCRIPTION: "Thiếu mô tả SEO",
  SEO_DESCRIPTION_LENGTH: "Mô tả SEO ngoài 50–160 ký tự",
  DUPLICATE_SEO_TITLE: "Tiêu đề SEO bị trùng",
  DUPLICATE_SEO_DESCRIPTION: "Mô tả SEO bị trùng",
  MISSING_SOCIAL_IMAGE: "Thiếu ảnh chia sẻ mạng xã hội",
  SHORT_CONTENT: "Nội dung mỏng (<300 ký tự)",
  MISSING_PUBLISHED_AT: "Thiếu ngày xuất bản",
  INVALID_SLUG: "Slug không hợp lệ",
  VEHICLE_NO_TRIMS: "Chưa có phiên bản xe",
  VEHICLE_TRIM_INCOMPLETE: "Phiên bản thiếu giá/tầm di chuyển",
  VEHICLE_NO_IMAGE: "Chưa có ảnh xe",
  VEHICLE_NO_SPECS: "Chưa có thông số kỹ thuật",
};

export function seoIssueLabel(code: string): string {
  return ISSUE_LABELS[code as SeoIssueCode] ?? code;
}

export const SERP_TITLE_MAX = 60;
export const SERP_DESCRIPTION_MIN = 50;
export const SERP_DESCRIPTION_MAX = 160;

export type SerpPreview = {
  title: string;
  description: string;
  titleLength: number;
  descriptionLength: number;
  titleTone: "ok" | "warning";
  descriptionTone: "ok" | "warning";
};

function truncateChars(value: string, max: number): string {
  const chars = Array.from(value);
  if (chars.length <= max) return value;
  return `${chars.slice(0, max - 1).join("")}…`;
}

/** Google-like SERP snippet preview + character guidance for CMS editors. */
export function serpPreview(input: { title?: string | null; description?: string | null }): SerpPreview {
  const title = (input.title ?? "").trim();
  const description = (input.description ?? "").trim();
  const titleLength = Array.from(title).length;
  const descriptionLength = Array.from(description).length;
  return {
    title: truncateChars(title, SERP_TITLE_MAX),
    description: truncateChars(description, SERP_DESCRIPTION_MAX),
    titleLength,
    descriptionLength,
    titleTone: titleLength > 0 && titleLength <= SERP_TITLE_MAX ? "ok" : "warning",
    descriptionTone:
      descriptionLength >= SERP_DESCRIPTION_MIN && descriptionLength <= SERP_DESCRIPTION_MAX ? "ok" : "warning",
  };
}
