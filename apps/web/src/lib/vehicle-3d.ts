// Pure paint/3D-model data for the showroom vehicles. No three.js import on
// purpose: pages use this to branch on model availability without pulling the
// WebGL bundle into their chunk (the canvas dynamic-imports three itself).

// Type-only import: erased at compile time, so this module stays runtime-free
// of the component tree (camera-presets.ts is itself a pure module).
import type { CameraPresetId } from "@/components/vehicles/camera-presets";

export type GlbModelConfig = {
  url: string;
  targetLength: number;
  rotationY: number;
  bodyMatMatchers: RegExp[];
  glassMatMatchers: RegExp[];
  headLightMatchers: RegExp[];
  tailLightMatchers: RegExp[];
  // Audited rim/caliper material contracts for the binary GLB assets. Rim
  // matchers intentionally target the bright/machined faces only; black
  // inset materials stay dark so two-tone wheels keep their contrast.
  wheelMatMatchers?: RegExp[];
  caliperMatMatchers?: RegExp[];
  // Feature flag for the glass-opacity cabin peek. True only for production
  // GLB paths with an audited cabin; parametric/fallback shells stay false.
  supportsInteriorPeek?: boolean;
  wheelNames?: string[];
  wheelAxis?: "x" | "z";
  // True when the slug intentionally bypasses its legacy GLB URL and builds a
  // code-defined vehicle shell in the canvas instead. The URL and matchers stay
  // in this table as the repaint contract and as documentation of the superseded asset.
  useParametric?: boolean;
};

// Material names verified against the binary GLB chunks (see
// the round-3 matcher audit (verified against the binary GLB JSON chunks)). Two corrections vs the original
// in-canvas table: lv-7-mpv must repaint both paint tones (the roof/mirror/grill
// meshes use "Paint 2 Carmine"), and lv-5-suv must NOT repaint the cabin/door
// interior materials that share the AO_CarPaint prefix.
export const GLB_MODEL_CONFIG: Record<string, GlbModelConfig> = {
  "lv-sport-gt": {
    url: "/assets/models/lv-sport-gt.glb",
    targetLength: 4.6,
    rotationY: -Math.PI / 2,
    bodyMatMatchers: [/^Body_Color$/i],
    glassMatMatchers: [/^Glass_Gray$/i],
    headLightMatchers: [/^Projector_Glass$/i],
    tailLightMatchers: [/^Taillight_Glass$/i, /^Turn_Signal_LED$/i],
    // metal_gray is shared with a little interior metalwork; the canvas only
    // applies it inside wheel/rim/brake nodes. Ferrari_Yellow is the visible
    // wheel-centre/caliper accent in the same subtrees.
    wheelMatMatchers: [/^metal_gray$/i],
    caliperMatMatchers: [/^Ferrari_Yellow$/i],
    supportsInteriorPeek: true,
    wheelNames: ["wheel_fl", "wheel_fr", "wheel_rl", "wheel_rr"],
    wheelAxis: "x",
  },
  "lv-urban-c5": {
    url: "/assets/models/lv-urban-c5.glb",
    targetLength: 4.7,
    rotationY: -Math.PI / 2,
    bodyMatMatchers: [/^PaletteMaterial002$/i, /^primary(\.\d+)?$/i],
    glassMatMatchers: [/^glass\.\d+$/i],
    headLightMatchers: [/pantulan/i],
    tailLightMatchers: [/rear_light/i, /breaklight/i, /tembus_red/i],
    // In the embedded texture atlas, wheels.6 is the machined alloy face;
    // wheels.0/.2/.3 are tyre or brake-disc surfaces and must not be tinted.
    wheelMatMatchers: [/^wheels\.6(?:\.\d+)?$/i],
    supportsInteriorPeek: true,
  },
  "lv-mini-m4": {
    url: "/assets/models/lv-mini-m4.glb",
    targetLength: 3.95,
    rotationY: Math.PI / 2,
    // The binary at this URL is a boxy SUV, while lv-mini-m4 is the small tall-boy
    // city car. Use the parametric Mini body but keep the original matcher
    // contract unchanged for repaint and glazing.
    useParametric: true,
    bodyMatMatchers: [/^bodypaint/i],
    glassMatMatchers: [/WindowsGlass/i, /IntWindows/i],
    // diamondcutrim in the legacy binary uses right_wheel_3.001; the other
    // right_wheel* materials are tyre, spare-wheel or trim surfaces.
    wheelMatMatchers: [/^right_wheel_3(?:\.\d+)?$/i],
    supportsInteriorPeek: false,
    headLightMatchers: [],
    tailLightMatchers: [],
  },
  "lv-5-suv": {
    url: "/assets/models/lv-5-suv.glb",
    targetLength: 4.75,
    rotationY: Math.PI / 2,
    // Exact match only: AO_CarPaint_Int (cabin) and AO_Carpaint_Door (13
    // interior door panels) keep their original material so the interior
    // does not turn body color in the X-ray view.
    bodyMatMatchers: [/^AO_CarPaint$/i],
    glassMatMatchers: [/^D_glass$/i],
    headLightMatchers: [/^q3Hl_Cover/i, /^Lamp$/i],
    tailLightMatchers: [/^q3Tail_Cover/i, /^Emiss$/i],
    // AO_Black_Rim is deliberately excluded: it is the black inset/mouth of a
    // two-tone wheel, not a bright face that should flash silver.
    wheelMatMatchers: [/^AO_CHrome_Rim$/i, /^AO_METAL_rim$/i],
    supportsInteriorPeek: true,
  },
  "lv-7-mpv": {
    url: "/assets/models/lv-7-mpv.glb",
    targetLength: 5.05,
    rotationY: Math.PI / 2,
    // The binary at this URL is sports-car shaped, so lv-7-mpv uses the true-MPV
    // parametric body instead; the matchers below intentionally remain the
    // material contract for both paint tones, glass and lights.
    useParametric: true,
    // Both tones: Paint 1 is the main body, Paint 2 covers the roof panel,
    // handles, mirror caps and grill — leaving it dark grey while the body
    // repaints reads as a mismatch. The unused Pearl/Graphite variant
    // materials match too but no mesh references them, so they are inert.
    bodyMatMatchers: [/^Paint [12]/i],
    glassMatMatchers: [/^Glass$/i],
    headLightMatchers: [/^Headlight$/i],
    tailLightMatchers: [/^Brakelight$/i, /^Signallight$/i],
    // Legacy GLB contract (the superseded sports-car-shaped binary): Rim2 is
    // the bright/machined face; Rim1 is the black inset and stays untouched.
    // Brake is the red caliper/pad material.
    wheelMatMatchers: [/^Rim2$/i],
    caliperMatMatchers: [/^Brake$/i],
    // The sports-car GLB cabin is no longer representative and the active
    // parametric body is not an audited GLB interior, so the peek stays off.
    supportsInteriorPeek: false,
  },
  "lv-cargo-v9": {
    url: "/assets/models/lv-cargo-v9.glb",
    targetLength: 5.0,
    rotationY: 0,
    bodyMatMatchers: [/^Body_MT$/i],
    glassMatMatchers: [/^ftc_glass/i],
    supportsInteriorPeek: false,
    headLightMatchers: [],
    tailLightMatchers: [],
  },
};

