"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { CAMERA_PRESETS, type CameraPresetId } from "./camera-presets";
import { buildMiniCar, buildMpvCar } from "./parametric-car";
import {
  buildCityH3,
  buildPickupP6,
  buildPrestigeSuv,
  buildSedanS3,
  buildSedanS8Suv,
  buildTrailX7,
} from "./parametric-fleet";
import { fitDistance, fitProjectedDistance, scaleForLength } from "@/lib/camera-fit";
import { DEFAULT_PAINT, GLB_MODEL_CONFIG, getLocal3DModelConfig, type VehicleModelProgress } from "@/lib/vehicle-3d";

const PARAMETRIC_BUILDERS: Partial<Record<string, () => THREE.Group>> = {
  "lv-mini-m4": buildMiniCar,
  "lv-7-mpv": buildMpvCar,
  "lv-7-prestige": buildPrestigeSuv,
  "lv-sedan-s8": buildSedanS8Suv,
  "lv-sedan-s3": buildSedanS3,
  "lv-city-h3": buildCityH3,
  "lv-pickup-p6": buildPickupP6,
  "lv-trail-x7": buildTrailX7,
};

type CarProfile = {
  halfLen: number;
  halfWidth: number;
  wheelBase: number;
  wheelRadius: number;
  wheelWidth: number;
  clearance: number;
  hoodX: number;
  windshieldTopX: number;
  roofEndX: number;
  tailX: number;
  beltY: number;
  roofY: number;
  noseY: number;
  caliperHex: number;
  isCargo?: boolean;
  hasSpoiler?: boolean;
};

const CAR_PROFILES: Record<string, CarProfile> = {
  "lv-sport-gt": {
    halfLen: 2.24,
    halfWidth: 0.94,
    wheelBase: 2.84,
    wheelRadius: 0.37,
    wheelWidth: 0.25,
    clearance: 0.17,
    hoodX: 0.88,
    windshieldTopX: 0.05,
    roofEndX: -1.18,
    tailX: -2.08,
    beltY: 0.82,
    roofY: 1.32,
    noseY: 0.56,
    caliperHex: 0xdc2626,
    hasSpoiler: true,
  },
  "lv-urban-c5": {
    halfLen: 2.18,
    halfWidth: 0.89,
    wheelBase: 2.72,
    wheelRadius: 0.34,
    wheelWidth: 0.22,
    clearance: 0.16,
    hoodX: 0.92,
    windshieldTopX: 0.18,
    roofEndX: -0.98,
    tailX: -1.96,
    beltY: 0.82,
    roofY: 1.36,
    noseY: 0.56,
    caliperHex: 0x0066cc,
  },
  "lv-mini-m4": {
    halfLen: 1.65,
    halfWidth: 0.75,
    wheelBase: 2.2,
    wheelRadius: 0.275,
    wheelWidth: 0.2,
    clearance: 0.145,
    hoodX: 0.72,
    windshieldTopX: 0.34,
    roofEndX: -1.24,
    tailX: -1.52,
    beltY: 0.96,
    roofY: 1.58,
    noseY: 0.62,
    caliperHex: 0xd97706,
  },
  "lv-5-suv": {
    halfLen: 2.22,
    halfWidth: 0.92,
    wheelBase: 2.78,
    wheelRadius: 0.37,
    wheelWidth: 0.24,
    clearance: 0.19,
    hoodX: 0.92,
    windshieldTopX: 0.14,
    roofEndX: -1.36,
    tailX: -2.10,
    beltY: 0.88,
    roofY: 1.48,
    noseY: 0.65,
    caliperHex: 0x0066cc,
    hasSpoiler: true,
  },
  "lv-7-mpv": {
    halfLen: 2.375,
    halfWidth: 0.93,
    wheelBase: 2.9,
    wheelRadius: 0.34,
    wheelWidth: 0.235,
    clearance: 0.17,
    hoodX: 1.30,
    windshieldTopX: 0.54,
    roofEndX: -1.90,
    tailX: -2.30,
    beltY: 1.03,
    roofY: 1.75,
    noseY: 0.75,
    caliperHex: 0x64748b,
  },
  "lv-cargo-v9": {
    halfLen: 2.24,
    halfWidth: 0.86,
    wheelBase: 2.88,
    wheelRadius: 0.34,
    wheelWidth: 0.23,
    clearance: 0.18,
    hoodX: 1.38,
    windshieldTopX: 0.82,
    roofEndX: -2.16,
    tailX: -2.22,
    beltY: 0.92,
    roofY: 1.76,
    noseY: 0.70,
    caliperHex: 0x3b82f6,
    isCargo: true,
  },
  "lv-7-prestige": {
    halfLen: 2.52,
    halfWidth: 0.98,
    wheelBase: 3.06,
    wheelRadius: 0.37,
    wheelWidth: 0.25,
    clearance: 0.19,
    hoodX: 1.15,
    windshieldTopX: 0.42,
    roofEndX: -1.86,
    tailX: -2.36,
    beltY: 1.04,
    roofY: 1.72,
    noseY: 0.78,
    caliperHex: 0x334155,
  },
  "lv-sedan-s8": {
    halfLen: 2.36,
    halfWidth: 0.95,
    wheelBase: 2.94,
    wheelRadius: 0.36,
    wheelWidth: 0.24,
    clearance: 0.18,
    hoodX: 1.08,
    windshieldTopX: 0.34,
    roofEndX: -1.48,
    tailX: -2.18,
    beltY: 0.98,
    roofY: 1.6,
    noseY: 0.7,
    caliperHex: 0x1e293b,
  },
  "lv-sedan-s3": {
    halfLen: 2.38,
    halfWidth: 0.92,
    wheelBase: 2.86,
    wheelRadius: 0.33,
    wheelWidth: 0.22,
    clearance: 0.145,
    hoodX: 1.05,
    windshieldTopX: 0.26,
    roofEndX: -1.16,
    tailX: -2.12,
    beltY: 0.88,
    roofY: 1.42,
    noseY: 0.62,
    caliperHex: 0xdc2626,
  },
  "lv-city-h3": {
    halfLen: 1.84,
    halfWidth: 0.82,
    wheelBase: 2.42,
    wheelRadius: 0.31,
    wheelWidth: 0.22,
    clearance: 0.17,
    hoodX: 0.92,
    windshieldTopX: 0.42,
    roofEndX: -1.36,
    tailX: -1.66,
    beltY: 0.96,
    roofY: 1.62,
    noseY: 0.72,
    caliperHex: 0x0066cc,
  },
  "lv-pickup-p6": {
    halfLen: 2.66,
    halfWidth: 0.97,
    wheelBase: 3.3,
    wheelRadius: 0.41,
    wheelWidth: 0.28,
    clearance: 0.24,
    hoodX: 1.24,
    windshieldTopX: 0.54,
    roofEndX: -0.78,
    tailX: -2.54,
    beltY: 1.12,
    roofY: 1.78,
    noseY: 0.88,
    caliperHex: 0x0066cc,
  },
  "lv-trail-x7": {
    halfLen: 2.4,
    halfWidth: 0.96,
    wheelBase: 2.9,
    wheelRadius: 0.42,
    wheelWidth: 0.29,
    clearance: 0.26,
    hoodX: 1.06,
    windshieldTopX: 0.48,
    roofEndX: -1.78,
    tailX: -2.28,
    beltY: 1.1,
    roofY: 1.82,
    noseY: 0.86,
    caliperHex: 0xdc2626,
  },
};

type PaintParams = {
  metalness: number;
  roughness: number;
  clearcoatRoughness: number;
  envMapIntensity: number;
};

export type StudioTheme = "dark" | "light" | "sunset";
export type RimStyle = "silver" | "black";

type PaintTween = {
  t0: number;
  duration: number;
  fromColor: THREE.Color;
  toColor: THREE.Color;
  fromParams: PaintParams;
  toParams: PaintParams;
  fromRingColor?: THREE.Color;
  toRingColor?: THREE.Color;
  fromRingEmissive?: THREE.Color;
  toRingEmissive?: THREE.Color;
  fromCaliperColor?: THREE.Color;
  toCaliperColor?: THREE.Color;
};

type RimTween = {
  t0: number;
  duration: number;
  fromColor: THREE.Color;
  toColor: THREE.Color;
  fromMetalness: number;
  toMetalness: number;
  fromRoughness: number;
  toRoughness: number;
};

function paintTargetForHex(hex: string): PaintParams & { color: THREE.Color; lum: number } {
  const color = new THREE.Color(hex);
  const lum = 0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b;
  const inv = 1 - lum;
  return {
    color,
    lum,
    metalness: 0.05 + inv * 0.2,
    roughness: 0.28 + lum * 0.1,
    clearcoatRoughness: 0.04 + lum * 0.04,
    envMapIntensity: 1.0 + inv * 0.35,
  };
}

function applyPaintStyle(mat: THREE.MeshPhysicalMaterial, hex: string): number {
  const target = paintTargetForHex(hex);
  mat.color.copy(target.color);
  mat.metalness = target.metalness;
  mat.roughness = target.roughness;
  mat.clearcoat = 1.0;
  mat.clearcoatRoughness = target.clearcoatRoughness;
  mat.envMapIntensity = target.envMapIntensity;
  mat.needsUpdate = true;
  return target.lum;
}

function resolveRingColor(hex: string, lum: number, isLightStage: boolean): THREE.Color {
  if (isLightStage) return new THREE.Color(0x64748b);
  if (lum < 0.08) return new THREE.Color(0x38bdf8);
  return new THREE.Color(hex).lerp(new THREE.Color(0x38bdf8), 0.35);
}

function resolveCaliperColor(hex: string, lum: number): THREE.Color {
  // Caliper accents are always stage-independent: the light-stage neutral
  // ring color would make the brake hardware disappear inside the wheel.
  return resolveRingColor(hex, lum, false);
}

const RIM_STYLE_TARGETS: Record<RimStyle, { color: number; metalness: number; roughness: number }> = {
  silver: { color: 0xe5e7eb, metalness: 0.9, roughness: 0.18 },
  black: { color: 0x111827, metalness: 0.6, roughness: 0.34 },
};

type StudioLook = {
  floorColor: number;
  floorMetalness: number;
  floorRoughness: number;
  vignetteColor: number;
  ringEmissiveIntensity: number;
  hemiSkyColor: number;
  hemiGroundColor: number;
  hemiIntensity: number;
  keyColor: number;
  keyIntensity: number;
  fillColor: number;
  fillIntensity: number;
  rimColor: number;
  rimIntensity: number;
  envIntensity: number;
};

