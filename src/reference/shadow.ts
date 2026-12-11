// CPU twin of src/nodes/shadow.ts. Keep the two in step: tests/gpu/nodes compares them.
// Port of UIRect's BlurredRect.cginc (after Evan Wallace's "Fast Rounded Rectangle Shadows",
// extended there for per-corner radii and stratum-weighted samples), in local units.
import { sdgRoundedBox, type Vec2, type Vec4 } from './sdf.ts'

const SQRT_HALF = 0.70710678
/** 1 / (Φ(3) − Φ(−3)): renormalises the ±3σ truncated integral so the mask reaches 1. */
const INV_MASS_3SIGMA = 1.0027099
/** Smallest σ used in a division; σ = 0 (a zero pixel width) must not give NaN. */
export const MIN_SIGMA = 1e-6

/** Abramowitz–Stegun 7.1.27 approximation of the error function (|error| < 5e-4). */
export function erf(x: number): number {
  const s = Math.sign(x)
  const a = Math.abs(x)
  let t = 1 + (0.278393 + (0.230389 + 0.078108 * (a * a)) * a) * a
  t *= t
  return s - s / (t * t)
}

const smoothstep = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)))
  return t * t * (3 - 2 * t)
}

/**
 * Blurred mask of one horizontal slice at height `y` of the box. `lr` holds the (left, right)
 * corner radii for the slice's half of the box, so differing corners stay seam-free.
 * `k = √½ / σ`.
 */
export function roundedBoxShadowX(
  x: number,
  y: number,
  k: number,
  lr: Vec2,
  halfSize: Vec2,
): number {
  const dl = Math.min(halfSize[1] - lr[0] - Math.abs(y), 0)
  const dr = Math.min(halfSize[1] - lr[1] - Math.abs(y), 0)
  const curvedL = halfSize[0] - lr[0] + Math.sqrt(Math.max(0, lr[0] * lr[0] - dl * dl))
  const curvedR = halfSize[0] - lr[1] + Math.sqrt(Math.max(0, lr[1] * lr[1] - dr * dr))
  const lo = 0.5 + 0.5 * erf((x - curvedR) * k)
  const hi = 0.5 + 0.5 * erf((x + curvedL) * k)
  return hi - lo
}

/**
 * Blurred mask of a rounded box: four strata across ±3σ in y, each slice weighted by the exact
 * Gaussian mass of its stratum. `radii` must already be clamped to `[0, min(halfSize)]`.
 */
export function roundedBoxShadow(p: Vec2, halfSize: Vec2, sigma: number, radii: Vec4): number {
  const low = p[1] - halfSize[1]
  const high = p[1] + halfSize[1]
  const start = Math.min(Math.max(-3 * sigma, low), high)
  const end = Math.min(Math.max(3 * sigma, low), high)
  const k = SQRT_HALF / Math.max(sigma, MIN_SIGMA)
  const step = (end - start) * 0.25
  let value = 0
  for (let i = 0; i < 4; i++) {
    const b0 = start + step * i
    const b1 = i === 3 ? end : b0 + step
    const weight = 0.5 * erf(b1 * k) - 0.5 * erf(b0 * k)
    const y = p[1] - (b0 + step * 0.5)
    // Top corners shape the upper half of the box, bottom corners the lower.
    const lr: Vec2 = y > 0 ? [radii[0], radii[1]] : [radii[3], radii[2]]
    value += roundedBoxShadowX(p[0], y, k, lr, halfSize) * weight
  }
  return value * INV_MASS_3SIGMA
}

/**
 * Gaussian-blurred coverage of a rounded box, in [0, 1]. Beyond ±3σ of the edge it is exactly
 * 0 or 1. Near the edge it uses the SDF/erf profile, which is exact for straight edges, and
 * hands off to {@link roundedBoxShadow} as σ grows relative to the corner radius (the sliced
 * integral bands at corners when σ is small). `radii` must be clamped to `[0, min(halfSize)]`.
 */
export function blurredRoundedBoxCoverage(
  p: Vec2,
  halfSize: Vec2,
  sigma: number,
  radii: Vec4,
): number {
  const d = sdgRoundedBox(p, halfSize, radii)[0]
  if (Math.abs(d) > 3 * sigma) return d > 0 ? 0 : 1
  let mask = 0.5 - 0.5 * erf(d * (SQRT_HALF / Math.max(sigma, MIN_SIGMA)))
  const side = p[0] > 0 ? [radii[1], radii[2]] : [radii[0], radii[3]]
  const quadrantRadius = p[1] > 0 ? side[0]! : side[1]!
  const t = smoothstep(0.0625, 0.125, sigma / Math.max(quadrantRadius, 0.0001))
  if (t > 0) mask += (roundedBoxShadow(p, halfSize, sigma, radii) - mask) * t
  return mask
}
