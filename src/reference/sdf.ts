// CPU twin of src/nodes/sdf.ts. Keep the two in step: tests/gpu/nodes compares them.

export type Vec2 = readonly [number, number]
export type Vec3 = readonly [number, number, number]
/** Radii in (top-left, top-right, bottom-right, bottom-left) order; +y is up. */
export type Vec4 = readonly [number, number, number, number]

/**
 * Signed distance to a rounded box centred at the origin, and its unit gradient:
 * `[d, ∂d/∂x, ∂d/∂y]`. `halfSize` and `radii` are in local units. A port of UIRect's
 * `sdgRoundedBox` (after https://www.shadertoy.com/view/wlcXD2) without the doubled
 * "pos-space"; the gradient's divide is guarded so a zero-size box gives no NaN.
 */
export function sdgRoundedBox(p: Vec2, halfSize: Vec2, radii: Vec4): Vec3 {
  const [tl, tr, br, bl] = radii
  const right = p[0] > 0
  const r = p[1] > 0 ? (right ? tr : tl) : right ? br : bl
  const wx = Math.abs(p[0]) - (halfSize[0] - r)
  const wy = Math.abs(p[1]) - (halfSize[1] - r)
  const sx = p[0] < 0 ? -1 : 1
  const sy = p[1] < 0 ? -1 : 1
  const g = Math.max(wx, wy)
  const qx = Math.max(wx, 0)
  const qy = Math.max(wy, 0)
  const l = Math.hypot(qx, qy)
  if (g > 0) {
    const inv = 1 / Math.max(l, 1e-6)
    return [l - r, sx * qx * inv, sy * qy * inv]
  }
  return wx > wy ? [g - r, sx, 0] : [g - r, 0, sy]
}
