import * as THREE from "three";

// The VF-9 is a long-roof seven-seat MPV, not a low sports car. These are
// real-world metres; Vehicle3DCanvas still renormalizes the finished group to
// the configured showroom length, so the ratios matter more than the raw scale.
const HALF_LENGTH = 2.375;
const BODY_DEPTH = 1.81;
const BODY_BEVEL = 0.045;
const ROOF_DEPTH = 1.68;
const GLASS_DEPTH = 1.62;
const HEIGHT = 1.78;
const WHEELBASE = 2.9;
const WHEEL_RADIUS = 0.34;
const WHEEL_WIDTH = 0.235;
const CLEARANCE = 0.17;
const FRONT_AXLE_X = 1.42;
const REAR_AXLE_X = FRONT_AXLE_X - WHEELBASE;
const TRACK_HALF = 0.79;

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

function addWheelArchContour(shape: THREE.Shape, axleX: number): void {
  const archRadius = WHEEL_RADIUS + 0.09;
  const archBaseY = CLEARANCE + 0.055;
  const dy = archBaseY - WHEEL_RADIUS;
  const halfChord = Math.sqrt(Math.max(archRadius * archRadius - dy * dy, 0.001));
  const endAngle = Math.asin(dy / archRadius);
  const startAngle = Math.PI - endAngle;
  const segments = 14;

  for (let i = 0; i <= segments; i++) {
    const angle = startAngle + (endAngle - startAngle) * (i / segments);
    shape.lineTo(
      axleX + Math.cos(angle) * archRadius,
      WHEEL_RADIUS + Math.sin(angle) * archRadius,
    );
  }
}

function extrudeProfile(
  shape: THREE.Shape,
  depth: number,
  bevelSize: number,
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

// A single extruded silhouette is too slab-like at the nose. Tapering the Z
// coordinate as X approaches the front gives the van a rounded, premium nose
// while keeping the long flat-sided passenger cabin that defines an MPV.
function applyPlanformTaper(geometry: THREE.BufferGeometry, strength = 1): void {
  const position = geometry.getAttribute("position") as THREE.BufferAttribute;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const y = position.getY(i);
    const noseTaper = smoothstep(1.02, 2.36, x) * 0.115;
    const tailTaper = smoothstep(1.76, 2.32, -x) * 0.062;
    const upperTaper = smoothstep(1.02, 1.72, y) * 0.038;
    const factor = Math.max(0.8, 1 - (noseTaper + tailTaper + upperTaper) * strength);
    position.setZ(i, position.getZ(i) * factor);
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
}

function buildLowerBodyGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const rockerY = CLEARANCE + 0.055;
  const beltY = 1.025;

  shape.moveTo(-2.28, 0.26);
  shape.lineTo(REAR_AXLE_X - 0.43, rockerY);
  addWheelArchContour(shape, REAR_AXLE_X);
  shape.lineTo(FRONT_AXLE_X - 0.43, rockerY);
  addWheelArchContour(shape, FRONT_AXLE_X);
  shape.lineTo(2.18, rockerY);

  // A short, sloping EV nose ends in a high cowl. Keeping the beltline high
  // and almost level is what separates an MPV proportionally from a wagon.
  shape.quadraticCurveTo(2.37, 0.26, 2.39, 0.5);
  shape.quadraticCurveTo(2.39, 0.68, 2.24, 0.78);
  shape.quadraticCurveTo(1.9, 0.9, 1.48, 0.975);
  shape.quadraticCurveTo(1.28, 1.005, 1.02, beltY);
  shape.lineTo(-1.88, beltY);
  shape.quadraticCurveTo(-2.2, 1.015, -2.29, 0.88);
  shape.lineTo(-2.32, 0.52);
  shape.quadraticCurveTo(-2.32, 0.32, -2.28, 0.26);

  const geometry = extrudeProfile(shape, BODY_DEPTH, BODY_BEVEL, 7);
  applyPlanformTaper(geometry);
  return geometry;
}

function buildGlasshouseGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();

  // One continuous glazing volume creates the long MPV glasshouse. Its side
  // caps are the side windows; the extruded contour walls form the steep
  // windshield and nearly vertical rear glass.
  shape.moveTo(1.22, 1.025);
  shape.lineTo(0.54, 1.64);
  shape.quadraticCurveTo(0.36, 1.69, 0.08, 1.685);
  shape.lineTo(-1.72, 1.665);
  shape.quadraticCurveTo(-1.96, 1.655, -2.045, 1.53);
  shape.lineTo(-2.08, 1.035);
  shape.closePath();

  const geometry = extrudeProfile(shape, GLASS_DEPTH, 0.026, 5);
  applyPlanformTaper(geometry, 0.9);
  return geometry;
}

function buildRoofGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();

  // Thin shell with a gently crowned top and an integrated rear spoiler lip.
  shape.moveTo(0.54, 1.625);
  shape.lineTo(-1.9, 1.625);
  shape.lineTo(-2.09, 1.535);
  shape.lineTo(-2.035, 1.68);
  shape.quadraticCurveTo(-1.05, 1.755, 0.36, 1.7);
  shape.quadraticCurveTo(0.56, 1.69, 0.54, 1.625);

  const geometry = extrudeProfile(shape, ROOF_DEPTH, 0.024, 5);
  applyPlanformTaper(geometry, 0.85);
  return geometry;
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
  const length = Math.hypot(dx, dy);
  const result = mesh(new THREE.BoxGeometry(thickness, length, depth), material, name);
  result.position.set((start[0] + end[0]) / 2, (start[1] + end[1]) / 2, z);
  result.rotation.z = Math.atan2(dy, dx) - Math.PI / 2;
  return result;
}

function wheelArchTrim(axleX: number, sideSign: number, material: THREE.Material): THREE.Mesh {
  const archRadius = WHEEL_RADIUS + 0.09;
  const archBaseY = CLEARANCE + 0.055;
  const dy = archBaseY - WHEEL_RADIUS;
  const endAngle = Math.asin(dy / archRadius);
  const startAngle = Math.PI - endAngle;
  const points: THREE.Vector3[] = [];

  for (let i = 0; i <= 18; i++) {
    const angle = startAngle + (endAngle - startAngle) * (i / 18);
    points.push(
      new THREE.Vector3(
        axleX + Math.cos(angle) * archRadius,
        WHEEL_RADIUS + Math.sin(angle) * archRadius,
        sideSign * 0.936,
      ),
    );
  }

  const curve = new THREE.CatmullRomCurve3(points);
  return mesh(new THREE.TubeGeometry(curve, 24, 0.022, 8, false), material, "Wheel arch trim");
}

function createWheelAssembly(
  sideSign: number,
  mats: {
    tire: THREE.Material;
    alloy: THREE.Material;
    alloyDark: THREE.Material;
    brake: THREE.Material;
  },
): { root: THREE.Group; spinner: THREE.Group } {
  const root = new THREE.Group();
  root.name = "MPV wheel";
  const spinner = new THREE.Group();
  spinner.name = "MPV wheel spinner";

  const tire = mesh(
    new THREE.CylinderGeometry(WHEEL_RADIUS, WHEEL_RADIUS, WHEEL_WIDTH, 48),
    mats.tire,
    "Tire",
  );
  tire.rotation.x = Math.PI / 2;
  spinner.add(tire);

  const sidewall = mesh(
    new THREE.TorusGeometry(WHEEL_RADIUS * 0.76, 0.028, 12, 44),
    mats.tire,
    "Tire sidewall",
  );
  sidewall.position.z = sideSign * (WHEEL_WIDTH / 2 + 0.002);
  spinner.add(sidewall);

  const rimDish = mesh(
    new THREE.CylinderGeometry(WHEEL_RADIUS * 0.64, WHEEL_RADIUS * 0.64, WHEEL_WIDTH + 0.012, 40),
    mats.alloyDark,
    "Wheel rim shadow",
  );
  rimDish.rotation.x = Math.PI / 2;
  spinner.add(rimDish);

  const lip = mesh(
    new THREE.TorusGeometry(WHEEL_RADIUS * 0.62, 0.016, 10, 40),
    mats.alloy,
    "Wheel machined lip",
  );
  lip.position.z = sideSign * (WHEEL_WIDTH / 2 + 0.008);
  spinner.add(lip);

  const hub = mesh(
    new THREE.CylinderGeometry(WHEEL_RADIUS * 0.15, WHEEL_RADIUS * 0.15, 0.034, 24),
    mats.alloy,
    "Wheel hub",
  );
  hub.rotation.x = Math.PI / 2;
  hub.position.z = sideSign * (WHEEL_WIDTH / 2 + 0.012);
  spinner.add(hub);

  // Six paired aero spokes: enough detail to read as a premium EV wheel at
  // showroom distance without making the fallback heavier than the vehicle.
  for (let i = 0; i < 6; i++) {
    const angle = (i * Math.PI * 2) / 6;
    for (const offset of [-0.105, 0.105]) {
      const a = angle + offset;
      const spoke = mesh(
        new THREE.BoxGeometry(WHEEL_RADIUS * 0.5, 0.026, 0.022),
        mats.alloy,
        "Wheel aero spoke",
      );
      spoke.position.set(
        Math.cos(a) * WHEEL_RADIUS * 0.34,
        Math.sin(a) * WHEEL_RADIUS * 0.34,
        sideSign * (WHEEL_WIDTH / 2 + 0.006),
      );
      spoke.rotation.z = a;
      spinner.add(spoke);
    }
  }

  root.add(spinner);

  const caliper = mesh(
    new THREE.BoxGeometry(WHEEL_RADIUS * 0.24, WHEEL_RADIUS * 0.36, 0.052),
    mats.brake,
    "Brake caliper",
  );
  caliper.position.set(-WHEEL_RADIUS * 0.27, 0.02, sideSign * (WHEEL_WIDTH * 0.18));
  root.add(caliper);

  return { root, spinner };
}

