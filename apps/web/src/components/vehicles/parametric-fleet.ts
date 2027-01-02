import * as THREE from "three";

// Reusable, sculpted parametric Three.js vehicle builder for the six catalog
// models that do not carry a local binary GLB (lv-7-prestige, lv-sedan-s8,
// lv-sedan-s3, lv-city-h3, lv-pickup-p6, lv-trail-x7). All material and wheel
// mesh names match Vehicle3DCanvas's live repaint, glazing, light, rim-style
// and brake-caliper contracts so every showroom car offers instant 360° live
// color customization with zero multi-MB downloads.

type FleetShape = "suv" | "crossover" | "sedan" | "hatch" | "pickup" | "offroad";

type FleetSpec = {
  slug: string;
  label: string;
  shape: FleetShape;
  halfLen: number;
  bodyDepth: number;
  roofDepth: number;
  glassDepth: number;
  beltY: number;
  roofY: number;
  noseY: number;
  wheelBase: number;
  frontAxleX: number;
  wheelRadius: number;
  wheelWidth: number;
  clearance: number;
  trackHalf: number;
  hoodX: number;
  windshieldTopX: number;
  roofEndX: number;
  tailX: number;
  defaultHex: number;
  caliperHex: number;
  rimHex?: number;
  chromeBelt?: boolean;
  roofRails?: boolean;
  vWingDrl?: boolean;
  bedLength?: number;
  offroadGear?: boolean;
  claddingHeight?: number;
};

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function named<T extends THREE.Material>(material: T, name: string): T {
  material.name = name;
  return material;
}

function mesh(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  name: string,
  castShadow = true,
): THREE.Mesh {
  const result = new THREE.Mesh(geometry, material);
  result.name = name;
  result.castShadow = castShadow;
  return result;
}

function box(
  size: [number, number, number],
  material: THREE.Material,
  name: string,
  position: [number, number, number],
): THREE.Mesh {
  const result = mesh(new THREE.BoxGeometry(...size), material, name);
  result.position.set(...position);
  return result;
}

function extrudeProfile(
  shape: THREE.Shape,
  depth: number,
  bevelSize = 0.045,
  bevelSegments = 5,
): THREE.ExtrudeGeometry {
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelSegments,
    steps: 1,
    bevelSize,
    bevelThickness: bevelSize,
  });
  geometry.translate(0, 0, -depth / 2);
  geometry.computeVertexNormals();
  return geometry;
}

function applyPlanformTaper(
  geometry: THREE.BufferGeometry,
  halfLen: number,
  noseStartFrac: number,
  noseStrength: number,
  tailStrength: number,
  beltY: number,
  roofY: number,
  upperStrength: number,
): void {
  const pos = geometry.getAttribute("position") as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const nose = smoothstep(halfLen * noseStartFrac, halfLen, x) * noseStrength;
    const tail = smoothstep(halfLen * 0.62, halfLen, -x) * tailStrength;
    const upper = smoothstep(beltY, roofY, y) * upperStrength;
    const factor = Math.max(0.78, 1 - nose - tail - upper);
    pos.setZ(i, pos.getZ(i) * factor);
  }
  pos.needsUpdate = true;
  geometry.computeVertexNormals();
}

function addWheelArchContour(
  shape: THREE.Shape,
  axleX: number,
  wheelRadius: number,
  clearance: number,
): void {
  const archRadius = wheelRadius + 0.085;
  const baseY = clearance + 0.055;
  const dy = Math.max(-archRadius * 0.9, Math.min(archRadius * 0.9, baseY - wheelRadius));
  const endAngle = Math.asin(dy / archRadius);
  const startAngle = Math.PI - endAngle;
  for (let i = 0; i <= 14; i++) {
    const angle = startAngle + (endAngle - startAngle) * (i / 14);
    shape.lineTo(
      axleX + Math.cos(angle) * archRadius,
      wheelRadius + Math.sin(angle) * archRadius,
    );
  }
}

function wheelArchTrim(
  axleX: number,
  sideSign: number,
  material: THREE.Material,
  wheelRadius: number,
  clearance: number,
  z: number,
  tubeRadius: number,
): THREE.Mesh {
  const archRadius = wheelRadius + 0.088;
  const baseY = clearance + 0.055;
  const dy = Math.max(-archRadius * 0.9, Math.min(archRadius * 0.9, baseY - wheelRadius));
  const endAngle = Math.asin(dy / archRadius);
  const startAngle = Math.PI - endAngle;
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 18; i++) {
    const angle = startAngle + (endAngle - startAngle) * (i / 18);
    pts.push(
      new THREE.Vector3(
        axleX + Math.cos(angle) * archRadius,
        wheelRadius + Math.sin(angle) * archRadius,
        z,
      ),
    );
  }
  return mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 22, tubeRadius, 8, false),
    material,
    "Wheel arch trim",
  );
}

