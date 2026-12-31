// Public Sketchfab viewer contracts for the storefront catalog.
//
// These entries reference the public embed page only; no model archive is
// copied into this repository. "exact" follows the catalog's legacy real-world
// model mapping. "illustrative" means the catalog vehicle is fictional or its
// artwork has no public exact model, so the closest body-style match is shown
// and labelled as such in the UI.

export type SketchfabEmbedFit = "exact" | "illustrative";

// Origins the public embed document actually contacts (verified against the
// embed HTML and its preload/dns-prefetch hints). The viewer HTML, bundle and
// model/texture assets live on these three hosts.
export const SKETCHFAB_PRECONNECT_ORIGINS = [
  "https://sketchfab.com",
  "https://static.sketchfab.com",
] as const;
export const SKETCHFAB_DNS_PREFETCH_ORIGINS = ["https://media.sketchfab.com"] as const;

// Storefront intent signal: hero links next to the configurator and the stage
// itself can warm the viewer before the visitor finishes scrolling to it.
export const SKETCHFAB_WARM_EVENT = "lv:sketchfab-stage-warm";

export type SketchfabEmbedConfig = {
  modelUid: string;
  modelName: string;
  authorName: string;
  authorUrl: string;
  modelUrl: string;
  embedUrl: string;
  licenseLabel: string | null;
  licenseUrl: string | null;
  fit: SketchfabEmbedFit;
};

type SketchfabEmbedSeed = Omit<SketchfabEmbedConfig, "embedUrl">;

const CC_BY_4 = "https://creativecommons.org/licenses/by/4.0/";
const SKETCHFAB_LICENSES = "https://sketchfab.com/licenses";

function defineEmbed(seed: SketchfabEmbedSeed): SketchfabEmbedConfig {
  return {
    ...seed,
    embedUrl: `https://sketchfab.com/models/${seed.modelUid}/embed`,
  };
}

