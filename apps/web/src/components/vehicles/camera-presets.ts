// Camera presets shared by the 3D turntable. This module must stay free of
// any `three` import so client components can import it without pulling the
// three.js bundle into their chunk (Vehicle3DCanvas is loaded via next/dynamic).

export type CameraPresetId = "hero34" | "side" | "front" | "rear" | "top";

export const CAMERA_PRESETS: ReadonlyArray<{
  id: CameraPresetId;
  label: string;
  position: [number, number, number];
  target: [number, number, number];
}> = [
  { id: "hero34", label: "Góc 3/4", position: [4.35, 1.85, 4.15], target: [0, 0.55, 0] },
  { id: "side", label: "Ngang xe", position: [0.05, 1.15, 5.95], target: [0, 0.55, 0] },
  { id: "front", label: "Đầu xe", position: [5.55, 1.35, 0.05], target: [0, 0.55, 0] },
  { id: "rear", label: "Đuôi xe", position: [-5.55, 1.45, 0.05], target: [0, 0.55, 0] },
  { id: "top", label: "Từ trên", position: [1.65, 5.2, 2.55], target: [0, 0.35, 0] },
];