function beamBetween(
  start: [number, number],
  end: [number, number],
  thickness: number,
  depth: number,
  z: number,
  material: THREE.Material,
  name: string,
): THREE.Mesh {
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  const result = mesh(new THREE.BoxGeometry(thickness, Math.hypot(dx, dy), depth), material, name);
  result.position.set((start[0] + end[0]) / 2, (start[1] + end[1]) / 2, z);
  result.rotation.z = Math.atan2(dy, dx) - Math.PI / 2;
  return result;
}

function createWheel(
  sideSign: number,
  mats: {
    tire: THREE.Material;
    alloy: THREE.Material;
    alloyDark: THREE.Material;
    brake: THREE.Material;
  },
  radius: number,
  width: number,
  label: string,
  spokePairs = 6,
): { root: THREE.Group; spinner: THREE.Group } {
  const root = new THREE.Group();
  root.name = label;
  const spinner = new THREE.Group();
  spinner.name = `${label} spinner`;

  const tire = mesh(new THREE.CylinderGeometry(radius, radius, width, 40), mats.tire, "Tire");
  tire.rotation.x = Math.PI / 2;
  spinner.add(tire);

  const sidewall = mesh(
    new THREE.TorusGeometry(radius * 0.76, width * 0.115, 10, 38),
    mats.tire,
    "Tire sidewall",
  );
  sidewall.position.z = sideSign * (width / 2 + 0.002);
  spinner.add(sidewall);

  const rimDish = mesh(
    new THREE.CylinderGeometry(radius * 0.62, radius * 0.62, width + 0.012, 36),
    mats.alloyDark,
    "Wheel rim shadow",
  );
  rimDish.rotation.x = Math.PI / 2;
  spinner.add(rimDish);

  // Exact names match Vehicle3DCanvas isParametricRimMesh / isParametricCaliperMesh.
  const lip = mesh(
    new THREE.TorusGeometry(radius * 0.6, 0.015, 10, 36),
    mats.alloy,
    "Wheel machined lip",
  );
  lip.position.z = sideSign * (width / 2 + 0.008);
  spinner.add(lip);

  const hub = mesh(
    new THREE.CylinderGeometry(radius * 0.16, radius * 0.16, 0.032, 22),
    mats.alloy,
    "Wheel hub",
  );
  hub.rotation.x = Math.PI / 2;
  hub.position.z = sideSign * (width / 2 + 0.012);
  spinner.add(hub);

  for (let i = 0; i < spokePairs; i++) {
    const baseAngle = (i * Math.PI * 2) / spokePairs;
    for (const offset of [-0.095, 0.095]) {
      const a = baseAngle + offset;
      const spoke = mesh(
        new THREE.BoxGeometry(radius * 0.48, 0.025, 0.022),
        mats.alloy,
        "Wheel aero spoke",
      );
      spoke.position.set(
        Math.cos(a) * radius * 0.34,
        Math.sin(a) * radius * 0.34,
        sideSign * (width / 2 + 0.006),
      );
      spoke.rotation.z = a;
      spinner.add(spoke);
    }
  }

  root.add(spinner);

  const caliper = mesh(
    new THREE.BoxGeometry(radius * 0.24, radius * 0.36, 0.052),
    mats.brake,
    "Brake caliper",
  );
  caliper.position.set(-radius * 0.27, 0.02, sideSign * (width * 0.18));
  root.add(caliper);

  return { root, spinner };
}

