import {
  Fn,
  abs,
  dot,
  float,
  max,
  normalize,
  pow,
  reflect,
  saturate,
  select,
  vec3,
} from 'three/tsl'
import { smoothRamp } from './ramp.ts'
import { sdgRoundedBox } from './sdf.ts'
import type { FloatNode, Vec2Node, Vec3Node, Vec4Node } from './types.ts'

/**
 * Parallax depth of the bevel, in local units per unit of `bevelWidth`. Unity offsets by
 * `0.0005 × bevelWidth` in UV units, which grows with the rect; 0.2 matches it on a 200 × 200
 * rect and stays the same on any size.
 */
export const BEVEL_DEPTH = 0.2

/** The point the bevel shades at `p`, seen along `view` (unit, rect frame, toward the eye). */
export function bevelParallax(p: Vec2Node, view: Vec3Node, width: FloatNode): Vec2Node {
  // Push z off zero on its own side, as the inset shadow's parallax does.
  const zSafe = select(view.z.greaterThanEqual(0), max(view.z, 1e-4), view.z.min(-1e-4))
  return p.add(view.xy.mul(float(BEVEL_DEPTH).mul(width).div(zSafe))) as Vec2Node
}

const bevelFn = Fn(
  ([color, p, half, radii, outer, width, strength, view, light]: [
    Vec3Node,
    Vec2Node,
    Vec2Node,
    Vec4Node,
    FloatNode,
    FloatNode,
    FloatNode,
    Vec3Node,
    Vec3Node,
  ]) => {
    const sdg = sdgRoundedBox(bevelParallax(p, view, width), half, radii)
    const fade = smoothRamp(outer.sub(width), outer, sdg.x as FloatNode)
    const n = normalize(vec3(sdg.yz.mul(strength.mul(fade)), 1)) as Vec3Node
    const nl = dot(n, light)
    // Unity's view vector lives in its own frame (+z away from the viewer): mirror z.
    const unityView = vec3(view.xy, view.z.negate())
    const specular = pow(max(dot(unityView, reflect(light, n)), 0), 10)
    const s0 = nl.sub(light.z)
    const s1 = select(s0.lessThan(0), s0.mul(0.6), s0)
    const s = abs(s1).mul(0.1).add(0.5).add(specular.mul(0.2).mul(fade))
    const shaded = saturate(s.mul(2).sub(1).mul(strength).add(color))
    return select(width.greaterThan(0).and(strength.greaterThan(0)), shaded, color)
  },
).setLayout({
  name: 'uirectBevel',
  type: 'vec3',
  inputs: [
    { name: 'color', type: 'vec3' },
    { name: 'p', type: 'vec2' },
    { name: 'halfSize', type: 'vec2' },
    { name: 'radii', type: 'vec4' },
    { name: 'outer', type: 'float' },
    { name: 'width', type: 'float' },
    { name: 'strength', type: 'float' },
    { name: 'view', type: 'vec3' },
    { name: 'light', type: 'vec3' },
  ],
})

/**
 * UIRect's bevel, in three's frame (+z toward the viewer). Shades the sRGB colour `color` of a
 * fill at local `p`: an SDF-gradient normal faded in over `width` inside the outer edge `outer`,
 * lit by `light` (rect frame) with Unity's diffuse and specular terms. `view` is the unit
 * vertex-to-eye vector in the rect's frame. With no width or no strength, returns `color`.
 * Takes no derivatives.
 */
export function bevel(
  color: Vec3Node,
  p: Vec2Node,
  half: Vec2Node,
  radii: Vec4Node,
  outer: FloatNode,
  width: FloatNode,
  strength: FloatNode,
  view: Vec3Node,
  light: Vec3Node,
): Vec3Node {
  return bevelFn(color, p, half, radii, outer, width, strength, view, light) as Vec3Node
}