const PARAMETRIC_SHARED_MATCHERS = {
  bodyMatMatchers: [/^bodypaint/i],
  glassMatMatchers: [/^WindowsGlass/i, /^IntWindows/i],
  headLightMatchers: [/headlight/i],
  tailLightMatchers: [/brakelight/i, /taillight/i],
  supportsInteriorPeek: false,
};

// Parametric Three.js vehicles for the six catalog models without a local GLB
// binary so all 12/12 vehicles offer instant 360° live color customization.
export const PARAMETRIC_MODEL_CONFIG: Record<string, GlbModelConfig> = {
  "lv-7-prestige": {
    url: "",
    targetLength: 5.08,
    rotationY: Math.PI / 2,
    useParametric: true,
    ...PARAMETRIC_SHARED_MATCHERS,
  },
  "lv-sedan-s8": {
    url: "",
    targetLength: 4.75,
    rotationY: Math.PI / 2,
    useParametric: true,
    ...PARAMETRIC_SHARED_MATCHERS,
  },
  "lv-sedan-s3": {
    url: "",
    targetLength: 4.78,
    rotationY: Math.PI / 2,
    useParametric: true,
    ...PARAMETRIC_SHARED_MATCHERS,
  },
  "lv-city-h3": {
    url: "",
    targetLength: 3.68,
    rotationY: Math.PI / 2,
    useParametric: true,
    ...PARAMETRIC_SHARED_MATCHERS,
  },
  "lv-pickup-p6": {
    url: "",
    targetLength: 5.35,
    rotationY: Math.PI / 2,
    useParametric: true,
    ...PARAMETRIC_SHARED_MATCHERS,
  },
  "lv-trail-x7": {
    url: "",
    targetLength: 4.82,
    rotationY: Math.PI / 2,
    useParametric: true,
    ...PARAMETRIC_SHARED_MATCHERS,
  },
};

