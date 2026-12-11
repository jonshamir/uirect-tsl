import { Fn, float, max, pow, select, vec3, vec4 } from 'three/tsl'
import type { FloatNode, Vec3Node, Vec4Node } from './types.ts'

const overFn = Fn(([base, top]: [Vec4Node, Vec4Node]) => {
  const a = top.w.add(top.w.oneMinus().mul(base.w))
  const rgb = top.xyz.mul(top.w).add(base.xyz.mul(base.w).mul(top.w.oneMinus())).div(max(a, 1e-6))
  return select(a.greaterThan(0), vec4(rgb, a), vec4(0))
}).setLayout({
  name: 'uirectOver',
  type: 'vec4',
  inputs: [
    { name: 'base', type: 'vec4' },
    { name: 'top', type: 'vec4' },
  ],
})

/** Straight-alpha source-over: `top` over `base`. Fully transparent results are vec4(0). */
export function over(base: Vec4Node, top: Vec4Node): Vec4Node {
  return overFn(base, top) as Vec4Node
}

// Exact piecewise sRGB curves (IEC 61966-2-1), per channel with select. three's own TSL
// sRGBTransferOETF approximates 1/2.4 as 0.41666 and picks branches with mix().
const encodeFn = Fn(([c]: [FloatNode]) => {
  const x = max(c, 0)
  return select(
    x.lessThanEqual(0.0031308),
    x.mul(12.92),
    pow(x, float(1 / 2.4))
      .mul(1.055)
      .sub(0.055),
  )
}).setLayout({ name: 'uirectLinearToSrgb', type: 'float', inputs: [{ name: 'c', type: 'float' }] })

const decodeFn = Fn(([c]: [FloatNode]) => {
  const x = max(c, 0)
  return select(x.lessThanEqual(0.04045), x.div(12.92), pow(x.add(0.055).div(1.055), float(2.4)))
}).setLayout({ name: 'uirectSrgbToLinear', type: 'float', inputs: [{ name: 'c', type: 'float' }] })

const perChannel = (fn: typeof encodeFn, rgb: Vec3Node): Vec3Node =>
  vec3(fn(rgb.x), fn(rgb.y), fn(rgb.z)) as Vec3Node

/** Linear → sRGB-encoded, exact piecewise curve. Negative input clamps to 0. */
export function linearToSrgb(rgb: Vec3Node): Vec3Node {
  return perChannel(encodeFn, rgb)
}

/** sRGB-encoded → linear, exact piecewise curve. Negative input clamps to 0. */
export function srgbToLinear(rgb: Vec3Node): Vec3Node {
  return perChannel(decodeFn, rgb)
}