function buildFleetVehicle(spec: FleetSpec): THREE.Group {
  const root = new THREE.Group();
  root.name = `${spec.label} parametric vehicle`;
  const rearAxleX = spec.frontAxleX - spec.wheelBase;
  const rockerY = spec.clearance + 0.055;
  const bevel = 0.042;
  const halfW = spec.bodyDepth / 2 + bevel;

  const bodyPaint = named(
    new THREE.MeshPhysicalMaterial({
      color: spec.defaultHex,
      metalness: 0.42,
      roughness: 0.22,
      clearcoat: 0.92,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.32,
    }),
    "bodypaint.001",
  );
  const roofPaint = named(
    new THREE.MeshPhysicalMaterial({
      color: spec.defaultHex,
      metalness: 0.4,
      roughness: 0.24,
      clearcoat: 0.88,
      clearcoatRoughness: 0.09,
      envMapIntensity: 1.24,
    }),
    "bodypaint.002",
  );
  const glassMat = named(
    new THREE.MeshPhysicalMaterial({
      color: 0x091321,
      metalness: 0.05,
      roughness: 0.09,
      transparent: true,
      opacity: 0.78,
      clearcoat: 0.35,
      clearcoatRoughness: 0.14,
      envMapIntensity: 0.65,
    }),
    "WindowsGlass",
  );
  const trimMat = new THREE.MeshStandardMaterial({
    name: `${spec.slug} matte black trim`,
    color: 0x12161c,
    metalness: 0.18,
    roughness: 0.56,
  });
  const glossBlackMat = new THREE.MeshStandardMaterial({
    name: `${spec.slug} gloss black trim`,
    color: 0x06080c,
    metalness: 0.42,
    roughness: 0.18,
    envMapIntensity: 1.15,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    name: `${spec.slug} bright chrome`,
    color: 0xdbe2e8,
    metalness: 0.92,
    roughness: 0.14,
  });
  const alloyMat = new THREE.MeshStandardMaterial({
    name: `${spec.slug} alloy rim`,
    color: spec.rimHex ?? 0xdde3e8,
    metalness: 0.86,
    roughness: 0.2,
  });
  const alloyDarkMat = new THREE.MeshStandardMaterial({
    name: `${spec.slug} dark alloy barrel`,
    color: 0x1b2128,
    metalness: 0.68,
    roughness: 0.32,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    name: `${spec.slug} tire rubber`,
    color: 0x111214,
    metalness: 0.03,
    roughness: 0.9,
  });
  const brakeMat = new THREE.MeshStandardMaterial({
    name: `${spec.slug} caliper`,
    color: spec.caliperHex,
    metalness: 0.36,
    roughness: 0.34,
  });
  const headlightMat = named(
    new THREE.MeshStandardMaterial({
      color: 0xf8fbff,
      emissive: 0xe3f4ff,
      emissiveIntensity: 0.48,
      metalness: 0.04,
      roughness: 0.12,
    }),
    "headlight LED",
  );
  const brakelightMat = named(
    new THREE.MeshStandardMaterial({
      color: 0x8b1111,
      emissive: 0xef1919,
      emissiveIntensity: 0.42,
      roughness: 0.15,
    }),
    "brakelight LED",
  );

  // 1. Lower sculpted body silhouette
  const bodyShape = new THREE.Shape();
  bodyShape.moveTo(-spec.halfLen + 0.08, rockerY + 0.06);
  bodyShape.lineTo(rearAxleX - spec.wheelRadius - 0.12, rockerY);
  addWheelArchContour(bodyShape, rearAxleX, spec.wheelRadius, spec.clearance);
  bodyShape.lineTo(spec.frontAxleX - spec.wheelRadius - 0.12, rockerY);
  addWheelArchContour(bodyShape, spec.frontAxleX, spec.wheelRadius, spec.clearance);
  bodyShape.lineTo(spec.halfLen - 0.14, rockerY);

  // Front fascia curve
  bodyShape.quadraticCurveTo(spec.halfLen + 0.02, rockerY + 0.05, spec.halfLen + 0.02, spec.noseY * 0.68);
  if (spec.shape === "offroad" || spec.shape === "pickup" || spec.shape === "hatch") {
    bodyShape.lineTo(spec.halfLen, spec.noseY);
    bodyShape.quadraticCurveTo(spec.halfLen - 0.08, spec.beltY * 0.96, spec.hoodX + 0.08, spec.beltY);
  } else {
    bodyShape.quadraticCurveTo(spec.halfLen, spec.noseY, spec.halfLen - 0.28, spec.noseY + 0.09);
    bodyShape.quadraticCurveTo(spec.hoodX + 0.35, spec.beltY - 0.02, spec.hoodX, spec.beltY);
  }

  // Rear profile (pickup bed stays flat & open; others curve smoothly at tail)
  if (spec.shape === "pickup") {
    const bedFrontX = spec.roofEndX - 0.02;
    bodyShape.lineTo(bedFrontX, spec.beltY + 0.02);
    bodyShape.lineTo(-spec.halfLen + 0.08, spec.beltY + 0.03);
    bodyShape.lineTo(-spec.halfLen, spec.beltY - 0.06);
    bodyShape.lineTo(-spec.halfLen + 0.02, rockerY + 0.1);
  } else if (spec.shape === "sedan") {
    bodyShape.lineTo(spec.tailX + 0.26, spec.beltY + 0.02);
    bodyShape.quadraticCurveTo(-spec.halfLen + 0.08, spec.beltY - 0.02, -spec.halfLen, spec.beltY - 0.22);
    bodyShape.lineTo(-spec.halfLen + 0.04, rockerY + 0.08);
  } else if (spec.shape === "offroad" || spec.shape === "hatch") {
    bodyShape.lineTo(-spec.halfLen + 0.12, spec.beltY + 0.02);
    bodyShape.quadraticCurveTo(-spec.halfLen, spec.beltY - 0.05, -spec.halfLen, spec.beltY - 0.22);
    bodyShape.lineTo(-spec.halfLen + 0.04, rockerY + 0.08);
  } else {
    bodyShape.lineTo(spec.tailX + 0.12, spec.beltY + 0.03);
    bodyShape.quadraticCurveTo(-spec.halfLen + 0.04, spec.beltY - 0.02, -spec.halfLen, spec.beltY - 0.22);
    bodyShape.lineTo(-spec.halfLen + 0.04, rockerY + 0.08);
  }
  bodyShape.closePath();

  const taperStrength = spec.shape === "offroad" || spec.shape === "hatch" ? 0.055 : 0.105;
  const bodyGeom = extrudeProfile(bodyShape, spec.bodyDepth, bevel, 6);
  applyPlanformTaper(bodyGeom, spec.halfLen, 0.48, taperStrength, taperStrength * 0.55, spec.beltY, spec.roofY, 0.03);
  root.add(mesh(bodyGeom, bodyPaint, `${spec.label} lower body`));

  // 2. Glasshouse & cabin roof
  const glassShape = new THREE.Shape();
  const glassBaseY = spec.beltY - 0.02;
  glassShape.moveTo(spec.hoodX + 0.02, glassBaseY);
  glassShape.lineTo(spec.windshieldTopX + 0.08, spec.roofY - 0.09);
  glassShape.quadraticCurveTo(spec.windshieldTopX, spec.roofY - 0.05, spec.windshieldTopX - 0.18, spec.roofY - 0.04);
  if (spec.shape === "sedan") {
    glassShape.lineTo(spec.roofEndX + 0.32, spec.roofY - 0.05);
    glassShape.quadraticCurveTo(spec.roofEndX, spec.roofY - 0.12, spec.tailX + 0.28, glassBaseY + 0.01);
  } else if (spec.shape === "pickup") {
    glassShape.lineTo(spec.roofEndX + 0.06, spec.roofY - 0.04);
    glassShape.lineTo(spec.roofEndX - 0.04, glassBaseY + 0.01);
  } else if (spec.shape === "crossover") {
    glassShape.lineTo(spec.roofEndX + 0.2, spec.roofY - 0.05);
    glassShape.quadraticCurveTo(spec.roofEndX - 0.08, spec.roofY - 0.1, spec.tailX + 0.08, glassBaseY + 0.01);
  } else {
    glassShape.lineTo(spec.roofEndX + 0.12, spec.roofY - 0.045);
    glassShape.quadraticCurveTo(spec.roofEndX - 0.06, spec.roofY - 0.08, spec.tailX + 0.14, glassBaseY + 0.01);
  }
  glassShape.closePath();

  const glassGeom = extrudeProfile(glassShape, spec.glassDepth, 0.025, 4);
  applyPlanformTaper(glassGeom, spec.halfLen, 0.36, 0.08, 0.05, spec.beltY, spec.roofY, 0.05);
  root.add(mesh(glassGeom, glassMat, `${spec.label} glasshouse`));

  // Dark cabin core visible faintly behind tinted glass
  const cabinLen = Math.max(0.9, spec.windshieldTopX - spec.roofEndX + 0.55);
  const cabinCenterX = (spec.windshieldTopX + spec.roofEndX) / 2;
  root.add(
    box(
      [cabinLen, (spec.roofY - spec.beltY) * 0.68, spec.glassDepth * 0.78],
      new THREE.MeshStandardMaterial({ color: 0x16191f, metalness: 0.04, roughness: 0.85 }),
      `${spec.label} interior`,
      [cabinCenterX, spec.beltY + (spec.roofY - spec.beltY) * 0.36, 0],
    ),
  );

  // Crowned roof cap (painted body color)
  const roofCapLen = Math.max(0.95, spec.windshieldTopX - spec.roofEndX + 0.26);
  const roofShape = new THREE.Shape();
  const roofStart = spec.roofEndX - (spec.shape === "pickup" ? 0.02 : 0.1);
  const roofEnd = spec.windshieldTopX + 0.06;
  roofShape.moveTo(roofStart, spec.roofY - 0.075);
  roofShape.lineTo(roofEnd, spec.roofY - 0.075);
  roofShape.quadraticCurveTo(roofEnd - 0.06, spec.roofY, (roofStart + roofEnd) / 2, spec.roofY + 0.028);
  roofShape.quadraticCurveTo(roofStart + 0.06, spec.roofY, roofStart, spec.roofY - 0.075);
  const roofGeom = extrudeProfile(roofShape, spec.roofDepth, 0.024, 4);
  applyPlanformTaper(roofGeom, spec.halfLen, 0.4, 0.07, 0.04, spec.beltY, spec.roofY, 0.02);
  root.add(mesh(roofGeom, roofPaint, `${spec.label} roof cap`));

  // Pillars, side mirrors, door handles, beltline trim & lower rocker cladding
  const cladH = spec.claddingHeight ?? 0.11;
  const rockerLen = Math.max(1.1, spec.frontAxleX - rearAxleX - spec.wheelRadius * 2 - 0.12);
  const rockerX = (spec.frontAxleX + rearAxleX) / 2;
  for (const sideSign of [-1, 1]) {
    // Lower dark rocker cladding
    root.add(
      box(
        [rockerLen, cladH, 0.032],
        trimMat,
        `${spec.label} lower cladding`,
        [rockerX, rockerY + cladH / 2 - 0.01, sideSign * (halfW - 0.008)],
      ),
    );
    // B-pillar
    const bX = spec.shape === "hatch" ? -0.1 : spec.shape === "pickup" ? 0.35 : 0.08;
    root.add(
      beamBetween(
        [bX, spec.beltY],
        [bX - 0.08, spec.roofY - 0.055],
        0.055,
        0.024,
        sideSign * (spec.glassDepth / 2 + 0.018),
        glossBlackMat,
        `${spec.label} B-pillar`,
      ),
    );
    // Optional chrome window beltline
    if (spec.chromeBelt) {
      root.add(
        box(
          [Math.max(1.2, spec.hoodX - spec.tailX - 0.35), 0.018, 0.02],
          chromeMat,
          `${spec.label} chrome beltline`,
          [(spec.hoodX + spec.tailX) / 2, spec.beltY + 0.005, sideSign * (spec.glassDepth / 2 + 0.02)],
        ),
      );
    }
    // Roof rails for SUVs/crossovers
    if (spec.roofRails) {
      root.add(
        box(
          [roofCapLen * 0.86, 0.032, 0.042],
          trimMat,
          `${spec.label} roof rail`,
          [(roofStart + roofEnd) / 2, spec.roofY + 0.042, sideSign * (spec.roofDepth / 2 - 0.14)],
        ),
      );
    }
    // Sculpted side mirror (painted cap + dark stalk)
    root.add(
      box(
        [0.09, 0.024, 0.05],
        trimMat,
        `${spec.label} mirror arm`,
        [spec.hoodX - 0.16, spec.beltY + 0.05, sideSign * (halfW - 0.02)],
      ),
    );
    root.add(
      box(
        [0.14, 0.072, 0.09],
        bodyPaint,
        `${spec.label} mirror cap`,
        [spec.hoodX - 0.18, spec.beltY + 0.085, sideSign * (halfW + 0.065)],
      ),
    );
    // Flush door handles
    for (const hx of [spec.hoodX - 0.72, spec.hoodX - 1.56]) {
      if (hx < spec.roofEndX + 0.08) continue;
      root.add(
        box(
          [0.17, 0.022, 0.018],
          spec.chromeBelt ? chromeMat : glossBlackMat,
          `${spec.label} door handle`,
          [hx, spec.beltY - 0.12, sideSign * (halfW + 0.004)],
        ),
      );
    }
  }

  // Front LED DRL light bar + headlamps + lower intake
  const faceW = spec.bodyDepth * 0.82;
  const drlY = Math.min(spec.beltY - 0.14, spec.noseY + 0.04);
  root.add(box([0.045, 0.06, faceW], glossBlackMat, `${spec.label} front visor`, [spec.halfLen - 0.01, drlY, 0]));
  root.add(box([0.028, 0.022, faceW * 0.94], headlightMat, `${spec.label} front DRL bar`, [spec.halfLen + 0.012, drlY + 0.006, 0]));
  if (spec.vWingDrl) {
    // Signature V emblem recess for LV-Sedan S8
    for (const sideSign of [-1, 1]) {
      const arm = box([0.026, 0.11, 0.022], chromeMat, `${spec.label} V emblem`, [spec.halfLen + 0.018, drlY - 0.04, sideSign * 0.045]);
      arm.rotation.x = sideSign * 0.42;
      root.add(arm);
    }
  }
  root.add(box([0.055, 0.16, faceW * 0.68], trimMat, `${spec.label} lower intake`, [spec.halfLen - 0.02, rockerY + 0.14, 0]));

  // Rear full-width taillight bar + diffuser
  const rearLightY = spec.beltY - 0.16;
  const rearW = spec.bodyDepth * 0.84;
  root.add(box([0.042, 0.058, rearW], glossBlackMat, `${spec.label} rear light mask`, [-spec.halfLen + 0.02, rearLightY, 0]));
  root.add(box([0.026, 0.022, rearW * 0.92], brakelightMat, `${spec.label} rear LED bar`, [-spec.halfLen - 0.006, rearLightY, 0]));
  root.add(box([0.055, 0.14, rearW * 0.78], trimMat, `${spec.label} rear diffuser`, [-spec.halfLen + 0.02, rockerY + 0.11, 0]));

  // Pickup-specific: dark ribbed cargo bedliner & tubular sports roll bar
  if (spec.shape === "pickup") {
    const bedLen = spec.bedLength ?? 1.48;
    const bedX = -spec.halfLen + bedLen / 2 + 0.08;
    root.add(
      box([bedLen, 0.08, spec.bodyDepth * 0.86], trimMat, "Pickup bed floor", [bedX, spec.beltY - 0.04, 0]),
    );
    for (const sideSign of [-1, 1]) {
      // Sports roll bar arch behind crew cab
      root.add(
        box([0.075, 0.42, 0.06], glossBlackMat, "Pickup roll bar upright", [spec.roofEndX - 0.08, spec.beltY + 0.21, sideSign * (spec.bodyDepth * 0.38)]),
      );
      const brace = box([0.65, 0.045, 0.045], glossBlackMat, "Pickup roll bar brace", [spec.roofEndX - 0.36, spec.beltY + 0.22, sideSign * (spec.bodyDepth * 0.38)]);
      brace.rotation.z = -0.52;
      root.add(brace);
    }
    root.add(
      box([0.075, 0.06, spec.bodyDepth * 0.78], glossBlackMat, "Pickup roll bar crossbar", [spec.roofEndX - 0.08, spec.beltY + 0.42, 0]),
    );
    // Silver front skid plate
    root.add(box([0.1, 0.06, faceW * 0.56], chromeMat, "Pickup front skid plate", [spec.halfLen - 0.01, rockerY + 0.03, 0]));
  }

  // Off-road expedition gear for LV-Trail X7 (roof rack, LED bar, steel bumper, red tow hooks, rear spare tire)
  if (spec.offroadGear) {
    // Roof rack basket + front LED light bar
    const rackLen = 1.72;
    const rackX = (roofStart + roofEnd) / 2 - 0.04;
    const rackY = spec.roofY + 0.085;
    for (const sideSign of [-1, 1]) {
      root.add(box([rackLen, 0.04, 0.05], trimMat, "Roof rack side", [rackX, rackY, sideSign * (spec.roofDepth / 2 - 0.12)]));
    }
    for (let i = 0; i < 4; i++) {
      const rx = rackX - rackLen / 2 + (rackLen * i) / 3;
      root.add(box([0.05, 0.036, spec.roofDepth - 0.22], trimMat, "Roof rack bar", [rx, rackY, 0]));
    }
    root.add(box([0.055, 0.042, spec.roofDepth * 0.72], headlightMat, "Roof LED light bar", [rackX + rackLen / 2 + 0.02, rackY + 0.02, 0]));

    // Heavy matte-steel front bumper + TWO red recovery tow hooks
    root.add(box([0.16, 0.22, spec.bodyDepth + 0.06], trimMat, "Trail steel bumper", [spec.halfLen + 0.02, rockerY + 0.17, 0]));
    const towMat = new THREE.MeshStandardMaterial({
      name: "Red recovery tow hook",
      color: 0xdc2626,
      metalness: 0.3,
      roughness: 0.35,
    });
    for (const sideSign of [-1, 1]) {
      const hook = mesh(new THREE.TorusGeometry(0.052, 0.018, 10, 20), towMat, "Red tow hook");
      hook.rotation.y = Math.PI / 2;
      hook.position.set(spec.halfLen + 0.1, rockerY + 0.15, sideSign * 0.38);
      root.add(hook);
    }

    // Rear tailgate-mounted spare wheel
    const spareTire = mesh(new THREE.CylinderGeometry(spec.wheelRadius * 0.9, spec.wheelRadius * 0.9, spec.wheelWidth, 32), tireMat, "Spare AT tire");
    spareTire.rotation.z = Math.PI / 2;
    spareTire.position.set(-spec.halfLen - 0.12, spec.beltY - 0.06, 0);
    root.add(spareTire);
    const spareRim = mesh(new THREE.CylinderGeometry(spec.wheelRadius * 0.5, spec.wheelRadius * 0.5, spec.wheelWidth + 0.02, 24), alloyMat, "Spare wheel hub");
    spareRim.rotation.z = Math.PI / 2;
    spareRim.position.set(-spec.halfLen - 0.12, spec.beltY - 0.06, 0);
    root.add(spareRim);
  }

  // 3. Four spinning wheel assemblies + fender arch trims
  const wheelSpinners: THREE.Group[] = [];
  for (const axleX of [spec.frontAxleX, rearAxleX]) {
    for (const sideSign of [-1, 1]) {
      const wheel = createWheel(
        sideSign,
        { tire: tireMat, alloy: alloyMat, alloyDark: alloyDarkMat, brake: brakeMat },
        spec.wheelRadius,
        spec.wheelWidth,
        `${spec.label} wheel`,
        spec.shape === "offroad" ? 5 : 6,
      );
      wheel.root.position.set(axleX, spec.wheelRadius, sideSign * spec.trackHalf);
      root.add(wheel.root);
      wheelSpinners.push(wheel.spinner);

      root.add(
        wheelArchTrim(
          axleX,
          sideSign,
          trimMat,
          spec.wheelRadius,
          spec.clearance,
          sideSign * (halfW + 0.004),
          spec.shape === "offroad" || spec.shape === "pickup" ? 0.032 : 0.022,
        ),
      );

      const wellR = spec.wheelRadius + 0.055;
      const well = mesh(new THREE.CylinderGeometry(wellR, wellR, 0.035, 32), trimMat, `${spec.label} wheel well`);
      well.rotation.x = Math.PI / 2;
      well.position.set(axleX, wellR, sideSign * (spec.trackHalf - 0.11));
      root.add(well);
    }
  }

  root.userData.wheelSpinners = wheelSpinners;
  root.userData.dimensions = {
    length: spec.halfLen * 2,
    width: spec.bodyDepth + bevel * 2,
    height: spec.roofY + (spec.offroadGear ? 0.12 : 0.04),
    wheelbase: spec.wheelBase,
    wheelDiameter: spec.wheelRadius * 2,
  };

  return root;
}

