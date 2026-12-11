import { Fn, clamp, float, max } from 'three/tsl'
import { sdgRoundedBox } from './sdf.ts'
import type { FloatNode, Vec2Node, Vec4Node } from './types.ts'

const roundedClipCoverageFn = Fn(
  ([local, halfSize, radii, pixelWidth]: [Vec2Node, Vec2Node, Vec4Node, FloatNode]) => {
    const d = sdgRoundedBox(local, halfSize, radii).x
    return clamp(float(0.5).sub(d.div(max(pixelWidth, 1e-6))), 0, 1)
  },
).setLayout({
  name: 'uirectRoundedClipCoverage',
  type: 'float',
  inputs: [
    { name: 'local', type: 'vec2' },
    { name: 'halfSize', type: 'vec2' },
    { name: 'radii', type: 'vec4' },
    { name: 'pixelWidth', type: 'float' },
  ],
})

/**
 * Coverage of a mask-local point by a rounded-rect mask: 1 inside, 0 outside, with a ramp one
 * pixel wide centred on the edge (0.5 on it), as UIRect's `roundedClipCoverage`. `radii` are
 * (tl, tr, br, bl), already clamped to the half size. Takes no derivatives: pass a pixel width
 * computed before any branch, e.g. `sdfPixelWidth(local, gradient)`.
 */
export function roundedClipCoverage(
  local: Vec2Node,
  halfSize: Vec2Node,
  radii: Vec4Node,
  pixelWidth: FloatNode,
): FloatNode {
  return roundedClipCoverageFn(local, halfSize, radii, pixelWidth) as FloatNode
}