export const SKETCHFAB_EMBEDS: Record<string, SketchfabEmbedConfig> = {
  "lv-mini-m4": defineEmbed({
    modelUid: "8751c1412f4a4ebba789e8245c28f929",
    modelName: "Vinfast VF3",
    authorName: "Leo Tran",
    authorUrl: "https://sketchfab.com/Leotran07",
    modelUrl: "https://sketchfab.com/3d-models/vinfast-vf3-8751c1412f4a4ebba789e8245c28f929",
    licenseLabel: null,
    licenseUrl: null,
    fit: "exact",
  }),
  "lv-urban-c5": defineEmbed({
    modelUid: "1e016aeca166429fa442c9e6f25e8f1d",
    modelName: "Vinfast VF5",
    authorName: "Leo Tran",
    authorUrl: "https://sketchfab.com/Leotran07",
    modelUrl: "https://sketchfab.com/3d-models/vinfast-vf5-1e016aeca166429fa442c9e6f25e8f1d",
    licenseLabel: null,
    licenseUrl: null,
    fit: "exact",
  }),
  "lv-5-suv": defineEmbed({
    // Explicitly selected by the user. The legacy catalog mapping says VF6,
    // so this VF9 viewer is labelled illustrative rather than an exact match.
    modelUid: "cac6cb95b9084d0abee37dccb46fa10b",
    modelName: "Vinfast VF9 model (no interior)",
    authorName: "Giang Trần",
    authorUrl: "https://sketchfab.com/giangtnh2206",
    modelUrl: "https://sketchfab.com/3d-models/vinfast-vf9-model-no-interior-cac6cb95b9084d0abee37dccb46fa10b",
    licenseLabel: "CC Attribution 4.0",
    licenseUrl: CC_BY_4,
    fit: "illustrative",
  }),
  "lv-sport-gt": defineEmbed({
    modelUid: "3f6118da005a457a9ce6d737e5d1e37d",
    modelName: "Lexus LC-500",
    authorName: "Socksthecat",
    authorUrl: "https://sketchfab.com/Socksthecat",
    modelUrl: "https://sketchfab.com/3d-models/lexus-lc-500-3f6118da005a457a9ce6d737e5d1e37d",
    licenseLabel: "CC Attribution 4.0",
    licenseUrl: CC_BY_4,
    fit: "illustrative",
  }),
  "lv-sedan-s8": defineEmbed({
    modelUid: "49c2fb2d989849db86967f8f4b6f9507",
    modelName: "Vinfast VF8",
    authorName: "Leo Tran",
    authorUrl: "https://sketchfab.com/Leotran07",
    modelUrl: "https://sketchfab.com/3d-models/vinfast-vf8-49c2fb2d989849db86967f8f4b6f9507",
    licenseLabel: null,
    licenseUrl: null,
    fit: "exact",
  }),
  "lv-7-mpv": defineEmbed({
    modelUid: "eb0bf6c601944289aac22f99485af0f5",
    modelName: "Vinfast VF9",
    authorName: "Leo Tran",
    authorUrl: "https://sketchfab.com/Leotran07",
    modelUrl: "https://sketchfab.com/3d-models/vinfast-vf9-eb0bf6c601944289aac22f99485af0f5",
    licenseLabel: null,
    licenseUrl: null,
    fit: "exact",
  }),
  "lv-cargo-v9": defineEmbed({
    modelUid: "1cd12df9e6824aba943ca7932c15d6a2",
    modelName: "2011 Nissan NV200 SV",
    authorName: "tonielpro520",
    authorUrl: "https://sketchfab.com/tonielpro520",
    modelUrl: "https://sketchfab.com/3d-models/2011-nissan-nv200-sv-1cd12df9e6824aba943ca7932c15d6a2",
    licenseLabel: "CC Attribution 4.0",
    licenseUrl: CC_BY_4,
    fit: "illustrative",
  }),
  "lv-city-h3": defineEmbed({
    modelUid: "814cf3f8cfd64594b1c4f96e873c3cef",
    modelName: "Honda E (Detailed Interior) 2021",
    authorName: "Alex Murias",
    authorUrl: "https://sketchfab.com/Xlay3D",
    modelUrl: "https://sketchfab.com/3d-models/free-honda-e-detailed-interior-2021-814cf3f8cfd64594b1c4f96e873c3cef",
    licenseLabel: "CC Attribution 4.0",
    licenseUrl: CC_BY_4,
    fit: "illustrative",
  }),
  "lv-sedan-s3": defineEmbed({
    modelUid: "84b503d8606542ae80c09a859e9fd2f2",
    modelName: "Hyundai Ioniq 6",
    authorName: "Mona x Supercars",
    authorUrl: "https://sketchfab.com/Car2022",
    modelUrl: "https://sketchfab.com/3d-models/hyundai-ioniq-6-84b503d8606542ae80c09a859e9fd2f2",
    licenseLabel: "CC Attribution 4.0",
    licenseUrl: CC_BY_4,
    fit: "illustrative",
  }),
  "lv-pickup-p6": defineEmbed({
    modelUid: "6eca29c11ca44840baf93f47ef800006",
    modelName: "Rivian R1T (2022)",
    authorName: "geyges",
    authorUrl: "https://sketchfab.com/geyges",
    modelUrl: "https://sketchfab.com/3d-models/rivian-r1t-2022-6eca29c11ca44840baf93f47ef800006",
    licenseLabel: "Sketchfab Free Standard",
    licenseUrl: SKETCHFAB_LICENSES,
    fit: "illustrative",
  }),
  "lv-7-prestige": defineEmbed({
    modelUid: "788d679249a94a20981f40eb13a99c1c",
    modelName: "2024 Kia EV9 GT-Line + Interior",
    authorName: "tonielpro520",
    authorUrl: "https://sketchfab.com/tonielpro520",
    modelUrl: "https://sketchfab.com/3d-models/2024-kia-ev9-gt-line-interior-788d679249a94a20981f40eb13a99c1c",
    licenseLabel: "CC Attribution 4.0",
    licenseUrl: CC_BY_4,
    fit: "illustrative",
  }),
  "lv-trail-x7": defineEmbed({
    modelUid: "feaf827aa4674d79999f8a52e87134f2",
    modelName: "Mercedes-Benz EQG Concept 2021",
    authorName: "exéla",
    authorUrl: "https://sketchfab.com/exela",
    modelUrl: "https://sketchfab.com/3d-models/mercedes-benz-eqg-concept-2021-feaf827aa4674d79999f8a52e87134f2",
    licenseLabel: null,
    licenseUrl: null,
    fit: "illustrative",
  }),
};

export function getSketchfabEmbed(slug: string): SketchfabEmbedConfig | null {
  return Object.prototype.hasOwnProperty.call(SKETCHFAB_EMBEDS, slug)
    ? SKETCHFAB_EMBEDS[slug]
    : null;
}

export function hasSketchfabEmbed(slug: string): boolean {
  return Object.prototype.hasOwnProperty.call(SKETCHFAB_EMBEDS, slug);
}
