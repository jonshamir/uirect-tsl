// CPU twin of src/nodes/bevel.ts. Keep the two in step: tests/gpu/nodes compares them.
import { smoothRamp } from './ramp.ts'
import { sdgRoundedBox, type Vec2, type Vec3, type Vec4 } from './sdf.ts'

/** Linear-search steps from the plateau down to the base plane. */
export const BEVEL_SEARCH_STEPS = 8
/** False-position steps refining the bracket the linear search finds. */
export const BEVEL_REFINE_STEPS = 3

/**
 * Height of the bevel at depth `u` inside its outer edge (`u = outer − d`): the integral of
 * the shading normal's slope, `strength × smoothRamp`, so lighting and parallax describe one
 * surface. 0 at the rim and outside, `strength × width / 2` on the plateau.
 */
export function bevelHeight(u: number, width: number, strength: number): number {
  const w = Math.max(width, 1e-6)
  const x = Math.min(Math.max(u / w, 0), 1)
  return strength * w * (x - x * x * x + 0.5 * x * x * x * x)
}

/**
 * The point the bevel shades at `p`, seen along `view` (unit, rect frame, toward the eye):
 * where the view ray first meets the bevel's height field ({@link bevelHeight}). The rim stays
 * on the edge, the plateau shifts by its height and the far rim foreshortens or hides. A view
 * from behind mirrors the front.
 */
export function bevelParallax(
  p: Vec2,
  view: Vec3,
  half: Vec2,
  radii: Vec4,
  outer: number,
  width: number,
  strength: number,
): Vec2 {
  const H = 0.5 * strength * Math.max(width, 1e-6)
  const vz = Math.max(Math.abs(view[2]), 1e-4)
  const tx = view[0] / vz
  const ty = view[1] / vz
  // Signed gap between the surface and the ray at height z: ≥ 0 once the ray is under it.
  const gap = (z: number) =>
    bevelHeight(
      outer - sdgRoundedBox([p[0] + tx * z, p[1] + ty * z], half, radii)[0],
      width,
      strength,
    ) - z

  let found = false
  let zHit = 0
  let fHit = 0
  let zMiss = H
  let fMiss = 0
  for (let i = 0; i <= BEVEL_SEARCH_STEPS; i++) {
    const z = H * (1 - i / BEVEL_SEARCH_STEPS)
    const f = gap(z)
    const hit: boolean = !found && f >= 0
    if (hit) {
      zHit = z
      fHit = f
    } else if (!found) {
      zMiss = z
      fMiss = f
    }
    found ||= hit
  }
  // A hit on the first step has no miss above it: fMiss = 0 there and the bracket is empty.
  const secant = () => {
    const denom = fHit - fMiss
    return denom > 1e-12 ? zHit - (fHit * (zHit - zMiss)) / denom : zHit
  }
  for (let k = 0; k < BEVEL_REFINE_STEPS; k++) {
    const z = secant()
    const f = gap(z)
    if (f >= 0) {
      zHit = z
      fHit = f
    } else {
      zMiss = z
      fMiss = f
    }
  }
  const z = secant()
  return [p[0] + tx * z, p[1] + ty * z]
}

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const saturate = (v: number) => Math.min(Math.max(v, 0), 1)

/**
 * UIRect's bevel, in three's frame (+z toward the viewer). Shades the sRGB colour `color` of a
 * fill at local `p`: an SDF-gradient normal faded in over `width` inside the outer edge `outer`,
 * lit by `light` (rect frame) with Unity's diffuse and specular terms, at the point where the
 * view ray meets the bevel's height field. `view` is the unit vertex-to-eye vector in the
 * rect's frame. With no width or no strength, returns `color`.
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
  const sdg = sdgRoundedBox(
    bevelParallax(p, view, half, radii, outer, width, strength),
    half,
    radii,
  )
  const fade = smoothRamp(outer - width, outer, sdg[0])
  const gx = sdg[1] * strength * fade
  const gy = sdg[2] * strength * fade
  const l = Math.hypot(gx, gy, 1)
  const n: Vec3 = [gx / l, gy / l, 1 / l]
  const nl = dot(n, light)
  // Phong: the light's mirror direction about n, against the eye. A view from behind sees the
  // front mirrored, as the parallax does.
  const r: Vec3 = [2 * nl * n[0] - light[0], 2 * nl * n[1] - light[1], 2 * nl * n[2] - light[2]]
  const specular = Math.pow(
    Math.max(view[0] * r[0] + view[1] * r[1] + Math.abs(view[2]) * r[2], 0),
    10,
  )
  // Diffuse relative to the flat face, signed: edges facing the light brighten, edges facing
  // away darken (softened by 0.6, standing in for ambient fill).
  let s = nl - light[2]
  s = s < 0 ? s * 0.6 : s
  s = s * 0.1 + 0.5 + specular * 0.2 * fade
  const k = (s * 2 - 1) * strength
  return [saturate(k + color[0]), saturate(k + color[1]), saturate(k + color[2])]
}