export function buildPrestigeSuv(): THREE.Group {
  return buildFleetVehicle({
    slug: "lv-7-prestige",
    label: "LV-7 Prestige",
    shape: "suv",
    halfLen: 2.52,
    bodyDepth: 1.88,
    roofDepth: 1.66,
    glassDepth: 1.62,
    beltY: 1.04,
    roofY: 1.72,
    noseY: 0.78,
    wheelBase: 3.06,
    frontAxleX: 1.5,
    wheelRadius: 0.37,
    wheelWidth: 0.25,
    clearance: 0.19,
    trackHalf: 0.84,
    hoodX: 1.15,
    windshieldTopX: 0.42,
    roofEndX: -1.86,
    tailX: -2.36,
    defaultHex: 0x1d3557,
    caliperHex: 0x334155,
    chromeBelt: true,
    roofRails: true,
    claddingHeight: 0.12,
  });
}

export function buildSedanS8Suv(): THREE.Group {
  return buildFleetVehicle({
    slug: "lv-sedan-s8",
    label: "LV-Sedan S8",
    shape: "crossover",
    halfLen: 2.36,
    bodyDepth: 1.82,
    roofDepth: 1.58,
    glassDepth: 1.54,
    beltY: 0.98,
    roofY: 1.6,
    noseY: 0.7,
    wheelBase: 2.94,
    frontAxleX: 1.44,
    wheelRadius: 0.36,
    wheelWidth: 0.24,
    clearance: 0.18,
    trackHalf: 0.81,
    hoodX: 1.08,
    windshieldTopX: 0.34,
    roofEndX: -1.48,
    tailX: -2.18,
    defaultHex: 0xf8fafc,
    caliperHex: 0x1e293b,
    chromeBelt: true,
    vWingDrl: true,
    claddingHeight: 0.13,
  });
}