// Code-only ambience presets: instead of building extra PMREM environments,
// the existing RoomEnvironment is attenuated per scene while the key/fill/rim
// rig carries the color mood. This keeps switching instant and inexpensive.
const STUDIO_LOOKS: Record<StudioTheme, StudioLook> = {
  light: {
    floorColor: 0xe5e7eb,
    floorMetalness: 0.25,
    floorRoughness: 0.55,
    vignetteColor: 0xcbd5e1,
    ringEmissiveIntensity: 0.35,
    hemiSkyColor: 0xf8fafc,
    hemiGroundColor: 0xcbd5e1,
    hemiIntensity: 1.15,
    keyColor: 0xffffff,
    keyIntensity: 1.95,
    fillColor: 0xe2e8f0,
    fillIntensity: 0.95,
    rimColor: 0x93c5fd,
    rimIntensity: 1.25,
    envIntensity: 1.05,
  },
  sunset: {
    floorColor: 0x241817,
    floorMetalness: 0.5,
    floorRoughness: 0.4,
    vignetteColor: 0x120b0e,
    ringEmissiveIntensity: 0.95,
    hemiSkyColor: 0xffd7a8,
    hemiGroundColor: 0x2a1712,
    hemiIntensity: 0.86,
    keyColor: 0xffb26b,
    keyIntensity: 1.65,
    fillColor: 0x7c8fc4,
    fillIntensity: 0.52,
    rimColor: 0xff8a5c,
    rimIntensity: 1.55,
    envIntensity: 0.68,
  },
  dark: {
    floorColor: 0x16161a,
    floorMetalness: 0.72,
    floorRoughness: 0.34,
    vignetteColor: 0x09090b,
    ringEmissiveIntensity: 1.15,
    hemiSkyColor: 0xf8fafc,
    hemiGroundColor: 0x0b0b0c,
    hemiIntensity: 0.72,
    keyColor: 0xffffff,
    keyIntensity: 1.85,
    fillColor: 0xe2e8f0,
    fillIntensity: 0.65,
    rimColor: 0x93c5fd,
    rimIntensity: 1.25,
    envIntensity: 0.88,
  },
};

function positionForPreset(
  preset: (typeof CAMERA_PRESETS)[number],
  distance: number,
): THREE.Vector3 {
  if (preset.absolute) return new THREE.Vector3(...preset.position);
  const target = new THREE.Vector3(...preset.target);
  const direction = new THREE.Vector3(...preset.position).normalize();
  return target.add(direction.multiplyScalar(distance));
}

function projectedRadiiForPreset(
  size: THREE.Vector3,
  preset: (typeof CAMERA_PRESETS)[number],
): { horizontal: number; vertical: number } {
  const direction = new THREE.Vector3(...preset.position).normalize();
  const forward = direction.negate();
  const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0));
  if (right.lengthSq() < 0.000001) right.set(1, 0, 0);
  right.normalize();
  const up = new THREE.Vector3().crossVectors(right, forward).normalize();
  return {
    horizontal: (size.x / 2) * Math.abs(right.x) + (size.z / 2) * Math.abs(right.z),
    vertical:
      (size.x / 2) * Math.abs(up.x) +
      (size.y / 2) * Math.abs(up.y) +
      (size.z / 2) * Math.abs(up.z),
  };
}

function fittedDistanceForPreset(
  preset: (typeof CAMERA_PRESETS)[number],
  camera: THREE.PerspectiveCamera,
  modelSize: THREE.Vector3 | undefined,
  modelFitRadius: number | undefined,
  fallbackRadius = 0,
  padding = 1.12,
): number {
  if (!modelSize || modelFitRadius === undefined) {
    return fitDistance(fallbackRadius, camera.fov, camera.aspect, padding);
  }
  const radii = projectedRadiiForPreset(modelSize, preset);
  return fitProjectedDistance(
    Math.max(modelFitRadius, radii.horizontal),
    radii.vertical,
    camera.fov,
    camera.aspect,
    padding,
  );
}

function applyOrbitConstraintsForPreset(
  controls: OrbitControls,
  preset: (typeof CAMERA_PRESETS)[number],
  fittedDistance: number,
  boundingRadius: number,
): void {
  if (preset.absolute) {
    // The cabin camera is only ~1.5 m from its look target. Keeping the
    // exterior min-distance or the below-horizontal polar clamp would make
    // OrbitControls snap it back outside the greenhouse on the next update.
    controls.minDistance = 0.35;
    controls.maxDistance = 3.0;
    controls.minPolarAngle = 0.08;
    controls.maxPolarAngle = Math.PI / 2 + 0.22;
    return;
  }
  controls.minDistance = Math.max(fittedDistance * 0.55, boundingRadius * 1.15);
  controls.maxDistance = fittedDistance * 1.6;
  controls.minPolarAngle = 0.16;
  controls.maxPolarAngle = Math.PI / 2 - 0.05;
}

function createFloorShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, 512, 512);
    const grad = ctx.createRadialGradient(256, 256, 40, 256, 256, 248);
    grad.addColorStop(0, "rgba(0, 0, 0, 0.72)");
    grad.addColorStop(0.58, "rgba(0, 0, 0, 0.38)");
    grad.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Grayscale radial falloff for the showroom floor apron's alphaMap (alphaMap
// samples the green channel; fractions are of the plane half-size). Stays
// solid while the shader-side vignette darkening ramps up, then melts to zero
// well inside the plane edge so the disc never shows a hard silhouette against
// the page gradient behind the alpha canvas. Deliberately left in the default
// (linear) color space so the falloff is read exactly as painted.
function createBackdropFadeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const grad = ctx.createRadialGradient(256, 256, 0, 256, 256, 256);
    grad.addColorStop(0, "#ffffff");
    grad.addColorStop(0.36, "#ffffff");
    grad.addColorStop(0.58, "#9c9c9c");
    grad.addColorStop(0.74, "#3d3d3d");
    grad.addColorStop(0.88, "#000000");
    grad.addColorStop(1, "#000000");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);
  }
  return new THREE.CanvasTexture(canvas);
}

// Radial darkening injected into the floor apron's standard material. A plain
// alpha fade cannot melt the pedestal into the page gradient on its own: the
// metalness-driven grazing reflections keep the floor bright no matter how
// transparent it gets, so semi-transparent zones read as a gray sheet. The
// injected mix() attenuates the fully-lit outgoingLight (diffuse, specular and
// env alike) toward the page gradient's edge color first, and the alpha fade
// then dissolves an already-matching tone — the seam becomes invisible.
// Fractions are of the plane half-size; the ramp spans radii 3.5–6.7 in stage
// units, starting right at the pedestal rim.
function injectBackdropVignette(
  material: THREE.MeshStandardMaterial,
  vignetteColor: THREE.Color,
): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.vignetteColor = { value: vignetteColor };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying float vVigR;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvVigR = length( position.xy ) / 14.0;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vVigR;\nuniform vec3 vignetteColor;")
      .replace(
        "#include <opaque_fragment>",
        "outgoingLight = mix( outgoingLight, vignetteColor, smoothstep( 0.25, 0.48, vVigR ) );\n#include <opaque_fragment>",
      );
  };
}

