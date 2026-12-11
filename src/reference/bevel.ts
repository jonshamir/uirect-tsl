// CPU twin of src/nodes/bevel.ts. Keep the two in step: tests/gpu/nodes compares them.
import { smoothRamp } from './ramp.ts'
import { sdgRoundedBox, type Vec2, type Vec3, type Vec4 } from './sdf.ts'

/**
 * Parallax depth of the bevel, in local units per unit of `bevelWidth`. Unity offsets by
 * `0.0005 × bevelWidth` in UV units, which grows with the rect; 0.2 matches it on a 200 × 200
 * rect and stays the same on any size.
 */
export const BEVEL_DEPTH = 0.2

/** Pushes `z` off zero on its own side, as the inset shadow's parallax does. */
const zSafe = (z: number) => (z >= 0 ? Math.max(z, 1e-4) : Math.min(z, -1e-4))

/** The point the bevel shades at `p`, seen along `view` (unit, rect frame, toward the eye). */
export function bevelParallax(p: Vec2, view: Vec3, width: number): Vec2 {
  const k = (BEVEL_DEPTH * width) / zSafe(view[2])
  return [p[0] + view[0] * k, p[1] + view[1] * k]
}

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const saturate = (v: number) => Math.min(Math.max(v, 0), 1)

/**
 * UIRect's bevel, in three's frame (+z toward the viewer). Shades the sRGB colour `color` of a
 * fill at local `p`: an SDF-gradient normal faded in over `width` inside the outer edge `outer`,
 * lit by `light` (rect frame) with Unity's diffuse and specular terms. `view` is the unit
 * vertex-to-eye vector in the rect's frame. With no width or no strength, returns `color`.
 */
export function bevel(
  color: Vec3,
  p: Vec2,
  half: Vec2,
  radii: Vec4,
  outer: number,
  width: number,
  strength: number,
  view: Vec3,
  light: Vec3,
): Vec3 {
  if (!(width > 0 && strength > 0)) return color
  const sdg = sdgRoundedBox(bevelParallax(p, view, width), half, radii)
  const fade = smoothRamp(outer - width, outer, sdg[0])
  const gx = sdg[1] * strength * fade
  const gy = sdg[2] * strength * fade
  const l = Math.hypot(gx, gy, 1)
  const n: Vec3 = [gx / l, gy / l, 1 / l]
  const nl = dot(n, light)
  const r: Vec3 = [light[0] - 2 * nl * n[0], light[1] - 2 * nl * n[1], light[2] - 2 * nl * n[2]]
  // Unity's view vector lives in its own frame (+z away from the viewer): mirror z.
  const specular = Math.pow(Math.max(view[0] * r[0] + view[1] * r[1] - view[2] * r[2], 0), 10)
  let s = nl - light[2]
  s = s < 0 ? s * 0.6 : s
  s = Math.abs(s) * 0.1 + 0.5 + specular * 0.2 * fade
  const k = (s * 2 - 1) * strength
  return [saturate(k + color[0]), saturate(k + color[1]), saturate(k + color[2])]
}