export function buildSedanS3(): THREE.Group {
  return buildFleetVehicle({
    slug: "lv-sedan-s3",
    label: "LV-Sedan S3",
    shape: "sedan",
    halfLen: 2.38,
    bodyDepth: 1.76,
    roofDepth: 1.48,
    glassDepth: 1.44,
    beltY: 0.88,
    roofY: 1.42,
    noseY: 0.62,
    wheelBase: 2.86,
    frontAxleX: 1.42,
    wheelRadius: 0.33,
    wheelWidth: 0.22,
    clearance: 0.145,
    trackHalf: 0.79,
    hoodX: 1.05,
    windshieldTopX: 0.26,
    roofEndX: -1.16,
    tailX: -2.12,
    defaultHex: 0x111827,
    caliperHex: 0xdc2626,
    chromeBelt: true,
    claddingHeight: 0.08,
  });
}

export function buildCityH3(): THREE.Group {
  return buildFleetVehicle({
    slug: "lv-city-h3",
    label: "LV-City H3",
    shape: "hatch",
    halfLen: 1.84,
    bodyDepth: 1.56,
    roofDepth: 1.42,
    glassDepth: 1.38,
    beltY: 0.96,
    roofY: 1.62,
    noseY: 0.72,
    wheelBase: 2.42,
    frontAxleX: 1.18,
    wheelRadius: 0.31,
    wheelWidth: 0.22,
    clearance: 0.17,
    trackHalf: 0.7,
    hoodX: 0.92,
    windshieldTopX: 0.42,
    roofEndX: -1.36,
    tailX: -1.66,
    defaultHex: 0xeab308,
    caliperHex: 0x0066cc,
    roofRails: true,
    claddingHeight: 0.13,
  });
}

