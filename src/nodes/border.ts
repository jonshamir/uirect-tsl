import { Fn, max, mix, vec2 } from 'three/tsl'
import { smoothRamp } from './ramp.ts'
import type { FloatNode, Vec2Node } from './types.ts'

const borderFn = Fn(
  ([dist, pixelWidth, width, align]: [FloatNode, FloatNode, FloatNode, FloatNode]) => {
    const w = max(width, pixelWidth)
    const ratio = width.div(max(w, 1e-6))
    const outer = ratio.mul(w).mul(align)
    const inner = mix(w.negate(), w.negate().mul(align.oneMinus()), ratio)
    // Rises over one pixel up to the inner iso-line. Written with increasing edges so that a
    // zero pixel width is a step in the right direction (equal edges step upward).
    const alpha = ratio.mul(smoothRamp(inner.sub(pixelWidth), inner, dist))
    return vec2(outer, alpha)
  },
).setLayout({
  name: 'uirectBorder',
  type: 'vec2',
  inputs: [
    { name: 'dist', type: 'float' },
    { name: 'pixelWidth', type: 'float' },
    { name: 'width', type: 'float' },
    { name: 'align', type: 'float' },
  ],
})

/**
 * A border band on a shape's SDF. Returns `vec2(outerDist, alpha)`: the iso-line the
 * shape's edge antialiasing should use (the border's outer edge), and the border's coverage
 * at `dist`, excluding the border colour's own alpha. `align` is 0 inside, 0.5 middle,
 * 1 outside. A border thinner than a pixel is drawn one pixel wide and faded by
 * `width / pixelWidth`, as in UIRect.
 */
export function border(
  dist: FloatNode,
  pixelWidth: FloatNode,
  width: FloatNode,
  align: FloatNode,
): Vec2Node {
  return borderFn(dist, pixelWidth, width, align) as Vec2Node
}
