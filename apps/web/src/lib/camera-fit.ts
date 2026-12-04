// Pure camera-fit math for the showroom stage. No three.js import on purpose:
// pages and tests can use it without pulling the WebGL bundle into their chunk.

export function fitDistance(radius: number, fovDeg: number, aspect: number, padding = 1.12): number {
  const halfVerticalFov = (fovDeg * Math.PI) / 360;
  const halfHorizontalFov = Math.atan(Math.tan(halfVerticalFov) * aspect);
  return (radius / Math.tan(halfHorizontalFov)) * padding;
}

export function fitProjectedDistance(
  horizontalRadius: number,
  verticalRadius: number,
  fovDeg: number,
  aspect: number,
  padding = 1.12,
): number {
  const halfVerticalFov = (fovDeg * Math.PI) / 360;
  const verticalDistance = (verticalRadius / Math.tan(halfVerticalFov)) * padding;
  return Math.max(fitDistance(horizontalRadius, fovDeg, aspect, padding), verticalDistance);
}

export function scaleForLength(targetLength: number): number {
  return targetLength / 4.5;
}