export function buildPickupP6(): THREE.Group {
  return buildFleetVehicle({
    slug: "lv-pickup-p6",
    label: "LV-Pickup P6",
    shape: "pickup",
    halfLen: 2.66,
    bodyDepth: 1.86,
    roofDepth: 1.6,
    glassDepth: 1.56,
    beltY: 1.12,
    roofY: 1.78,
    noseY: 0.88,
    wheelBase: 3.3,
    frontAxleX: 1.62,
    wheelRadius: 0.41,
    wheelWidth: 0.28,
    clearance: 0.24,
    trackHalf: 0.84,
    hoodX: 1.24,
    windshieldTopX: 0.54,
    roofEndX: -0.78,
    tailX: -2.54,
    defaultHex: 0x6b7280,
    caliperHex: 0x0066cc,
    bedLength: 1.62,
    claddingHeight: 0.14,
  });
}

export function buildTrailX7(): THREE.Group {
  return buildFleetVehicle({
    slug: "lv-trail-x7",
    label: "LV-Trail X7",
    shape: "offroad",
    halfLen: 2.4,
    bodyDepth: 1.84,
    roofDepth: 1.66,
    glassDepth: 1.62,
    beltY: 1.1,
    roofY: 1.82,
    noseY: 0.86,
    wheelBase: 2.9,
    frontAxleX: 1.42,
    wheelRadius: 0.42,
    wheelWidth: 0.29,
    clearance: 0.26,
    trackHalf: 0.84,
    hoodX: 1.06,
    windshieldTopX: 0.48,
    roofEndX: -1.78,
    tailX: -2.28,
    defaultHex: 0x3a543e,
    caliperHex: 0xdc2626,
    rimHex: 0x7c684a,
    offroadGear: true,
    claddingHeight: 0.16,
  });
}