// Fallback paint when no color is selected yet (pre-hydration or a slug
// outside the catalog). Mirrors the editorial poster tones, and pages always
// initialize the first trim color anyway, so these rarely fire.
export const DEFAULT_PAINT: Record<string, string> = {
  "lv-sport-gt": "#B91C1C",
  "lv-urban-c5": "#2F4A3A",
  "lv-mini-m4": "#D4C5A9",
  "lv-5-suv": "#1E3A5F",
  "lv-7-mpv": "#3E5560",
  "lv-cargo-v9": "#64686B",
  "lv-7-prestige": "#1D3557",
  "lv-sedan-s8": "#F8FAFC",
  "lv-sedan-s3": "#111827",
  "lv-city-h3": "#EAB308",
  "lv-pickup-p6": "#6B7280",
  "lv-trail-x7": "#3A543E",
};

// Per-slug opening camera preset for the 3D stage/turntable; slugs without
// an entry fall back to the "hero34" three-quarter showcase angle. The former
// lv-7-mpv side-profile mitigation was tied to the sports-car-shaped GLB and is
// intentionally absent now that the slug uses a true MPV body.
export const PREFERRED_CAMERA_PRESET: Partial<Record<string, CameraPresetId>> = {};

export function hasGlbModel(slug: string): boolean {
  return Object.prototype.hasOwnProperty.call(GLB_MODEL_CONFIG, slug);
}

export function getLocal3DModelConfig(slug: string): GlbModelConfig | null {
  return GLB_MODEL_CONFIG[slug] ?? PARAMETRIC_MODEL_CONFIG[slug] ?? null;
}

export function hasLocal3DModel(slug: string): boolean {
  return hasGlbModel(slug) || Object.prototype.hasOwnProperty.call(PARAMETRIC_MODEL_CONFIG, slug);
}

export function supportsInteriorPeek(slug: string): boolean {
  return getLocal3DModelConfig(slug)?.supportsInteriorPeek === true;
}

export function preferredCameraPreset(slug: string): CameraPresetId {
  return PREFERRED_CAMERA_PRESET[slug] ?? "hero34";
}

export function resolvePaintHex(colorHex: string | null | undefined, slug: string): string {
  return colorHex ?? DEFAULT_PAINT[slug] ?? "#B91C1C";
}

export type PaintStageVisibilityInput = {
  showCanvas: boolean;
  modelReady: boolean;
  posterMounted: boolean;
};

/**
 * Keeps the static catalog art out of the interactive loading state. The art
 * is still used for SSR, photo mode and genuine WebGL fallbacks, but must not
 * look like the selected 3D paint while the GLB is still being downloaded.
 */
export function getPaintStageVisibility({ showCanvas, modelReady, posterMounted }: PaintStageVisibilityInput) {
  const isModelLoading = showCanvas && !modelReady;
  return {
    isModelLoading,
    showPoster: !isModelLoading && (!showCanvas || !modelReady || posterMounted),
    showModelControls: showCanvas && modelReady,
  };
}

export type VehicleModelProgress = {
  loadedBytes: number;
  totalBytes: number | null;
};

/** Percent is capped at 99 until decoding and scene installation finish. */
export function getVehicleModelProgressPercent(progress: VehicleModelProgress | null): number | null {
  if (
    !progress ||
    progress.totalBytes === null ||
    !Number.isFinite(progress.loadedBytes) ||
    !Number.isFinite(progress.totalBytes) ||
    progress.totalBytes <= 0
  ) {
    return null;
  }
  return Math.min(99, Math.max(0, Math.round((progress.loadedBytes / progress.totalBytes) * 100)));
}

/** Use bytes when a chunked/compressed response does not expose a total. */
export function formatVehicleModelProgress(progress: VehicleModelProgress | null): string {
  if (!progress) return "";
  const percent = getVehicleModelProgressPercent(progress);
  if (percent !== null) return `${percent}%`;
  if (!Number.isFinite(progress.loadedBytes) || progress.loadedBytes <= 0) return "0 MB";
  return `~${(progress.loadedBytes / (1024 * 1024)).toFixed(1)} MB`;
}
