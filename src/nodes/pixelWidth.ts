import { abs, dFdx, dFdy, dot } from 'three/tsl'
import type { FloatNode, Vec2Node } from './types.ts'

/**
 * One pixel's extent along an SDF's gradient, in the SDF's units, padded by 10 % as in
 * UIRect: `(|∂p/∂x · g| + |∂p/∂y · g|) · 1.1`, where `p` is the local position the SDF was
 * evaluated at and `g` its unit gradient.
 *
 * Where the SDF is smooth this equals UIRect's `fwidth(d) · 1.1`. Unlike `fwidth(d)`, it
 * stays right on the medial axis (where the gradient turns and `fwidth(d)` doubles) and
 * does not depend on fine versus coarse derivatives, so WebGPU and WebGL2 agree.
 *
 * Uses screen-space derivatives: call it before any branch (see docs/renderer-notes.md).
 */
export function sdfPixelWidth(p: Vec2Node, gradient: Vec2Node): FloatNode {
  const dx = dFdx(p) as Vec2Node
  const dy = dFdy(p) as Vec2Node
  return abs(dot(dx, gradient))
    .add(abs(dot(dy, gradient)))
    .mul(1.1) as FloatNode
}
