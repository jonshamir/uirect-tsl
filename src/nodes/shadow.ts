// Port of UIRect's BlurredRect.cginc (after Evan Wallace's "Fast Rounded Rectangle Shadows",
// extended there for per-corner radii and stratum-weighted samples), in local units.
// CPU twin: src/reference/shadow.ts.
import type { Node } from 'three/webgpu'
import {
  Fn,
  If,
  abs,
  float,
  max,
  min,
  mix,
  select,
  sign,
  smoothstep,
  sqrt,
  vec2,
  vec4,
} from 'three/tsl'
import { sdgRoundedBox } from './sdf.ts'
import type { FloatNode, Vec2Node, Vec4Node } from './types.ts'

const SQRT_HALF = 0.70710678
/** 1 / (Φ(3) − Φ(−3)): renormalises the ±3σ truncated integral so the mask reaches 1. */
const INV_MASS_3SIGMA = 1.0027099
/** Smallest σ used in a division; σ = 0 (a zero pixel width) must not give NaN. */
const MIN_SIGMA = 1e-6

/**
 * Abramowitz–Stegun 7.1.27 approximation of the error function (|error| < 5e-4), for a
 * float or vector node, component-wise.
 */
export function erf<T extends Node>(x: T): T {
  const xn = x as unknown as FloatNode
  const s = sign(xn)
  const a = abs(xn)
  const t = a.mul(a).mul(0.078108).add(0.230389).mul(a).add(0.278393).mul(a).add(1)
  const t2 = t.mul(t)
  return s.sub(s.div(t2.mul(t2))) as unknown as T
}

const roundedBoxShadowXFn = Fn(
  ([x, y, k, lr, halfSize]: [FloatNode, FloatNode, FloatNode, Vec2Node, Vec2Node]) => {
    const delta = min(halfSize.y.sub(lr).sub(abs(y)), 0)
    const curved = halfSize.x.sub(lr).add(sqrt(max(lr.mul(lr).sub(delta.mul(delta)), 0)))
    const integral = erf(vec2(x.sub(curved.y), x.add(curved.x)).mul(k))
      .mul(0.5)
      .add(0.5)
    return integral.y.sub(integral.x)
  },
).setLayout({
  name: 'uirectRoundedBoxShadowX',
  type: 'float',
  inputs: [
    { name: 'x', type: 'float' },
    { name: 'y', type: 'float' },
    { name: 'k', type: 'float' },
    { name: 'lr', type: 'vec2' },
    { name: 'halfSize', type: 'vec2' },
  ],
})

const roundedBoxShadowFn = Fn(
  ([p, halfSize, sigma, radii]: [Vec2Node, Vec2Node, FloatNode, Vec4Node]) => {
    const low = p.y.sub(halfSize.y)
    const high = p.y.add(halfSize.y)
    const start = min(max(sigma.mul(-3), low), high)
    const end = min(max(sigma.mul(3), low), high)
    const k = float(SQRT_HALF).div(max(sigma, MIN_SIGMA))
    const step = end.sub(start).mul(0.25)
    const bounds = vec4(start, start.add(step), start.add(step.mul(2)), start.add(step.mul(3)))
    const cdfLo = erf(bounds.mul(k)).mul(0.5).add(0.5)
    const cdfHi = vec4(cdfLo.yzw, erf(end.mul(k)).mul(0.5).add(0.5))
    const weights = cdfHi.sub(cdfLo)
    const centres = bounds.add(step.mul(0.5))
    let value: FloatNode = float(0)
    for (const c of ['x', 'y', 'z', 'w'] as const) {
      const y = p.y.sub(centres[c])
      // Top corners shape the upper half of the box, bottom corners the lower.
      const lr = select(y.greaterThan(0), radii.xy, radii.wz)
      value = value.add(roundedBoxShadowXFn(p.x, y, k, lr, halfSize).mul(weights[c]))
    }
    return value.mul(INV_MASS_3SIGMA)
  },
).setLayout({
  name: 'uirectRoundedBoxShadow',
  type: 'float',
  inputs: [
    { name: 'p', type: 'vec2' },
    { name: 'halfSize', type: 'vec2' },
    { name: 'sigma', type: 'float' },
    { name: 'radii', type: 'vec4' },
  ],
})

const blurredRoundedBoxCoverageFn = Fn(
  ([p, halfSize, sigma, radii]: [Vec2Node, Vec2Node, FloatNode, Vec4Node]) => {
    const d = sdgRoundedBox(p, halfSize, radii).x.toVar('uirect_shadowDist')
    const result = float(0).toVar()
    If(abs(d).greaterThan(sigma.mul(3)), () => {
      // Beyond ±3σ the Gaussian has no support.
      result.assign(select(d.greaterThan(0), float(0), float(1)))
    }).Else(() => {
      const mask = float(0.5)
        .sub(erf(d.mul(float(SQRT_HALF).div(max(sigma, MIN_SIGMA)))).mul(0.5))
        .toVar()
      const side = select(p.x.greaterThan(0), radii.yz, radii.xw)
      const quadrantRadius = select(p.y.greaterThan(0), side.x, side.y)
      // Forward edges, so smoothstep is well defined here.
      const t = smoothstep(0.0625, 0.125, sigma.div(max(quadrantRadius, 0.0001)))
      If(t.greaterThan(0), () => {
        mask.assign(mix(mask, roundedBoxShadowFn(p, halfSize, sigma, radii), t))
      })
      result.assign(mask)
    })
    return result
  },
).setLayout({
  name: 'uirectBlurredRoundedBoxCoverage',
  type: 'float',
  inputs: [
    { name: 'p', type: 'vec2' },
    { name: 'halfSize', type: 'vec2' },
    { name: 'sigma', type: 'float' },
    { name: 'radii', type: 'vec4' },
  ],
})

/**
 * Blurred mask of a rounded box: four strata across ±3σ in y, each slice weighted by the exact
 * Gaussian mass of its stratum. Radii (tl, tr, br, bl; +y up) must already be clamped to
 * `[0, min(halfSize)]`.
 */
export function roundedBoxShadow(
  p: Vec2Node,
  halfSize: Vec2Node,
  sigma: FloatNode,
  radii: Vec4Node,
): FloatNode {
  return roundedBoxShadowFn(p, halfSize, sigma, radii) as FloatNode
}

/**
 * Gaussian-blurred coverage of a rounded box, in [0, 1]: the SDF/erf profile near the edge,
 * handing off to {@link roundedBoxShadow} as σ grows relative to the corner radius, and exactly
 * 0 or 1 beyond ±3σ. Radii must be clamped to `[0, min(halfSize)]`. Uses no derivatives, so it
 * is safe inside branches.
 */
export function blurredRoundedBoxCoverage(
  p: Vec2Node,
  halfSize: Vec2Node,
  sigma: FloatNode,
  radii: Vec4Node,
): FloatNode {
  return blurredRoundedBoxCoverageFn(p, halfSize, sigma, radii) as FloatNode
}
