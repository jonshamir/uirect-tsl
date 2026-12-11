import { Fn, abs, length, max, select, vec2, vec3 } from 'three/tsl'
import type { Vec2Node, Vec3Node, Vec4Node } from './types.ts'

const sdgRoundedBoxFn = Fn(([p, halfSize, radii]: [Vec2Node, Vec2Node, Vec4Node]) => {
  // Pick the corner's radius by quadrant. Radii are (tl, tr, br, bl), +y up.
  const right = p.x.greaterThan(0)
  const top = p.y.greaterThan(0)
  const r = select(top, select(right, radii.y, radii.x), select(right, radii.z, radii.w))
  const w = abs(p).sub(halfSize.sub(r))
  const s = vec2(select(p.x.lessThan(0), -1, 1), select(p.y.lessThan(0), -1, 1))
  const g = max(w.x, w.y)
  const q = max(w, 0)
  const l = length(q)
  const outside = g.greaterThan(0)
  const dist = select(outside, l.sub(r), g.sub(r))
  const grad = select(
    outside,
    q.div(max(l, 1e-6)),
    select(w.x.greaterThan(w.y), vec2(1, 0), vec2(0, 1)),
  ).mul(s)
  return vec3(dist, grad)
}).setLayout({
  name: 'uirectSdgRoundedBox',
  type: 'vec3',
  inputs: [
    { name: 'p', type: 'vec2' },
    { name: 'halfSize', type: 'vec2' },
    { name: 'radii', type: 'vec4' },
  ],
})

/**
 * Signed distance to a rounded box centred at the origin, and its unit gradient:
 * `vec3(d, ∂d/∂x, ∂d/∂y)`. `halfSize` and `radii` (tl, tr, br, bl; +y up) are in local
 * units. Radii larger than `min(halfSize)` are not clamped here; callers clamp.
 */
export function sdgRoundedBox(p: Vec2Node, halfSize: Vec2Node, radii: Vec4Node): Vec3Node {
  return sdgRoundedBoxFn(p, halfSize, radii) as Vec3Node
}
