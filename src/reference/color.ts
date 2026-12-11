// CPU twins of src/nodes/color.ts. Keep the two in step: tests/gpu/nodes compares them.

export type RGBA = readonly [number, number, number, number]

/** Straight-alpha source-over: `top` over `base`. Fully transparent results are (0, 0, 0, 0). */
export function over(base: RGBA, top: RGBA): [number, number, number, number] {
  const a = top[3] + (1 - top[3]) * base[3]
  if (!(a > 0)) return [0, 0, 0, 0]
  const k = 1 / Math.max(a, 1e-6)
  const c = (i: number) => (top[i]! * top[3] + (1 - top[3]) * base[i]! * base[3]) * k
  return [c(0), c(1), c(2), a]
}

/** Linear → sRGB-encoded, the exact piecewise IEC 61966-2-1 curve. Negative input clamps to 0. */
export function linearToSrgb(c: number): number {
  const x = Math.max(c, 0)
  return x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055
}

/** sRGB-encoded → linear, the exact piecewise IEC 61966-2-1 curve. Negative input clamps to 0. */
export function srgbToLinear(c: number): number {
  const x = Math.max(c, 0)
  return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
}