// Custom Reflector shader: the polished-floor mirror alpha-blends over the
// opaque disc (mirrorOpacity) and fades out radially toward its rim so no
// reflectivity seam is ever visible on the pedestal. The `color` uniform is
// required by Reflector's constructor but intentionally unused — blending is
// controlled purely by alpha.
const SHOWROOM_MIRROR_SHADER = {
  name: "ShowroomMirrorShader",
  uniforms: {
    color: { value: null },
    tDiffuse: { value: null },
    textureMatrix: { value: null },
    mirrorOpacity: { value: 0.35 },
  },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 vUv;
    varying vec2 vPlaneUv;

    #include <common>
    #include <logdepthbuf_pars_vertex>

    void main() {

      vUv = textureMatrix * vec4( position, 1.0 );
      vPlaneUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );

      #include <logdepthbuf_vertex>

    }`,
  fragmentShader: /* glsl */ `
    uniform vec3 color;
    uniform sampler2D tDiffuse;
    uniform float mirrorOpacity;
    varying vec4 vUv;
    varying vec2 vPlaneUv;

    #include <logdepthbuf_pars_fragment>

    void main() {

      #include <logdepthbuf_fragment>

      vec4 reflected = texture2DProj( tDiffuse, vUv );
      float radial = length( vPlaneUv - vec2( 0.5 ) ) * 2.0;
      float mask = 1.0 - smoothstep( 0.5, 0.95, radial );
      // reflected.a is 0 where the mirrored view hit no geometry (the scene
      // has no sky geometry), so empty regions leave the disc untouched
      // instead of darkening it toward the clear color.
      gl_FragColor = vec4( reflected.rgb, mirrorOpacity * mask * reflected.a );

      #include <tonemapping_fragment>
      #include <colorspace_fragment>

    }`,
};

function buildLowerBodyGeometry(p: CarProfile, width: number, bevel = 0.065): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const base = p.clearance + 0.04;

  if (p.isCargo) {
    const bulkheadX = p.windshieldTopX - 0.06;
    shape.moveTo(-p.halfLen + 0.08, base);
    shape.lineTo(p.halfLen - 0.12, base);
    shape.quadraticCurveTo(p.halfLen + 0.02, base + 0.08, p.halfLen - 0.02, p.noseY);
    shape.quadraticCurveTo(p.halfLen * 0.78, p.beltY - 0.02, p.hoodX, p.beltY);
    shape.lineTo(bulkheadX + 0.18, p.beltY);
    shape.lineTo(bulkheadX, p.roofY);
    shape.lineTo(p.roofEndX, p.roofY);
    shape.quadraticCurveTo(p.tailX + 0.06, p.roofY - 0.04, p.tailX, p.beltY - 0.04);
    shape.lineTo(-p.halfLen + 0.04, base + 0.14);
    shape.quadraticCurveTo(-p.halfLen + 0.02, base, -p.halfLen + 0.08, base);
  } else {
    shape.moveTo(-p.halfLen + 0.08, base);
    shape.lineTo(p.halfLen - 0.12, base);
    shape.quadraticCurveTo(p.halfLen + 0.02, base + 0.08, p.halfLen - 0.02, p.noseY);
    shape.quadraticCurveTo(p.halfLen * 0.72, p.beltY - 0.03, p.hoodX, p.beltY + 0.02);
    shape.lineTo(p.hoodX - 0.18, p.beltY + 0.03);
    shape.lineTo(p.roofEndX - 0.16, p.beltY + 0.05);
    shape.quadraticCurveTo(p.tailX + 0.10, p.beltY + 0.05, p.tailX, p.beltY - 0.08);
    shape.lineTo(-p.halfLen + 0.04, base + 0.14);
    shape.quadraticCurveTo(-p.halfLen + 0.02, base, -p.halfLen + 0.08, base);
  }

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: true,
    bevelSegments: 5,
    steps: 1,
    bevelSize: bevel,
    bevelThickness: bevel,
  });
  geo.translate(0, 0, -width / 2);
  geo.computeVertexNormals();
  return geo;
}

function buildGreenhouseGlassGeometry(p: CarProfile, width: number): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const yBase = p.beltY + 0.01;

  if (p.isCargo) {
    const bulkheadX = p.windshieldTopX - 0.02;
    shape.moveTo(bulkheadX, yBase);
    shape.lineTo(p.hoodX - 0.04, yBase);
    shape.lineTo(p.windshieldTopX + 0.06, p.roofY - 0.04);
    shape.lineTo(bulkheadX, p.roofY - 0.04);
    shape.closePath();
  } else {
    shape.moveTo(p.tailX + 0.12, yBase);
    shape.lineTo(p.hoodX - 0.08, yBase);
    shape.lineTo(p.windshieldTopX + 0.04, p.roofY - 0.035);
    shape.lineTo(p.roofEndX + 0.04, p.roofY - 0.045);
    shape.closePath();
  }

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: true,
    bevelSegments: 3,
    steps: 1,
    bevelSize: 0.03,
    bevelThickness: 0.03,
  });
  geo.translate(0, 0, -width / 2);
  geo.computeVertexNormals();
  return geo;
}

function buildRoofCapGeometry(p: CarProfile, width: number): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(p.roofEndX - 0.02, p.roofY - 0.05);
  shape.lineTo(p.windshieldTopX + 0.04, p.roofY - 0.035);
  shape.lineTo(p.windshieldTopX + 0.0, p.roofY + 0.015);
  shape.quadraticCurveTo((p.windshieldTopX + p.roofEndX) / 2, p.roofY + 0.035, p.roofEndX - 0.05, p.roofY + 0.005);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: 0.02,
    bevelThickness: 0.02,
  });
  geo.translate(0, 0, -width / 2);
  geo.computeVertexNormals();
  return geo;
}

function createWheelAssembly(
  p: CarProfile,
  sideSign: number,
  mats: {
    tire: THREE.Material;
    rim: THREE.Material;
    alloyDark: THREE.Material;
    caliper: THREE.Material;
  },
): { root: THREE.Group; spinner: THREE.Group } {
  const root = new THREE.Group();
  const spinner = new THREE.Group();
  const r = p.wheelRadius;
  const w = p.wheelWidth;

  const tire = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 36), mats.tire);
  tire.rotation.x = Math.PI / 2;
  tire.castShadow = true;
  spinner.add(tire);

  const rimDish = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.68, r * 0.68, w + 0.012, 32), mats.alloyDark);
  rimDish.rotation.x = Math.PI / 2;
  spinner.add(rimDish);

  const rotor = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.52, r * 0.52, 0.024, 24), mats.rim);
  rotor.rotation.x = Math.PI / 2;
  rotor.position.z = sideSign * (w * 0.16);
  spinner.add(rotor);

  const lip = new THREE.Mesh(new THREE.TorusGeometry(r * 0.66, 0.02, 12, 36), mats.rim);
  lip.position.z = sideSign * (w / 2 + 0.004);
  spinner.add(lip);

  const hub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.16, r * 0.16, 0.03, 18), mats.rim);
  hub.rotation.x = Math.PI / 2;
  hub.position.z = sideSign * (w / 2 + 0.005);
  spinner.add(hub);

  // 5 twin turbine spokes
  for (let i = 0; i < 5; i++) {
    const angle = (i * Math.PI * 2) / 5;
    for (const offset of [-0.14, 0.14]) {
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(r * 0.56, 0.028, 0.024), mats.rim);
      const a = angle + offset;
      spoke.position.set(
        Math.cos(a) * r * 0.36,
        Math.sin(a) * r * 0.36,
        sideSign * (w / 2 + 0.003),
      );
      spoke.rotation.z = a;
      spinner.add(spoke);
    }
  }

  root.add(spinner);

  // Brake caliper mounted to suspension carrier (stays stationary while wheel spins)
  const caliper = new THREE.Mesh(new THREE.BoxGeometry(r * 0.26, r * 0.40, 0.058), mats.caliper);
  caliper.position.set(-r * 0.28, 0.03, sideSign * (w * 0.22));
  root.add(caliper);

  return { root, spinner };
}

export interface Vehicle3DCanvasProps {
  slug: string;
  accentHex?: string | null;
  lightsOn: boolean;
  xrayMode: boolean;
  autoSpin: boolean;
  studioTheme?: StudioTheme;
  rimStyle?: RimStyle;
  interiorPeek?: boolean;
  preset: CameraPresetId;
  zoomTrigger: { delta: number; seq: number };
  rotateTrigger?: { deltaRad: number; seq: number };
  resetSeq: number;
  onWebglFallback?: () => void;
  // Fired when the GLB (or shell fallback) is fully in the scene — the
  // PaintStage3D underlay hides its poster only then, so users never stare
  // at an empty stage during the multi-MB download.
  onModelReady?: () => void;
  // Fired when the GLB fetch/decode fails — parents that prefer the static
  // poster over the parametric shell (PaintStage3D) key on this.
  onModelError?: () => void;
  // Byte counts for the parent loading UI; null means reset. totalBytes is
  // null for chunked/compressed responses where the browser cannot know it.
  // Optional so the turntable and other canvas consumers keep their behavior.
  onModelProgress?: (progress: VehicleModelProgress | null) => void;
  // "low" caps pixel ratio and disables shadow mapping for constrained
  // devices (the PaintStage3D wrapper decides; the turntable stays "high").
  quality?: "high" | "low";
}

export function Vehicle3DCanvas({
  slug,
  accentHex,
  lightsOn,
  xrayMode,
  autoSpin,
  studioTheme = "dark",
  rimStyle = "silver",
  interiorPeek = false,
  preset,
  zoomTrigger,
  rotateTrigger,
  resetSeq,
  onWebglFallback,
  onModelReady,
  onModelError,
  onModelProgress,
  quality = "high",
}: Vehicle3DCanvasProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [webglReady, setWebglReady] = useState(true);
  const [modelLoading, setModelLoading] = useState(true);
  const [loadProgress, setLoadProgress] = useState<number | null>(null);

  const onWebglFallbackRef = useRef(onWebglFallback);
  onWebglFallbackRef.current = onWebglFallback;
  const onModelReadyRef = useRef(onModelReady);
  onModelReadyRef.current = onModelReady;
  const onModelErrorRef = useRef(onModelError);
  onModelErrorRef.current = onModelError;
  const onModelProgressRef = useRef(onModelProgress);
  onModelProgressRef.current = onModelProgress;

  const stateRef = useRef({
    lightsOn,
    xrayMode,
    autoSpin,
    studioTheme,
    rimStyle,
    interiorPeek,
    accentHex,
    slug,
    preset,
  });
  stateRef.current = { lightsOn, xrayMode, autoSpin, studioTheme, rimStyle, interiorPeek, accentHex, slug, preset };

  // Sticky "the user positioned the camera" flag, shared between the scene
  // effect (set in clearCamTarget, read by the resize policy) and the
  // preset/zoom/rotate effects. Cleared only by deliberate reframes — first
  // model fit, preset pick, aspect-class refit — so it means "interacted
  // since the last reframe".
  const userMovedCamRef = useRef(false);
  // Render dirty flag for scene mutations that happen outside the animation
  // loop: prop effects, the async model install and resize force at least
  // one render each; the RAF loop consumes it. Starts dirty so the very
  // first frame always draws.
  const renderSignalRef = useRef(true);

  const runtimeRef = useRef<{
    paintMat?: THREE.MeshPhysicalMaterial;
    glassMat?: THREE.MeshPhysicalMaterial;
    extraGlassMats?: THREE.MeshStandardMaterial[];
    chassisGroup?: THREE.Group;
    headLightMat?: THREE.MeshStandardMaterial;
    tailLightMat?: THREE.MeshStandardMaterial;
    extraHeadMats?: THREE.MeshStandardMaterial[];
    extraTailMats?: THREE.MeshStandardMaterial[];
    batteryMat?: THREE.MeshStandardMaterial;
    hvCableMat?: THREE.MeshStandardMaterial;
    floorDiscMat?: THREE.MeshStandardMaterial;
    backdropMat?: THREE.MeshStandardMaterial;
    backdropVignetteColor?: THREE.Color;
    ringMat?: THREE.MeshStandardMaterial;
    rimMats?: THREE.MeshStandardMaterial[];
    caliperMats?: THREE.MeshStandardMaterial[];
    hemiLight?: THREE.HemisphereLight;
    keyLight?: THREE.DirectionalLight;
    fillLight?: THREE.DirectionalLight;
    rimLight?: THREE.DirectionalLight;
    headBeamLeft?: THREE.SpotLight;
    headBeamRight?: THREE.SpotLight;
    scene?: THREE.Scene;
    camera?: THREE.PerspectiveCamera;
    controls?: OrbitControls;
    targetCamPos?: THREE.Vector3;
    targetLookAt?: THREE.Vector3;
    modelRadius?: number;
    modelFitRadius?: number;
    modelSize?: THREE.Vector3;
    fitDistance?: number;
    paintTween?: PaintTween;
    rimTween?: RimTween;
  }>({});

  // Build Three.js scene whenever vehicle silhouette slug changes
  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        preserveDrawingBuffer: true,
        powerPreference: "high-performance",
      });
    } catch {
      setWebglReady(false);
      onWebglFallbackRef.current?.();
      return;
    }

    // Context loss is fatal for this canvas: the parent swaps in a static
    // image. preventDefault() still lets the browser restore the context in
    // theory, but we never re-initialize after losing it.
    const handleContextLost = (event: Event) => {
      event.preventDefault();
      setWebglReady(false);
      onWebglFallbackRef.current?.();
    };
    renderer.domElement.addEventListener("webglcontextlost", handleContextLost);

    setWebglReady(true);
    const glbConfig = getLocal3DModelConfig(slug) ?? GLB_MODEL_CONFIG["lv-5-suv"];
    const stageScale = scaleForLength(glbConfig.targetLength);
    const fallbackRadius = glbConfig.targetLength / 2;
    setModelLoading(true);
    setLoadProgress(null);
    onModelProgressRef.current?.(null);

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 260);
    renderer.setPixelRatio(quality === "low" ? 1.25 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.98;
    renderer.shadowMap.enabled = quality !== "low";
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const initialStudioLook = STUDIO_LOOKS[stateRef.current.studioTheme] ?? STUDIO_LOOKS.dark;
    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = initialStudioLook.envIntensity;
    roomEnv.dispose();

    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 60);
    const defaultPreset =
      CAMERA_PRESETS.find((item) => item.id === stateRef.current.preset) ?? CAMERA_PRESETS[0];
    const initialFitDistance = fitDistance(fallbackRadius, camera.fov, camera.aspect);
    camera.position.copy(positionForPreset(defaultPreset, initialFitDistance));

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.065;
    controls.rotateSpeed = 0.85;
    controls.enablePan = false;
    applyOrbitConstraintsForPreset(controls, defaultPreset, initialFitDistance, fallbackRadius);
    controls.target.set(...defaultPreset.target);
    controls.update();

    // Aspect captured at the last deliberate camera reframe; the resize
    // policy only reframes an untouched camera when the aspect class changes
    // (|Δaspect| > 0.25), so mobile URL-bar height jitter never re-frames.
    let lastReframeAspect = width / height;
    let lastInteractAt = -Infinity;
    const clearCamTarget = () => {
      runtimeRef.current.targetCamPos = undefined;
      runtimeRef.current.targetLookAt = undefined;
      lastInteractAt = performance.now();
      userMovedCamRef.current = true;
    };
    controls.addEventListener("start", clearCamTarget);

    const isLight = stateRef.current.studioTheme === "light";

    // Studio Lighting (balanced exposure & soft overhead fill)
    const hemiLight = new THREE.HemisphereLight(
      initialStudioLook.hemiSkyColor,
      initialStudioLook.hemiGroundColor,
      initialStudioLook.hemiIntensity,
    );
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(initialStudioLook.keyColor, initialStudioLook.keyIntensity);
    keyLight.position.set(5, 8, 5);
    keyLight.castShadow = quality !== "low";
    const shadowMapSize = quality === "high" ? 2048 : 1024;
    keyLight.shadow.mapSize.set(shadowMapSize, shadowMapSize);
    keyLight.shadow.bias = -0.0002;
    keyLight.shadow.normalBias = 0.03;
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 24;
    keyLight.shadow.camera.left = -4;
    keyLight.shadow.camera.right = 4;
    keyLight.shadow.camera.top = 4;
    keyLight.shadow.camera.bottom = -4;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(initialStudioLook.fillColor, initialStudioLook.fillIntensity);
    fillLight.position.set(0, 7.5, -3.5);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(initialStudioLook.rimColor, initialStudioLook.rimIntensity);
    rimLight.position.set(-6, 4.5, -5);
    scene.add(rimLight);

    // Showroom Turntable Platform
    const stageGroup = new THREE.Group();
    const floorDiscMat = new THREE.MeshStandardMaterial({
      color: initialStudioLook.floorColor,
      metalness: initialStudioLook.floorMetalness,
      roughness: initialStudioLook.floorRoughness,
    });
    const floorDisc = new THREE.Mesh(
      new THREE.CylinderGeometry(3.35, 3.45, 0.08, 64),
      floorDiscMat,
    );
    floorDisc.position.y = -0.045;
    floorDisc.receiveShadow = true;
    stageGroup.add(floorDisc);

    const ringMat = new THREE.MeshStandardMaterial({
      color: isLight ? 0x64748b : 0x0066cc,
      emissive: isLight ? 0x94a3b8 : 0x0066cc,
      emissiveIntensity: initialStudioLook.ringEmissiveIntensity,
      roughness: 0.2,
    });
    const glowingRing = new THREE.Mesh(
      new THREE.TorusGeometry(3.32, 0.014, 12, 96),
      ringMat,
    );
    glowingRing.rotation.x = Math.PI / 2;
    glowingRing.position.y = -0.002;
    stageGroup.add(glowingRing);

    const shadowTex = createFloorShadowTexture();
    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(5.6, 3.0),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }),
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = 0.002;
    shadowPlane.renderOrder = 2;
    stageGroup.add(shadowPlane);

    // Floor apron: a large radial-fade plane just below the pedestal, sharing
    // the disc material response so the floor color continues past the rim,
    // then darkens toward the page gradient's edge tone (see the comment on
    // injectBackdropVignette) and dissolves — no hard disc edge against the
    // alpha canvas. The vignette colors track the stage containers' gradients
    // (PaintStage3D / VehicleTurntable, dark bottom #09090B / light #CBD5E1).
    const backdropFadeTex = createBackdropFadeTexture();
    const backdropMat = new THREE.MeshStandardMaterial({
      color: initialStudioLook.floorColor,
      metalness: initialStudioLook.floorMetalness,
      roughness: initialStudioLook.floorRoughness,
      alphaMap: backdropFadeTex,
      transparent: true,
      depthWrite: false,
    });
    const backdropVignetteColor = new THREE.Color(initialStudioLook.vignetteColor);
    injectBackdropVignette(backdropMat, backdropVignetteColor);
    const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(28, 28), backdropMat);
    backdrop.rotation.x = -Math.PI / 2;
    backdrop.position.y = -0.088;
    backdrop.receiveShadow = true;
    stageGroup.add(backdrop);

    // Polished-floor mirror inlay (high quality only): a real planar reflector
    // rendered at low res and blended at 0.35 over the disc. Circular because
    // the turntable spins the car through every orientation. Low quality and
    // saveData paths never pay the second render pass.
    let mirrorReflector: Reflector | null = null;
    if (quality === "high") {
      mirrorReflector = new Reflector(new THREE.CircleGeometry(3.1, 64), {
        clipBias: 0.003,
        textureWidth: 512,
        textureHeight: 512,
        shader: SHOWROOM_MIRROR_SHADER,
        multisample: 2,
      });
      mirrorReflector.rotation.x = -Math.PI / 2;
      mirrorReflector.position.y = -0.002;
      mirrorReflector.renderOrder = 1;
      const mirrorMaterial = mirrorReflector.material as THREE.ShaderMaterial;
      mirrorMaterial.transparent = true;
      stageGroup.add(mirrorReflector);
    }

    stageGroup.scale.setScalar(stageScale);
    scene.add(stageGroup);

    // Parametric Vehicle Construction
    const p = CAR_PROFILES[slug] ?? CAR_PROFILES["lv-sport-gt"];
    const carGroup = new THREE.Group();

    const initialPaintHex = stateRef.current.accentHex || DEFAULT_PAINT[slug] || "#B91C1C";
    const paintMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(initialPaintHex),
      metalness: 0.48,
      roughness: 0.18,
      clearcoat: 1.0,
      clearcoatRoughness: 0.07,
      envMapIntensity: 1.55,
      transparent: stateRef.current.xrayMode,
      opacity: stateRef.current.xrayMode ? 0.22 : 1,
    });
    const initLum = applyPaintStyle(paintMat, initialPaintHex);
    const initRing = resolveRingColor(initialPaintHex, initLum, isLight);
    ringMat.color.copy(isLight ? new THREE.Color(0x64748b) : initRing);
    ringMat.emissive.copy(isLight ? new THREE.Color(0x94a3b8) : initRing);

    const trimMat = new THREE.MeshStandardMaterial({
      color: 0x18181b,
      metalness: 0.25,
      roughness: 0.55,
    });

    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x090e17,
      metalness: 0.22,
      roughness: 0.04,
      transparent: true,
      opacity: stateRef.current.xrayMode ? 0.16 : stateRef.current.interiorPeek ? 0.25 : 0.84,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      envMapIntensity: 2.1,
    });

    const initialRimTarget = RIM_STYLE_TARGETS[stateRef.current.rimStyle] ?? RIM_STYLE_TARGETS.silver;
    const alloyRimMat = new THREE.MeshStandardMaterial({
      color: initialRimTarget.color,
      metalness: initialRimTarget.metalness,
      roughness: initialRimTarget.roughness,
    });

    // Bright exterior trim shares the silver look but intentionally does not
    // follow the wheel-style toggle; only the wheel material above is a rim.
    const brightTrimMat = new THREE.MeshStandardMaterial({
      color: 0xe5e7eb,
      metalness: 0.9,
      roughness: 0.18,
    });

    const alloyDarkMat = new THREE.MeshStandardMaterial({
      color: 0x111827,
      metalness: 0.6,
      roughness: 0.35,
    });

    const tireMat = new THREE.MeshStandardMaterial({
      color: 0x161618,
      metalness: 0.05,
      roughness: 0.85,
    });

    const caliperMat = new THREE.MeshStandardMaterial({
      color: resolveCaliperColor(initialPaintHex, initLum),
      metalness: 0.4,
      roughness: 0.3,
    });

    const headLightMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xe0f2fe,
      emissiveIntensity: stateRef.current.lightsOn ? 3.2 : 0.45,
      roughness: 0.15,
    });

    const tailLightMat = new THREE.MeshStandardMaterial({
      color: 0x991b1b,
      emissive: 0xef4444,
      emissiveIntensity: stateRef.current.lightsOn ? 3.0 : 0.4,
      roughness: 0.18,
    });

    const batteryMat = new THREE.MeshStandardMaterial({
      color: 0x0284c7,
      emissive: 0x0ea5e9,
      emissiveIntensity: stateRef.current.xrayMode ? 0.95 : 0.15,
      metalness: 0.5,
      roughness: 0.25,
    });

    const hvCableMat = new THREE.MeshStandardMaterial({
      color: 0xf97316,
      emissive: 0xea580c,
      emissiveIntensity: stateRef.current.xrayMode ? 1.1 : 0.12,
      roughness: 0.35,
    });

    const shellGroup = new THREE.Group();

    // Sculpted Lower Chassis Body (stops cleanly at beltline for authentic cabin tumblehome)
    const bodyGeo = buildLowerBodyGeometry(p, p.halfWidth * 1.74, 0.065);
    const bodyMesh = new THREE.Mesh(bodyGeo, paintMat);
    bodyMesh.castShadow = true;
    shellGroup.add(bodyMesh);

    const axleHalf = p.wheelBase / 2;
    const frontAxleX = axleHalf - 0.06;
    const rearAxleX = -axleHalf - 0.02;

    // Split aero rocker sill (between wheels), front splitter, and rear diffuser (no wheel intersection)
    const centerSkirtLen = Math.max(0.4, frontAxleX - rearAxleX - p.wheelRadius * 2.25);
    const centerSkirt = new THREE.Mesh(
      new THREE.BoxGeometry(centerSkirtLen, 0.09, p.halfWidth * 1.88),
      trimMat,
    );
    centerSkirt.position.set((frontAxleX + rearAxleX) / 2, p.clearance + 0.04, 0);
    centerSkirt.castShadow = true;
    shellGroup.add(centerSkirt);

    const frontSplitterLen = Math.max(0.28, p.halfLen - (frontAxleX + p.wheelRadius * 1.12));
    const frontSplitter = new THREE.Mesh(
      new THREE.BoxGeometry(frontSplitterLen, 0.075, p.halfWidth * 1.84),
      trimMat,
    );
    frontSplitter.position.set(p.halfLen - frontSplitterLen / 2 - 0.01, p.clearance + 0.03, 0);
    shellGroup.add(frontSplitter);

    const rearDiffuserLen = Math.max(0.26, Math.abs(-p.halfLen - (rearAxleX - p.wheelRadius * 1.12)));
    const rearDiffuser = new THREE.Mesh(
      new THREE.BoxGeometry(rearDiffuserLen, 0.085, p.halfWidth * 1.84),
      trimMat,
    );
    rearDiffuser.position.set(-p.halfLen + rearDiffuserLen / 2 + 0.03, p.clearance + 0.04, 0);
    shellGroup.add(rearDiffuser);

    // Smoked Panoramic Glass Greenhouse + Floating Roof Panel + Metallic Window Sill Accent
    const greenhouseGeo = buildGreenhouseGlassGeometry(p, p.halfWidth * (p.isCargo ? 1.56 : 1.44));
    const greenhouse = new THREE.Mesh(greenhouseGeo, glassMat);
    greenhouse.castShadow = true;
    shellGroup.add(greenhouse);

    if (!p.isCargo) {
      const roofCap = new THREE.Mesh(buildRoofCapGeometry(p, p.halfWidth * 1.34), paintMat);
      roofCap.castShadow = true;
      shellGroup.add(roofCap);

      for (const side of [-1, 1]) {
        const sillStripLen = Math.max(0.9, p.hoodX - p.tailX - 0.34);
        const sillStrip = new THREE.Mesh(new THREE.BoxGeometry(sillStripLen, 0.022, 0.025), brightTrimMat);
        sillStrip.position.set((p.hoodX + p.tailX) / 2 + 0.04, p.beltY + 0.03, side * (p.halfWidth * 0.87));
        shellGroup.add(sillStrip);

        const handle = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.024, 0.022), brightTrimMat);
        handle.position.set(-0.08, p.beltY - 0.08, side * (p.halfWidth * 0.94));
        shellGroup.add(handle);
      }
    } else {
      for (const rx of [-0.4, -1.0, -1.6]) {
        const rib = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.62, p.halfWidth * 1.88), trimMat);
        rib.position.set(rx, p.beltY + 0.34, 0);
        shellGroup.add(rib);
      }
      for (const side of [-1, 1]) {
        const handle = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.026, 0.022), trimMat);
        handle.position.set(0.92, p.beltY - 0.10, side * (p.halfWidth * 0.94));
        shellGroup.add(handle);
      }
    }

    // Sculpted Side Mirrors on Door Shoulder
    for (const side of [-1, 1]) {
      const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.075, 0.17), paintMat);
      mirror.position.set(p.hoodX - 0.22, p.beltY + 0.05, side * (p.halfWidth + 0.02));
      shellGroup.add(mirror);
    }

    // Rear aero spoiler on sporty & SUV variants
    if (p.hasSpoiler) {
      const spoiler = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.04, p.halfWidth * 1.48), trimMat);
      spoiler.position.set(p.roofEndX - 0.08, p.roofY - 0.025, 0);
      shellGroup.add(spoiler);
    }

    // Front Lower Intake Grille & Chrome V-Blade Signature Emblem + Wing LED DRLs
    const frontSurfaceX = p.halfLen + 0.045;
    const frontGrille = new THREE.Mesh(
      new THREE.BoxGeometry(0.07, 0.125, p.halfWidth * 1.24),
      trimMat,
    );
    frontGrille.position.set(frontSurfaceX - 0.015, p.clearance + 0.175, 0);
    shellGroup.add(frontGrille);

    const drlStrip = new THREE.Mesh(
      new THREE.BoxGeometry(0.032, 0.028, p.halfWidth * 1.48),
      headLightMat,
    );
    drlStrip.position.set(frontSurfaceX + 0.004, p.noseY + 0.015, 0);
    shellGroup.add(drlStrip);

    for (const side of [-1, 1]) {
      const pod = new THREE.Mesh(
        new THREE.BoxGeometry(0.036, 0.082, 0.26),
        trimMat,
      );
      pod.position.set(frontSurfaceX + 0.001, p.noseY - 0.048, side * (p.halfWidth * 0.62));
      shellGroup.add(pod);

      const projector = new THREE.Mesh(
        new THREE.BoxGeometry(0.042, 0.042, 0.14),
        headLightMat,
      );
      projector.position.set(frontSurfaceX + 0.004, p.noseY - 0.048, side * (p.halfWidth * 0.62));
      shellGroup.add(projector);

      const vEmblemArm = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.082, 0.018), brightTrimMat);
      vEmblemArm.position.set(frontSurfaceX + 0.014, p.noseY - 0.015, side * 0.026);
      vEmblemArm.rotation.x = -side * 0.42;
      shellGroup.add(vEmblemArm);
    }

    // Rear Continuous LED Tail Bar & V-Notch Accent
    const rearSurfaceX = p.tailX - 0.068;
    const rearLightBar = new THREE.Mesh(
      new THREE.BoxGeometry(0.045, 0.044, p.halfWidth * 1.56),
      tailLightMat,
    );
    rearLightBar.position.set(rearSurfaceX + 0.006, p.isCargo ? p.beltY + 0.05 : p.beltY - 0.03, 0);
    shellGroup.add(rearLightBar);

    for (const side of [-1, 1]) {
      const rearCorner = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.11, 0.04), tailLightMat);
      rearCorner.position.set(
        rearSurfaceX + 0.008,
        (p.isCargo ? p.beltY + 0.05 : p.beltY - 0.03) - 0.04,
        side * (p.halfWidth * 0.78),
      );
      shellGroup.add(rearCorner);
    }

    // Optional Headlight Spot Beams
    const headBeamLeft = new THREE.SpotLight(0xe0f2fe, stateRef.current.lightsOn ? 8 : 0, 8, 0.45, 0.65);
    headBeamLeft.position.set(frontSurfaceX + 0.03, p.noseY, -0.52);
    headBeamLeft.target.position.set(p.halfLen + 4.5, 0, -0.45);
    carGroup.add(headBeamLeft, headBeamLeft.target);

    const headBeamRight = new THREE.SpotLight(0xe0f2fe, stateRef.current.lightsOn ? 8 : 0, 8, 0.45, 0.65);
    headBeamRight.position.set(frontSurfaceX + 0.03, p.noseY, 0.52);
    headBeamRight.target.position.set(p.halfLen + 4.5, 0, 0.45);
    carGroup.add(headBeamRight, headBeamRight.target);

    // Underfloor LFP Battery Pack + HV Harness + Dual Electric Drive Units (revealed in X-Ray mode)
    const chassisGroup = new THREE.Group();
    chassisGroup.visible = stateRef.current.xrayMode;
    const batteryPack = new THREE.Mesh(
      new THREE.BoxGeometry(p.wheelBase * 0.72, 0.14, p.halfWidth * 1.34),
      batteryMat,
    );
    batteryPack.position.set(-0.04, p.clearance + 0.12, 0);
    chassisGroup.add(batteryPack);

    // High-Voltage orange power bus linking front & rear motors through the battery pack
    const hvBus = new THREE.Mesh(
      new THREE.BoxGeometry(p.wheelBase * 0.94, 0.032, 0.055),
      hvCableMat,
    );
    hvBus.position.set((frontAxleX + rearAxleX) / 2, p.clearance + 0.21, 0);
    chassisGroup.add(hvBus);

    // Internal cell modules lines inside battery pack
    for (let cx = -3; cx <= 3; cx++) {
      const cellBar = new THREE.Mesh(
        new THREE.BoxGeometry(0.16, 0.16, p.halfWidth * 1.24),
        new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0284c7, emissiveIntensity: 0.7 }),
      );
      cellBar.position.set(cx * (p.wheelBase * 0.085), p.clearance + 0.13, 0);
      chassisGroup.add(cellBar);
    }

    // Front & Rear Electric Motors + Axles
    for (const ax of [frontAxleX, rearAxleX]) {
      const motor = new THREE.Mesh(
        new THREE.CylinderGeometry(0.16, 0.16, 0.54, 18),
        new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.85, roughness: 0.25 }),
      );
      motor.rotation.x = Math.PI / 2;
      motor.position.set(ax, p.wheelRadius, 0);
      chassisGroup.add(motor);
    }
    carGroup.add(chassisGroup);

    // 4 Rotating Alloy Wheels + Sculpted Fender Arches & Recessed Inner Wheel Wells
    const wheelSpinners: THREE.Group[] = [];
    const glbWheels: THREE.Object3D[] = [];
    const wheelXOffsets = [frontAxleX, rearAxleX];
    const trackHalf = p.halfWidth - p.wheelWidth * 0.08;

    for (const wx of wheelXOffsets) {
      for (const sideSign of [-1, 1]) {
        const wheel = createWheelAssembly(p, sideSign, {
          tire: tireMat,
          rim: alloyRimMat,
          alloyDark: alloyDarkMat,
          caliper: caliperMat,
        });
        wheel.root.position.set(wx, p.wheelRadius, sideSign * trackHalf);
        shellGroup.add(wheel.root);
        wheelSpinners.push(wheel.spinner);

        const arch = new THREE.Mesh(
          new THREE.TorusGeometry(p.wheelRadius + 0.048, 0.038, 12, 28, Math.PI),
          trimMat,
        );
        arch.position.set(wx, p.wheelRadius, sideSign * (trackHalf + p.wheelWidth * 0.32));
        shellGroup.add(arch);

        const liner = new THREE.Mesh(
          new THREE.CylinderGeometry(p.wheelRadius + 0.04, p.wheelRadius + 0.04, 0.06, 24),
          trimMat,
        );
        liner.rotation.x = Math.PI / 2;
        liner.position.set(wx, p.wheelRadius, sideSign * (p.halfWidth * 0.78));
        shellGroup.add(liner);
      }
    }

    let cancelled = false;
    const dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath("/draco/gltf/");
    const gltfLoader = new GLTFLoader();
    gltfLoader.setDRACOLoader(dracoLoader);
    gltfLoader.setMeshoptDecoder(MeshoptDecoder);

    const extraHeadMats: THREE.MeshStandardMaterial[] = [];
    const extraTailMats: THREE.MeshStandardMaterial[] = [];
    const extraGlassMats: THREE.MeshStandardMaterial[] = [];
    const rimMats: THREE.MeshStandardMaterial[] = [alloyRimMat];
    const caliperMats: THREE.MeshStandardMaterial[] = [caliperMat];
    const rimMaterialCache = new Map<THREE.MeshStandardMaterial, THREE.MeshStandardMaterial>();
    const caliperMaterialCache = new Map<THREE.MeshStandardMaterial, THREE.MeshStandardMaterial>();

    const matchesAny = (name: string, patterns: RegExp[]) =>
      patterns.some((re) => re.test(name));

    // Some GLB wheel materials are shared with interior metal or exterior
    // trim (lv-sport-gt's metal_gray is the worst offender). Material matchers are
    // therefore applied only inside a wheel/rim/brake node subtree.
    const wheelContextPattern = /wheel|rim|tyre|tire|brake|caliper|alloy|hub/i;
    const hasWheelContext = (obj: THREE.Object3D): boolean => {
      let current: THREE.Object3D | null = obj;
      while (current) {
        if (wheelContextPattern.test(current.name)) return true;
        current = current.parent;
      }
      return false;
    };

    const cloneMaterialForRole = (
      mat: THREE.MeshStandardMaterial,
      cache: Map<THREE.MeshStandardMaterial, THREE.MeshStandardMaterial>,
      collection: THREE.MeshStandardMaterial[],
    ): THREE.MeshStandardMaterial => {
      const existing = cache.get(mat);
      if (existing) return existing;
      const cloned = mat.clone() as THREE.MeshStandardMaterial;
      cache.set(mat, cloned);
      collection.push(cloned);
      return cloned;
    };

    // createWheelAssembly in parametric-car.ts uses these stable mesh names
    // for both the Mini and MPV shells. Matching object names (rather than
    // the shared "Bright alloy" material name) keeps door handles, rails and
    // brightwork out of the rim repaint.
    const isParametricRimMesh = (obj: THREE.Object3D) =>
      /^Wheel (machined lip|hub|aero spoke)$/i.test(obj.name);
    const isParametricCaliperMesh = (obj: THREE.Object3D) => /^Brake caliper$/i.test(obj.name);

    const applyRimStyleNow = (style: RimStyle) => {
      const target = RIM_STYLE_TARGETS[style];
      for (const mat of rimMats) {
        mat.color.setHex(target.color);
        mat.metalness = target.metalness;
        mat.roughness = target.roughness;
        mat.needsUpdate = true;
      }
    };

    const applyCaliperColorNow = (color: THREE.Color) => {
      for (const mat of caliperMats) {
        mat.color.copy(color);
        mat.needsUpdate = true;
      }
    };

    const updateShadowPlane = (box: THREE.Box3) => {
      const size = new THREE.Vector3();
      box.getSize(size);
      shadowPlane.scale.set(
        (size.x * 1.18) / (5.6 * stageScale),
        (size.z * 1.35) / (3.0 * stageScale),
        1,
      );
    };

    const disposeMaterial = (m: THREE.Material) => {
      for (const value of Object.values(m)) {
        if (value instanceof THREE.Texture) value.dispose();
      }
      m.dispose();
    };

    const disposeTree = (root: THREE.Object3D) => {
      root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) {
            obj.material.forEach(disposeMaterial);
          } else if (obj.material) {
            disposeMaterial(obj.material);
          }
        }
      });
    };

    const syncCameraFit = (reframe: boolean) => {
      const activePreset =
        CAMERA_PRESETS.find((item) => item.id === stateRef.current.preset) ?? defaultPreset;
      const rt = runtimeRef.current;
      const nextFitDistance = fittedDistanceForPreset(
        activePreset,
        camera,
        rt.modelSize,
        rt.modelFitRadius,
        fallbackRadius,
        // The parametric MPV is wider and taller than the low GLB shells; the
        // small extra margin compensates for perspective magnification of its
        // closer nose at the three-quarter hero angle.
        glbConfig.useParametric ? 1.19 : 1.12,
      );
      rt.fitDistance = nextFitDistance;
      const boundingRadius = rt.modelRadius ?? fallbackRadius;
      applyOrbitConstraintsForPreset(controls, activePreset, nextFitDistance, boundingRadius);
      if (!reframe) return;
      rt.targetCamPos = positionForPreset(activePreset, nextFitDistance);
      rt.targetLookAt = new THREE.Vector3(...activePreset.target);
      // A deliberate reframe re-anchors the aspect-class detector and ends
      // the "user positioned the camera" stickiness — interactions are only
      // protected since the last reframe.
      lastReframeAspect = camera.aspect;
      userMovedCamRef.current = false;
    };

    const fitModelToStage = (root: THREE.Object3D) => {
      root.updateMatrixWorld(true);
      const modelBox = new THREE.Box3().setFromObject(root);
      const size = new THREE.Vector3();
      modelBox.getSize(size);
      const sphere = new THREE.Sphere();
      modelBox.getBoundingSphere(sphere);
      const heroPreset = CAMERA_PRESETS.find((item) => item.id === "hero34") ?? CAMERA_PRESETS[0];
      runtimeRef.current.modelRadius = sphere.radius;
      runtimeRef.current.modelFitRadius = projectedRadiiForPreset(size, heroPreset).horizontal;
      runtimeRef.current.modelSize = size;
      const shadowHalfExtent = sphere.radius + 0.5;
      keyLight.shadow.camera.left = -shadowHalfExtent;
      keyLight.shadow.camera.right = shadowHalfExtent;
      keyLight.shadow.camera.top = shadowHalfExtent;
      keyLight.shadow.camera.bottom = -shadowHalfExtent;
      keyLight.shadow.camera.updateProjectionMatrix();
      updateShadowPlane(modelBox);
      syncCameraFit(true);
    };

    const installVehicleModel = (
      modelRoot: THREE.Object3D,
      applyConfiguredRotation: boolean,
      parametricWheelSpinners: THREE.Group[] = [],
    ) => {
      // GLB assets arrive in inconsistent authored orientations and therefore
      // use the per-asset rotation. The MPV builder is already nose-first on
      // +X; both paths share the same bounding-box normalization below.
      if (applyConfiguredRotation) {
        modelRoot.rotation.y = glbConfig.rotationY;
      }
      modelRoot.updateMatrixWorld(true);

      const rawBox = new THREE.Box3().setFromObject(modelRoot);
      const rawSize = new THREE.Vector3();
      rawBox.getSize(rawSize);
      const span = Math.max(rawSize.x, rawSize.z, 0.001);
      const normScale = glbConfig.targetLength / span;
      modelRoot.scale.multiplyScalar(normScale);
      modelRoot.updateMatrixWorld(true);

      const box = new THREE.Box3().setFromObject(modelRoot);
      const center = new THREE.Vector3();
      box.getCenter(center);
      modelRoot.position.set(-center.x, -box.min.y + 0.002, -center.z);
      fitModelToStage(modelRoot);

      const curPaintHex =
        stateRef.current.accentHex || DEFAULT_PAINT[stateRef.current.slug] || "#B91C1C";
      const curXray = stateRef.current.xrayMode;
      const curInteriorPeek = stateRef.current.interiorPeek;
      const curLights = stateRef.current.lightsOn;
      if (!runtimeRef.current.paintTween) {
        applyPaintStyle(paintMat, curPaintHex);
      }

      modelRoot.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          child.castShadow = true;
          const mats = Array.isArray(child.material) ? child.material : [child.material];
          const mapped = mats.map((mat) => {
            if (!mat) return mat;
            const matName = mat.name || "";

            if (matchesAny(matName, glbConfig.bodyMatMatchers)) {
              mat.dispose();
              return paintMat;
            }

            if (matchesAny(matName, glbConfig.glassMatMatchers)) {
              if (mat instanceof THREE.MeshStandardMaterial && (mat.map || glbConfig.useParametric)) {
                mat.transparent = true;
                mat.depthWrite = !curXray;
                mat.opacity = curXray ? 0.14 : curInteriorPeek ? 0.12 : 0.78;
                mat.needsUpdate = true;
                if (!extraGlassMats.includes(mat)) extraGlassMats.push(mat);
                return mat;
              }
              mat.dispose();
              return glassMat;
            }

            if (mat instanceof THREE.MeshStandardMaterial) {
              // Parametric shells use stable mesh names because their alloy
              // materials are shared with bright trim. GLB assets use the
              // audited material contract, constrained to wheel subtrees so
              // shared interior metalwork is never tinted.
              if (glbConfig.useParametric && isParametricCaliperMesh(child)) {
                return cloneMaterialForRole(mat, caliperMaterialCache, caliperMats);
              }
              if (glbConfig.useParametric && isParametricRimMesh(child)) {
                return cloneMaterialForRole(mat, rimMaterialCache, rimMats);
              }
              if (hasWheelContext(child)) {
                if (matchesAny(matName, glbConfig.caliperMatMatchers ?? [])) {
                  return cloneMaterialForRole(mat, caliperMaterialCache, caliperMats);
                }
                if (matchesAny(matName, glbConfig.wheelMatMatchers ?? [])) {
                  return cloneMaterialForRole(mat, rimMaterialCache, rimMats);
                }
              }
            }

            if (
              mat instanceof THREE.MeshStandardMaterial &&
              matchesAny(matName, glbConfig.headLightMatchers)
            ) {
              mat.emissiveIntensity = curLights ? 2.4 : 0.25;
              extraHeadMats.push(mat);
            }

            if (
              mat instanceof THREE.MeshStandardMaterial &&
              matchesAny(matName, glbConfig.tailLightMatchers)
            ) {
              mat.emissiveIntensity = curLights ? 2.2 : 0.25;
              extraTailMats.push(mat);
            }

            return mat;
          });
          child.material = Array.isArray(child.material) ? mapped : mapped[0];
        }
      });

      // Newly cloned wheel materials must enter at the currently selected
      // style even when the model finishes loading after the user toggled it.
      applyRimStyleNow(stateRef.current.rimStyle);
      const curPaintTarget = paintTargetForHex(curPaintHex);
      applyCaliperColorNow(resolveCaliperColor(curPaintHex, curPaintTarget.lum));

      const maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      modelRoot.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          const mats = Array.isArray(child.material) ? child.material : [child.material];
          for (const mat of mats) {
            if (mat instanceof THREE.MeshStandardMaterial && mat.map) {
              mat.map.anisotropy = maxAnisotropy;
            }
          }
        }
      });

      for (const wName of glbConfig.wheelNames ?? []) {
        const wObj = modelRoot.getObjectByName(wName);
        if (wObj) glbWheels.push(wObj);
      }
      if (parametricWheelSpinners.length > 0) {
        // The error-fallback shell is built unconditionally; do not waste
        // animation work spinning its hidden wheels when the MPV body supplies
        // the visible set.
        wheelSpinners.length = 0;
      }
      wheelSpinners.push(...parametricWheelSpinners);

      carGroup.add(modelRoot);
      // The model pop-in happens outside the RAF loop (async load callback);
      // even when the reframe lerp covers it, force one draw explicitly.
      renderSignalRef.current = true;
      setModelLoading(false);
      setLoadProgress(null);
      onModelProgressRef.current?.(null);
      onModelReadyRef.current?.();
    };

    const buildParametric = glbConfig.useParametric ? PARAMETRIC_BUILDERS[slug] : undefined;
    if (buildParametric) {
      const parametricModel = buildParametric();
      const userSpinners = parametricModel.userData.wheelSpinners;
      const parametricWheelSpinners = Array.isArray(userSpinners)
        ? userSpinners.filter((item): item is THREE.Group => item instanceof THREE.Group)
        : [];
      installVehicleModel(parametricModel, false, parametricWheelSpinners);
    } else {
      gltfLoader.load(
        glbConfig.url,
        (gltf) => {
          const gltfScene = gltf.scene;
          if (cancelled) {
            disposeTree(gltfScene);
            return;
          }
          installVehicleModel(gltfScene, true);
        },
        (progress) => {
          if (cancelled) return;
          const totalBytes = progress.lengthComputable && progress.total > 0 ? progress.total : null;
          const nextProgress = totalBytes === null
            ? null
            : Math.min(99, Math.max(0, Math.round((progress.loaded / totalBytes) * 100)));
          setLoadProgress(nextProgress);
          onModelProgressRef.current?.({ loadedBytes: progress.loaded, totalBytes });
        },
        (loadError) => {
          // eslint-disable-next-line no-console
          console.error("[Vehicle3DCanvas] GLB load failed", loadError);
          if (!cancelled) {
            carGroup.add(shellGroup);
            fitModelToStage(shellGroup);
            renderSignalRef.current = true;
            setModelLoading(false);
            setLoadProgress(null);
            onModelProgressRef.current?.(null);
            onModelErrorRef.current?.();
            onModelReadyRef.current?.();
          }
        },
      );
    }

    scene.add(carGroup);
    runtimeRef.current = {
      ...runtimeRef.current,
      paintMat,
      glassMat,
      extraGlassMats,
      chassisGroup,
      headLightMat,
      tailLightMat,
      extraHeadMats,
      extraTailMats,
      batteryMat,
      hvCableMat,
      floorDiscMat,
      backdropMat,
      backdropVignetteColor,
      ringMat,
      rimMats,
      caliperMats,
      hemiLight,
      keyLight,
      fillLight,
      rimLight,
      headBeamLeft,
      headBeamRight,
      scene,
      camera,
      controls,
      fitDistance: initialFitDistance,
    };

    // First frame of a freshly built scene must always draw, even when the
    // camera never moves and no tween is in flight.
    renderSignalRef.current = true;

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(entry.contentRect.width, 280);
      const h = Math.max(entry.contentRect.height, 240);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      // R-1: never reframe a camera the user has positioned — a mobile
      // URL-bar show/hide or casual window resize must not discard their
      // pinch zoom/orbit. Even an untouched camera only reframes on an
      // aspect-class change (|Δaspect| > 0.25, e.g. device rotation); small
      // resizes keep the framing because the fit depends on aspect, not
      // pixels. Either way the fit distances/zoom clamps stay in sync.
      const aspectDelta = Math.abs(camera.aspect - lastReframeAspect);
      syncCameraFit(!userMovedCamRef.current && aspectDelta > 0.25);
      renderSignalRef.current = true;
    });
    resizeObserver.observe(container);

    let inViewport = true;
    let pageVisible = document.visibilityState !== "hidden";
    // R-2: while the stage is inactive the RAF loop early-returns, but the
    // paint tween clock is wall-time — without a correction a tab hidden
    // mid-repaint resumes with k≥1 and snaps. Track the inactive span and
    // shift tween.t0 forward by it on resume, so the blend continues from
    // where it visually paused.
    let hiddenAt: number | null = null;
    const syncTweenClock = () => {
      if (!inViewport || !pageVisible) {
        if (hiddenAt === null) hiddenAt = performance.now();
        return;
      }
      if (hiddenAt !== null) {
        const pausedFor = performance.now() - hiddenAt;
        hiddenAt = null;
        const tween = runtimeRef.current.paintTween;
        if (tween) tween.t0 += pausedFor;
        const rimTween = runtimeRef.current.rimTween;
        if (rimTween) rimTween.t0 += pausedFor;
      }
    };
    const intersectionObserver = new IntersectionObserver((entries) => {
      const entry = entries[0];
      if (entry) inViewport = entry.isIntersecting;
      syncTweenClock();
    });
    intersectionObserver.observe(container);
    const handleVisibilityChange = () => {
      pageVisible = document.visibilityState !== "hidden";
      syncTweenClock();
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    // Establish the initial state — the tab can already be hidden when the
    // scene mounts (e.g. prerendered background tab).
    syncTweenClock();

    let animId = 0;
    const clock = new THREE.Clock();

    const animate = () => {
      animId = requestAnimationFrame(animate);
      const dt = Math.min(clock.getDelta(), 0.05);
      if (!inViewport || !pageVisible) return;

      // R-3: render only when something actually changed — continuous spin,
      // a paint or camera tween in flight, damping movement reported by
      // controls.update(), or a forced invalidation from outside the loop.
      // Idle frames keep the cheap RAF alive but skip the draw entirely, so
      // a static stage (autoSpin off, no interaction) stops paying for the
      // scene render — and with it the reflector's second pass on high
      // quality. preserveDrawingBuffer keeps the last frame on screen.
      let dirty = renderSignalRef.current;
      renderSignalRef.current = false;

      if (stateRef.current.autoSpin && performance.now() - lastInteractAt >= 4000) {
        carGroup.rotation.y += dt * 0.36;
        for (const w of wheelSpinners) {
          w.rotation.z -= dt * 1.85;
        }
        for (const w of glbWheels) {
          w.rotation.x -= dt * 1.85;
        }
        dirty = true;
      }

      const rt = runtimeRef.current;
      const tween = rt.paintTween;
      if (tween && rt.paintMat) {
        dirty = true;
        const k = Math.min(1, (performance.now() - tween.t0) / tween.duration);
        const eased = 1 - Math.pow(1 - k, 3);
        rt.paintMat.color.copy(tween.fromColor).lerp(tween.toColor, eased);
        rt.paintMat.metalness = THREE.MathUtils.lerp(tween.fromParams.metalness, tween.toParams.metalness, eased);
        rt.paintMat.roughness = THREE.MathUtils.lerp(tween.fromParams.roughness, tween.toParams.roughness, eased);
        rt.paintMat.clearcoatRoughness = THREE.MathUtils.lerp(
          tween.fromParams.clearcoatRoughness,
          tween.toParams.clearcoatRoughness,
          eased,
        );
        rt.paintMat.envMapIntensity = THREE.MathUtils.lerp(
          tween.fromParams.envMapIntensity,
          tween.toParams.envMapIntensity,
          eased,
        );
        if (rt.ringMat && tween.fromRingColor && tween.toRingColor) {
          rt.ringMat.color.copy(tween.fromRingColor).lerp(tween.toRingColor, eased);
        }
        if (rt.ringMat && tween.fromRingEmissive && tween.toRingEmissive) {
          rt.ringMat.emissive.copy(tween.fromRingEmissive).lerp(tween.toRingEmissive, eased);
        }
        if (rt.caliperMats && tween.fromCaliperColor && tween.toCaliperColor) {
          for (const mat of rt.caliperMats) {
            mat.color.copy(tween.fromCaliperColor).lerp(tween.toCaliperColor, eased);
          }
        }
        if (k >= 1) rt.paintTween = undefined;
      }

      const rimTween = rt.rimTween;
      if (rimTween && rt.rimMats?.length) {
        dirty = true;
        const k = Math.min(1, (performance.now() - rimTween.t0) / rimTween.duration);
        const eased = 1 - Math.pow(1 - k, 3);
        const metalness = THREE.MathUtils.lerp(rimTween.fromMetalness, rimTween.toMetalness, eased);
        const roughness = THREE.MathUtils.lerp(rimTween.fromRoughness, rimTween.toRoughness, eased);
        for (const mat of rt.rimMats) {
          mat.color.copy(rimTween.fromColor).lerp(rimTween.toColor, eased);
          mat.metalness = metalness;
          mat.roughness = roughness;
        }
        if (k >= 1) rt.rimTween = undefined;
      }

      if (rt.targetCamPos && rt.targetLookAt) {
        dirty = true;
        camera.position.lerp(rt.targetCamPos, Math.min(1, dt * 6));
        controls.target.lerp(rt.targetLookAt, Math.min(1, dt * 6));
        if (camera.position.distanceTo(rt.targetCamPos) < 0.03) {
          rt.targetCamPos = undefined;
          rt.targetLookAt = undefined;
        }
      }

      // update() runs every active frame so damping can settle; it reports
      // whether the camera actually moved this frame (user input, inertia,
      // or the lerp above writing camera.position).
      if (controls.update()) dirty = true;
      if (dirty) renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelled = true;
      dracoLoader.dispose();
      cancelAnimationFrame(animId);
      resizeObserver.disconnect();
      intersectionObserver.disconnect();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      controls.removeEventListener("start", clearCamTarget);
      renderer.domElement.removeEventListener("webglcontextlost", handleContextLost);
      controls.dispose();
      shadowTex.dispose();
      backdropFadeTex.dispose();
      // The reflector's render target is not reachable through material
      // properties, so disposeTree alone would leak it.
      mirrorReflector?.dispose();
      envTarget.dispose();
      pmrem.dispose();
      disposeTree(scene);
      if (!shellGroup.parent) disposeTree(shellGroup);
      renderer.dispose();
      container.innerHTML = "";
      runtimeRef.current = {};
    };
  }, [slug, quality]);

  // Live update paint color without recreating WebGL context
  useEffect(() => {
    const rt = runtimeRef.current;
    // Covers the reduced-motion instant path; the tweened path stays dirty
    // for the tween's whole flight on its own.
    renderSignalRef.current = true;
    const targetHex = accentHex || DEFAULT_PAINT[slug] || "#B91C1C";
    const isLight = studioTheme === "light";
    const target = paintTargetForHex(targetHex);
    const nextRing = resolveRingColor(targetHex, target.lum, isLight);
    const ringColor = isLight ? new THREE.Color(0x64748b) : nextRing;
    const ringEmissive = isLight ? new THREE.Color(0x94a3b8) : nextRing;
    const caliperColor = resolveCaliperColor(targetHex, target.lum);
    if (!rt.paintMat) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      rt.paintTween = undefined;
      applyPaintStyle(rt.paintMat, targetHex);
      if (rt.ringMat) {
        rt.ringMat.color.copy(ringColor);
        rt.ringMat.emissive.copy(ringEmissive);
      }
      for (const mat of rt.caliperMats ?? []) {
        mat.color.copy(caliperColor);
      }
      return;
    }
    rt.paintTween = {
      t0: performance.now(),
      duration: 350,
      fromColor: rt.paintMat.color.clone(),
      toColor: target.color,
      fromParams: {
        metalness: rt.paintMat.metalness,
        roughness: rt.paintMat.roughness,
        clearcoatRoughness: rt.paintMat.clearcoatRoughness,
        envMapIntensity: rt.paintMat.envMapIntensity,
      },
      toParams: {
        metalness: target.metalness,
        roughness: target.roughness,
        clearcoatRoughness: target.clearcoatRoughness,
        envMapIntensity: target.envMapIntensity,
      },
      fromRingColor: rt.ringMat?.color.clone(),
      toRingColor: ringColor,
      fromRingEmissive: rt.ringMat?.emissive.clone(),
      toRingEmissive: ringEmissive,
      fromCaliperColor: rt.caliperMats?.[0]?.color.clone(),
      toCaliperColor: caliperColor,
    };
  }, [accentHex, slug, studioTheme]);

  // Live update wheel/rim style without touching paint, glazing, or trim.
  useEffect(() => {
    const rt = runtimeRef.current;
    renderSignalRef.current = true;
    const target = RIM_STYLE_TARGETS[rimStyle];
    const first = rt.rimMats?.[0];
    if (!first || !rt.rimMats) return;

    const applyTarget = () => {
      for (const mat of rt.rimMats ?? []) {
        mat.color.setHex(target.color);
        mat.metalness = target.metalness;
        mat.roughness = target.roughness;
        mat.needsUpdate = true;
      }
    };

    const alreadyAtTarget =
      first.color.getHex() === target.color &&
      Math.abs(first.metalness - target.metalness) < 0.0001 &&
      Math.abs(first.roughness - target.roughness) < 0.0001;
    if (alreadyAtTarget || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      rt.rimTween = undefined;
      applyTarget();
      return;
    }

    rt.rimTween = {
      t0: performance.now(),
      duration: 350,
      fromColor: first.color.clone(),
      toColor: new THREE.Color(target.color),
      fromMetalness: first.metalness,
      toMetalness: target.metalness,
      fromRoughness: first.roughness,
      toRoughness: target.roughness,
    };
  }, [rimStyle]);

  // Live update headlights & taillights
  useEffect(() => {
    const rt = runtimeRef.current;
    renderSignalRef.current = true;
    if (rt.headLightMat) rt.headLightMat.emissiveIntensity = lightsOn ? 3.4 : 0.45;
    if (rt.tailLightMat) rt.tailLightMat.emissiveIntensity = lightsOn ? 3.2 : 0.4;
    for (const m of rt.extraHeadMats ?? []) {
      m.emissiveIntensity = lightsOn ? 2.4 : 0.25;
    }
    for (const m of rt.extraTailMats ?? []) {
      m.emissiveIntensity = lightsOn ? 2.2 : 0.25;
    }
    if (rt.headBeamLeft) rt.headBeamLeft.intensity = lightsOn ? 9 : 0;
    if (rt.headBeamRight) rt.headBeamRight.intensity = lightsOn ? 9 : 0;
  }, [lightsOn]);

  // Live update studio ambience (Sáng / Hoàng hôn / Đêm). Values are assigned
  // directly rather than interpolated, so rapid cycling can never accumulate
  // incomplete color math or NaNs.
  useEffect(() => {
    const rt = runtimeRef.current;
    renderSignalRef.current = true;
    const look = STUDIO_LOOKS[studioTheme] ?? STUDIO_LOOKS.dark;
    if (rt.floorDiscMat) {
      rt.floorDiscMat.color.setHex(look.floorColor);
      rt.floorDiscMat.metalness = look.floorMetalness;
      rt.floorDiscMat.roughness = look.floorRoughness;
    }
    if (rt.backdropMat) {
      rt.backdropMat.color.setHex(look.floorColor);
      rt.backdropMat.metalness = look.floorMetalness;
      rt.backdropMat.roughness = look.floorRoughness;
    }
    if (rt.backdropVignetteColor) {
      rt.backdropVignetteColor.setHex(look.vignetteColor);
    }
    if (rt.ringMat) {
      rt.ringMat.emissiveIntensity = look.ringEmissiveIntensity;
    }
    if (rt.hemiLight) {
      rt.hemiLight.color.setHex(look.hemiSkyColor);
      rt.hemiLight.groundColor.setHex(look.hemiGroundColor);
      rt.hemiLight.intensity = look.hemiIntensity;
    }
    if (rt.keyLight) {
      rt.keyLight.color.setHex(look.keyColor);
      rt.keyLight.intensity = look.keyIntensity;
    }
    if (rt.fillLight) {
      rt.fillLight.color.setHex(look.fillColor);
      rt.fillLight.intensity = look.fillIntensity;
    }
    if (rt.rimLight) {
      rt.rimLight.color.setHex(look.rimColor);
      rt.rimLight.intensity = look.rimIntensity;
    }
    if (rt.scene) rt.scene.environmentIntensity = look.envIntensity;
  }, [studioTheme]);

  // Live update EV Chassis / Battery X-Ray mode
  useEffect(() => {
    const rt = runtimeRef.current;
    renderSignalRef.current = true;
    if (rt.chassisGroup) rt.chassisGroup.visible = xrayMode;
    if (rt.paintMat) {
      rt.paintMat.transparent = xrayMode;
      rt.paintMat.depthWrite = !xrayMode;
      rt.paintMat.opacity = xrayMode ? 0.2 : 1;
      rt.paintMat.needsUpdate = true;
    }
    if (rt.glassMat) {
      rt.glassMat.opacity = xrayMode ? 0.14 : interiorPeek ? 0.25 : 0.84;
      rt.glassMat.depthWrite = !xrayMode;
      rt.glassMat.needsUpdate = true;
    }
    for (const m of rt.extraGlassMats ?? []) {
      m.opacity = xrayMode ? 0.14 : interiorPeek ? 0.12 : 0.84;
      m.depthWrite = !xrayMode;
      m.needsUpdate = true;
    }
    if (rt.batteryMat) rt.batteryMat.emissiveIntensity = xrayMode ? 1.45 : 0.15;
    if (rt.hvCableMat) {
      rt.hvCableMat.emissiveIntensity = xrayMode ? 1.45 : 0.12;
    }
  }, [xrayMode, interiorPeek]);

  // Smooth camera preset transition
  useEffect(() => {
    const p = CAMERA_PRESETS.find((item) => item.id === preset);
    const rt = runtimeRef.current;
    renderSignalRef.current = true;
    if (!p || !rt.camera || !rt.controls) return;
    // A preset pick (or reset) is a deliberate reframe: the camera flies to
    // framing the user just asked for, so prior manual positioning is no
    // longer protected from aspect-class refits.
    userMovedCamRef.current = false;
    if (p.absolute) {
      applyOrbitConstraintsForPreset(rt.controls, p, rt.fitDistance ?? 0, rt.modelRadius ?? 0);
      rt.targetCamPos = positionForPreset(p, 0);
      rt.targetLookAt = new THREE.Vector3(...p.target);
      return;
    }

    let distance = rt.fitDistance;
    if (rt.modelSize && rt.modelFitRadius !== undefined) {
      distance = fittedDistanceForPreset(
        p,
        rt.camera,
        rt.modelSize,
        rt.modelFitRadius,
        0,
        getLocal3DModelConfig(slug)?.useParametric ? 1.19 : 1.12,
      );
      rt.fitDistance = distance;
    }
    if (!distance) return;
    const boundingRadius =
      rt.modelRadius ?? rt.modelFitRadius ?? (getLocal3DModelConfig(slug)?.targetLength ?? 4.5) / 2;
    applyOrbitConstraintsForPreset(rt.controls, p, distance, boundingRadius);
    rt.targetCamPos = positionForPreset(p, distance);
    rt.targetLookAt = new THREE.Vector3(...p.target);
  }, [preset, resetSeq]);

  // Smooth toolbar zoom in/out
  useEffect(() => {
    if (!zoomTrigger.seq) return;
    const rt = runtimeRef.current;
    renderSignalRef.current = true;
    if (!rt.camera || !rt.controls) return;
    // Toolbar zoom positions the camera just like a pinch — protect it from
    // resize-driven reframes exactly as clearCamTarget does for drags.
    userMovedCamRef.current = true;
    const dir = rt.camera.position.clone().sub(rt.controls.target);
    const nextDist = Math.max(
      rt.controls.minDistance,
      Math.min(rt.controls.maxDistance, dir.length() + zoomTrigger.delta),
    );
    dir.setLength(nextDist);
    rt.targetCamPos = rt.controls.target.clone().add(dir);
    rt.targetLookAt = rt.controls.target.clone();
  }, [zoomTrigger]);

  // Smooth horizontal orbit left/right (cumulative when clicked rapidly)
  useEffect(() => {
    if (!rotateTrigger?.seq) return;
    const rt = runtimeRef.current;
    renderSignalRef.current = true;
    if (!rt.camera || !rt.controls) return;
    // Same protection as the zoom trigger: this is user-positioned framing.
    userMovedCamRef.current = true;
    const basePos = rt.targetCamPos ?? rt.camera.position;
    const offset = basePos.clone().sub(rt.controls.target);
    const spherical = new THREE.Spherical().setFromVector3(offset);
    spherical.theta += rotateTrigger.deltaRad;
    offset.setFromSpherical(spherical);
    rt.targetCamPos = rt.controls.target.clone().add(offset);
    rt.targetLookAt = rt.controls.target.clone();
  }, [rotateTrigger]);

  if (!webglReady) {
    return null;
  }

  return (
    <div className="relative w-full h-full">
      <div
        ref={hostRef}
        data-testid="vehicle-3d-canvas"
        className="w-full h-full cursor-grab active:cursor-grabbing touch-none"
      />
      {modelLoading && (
        <div
          aria-live="polite"
          className="pointer-events-none absolute top-3 left-3 inline-flex items-center gap-2 rounded-full border border-[#C9C5BD]/25 bg-[#0E0E10]/85 px-3 py-1 text-[11px] font-medium text-[#F5F3EE] backdrop-blur-md"
        >
          <span className="h-2 w-2 rounded-full bg-sky-400 animate-ping" />
          <span>
            {loadProgress !== null
              ? `Đang tải mô hình 3D PBR... ${loadProgress}%`
              : "Đang tải mô hình 3D PBR..."}
          </span>
        </div>
      )}
    </div>
  );
}
