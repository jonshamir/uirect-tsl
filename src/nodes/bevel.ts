import {
  Fn,
  abs,
  bool,
  clamp,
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

/** Linear-search steps from the plateau down to the base plane. */
export const BEVEL_SEARCH_STEPS = 8
/** False-position steps refining the bracket the linear search finds. */
export const BEVEL_REFINE_STEPS = 3

const bevelHeightFn = Fn(([u, width, strength]: [FloatNode, FloatNode, FloatNode]) => {
  const w = max(width, 1e-6)
  const x = clamp(u.div(w), 0, 1)
  const x3 = x.mul(x).mul(x)
  return strength.mul(w).mul(x.sub(x3).add(x3.mul(x).mul(0.5)))
}).setLayout({
  name: 'uirectBevelHeight',
  type: 'float',
  inputs: [
    { name: 'u', type: 'float' },
    { name: 'width', type: 'float' },
    { name: 'strength', type: 'float' },
  ],
})

/**
 * Height of the bevel at depth `u` inside its outer edge (`u = outer − d`): the integral of
 * the shading normal's slope, `strength × smoothRamp`, so lighting and parallax describe one
 * surface. 0 at the rim and outside, `strength × width / 2` on the plateau.
 */
export function bevelHeight(u: FloatNode, width: FloatNode, strength: FloatNode): FloatNode {
  return bevelHeightFn(u, width, strength) as FloatNode
}

// Signed gap between the bevel's surface and the view ray at height z: ≥ 0 once under it.
const bevelGapFn = Fn(
  ([p, t, z, half, radii, outer, width, strength]: [
    Vec2Node,
    Vec2Node,
    FloatNode,
    Vec2Node,
    Vec4Node,
    FloatNode,
    FloatNode,
    FloatNode,
  ]) => {
    const d = sdgRoundedBox(p.add(t.mul(z)) as Vec2Node, half, radii).x as FloatNode
    return bevelHeight(outer.sub(d), width, strength).sub(z)
  },
).setLayout({
  name: 'uirectBevelGap',
  type: 'float',
  inputs: [
    { name: 'p', type: 'vec2' },
    { name: 't', type: 'vec2' },
    { name: 'z', type: 'float' },
    { name: 'halfSize', type: 'vec2' },
    { name: 'radii', type: 'vec4' },
    { name: 'outer', type: 'float' },
    { name: 'width', type: 'float' },
    { name: 'strength', type: 'float' },
  ],
})

const bevelParallaxFn = Fn(
  ([p, view, half, radii, outer, width, strength]: [
    Vec2Node,
    Vec3Node,
    Vec2Node,
    Vec4Node,
    FloatNode,
    FloatNode,
    FloatNode,
  ]) => {
    const H = float(0.5).mul(strength).mul(max(width, 1e-6)).toVar('H')
    const t = view.xy.div(max(abs(view.z), 1e-4)).toVar('t') as unknown as Vec2Node
    const gap = (z: FloatNode) =>
      bevelGapFn(p, t, z, half, radii, outer, width, strength) as FloatNode

    const found = bool(false).toVar('found')
    const zHit = float(0).toVar('zHit')
    const fHit = float(0).toVar('fHit')
    const zMiss = float(H).toVar('zMiss')
    const fMiss = float(0).toVar('fMiss')
    for (let i = 0; i <= BEVEL_SEARCH_STEPS; i++) {
      const z = H.mul(1 - i / BEVEL_SEARCH_STEPS).toVar() as unknown as FloatNode
      const f = gap(z).toVar() as unknown as FloatNode
      const hit = found.not().and(f.greaterThanEqual(0)).toVar()
      const miss = found.not().and(hit.not())
      zHit.assign(select(hit, z, zHit))
      fHit.assign(select(hit, f, fHit))
      zMiss.assign(select(miss, z, zMiss))
      fMiss.assign(select(miss, f, fMiss))
      found.assign(found.or(hit))
    }
    // A hit on the first step has no miss above it: fMiss = 0 there and the bracket is empty.
    const secant = () => {
      const denom = fHit.sub(fMiss)
      const safe = max(denom, 1e-12)
      return select(
        denom.greaterThan(1e-12),
        zHit.sub(fHit.mul(zHit.sub(zMiss)).div(safe)),
        zHit,
      ) as FloatNode
    }
    for (let k = 0; k < BEVEL_REFINE_STEPS; k++) {
      const z = secant().toVar() as unknown as FloatNode
      const f = gap(z).toVar() as unknown as FloatNode
      const under = f.greaterThanEqual(0).toVar()
      zHit.assign(select(under, z, zHit))
      fHit.assign(select(under, f, fHit))
      zMiss.assign(select(under, zMiss, z))
      fMiss.assign(select(under, fMiss, f))
    }
    return p.add(t.mul(secant()))
  },
).setLayout({
  name: 'uirectBevelParallax',
  type: 'vec2',
  inputs: [
    { name: 'p', type: 'vec2' },
    { name: 'view', type: 'vec3' },
    { name: 'halfSize', type: 'vec2' },
    { name: 'radii', type: 'vec4' },
    { name: 'outer', type: 'float' },
    { name: 'width', type: 'float' },
    { name: 'strength', type: 'float' },
  ],
})

/**
 * The point the bevel shades at `p`, seen along `view` (unit, rect frame, toward the eye):
 * where the view ray first meets the bevel's height field ({@link bevelHeight}). The rim stays
 * on the edge, the plateau shifts by its height and the far rim foreshortens or hides. A view
 * from behind mirrors the front. Takes no derivatives.
 */
export function bevelParallax(
  p: Vec2Node,
  view: Vec3Node,
  half: Vec2Node,
  radii: Vec4Node,
  outer: FloatNode,
  width: FloatNode,
  strength: FloatNode,
): Vec2Node {
  return bevelParallaxFn(p, view, half, radii, outer, width, strength) as Vec2Node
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
    const sdg = sdgRoundedBox(
      bevelParallax(p, view, half, radii, outer, width, strength),
      half,
      radii,
    )
    const fade = smoothRamp(outer.sub(width), outer, sdg.x as FloatNode)
    const n = normalize(vec3(sdg.yz.mul(strength.mul(fade)), 1)) as Vec3Node
    const nl = dot(n, light)
    // Phong: the light's mirror direction about n (reflect takes the incident ray, −light),
    // against the eye. A view from behind sees the front mirrored, as the parallax does.
    const eye = vec3(view.xy, abs(view.z))
    const specular = pow(max(dot(eye, reflect(light.negate(), n)), 0), 10)
    // Diffuse relative to the flat face, signed: edges facing the light brighten, edges facing
    // away darken (softened by 0.6, standing in for ambient fill).
    const s0 = nl.sub(light.z)
    const s1 = select(s0.lessThan(0), s0.mul(0.6), s0)
    const s = s1.mul(0.1).add(0.5).add(specular.mul(0.2).mul(fade))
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
 * lit by `light` (rect frame) with Unity's diffuse and specular terms, at the point where the
 * view ray meets the bevel's height field. `view` is the unit vertex-to-eye vector in the
 * rect's frame. With no width or no strength, returns `color`. Takes no derivatives.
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
