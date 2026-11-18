import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Eye, Lightbulb, Pause, Play, RotateCw, ZoomIn, ZoomOut } from 'lucide-react';
import { VehicleCategory, VehicleColor } from '../../types/api';

interface Car3DStudioProps {
  imageUrl: string;
  vehicleName: string;
  vehicleCategory?: VehicleCategory;
  selectedColor: VehicleColor | null;
}

interface BodyDimensions {
  length: number;
  width: number;
  lowerHeight: number;
  cabinLength: number;
  cabinHeight: number;
  cabinOffsetZ: number;
  clearance: number;
  wheelRadius: number;
  wheelBase: number;
  isSport?: boolean;
  isBoxVan?: boolean;
}

function getDimensionsByCategory(category?: VehicleCategory): BodyDimensions {
  switch (category) {
    case 'SPORT_2P':
      return {
        length: 4.5,
        width: 1.95,
        lowerHeight: 0.48,
        cabinLength: 2.1,
        cabinHeight: 0.42,
        cabinOffsetZ: -0.18,
        clearance: 0.22,
        wheelRadius: 0.36,
        wheelBase: 2.75,
        isSport: true,
      };
    case 'MINI_4P':
      return {
        length: 3.3,
        width: 1.72,
        lowerHeight: 0.56,
        cabinLength: 2.05,
        cabinHeight: 0.62,
        cabinOffsetZ: -0.15,
        clearance: 0.28,
        wheelRadius: 0.32,
        wheelBase: 2.1,
      };
    case 'CARGO_VAN':
      return {
        length: 4.1,
        width: 1.76,
        lowerHeight: 0.65,
        cabinLength: 3.3,
        cabinHeight: 0.85,
        cabinOffsetZ: -0.25,
        clearance: 0.28,
        wheelRadius: 0.34,
        wheelBase: 2.65,
        isBoxVan: true,
      };
    case 'MPV_7P':
      return {
        length: 4.75,
        width: 1.9,
        lowerHeight: 0.58,
        cabinLength: 3.2,
        cabinHeight: 0.68,
        cabinOffsetZ: -0.25,
        clearance: 0.29,
        wheelRadius: 0.37,
        wheelBase: 2.95,
      };
    case 'EV_5P':
      return {
        length: 4.55,
        width: 1.9,
        lowerHeight: 0.56,
        cabinLength: 2.6,
        cabinHeight: 0.58,
        cabinOffsetZ: -0.2,
        clearance: 0.28,
        wheelRadius: 0.37,
        wheelBase: 2.84,
      };
    case 'PERSONAL_CUV':
    default:
      return {
        length: 4.3,
        width: 1.84,
        lowerHeight: 0.55,
        cabinLength: 2.45,
        cabinHeight: 0.56,
        cabinOffsetZ: -0.18,
        clearance: 0.28,
        wheelRadius: 0.36,
        wheelBase: 2.7,
      };
  }
}