export function buildMpvCar(): THREE.Group {
  const root = new THREE.Group();
  root.name = "VF-9 parametric MPV";

  const bodyPaint = named(
    new THREE.MeshPhysicalMaterial({
      color: 0x3e5560,
      metalness: 0.42,
      roughness: 0.2,
      clearcoat: 1,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.45,
    }),
    "Paint 1 Body",
  );
  const roofPaint = named(
    new THREE.MeshPhysicalMaterial({
      color: 0x16191d,
      metalness: 0.36,
      roughness: 0.23,
      clearcoat: 1,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.3,
    }),
    "Paint 2 Roof",
  );
  const glassMaterial = named(
    new THREE.MeshPhysicalMaterial({
      color: 0x08111d,
      metalness: 0.04,
      roughness: 0.1,
      transparent: true,
      opacity: 0.78,
      clearcoat: 0.35,
      clearcoatRoughness: 0.16,
      envMapIntensity: 0.62,
    }),
    "Glass",
  );
  const trimMat = new THREE.MeshStandardMaterial({
    name: "Satin black trim",
    color: 0x101317,
    metalness: 0.28,
    roughness: 0.48,
  });
  const interiorMat = new THREE.MeshStandardMaterial({
    name: "Dark cabin interior",
    color: 0x151820,
    metalness: 0.02,
    roughness: 0.82,
  });
  const glossBlackMat = new THREE.MeshStandardMaterial({
    name: "Gloss black trim",
    color: 0x05070a,
    metalness: 0.42,
    roughness: 0.18,
    envMapIntensity: 1.25,
  });
  const alloyMat = new THREE.MeshStandardMaterial({
    name: "Bright alloy",
    color: 0xdde3e8,
    metalness: 0.9,
    roughness: 0.18,
  });
  const alloyDarkMat = new THREE.MeshStandardMaterial({
    name: "Dark alloy",
    color: 0x1b2229,
    metalness: 0.72,
    roughness: 0.28,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    name: "Tire rubber",
    color: 0x111214,
    metalness: 0.03,
    roughness: 0.88,
  });
  const brakeMat = new THREE.MeshStandardMaterial({
    name: "Brake caliper slate",
    color: 0x64748b,
    metalness: 0.42,
    roughness: 0.3,
  });
  const headlightMat = named(
    new THREE.MeshStandardMaterial({
      color: 0xf8fbff,
      emissive: 0xdff4ff,
      emissiveIntensity: 0.45,
      metalness: 0.05,
      roughness: 0.12,
    }),
    "Headlight",
  );
  const brakelightMat = named(
    new THREE.MeshStandardMaterial({
      color: 0x7f1d1d,
      emissive: 0xef1111,
      emissiveIntensity: 0.4,
      roughness: 0.14,
    }),
    "Brakelight",
  );
  const signallightMat = named(
    new THREE.MeshStandardMaterial({
      color: 0xb45309,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.35,
      roughness: 0.16,
    }),
    "Signallight",
  );

  const lowerBody = mesh(buildLowerBodyGeometry(), bodyPaint, "MPV lower body");
  root.add(lowerBody);

  const glasshouse = mesh(buildGlasshouseGeometry(), glassMaterial, "MPV long glasshouse");
  root.add(glasshouse);

  // Simple dark cabin massing keeps the large glasshouse from looking hollow
  // at the rear three-quarter angle while staying subordinate to the exterior.
  root.add(box([3.25, 0.07, 1.42], interiorMat, "Cabin floor", [-0.3, 0.91, 0]));
  root.add(box([0.24, 0.18, 1.28], interiorMat, "Dashboard", [1.0, 1.04, 0]));
  const seatRows: Array<{ x: number; seats: number[]; backHeight: number }> = [
    { x: 0.34, seats: [-0.34, 0.34], backHeight: 0.46 },
    { x: -0.62, seats: [-0.34, 0.34], backHeight: 0.48 },
    { x: -1.43, seats: [-0.46, 0, 0.46], backHeight: 0.43 },
  ];
  for (const row of seatRows) {
    for (const z of row.seats) {
      root.add(box([0.36, 0.1, 0.34], interiorMat, "Seat cushion", [row.x + 0.08, 0.99, z]));
      root.add(box([0.13, row.backHeight, 0.34], interiorMat, "Seat back", [row.x - 0.08, 1.18, z]));
      root.add(box([0.11, 0.12, 0.2], interiorMat, "Seat headrest", [row.x - 0.09, 1.18 + row.backHeight / 2 + 0.06, z]));
    }
  }

  const roof = mesh(buildRoofGeometry(), roofPaint, "Two-tone floating roof");
  root.add(roof);

  // Rocker and bumper protection visually lower the body without making the
  // roofline low; this preserves the tall one-box MPV silhouette.
  const rockerLength = WHEELBASE - 0.94;
  const rocker = box(
    [rockerLength, 0.085, 1.7],
    trimMat,
    "MPV rocker sill",
    [(FRONT_AXLE_X + REAR_AXLE_X) / 2, CLEARANCE + 0.055, 0],
  );
  root.add(rocker);
  root.add(box([0.42, 0.09, 1.48], trimMat, "Front lower bumper", [2.22, CLEARANCE + 0.045, 0]));
  root.add(box([0.34, 0.12, 1.52], trimMat, "Rear lower bumper", [-2.25, CLEARANCE + 0.055, 0]));

  // Black pillars over the continuous glass create the floating-roof reading
  // and divide the glazing into front door, sliding door, and third-row panes.
  for (const sideSign of [-1, 1]) {
    const zGlass = sideSign * 0.835;
    root.add(beamBetween([1.18, 1.035], [0.54, 1.65], 0.068, 0.018, zGlass, glossBlackMat, "A pillar"));
    root.add(beamBetween([0.05, 1.035], [0.02, 1.66], 0.055, 0.018, zGlass, glossBlackMat, "B pillar"));
    root.add(beamBetween([-0.92, 1.035], [-0.95, 1.655], 0.06, 0.018, zGlass, glossBlackMat, "C pillar"));
    root.add(beamBetween([-1.82, 1.04], [-1.94, 1.63], 0.105, 0.018, zGlass, glossBlackMat, "D pillar"));

    // Bright sill accent emphasizes the long, uninterrupted side glass band.
    root.add(
      beamBetween(
        [1.16, 1.035],
        [-1.93, 1.04],
        0.018,
        0.016,
        sideSign * 0.847,
        alloyMat,
        "Window lower brightwork",
      ),
    );
  }

  // Sliding-door shut lines and the recessed rear track are the key MPV cues.
  for (const sideSign of [-1, 1]) {
    const zBody = sideSign * 0.938;
    root.add(box([0.014, 0.68, 0.018], trimMat, "Front door shut line", [0.02, 0.64, zBody]));
    const slidingRearSeam = box([0.014, 0.7, 0.018], trimMat, "Sliding door rear shut line", [-1.36, 0.64, zBody]);
    slidingRearSeam.rotation.z = -0.035;
    root.add(slidingRearSeam);
    root.add(box([1.55, 0.014, 0.018], trimMat, "Sliding door rail", [-0.76, 0.855, zBody]));
    root.add(box([0.16, 0.024, 0.024], alloyDarkMat, "Front flush door handle", [0.35, 0.91, zBody]));
    root.add(box([0.17, 0.024, 0.024], alloyDarkMat, "Sliding door flush handle", [-1.08, 0.91, zBody]));
    root.add(
      beamBetween(
        [0.98, 0.55],
        [-1.72, 0.55],
        0.013,
        0.013,
        zBody,
        alloyMat,
        "Lower door brightwork",
      ),
    );

    // A fine shoulder line keeps the tall side panel sculptural rather than van-flat.
    root.add(
      beamBetween(
        [1.22, 0.91],
        [-2.08, 0.94],
        0.011,
        0.012,
        sideSign * 0.94,
        glossBlackMat,
        "Side shoulder crease",
      ),
    );

    // The clamshell hood shutline visually shortens the nose and stops it
    // reading as one featureless rounded box in profile.
    root.add(
      beamBetween(
        [2.15, 0.79],
        [1.18, 0.985],
        0.012,
        0.014,
        sideSign * 0.872,
        trimMat,
        "Hood side shutline",
      ),
    );

    // Wrap the lamp signature a few centimetres onto the front fender so the
    // nose reads intentionally sculpted in side view rather than ending in a blank slab.
    root.add(
      beamBetween(
        [2.27, 0.69],
        [2.08, 0.84],
        0.022,
        0.018,
        sideSign * 0.858,
        headlightMat,
        "Wraparound front DRL",
      ),
    );

    const hoodCrease = box(
      [0.9, 0.011, 0.016],
      glossBlackMat,
      "Hood power crease",
      [1.67, 0.895, sideSign * 0.27],
    );
    hoodCrease.rotation.z = -0.2;
    root.add(hoodCrease);
  }

  // Door mirrors use the second paint tone in the source asset contract. The
  // caps are compact so they read as mirrors without distorting the MPV width.
  for (const sideSign of [-1, 1]) {
    const arm = box([0.12, 0.025, 0.05], trimMat, "Mirror arm", [0.96, 1.085, sideSign * 0.92]);
    arm.rotation.y = sideSign * 0.16;
    root.add(arm);

    const cap = box([0.15, 0.075, 0.09], roofPaint, "Mirror cap", [0.94, 1.12, sideSign * 0.955]);
    cap.rotation.y = sideSign * 0.16;
    root.add(cap);

    const mirrorGlass = box([0.012, 0.052, 0.068], glassMaterial, "Mirror glass", [0.865, 1.12, sideSign * 0.958]);
    mirrorGlass.rotation.y = sideSign * 0.16;
    root.add(mirrorGlass);
  }

  // Full-width slim EV light signature with wing tips, plus a low intake that
  // keeps the nose clean instead of combustion-grille bulky.
  root.add(box([0.034, 0.058, 1.32], glossBlackMat, "Front lamp housing", [2.35, 0.715, 0]));
  root.add(box([0.026, 0.026, 1.26], headlightMat, "Front full-width LED", [2.377, 0.735, 0]));
  for (const sideSign of [-1, 1]) {
    const wing = box([0.024, 0.023, 0.38], headlightMat, "Front wing DRL", [2.38, 0.755, sideSign * 0.54]);
    wing.rotation.x = sideSign * 0.18;
    root.add(wing);
    root.add(box([0.024, 0.02, 0.18], signallightMat, "Front turn signal", [2.383, 0.69, sideSign * 0.61]));
  }
  root.add(box([0.055, 0.13, 1.18], trimMat, "Front lower intake", [2.38, 0.405, 0]));
  root.add(box([0.032, 0.018, 0.7], alloyMat, "Front intake bright blade", [2.405, 0.425, 0]));

  // Body-colored rear frames keep the upright glass narrow and premium instead
  // of letting the glazing volume read as one uninterrupted white sheet.
  for (const sideSign of [-1, 1]) {
    const rearFrame = box([0.038, 0.61, 0.14], bodyPaint, "Rear painted D-pillar", [-2.095, 1.335, sideSign * 0.735]);
    rearFrame.rotation.x = sideSign * 0.055;
    root.add(rearFrame);
  }
  root.add(box([0.038, 0.07, 1.42], bodyPaint, "Rear roof header", [-2.085, 1.615, 0]));

  // The rear is intentionally upright: a vertical tailgate, high continuous
  // brake-light blade, and corner columns are the clearest anti-sports-car cue.
  root.add(box([0.036, 0.07, 1.5], glossBlackMat, "Rear lamp housing", [-2.355, 0.99, 0]));
  root.add(box([0.028, 0.035, 1.46], brakelightMat, "Rear full-width LED", [-2.382, 1.0, 0]));
  for (const sideSign of [-1, 1]) {
    root.add(box([0.03, 0.32, 0.048], brakelightMat, "Rear vertical tail lamp", [-2.382, 0.83, sideSign * 0.75]));
    root.add(box([0.03, 0.036, 0.25], signallightMat, "Rear turn signal", [-2.384, 0.965, sideSign * 0.42]));
  }
  root.add(box([0.014, 0.58, 0.012], trimMat, "Tailgate left seam", [-2.374, 0.68, -0.69]));
  root.add(box([0.014, 0.58, 0.012], trimMat, "Tailgate right seam", [-2.374, 0.68, 0.69]));
  root.add(box([0.014, 0.012, 1.38], trimMat, "Tailgate lower seam", [-2.374, 0.48, 0]));
  root.add(box([0.026, 0.024, 0.42], brakelightMat, "High mounted stop lamp", [-2.105, 1.62, 0]));

  const rearWiper = box([0.014, 0.02, 0.32], glossBlackMat, "Rear wiper", [-2.115, 1.22, 0.14]);
  rearWiper.rotation.x = 0.18;
  root.add(rearWiper);
  root.add(box([0.018, 0.04, 0.04], glossBlackMat, "Rear wiper pivot", [-2.12, 1.17, -0.02]));

  // Roof rails are functional MPV furniture, but kept low so the bounding
  // height remains close to the 1.78m target.
  for (const sideSign of [-1, 1]) {
    root.add(box([2.18, 0.026, 0.045], alloyDarkMat, "Roof rail", [-0.62, 1.807, sideSign * 0.68]));
    root.add(box([0.055, 0.045, 0.04], alloyDarkMat, "Roof rail front foot", [0.32, 1.784, sideSign * 0.68]));
    root.add(box([0.055, 0.045, 0.04], alloyDarkMat, "Roof rail rear foot", [-1.56, 1.784, sideSign * 0.68]));
  }

  const wheelSpinners: THREE.Group[] = [];
  for (const axleX of [FRONT_AXLE_X, REAR_AXLE_X]) {
    for (const sideSign of [-1, 1]) {
      const wheel = createWheelAssembly(sideSign, {
        tire: tireMat,
        alloy: alloyMat,
        alloyDark: alloyDarkMat,
        brake: brakeMat,
      });
      wheel.root.position.set(axleX, WHEEL_RADIUS, sideSign * TRACK_HALF);
      root.add(wheel.root);
      wheelSpinners.push(wheel.spinner);

      root.add(wheelArchTrim(axleX, sideSign, trimMat));

      const wheelWellRadius = WHEEL_RADIUS + 0.065;
      const wheelWell = mesh(
        new THREE.CylinderGeometry(wheelWellRadius, wheelWellRadius, 0.035, 36),
        trimMat,
        "Inner wheel well",
      );
      wheelWell.rotation.x = Math.PI / 2;
      wheelWell.position.set(axleX, wheelWellRadius, sideSign * 0.82);
      root.add(wheelWell);
    }
  }

  // Small flush side repeaters complete the production-car read at the front doors.
  for (const sideSign of [-1, 1]) {
    root.add(box([0.09, 0.018, 0.016], signallightMat, "Side turn repeater", [0.88, 0.86, sideSign * 0.944]));
  }

  root.userData.wheelSpinners = wheelSpinners;
  root.userData.dimensions = {
    length: HALF_LENGTH * 2,
    width: BODY_DEPTH + BODY_BEVEL * 2,
    height: HEIGHT,
    wheelbase: WHEELBASE,
    wheelDiameter: WHEEL_RADIUS * 2,
  };

  return root;
}
