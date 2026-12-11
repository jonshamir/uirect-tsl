// CPU twin of src/nodes/clip.ts. Keep the two in step: tests/gpu/nodes compares them.
import { sdgRoundedBox, type Vec2, type Vec4 } from './sdf.ts'

/**
 * Coverage of a mask-local point by a rounded-rect mask: 1 inside, 0 outside, with a ramp one
 * pixel wide centred on the edge (0.5 on it), as UIRect's `roundedClipCoverage`. `radii` are
 * (tl, tr, br, bl), already clamped to the half size.
 */
export function roundedClipCoverage(
  local: Vec2,
  halfSize: Vec2,
  radii: Vec4,
  pixelWidth: number,
): number {
  const d = sdgRoundedBox(local, halfSize, radii)[0]
  return Math.min(1, Math.max(0, 0.5 - d / Math.max(pixelWidth, 1e-6)))
}