export const Car3DStudio: React.FC<Car3DStudioProps> = ({
  imageUrl,
  vehicleName,
  vehicleCategory,
  selectedColor,
}) => {
  const [viewMode, setViewMode] = useState<'3D' | 'PHOTO'>('3D');
  const [autoRotate, setAutoRotate] = useState(true);
  const [lightsOn, setLightsOn] = useState(true);

  const mountRef = useRef<HTMLDivElement>(null);
  const paintMatRef = useRef<THREE.MeshPhysicalMaterial | null>(null);
  const frontLightMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const tailLightMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const carGroupRef = useRef<THREE.Group | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);

  const isDraggingRef = useRef(false);
  const lastPointerRef = useRef({ x: 0, y: 0 });
  const targetRotRef = useRef({ yaw: Math.PI * 0.22, pitch: 0.22 });
  const targetZoomRef = useRef(5.6);
  const autoRotateRef = useRef(true);

  useEffect(() => {
    autoRotateRef.current = autoRotate;
  }, [autoRotate]);

  // Update paint color dynamically without rebuilding 3D scene
  useEffect(() => {
    if (paintMatRef.current && selectedColor?.colorHex) {
      paintMatRef.current.color.set(selectedColor.colorHex);
      paintMatRef.current.needsUpdate = true;
    }
  }, [selectedColor]);

  // Update LED lights live
  useEffect(() => {
    if (frontLightMatRef.current) {
      frontLightMatRef.current.emissiveIntensity = lightsOn ? 2.4 : 0.1;
    }
    if (tailLightMatRef.current) {
      tailLightMatRef.current.emissiveIntensity = lightsOn ? 2.2 : 0.1;
    }
  }, [lightsOn]);

  // Build interactive Three.js 3D car model
  useEffect(() => {
    if (viewMode !== '3D' || !mountRef.current) return;
    const container = mountRef.current;
    const width = container.clientWidth || 720;
    const height = container.clientHeight || 420;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#FFFFFF');

    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 100);
    camera.position.set(0, 1.35, targetZoomRef.current);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    // Pure-white studio lighting
    const hemiLight = new THREE.HemisphereLight('#ffffff', '#cbd5e1', 1.5);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight('#ffffff', 2.2);
    keyLight.position.set(5, 8, 6);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 1024;
    keyLight.shadow.mapSize.height = 1024;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight('#e0f2fe', 1.0);
    fillLight.position.set(-6, 4, -5);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight('#ffffff', 1.1);
    rimLight.position.set(0, 5, -7);
    scene.add(rimLight);

    // Soft studio shadow floor
    const floorGeo = new THREE.PlaneGeometry(30, 30);
    const floorMat = new THREE.ShadowMaterial({ opacity: 0.16 });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0;
    floor.receiveShadow = true;
    scene.add(floor);

    // Studio subtle turntable ring on pure white floor
    const ringGeo = new THREE.RingGeometry(2.55, 2.6, 64);
    const ringMat = new THREE.MeshBasicMaterial({ color: '#e2e8f0', side: THREE.DoubleSide });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.002;
    scene.add(ring);

    // Car Assembly
    const dims = getDimensionsByCategory(vehicleCategory);
    const carGroup = new THREE.Group();
    carGroupRef.current = carGroup;

    const initialHex = selectedColor?.colorHex || '#B91C1C';
    const paintMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(initialHex),
      metalness: 0.45,
      roughness: 0.18,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
    });
    paintMatRef.current = paintMat;

    const trimMat = new THREE.MeshStandardMaterial({
      color: '#111827',
      metalness: 0.35,
      roughness: 0.45,
    });

    const glassMat = new THREE.MeshPhysicalMaterial({
      color: '#0f172a',
      metalness: 0.1,
      roughness: 0.06,
      clearcoat: 1.0,
      transparent: true,
      opacity: 0.88,
    });

    const frontLedMat = new THREE.MeshStandardMaterial({
      color: '#e0f2fe',
      emissive: new THREE.Color('#bae6fd'),
      emissiveIntensity: lightsOn ? 2.4 : 0.1,
    });
    frontLightMatRef.current = frontLedMat;

    const tailLedMat = new THREE.MeshStandardMaterial({
      color: '#ef4444',
      emissive: new THREE.Color('#dc2626'),
      emissiveIntensity: lightsOn ? 2.2 : 0.1,
    });
    tailLightMatRef.current = tailLedMat;

    // 1. Sculpted side-profile extruded chassis (+X is front when rotated around Y, let's build along Z then rotate)
    // Build body facing +X so side profile is intuitive
    const halfL = dims.length / 2;
    const baseBottom = dims.clearance;
    const waistY = baseBottom + dims.lowerHeight;

    const bodyShape = new THREE.Shape();
    bodyShape.moveTo(-halfL + 0.08, baseBottom);
    bodyShape.lineTo(halfL - 0.12, baseBottom);
    bodyShape.quadraticCurveTo(halfL + 0.05, baseBottom + 0.12, halfL, waistY - (dims.isSport ? 0.16 : 0.08));
    bodyShape.quadraticCurveTo(halfL * 0.72, waistY + 0.06, halfL * 0.42, waistY);
    bodyShape.lineTo(-halfL * 0.65, waistY + (dims.isBoxVan ? 0.02 : 0.04));
    bodyShape.quadraticCurveTo(-halfL, waistY + 0.02, -halfL + 0.04, baseBottom + 0.12);
    bodyShape.closePath();

    const bodyGeo = new THREE.ExtrudeGeometry(bodyShape, {
      depth: dims.width - 0.14,
      bevelEnabled: true,
      bevelThickness: 0.07,
      bevelSize: 0.06,
      bevelSegments: 4,
    });
    bodyGeo.center();
    const bodyMesh = new THREE.Mesh(bodyGeo, paintMat);
    bodyMesh.position.set(0, baseBottom + dims.lowerHeight / 2, 0);
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    carGroup.add(bodyMesh);

    // 2. Aerodynamic Cabin / Greenhouse
    const cabinShape = new THREE.Shape();
    const cStart = -dims.cabinLength * 0.52 + dims.cabinOffsetZ;
    const cEnd = dims.cabinLength * 0.48 + dims.cabinOffsetZ;
    const cTop = dims.cabinHeight;
    cabinShape.moveTo(cStart, 0);
    cabinShape.lineTo(cEnd, 0);
    if (dims.isBoxVan) {
      cabinShape.lineTo(cEnd - 0.35, cTop);
      cabinShape.lineTo(cStart + 0.08, cTop);
    } else if (dims.isSport) {
      cabinShape.quadraticCurveTo(cEnd - 0.35, cTop, (cStart + cEnd) * 0.45, cTop);
      cabinShape.quadraticCurveTo(cStart + 0.2, cTop * 0.75, cStart, 0);
    } else {
      cabinShape.quadraticCurveTo(cEnd - 0.4, cTop, cEnd - 0.75, cTop);
      cabinShape.lineTo(cStart + 0.32, cTop);
      cabinShape.quadraticCurveTo(cStart + 0.08, cTop * 0.85, cStart, 0);
    }
    cabinShape.closePath();

    const cabinGeo = new THREE.ExtrudeGeometry(cabinShape, {
      depth: dims.width * 0.78,
      bevelEnabled: true,
      bevelThickness: 0.05,
      bevelSize: 0.05,
      bevelSegments: 3,
    });
    cabinGeo.translate(0, 0, -(dims.width * 0.78) / 2);
    const cabinMesh = new THREE.Mesh(cabinGeo, dims.isBoxVan ? paintMat : glassMat);
    cabinMesh.position.set(0, waistY - 0.05, 0);
    cabinMesh.castShadow = true;
    carGroup.add(cabinMesh);

    // Roof cap (gloss black for sport/CUV, paint for van/SUV)
    const roofCapGeo = new THREE.BoxGeometry(dims.cabinLength * 0.56, 0.04, dims.width * 0.76);
    const roofCap = new THREE.Mesh(roofCapGeo, dims.isSport ? trimMat : paintMat);
    roofCap.position.set(dims.cabinOffsetZ - 0.06, waistY + dims.cabinHeight - 0.01, 0);
    carGroup.add(roofCap);

    // 3. Lower Splitter & Side Skirts
    const skirtGeo = new THREE.BoxGeometry(dims.length * 0.98, 0.07, dims.width + 0.02);
    const skirt = new THREE.Mesh(skirtGeo, trimMat);
    skirt.position.set(0, baseBottom, 0);
    skirt.castShadow = true;
    carGroup.add(skirt);

    // 4. Front Signature LED Wing Light Bar (+X nose) & Rear LED Lightbar (-X)
    const frontLedGeo = new THREE.BoxGeometry(0.05, 0.045, dims.width * 0.84);
    const frontLed = new THREE.Mesh(frontLedGeo, frontLedMat);
    frontLed.position.set(halfL - 0.02, baseBottom + dims.lowerHeight * 0.65, 0);
    carGroup.add(frontLed);

    const rearLedGeo = new THREE.BoxGeometry(0.05, 0.045, dims.width * 0.86);
    const rearLed = new THREE.Mesh(rearLedGeo, tailLedMat);
    rearLed.position.set(-halfL + 0.02, baseBottom + dims.lowerHeight * 0.74, 0);
    carGroup.add(rearLed);

    // Sport Rear Wing if SPORT_2P
    if (dims.isSport) {
      const wingGeo = new THREE.BoxGeometry(0.28, 0.035, dims.width * 0.88);
      const wing = new THREE.Mesh(wingGeo, trimMat);
      wing.position.set(-halfL + 0.22, waistY + 0.14, 0);
      carGroup.add(wing);
    }

    // 5. Four Wheels + Alloy Rims + Brake Calipers
    const wheelPositions = [
      [dims.wheelBase / 2, dims.wheelRadius, dims.width / 2 - 0.04],
      [dims.wheelBase / 2, dims.wheelRadius, -dims.width / 2 + 0.04],
      [-dims.wheelBase / 2, dims.wheelRadius, dims.width / 2 - 0.04],
      [-dims.wheelBase / 2, dims.wheelRadius, -dims.width / 2 + 0.04],
    ];

    const tireMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.75, metalness: 0.1 });
    const rimMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.85, roughness: 0.2 });
    const caliperMat = new THREE.MeshStandardMaterial({ color: dims.isSport ? '#dc2626' : '#0066CC' });

    const wheels: THREE.Group[] = [];
    wheelPositions.forEach(([wx, wy, wz]) => {
      const wGroup = new THREE.Group();
      const tireGeo = new THREE.CylinderGeometry(dims.wheelRadius, dims.wheelRadius, 0.24, 32);
      tireGeo.rotateX(Math.PI / 2);
      const tire = new THREE.Mesh(tireGeo, tireMat);
      tire.castShadow = true;
      wGroup.add(tire);

      const rimGeo = new THREE.CylinderGeometry(dims.wheelRadius * 0.66, dims.wheelRadius * 0.66, 0.25, 24);
      rimGeo.rotateX(Math.PI / 2);
      const rim = new THREE.Mesh(rimGeo, rimMat);
      wGroup.add(rim);

      const caliperGeo = new THREE.BoxGeometry(0.14, 0.22, 0.26);
      const caliper = new THREE.Mesh(caliperGeo, caliperMat);
      caliper.position.set(-0.08, 0, 0);
      wGroup.add(caliper);

      wGroup.position.set(wx, wy, wz);
      carGroup.add(wGroup);
      wheels.push(wGroup);
    });

    scene.add(carGroup);

    // Animation loop
    let animId = 0;
    const clock = new THREE.Clock();
    const animate = () => {
      animId = requestAnimationFrame(animate);
      const dt = clock.getDelta();

      if (autoRotateRef.current && !isDraggingRef.current) {
        targetRotRef.current.yaw += dt * 0.45;
      }

      // Smooth camera orbit around car center
      const r = targetZoomRef.current;
      const pitch = Math.max(0.08, Math.min(1.1, targetRotRef.current.pitch));
      const yaw = targetRotRef.current.yaw;

      camera.position.x = Math.sin(yaw) * Math.cos(pitch) * r;
      camera.position.y = Math.sin(pitch) * r + 0.45;
      camera.position.z = Math.cos(yaw) * Math.cos(pitch) * r;
      camera.lookAt(0, 0.65, 0);

      renderer.render(scene, camera);
    };
    animate();

    const handleResize = () => {
      if (!mountRef.current) return;
      const w = mountRef.current.clientWidth;
      const h = mountRef.current.clientHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', handleResize);
      renderer.dispose();
    };
  }, [viewMode, vehicleCategory]);

  const handlePointerDown = (e: React.PointerEvent) => {
    isDraggingRef.current = true;
    lastPointerRef.current = { x: e.clientX, y: e.clientY };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDraggingRef.current) return;
    const dx = e.clientX - lastPointerRef.current.x;
    const dy = e.clientY - lastPointerRef.current.y;
    lastPointerRef.current = { x: e.clientX, y: e.clientY };
    targetRotRef.current.yaw -= dx * 0.01;
    targetRotRef.current.pitch += dy * 0.008;
  };

  const handlePointerUp = () => {
    isDraggingRef.current = false;
  };

  const setPresetAngle = (yaw: number, pitch: number) => {
    setAutoRotate(false);
    targetRotRef.current = { yaw, pitch };
  };

  return (
    <div className="relative bg-white rounded-3xl p-4 sm:p-6 overflow-hidden border border-slate-200 shadow-sm">
      {/* TOP BAR: 3D ROTATABLE MODEL vs PURE-WHITE 90° PHOTO */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3 pb-3 border-b border-slate-100">
        <div className="inline-flex bg-slate-100 p-1 rounded-full">
          <button
            type="button"
            onClick={() => setViewMode('3D')}
            className={`px-4 py-1.5 rounded-full text-xs font-semibold transition flex items-center space-x-1.5 cursor-pointer ${
              viewMode === '3D' ? 'bg-slate-950 text-white shadow-sm' : 'text-slate-600 hover:text-slate-950'
            }`}
          >
            <RotateCw className="w-3.5 h-3.5" />
            <span>Mô hình 3D Xoay 360°</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('PHOTO')}
            className={`px-4 py-1.5 rounded-full text-xs font-semibold transition flex items-center space-x-1.5 cursor-pointer ${
              viewMode === 'PHOTO' ? 'bg-slate-950 text-white shadow-sm' : 'text-slate-600 hover:text-slate-950'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Ảnh Studio 90°</span>
          </button>
        </div>

        {viewMode === '3D' && (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <button
              type="button"
              onClick={() => setPresetAngle(0, 0.14)}
              className="px-2.5 py-1 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium cursor-pointer"
            >
              Ngang 90°
            </button>
            <button
              type="button"
              onClick={() => setPresetAngle(Math.PI * 0.5, 0.18)}
              className="px-2.5 py-1 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium cursor-pointer"
            >
              Đầu xe
            </button>
            <button
              type="button"
              onClick={() => setPresetAngle(-Math.PI * 0.5, 0.18)}
              className="px-2.5 py-1 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium cursor-pointer"
            >
              Đuôi xe
            </button>
            <button
              type="button"
              onClick={() => setPresetAngle(Math.PI * 0.25, 0.65)}
              className="px-2.5 py-1 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium cursor-pointer"
            >
              Từ trên
            </button>
          </div>
        )}
      </div>

      {/* VIEWPORT */}
      {viewMode === '3D' ? (
        <div
          ref={mountRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="w-full h-[360px] sm:h-[430px] bg-white rounded-2xl cursor-grab active:cursor-grabbing select-none touch-none"
        />
      ) : (
        <div className="w-full h-[360px] sm:h-[430px] bg-white rounded-2xl flex items-center justify-center p-4">
          <img
            src={selectedColor?.imageUrl || imageUrl}
            alt={vehicleName}
            className="max-h-full w-full object-contain"
          />
        </div>
      )}

      {/* BOTTOM STUDIO CONTROLS */}
      <div className="flex flex-wrap items-center justify-between gap-3 mt-3 pt-3 border-t border-slate-100 text-xs text-slate-500">
        <div className="flex items-center space-x-2">
          <RotateCw className="w-4 h-4 text-[#0066CC]" />
          <span>
            {viewMode === '3D'
              ? 'Kéo chuột theo mọi hướng để xoay 360° mô hình 3D • Đổi màu trực tiếp trên thân xe'
              : 'Ảnh chụp ngang trực diện 90° trên nền trắng tinh khiết'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {viewMode === '3D' && (
            <>
              <button
                type="button"
                onClick={() => (targetZoomRef.current = Math.max(3.8, targetZoomRef.current - 0.6))}
                className="p-2 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                title="Phóng to"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => (targetZoomRef.current = Math.min(7.5, targetZoomRef.current + 0.6))}
                className="p-2 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                title="Thu nhỏ"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setAutoRotate((p) => !p)}
                className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-full border transition cursor-pointer ${
                  autoRotate
                    ? 'bg-slate-950 border-slate-950 text-white'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {autoRotate ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                <span>{autoRotate ? 'Dừng xoay' : 'Tự xoay'}</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setLightsOn((prev) => !prev)}
            className={`flex items-center space-x-1.5 px-3.5 py-1.5 rounded-full border transition cursor-pointer ${
              lightsOn
                ? 'bg-[#0066CC] border-[#0066CC] text-white'
                : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Lightbulb className="w-3.5 h-3.5" />
            <span>{lightsOn ? 'Đèn LED: Bật' : 'Bật đèn LED'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
