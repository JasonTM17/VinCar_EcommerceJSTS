// Camera presets shared by the 3D turntable. This module must stay free of
// any `three` import so client components can import it without pulling the
// three.js bundle into their chunk (Vehicle3DCanvas is loaded via next/dynamic).
// Exterior `position` values are unit directions from `target`; camera distance
// is derived per model and viewport aspect in Vehicle3DCanvas. Absolute
// presets are already model-space camera positions (used for the cabin peek).

export type CameraPresetId = "hero34" | "side" | "front" | "rear" | "top" | "cabin";

export const CAMERA_PRESETS: ReadonlyArray<{
  id: CameraPresetId;
  label: string;
  position: [number, number, number];
  target: [number, number, number];
  absolute?: boolean;
}> = [
  { id: "hero34", label: "Góc 3/4", position: [0.7072, 0.2113, 0.6747], target: [0, 0.55, 0] },
  { id: "side", label: "Ngang xe", position: [0.0084, 0.1003, 0.9949], target: [0, 0.55, 0] },
  { id: "front", label: "Đầu xe", position: [0.9897, 0.1427, 0.0089], target: [0, 0.55, 0] },
  { id: "rear", label: "Đuôi xe", position: [-0.9871, 0.1601, 0.0089], target: [0, 0.55, 0] },
  { id: "top", label: "Từ trên", position: [0.2883, 0.8475, 0.4456], target: [0, 0.35, 0] },
  { id: "cabin", label: "Khoang lái", position: [0.1, 1.05, 0], target: [1.55, 0.98, 0], absolute: true },
];
