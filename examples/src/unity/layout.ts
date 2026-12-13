// Pure maths for scripts/unity-scenes.ts: RectTransform anchors, Unity's GridLayoutGroup and
// HorizontalLayoutGroup, and the change from Unity's left-handed axes to three's. Kept free
// of file access so tests/unit/unity-scenes.test.ts can check it against hand-worked values.

export type V2 = [number, number]
export type V3 = [number, number, number]
export type Quat = [number, number, number, number]

export interface RectTransformData {
  anchorMin: V2
  anchorMax: V2
  anchoredPosition: V2
  sizeDelta: V2
  pivot: V2
}

/** A rect placed in its parent: its pivot point in the parent's pivot frame, and its size. */
export interface Placement {
  pivotPos: V2
  size: V2
}

/**
 * Where a RectTransform sits in its parent, from anchors, `sizeDelta`, `anchoredPosition` and
 * pivot. The parent's frame has its origin at the parent's pivot, as Unity's localPosition.
 */
export function resolveRect(parentSize: V2, parentPivot: V2, rt: RectTransformData): Placement {
  const size: V2 = [0, 1].map(
    (a) => (rt.anchorMax[a]! - rt.anchorMin[a]!) * parentSize[a]! + rt.sizeDelta[a]!,
  ) as V2
  const pivotPos: V2 = [0, 1].map((a) => {
    const parentMin = -parentPivot[a]! * parentSize[a]!
    const anchorRef = rt.anchorMin[a]! + (rt.anchorMax[a]! - rt.anchorMin[a]!) * rt.pivot[a]!
    return parentMin + anchorRef * parentSize[a]! + rt.anchoredPosition[a]!
  }) as V2
  return { pivotPos, size }
}

/**
 * A rect placed by a layout group, given its top-left corner as an offset from the parent's
 * top-left (x right, y down), as Unity's `SetChildAlongAxis` takes it.
 */
export function placeFromTopLeft(
  parentSize: V2,
  parentPivot: V2,
  left: number,
  top: number,
  size: V2,
  pivot: V2,
): Placement {
  const parentLeft = -parentPivot[0] * parentSize[0]
  const parentTop = (1 - parentPivot[1]) * parentSize[1]
  return {
    pivotPos: [parentLeft + left + pivot[0] * size[0], parentTop - top - (1 - pivot[1]) * size[1]],
    size,
  }
}

export interface Padding {
  left: number
  right: number
  top: number
  bottom: number
}

/** UnityEngine.UI.GridLayoutGroup settings. Enums as serialised. */
export interface GridLayoutData {
  padding: Padding
  cellSize: V2
  spacing: V2
  /** 0 upper left, 1 upper right, 2 lower left, 3 lower right. */
  startCorner: number
  /** 0 horizontal, 1 vertical. */
  startAxis: number
  /** 0 flexible, 1 fixed column count, 2 fixed row count. */
  constraint: number
  constraintCount: number
  /** TextAnchor: 0 upper left … 4 middle centre … 8 lower right. */
  childAlignment: number
}

/** Unity's `LayoutGroup.GetStartOffset`. */
function startOffset(
  axis: 0 | 1,
  parentSize: V2,
  padding: Padding,
  alignment: number,
  required: number,
): number {
  const pad = axis === 0 ? padding.left + padding.right : padding.top + padding.bottom
  const surplus = parentSize[axis] - (required + pad)
  const align = axis === 0 ? (alignment % 3) * 0.5 : Math.floor(alignment / 3) * 0.5
  return (axis === 0 ? padding.left : padding.top) + surplus * align
}

/**
 * Top-left offsets of `count` children laid out by a GridLayoutGroup in a parent of
 * `parentSize`: a port of `GridLayoutGroup.SetCellsAlongAxis`. Every child is `cellSize`.
 */
export function gridLayout(parentSize: V2, g: GridLayoutData, count: number): V2[] {
  const [cw, ch] = g.cellSize
  const [sx, sy] = g.spacing
  let cellsX = 1
  let cellsY = 1
  if (g.constraint === 1) {
    cellsX = g.constraintCount
    if (count > cellsX) cellsY = Math.floor(count / cellsX) + (count % cellsX > 0 ? 1 : 0)
  } else if (g.constraint === 2) {
    cellsY = g.constraintCount
    if (count > cellsY) cellsX = Math.floor(count / cellsY) + (count % cellsY > 0 ? 1 : 0)
  } else {
    const w = parentSize[0] - g.padding.left - g.padding.right
    const h = parentSize[1] - g.padding.top - g.padding.bottom
    cellsX = cw + sx <= 0 ? 2147483647 : Math.max(1, Math.floor((w + sx + 0.001) / (cw + sx)))
    cellsY = ch + sy <= 0 ? 2147483647 : Math.max(1, Math.floor((h + sy + 0.001) / (ch + sy)))
  }
  const cornerX = g.startCorner % 2
  const cornerY = Math.floor(g.startCorner / 2)
  const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi)
  let perMain: number
  let actualX: number
  let actualY: number
  if (g.startAxis === 0) {
    perMain = cellsX
    actualX = clamp(cellsX, 1, count)
    actualY = clamp(cellsY, 1, Math.ceil(count / perMain))
  } else {
    perMain = cellsY
    actualY = clamp(cellsY, 1, count)
    actualX = clamp(cellsX, 1, Math.ceil(count / perMain))
  }
  const requiredX = actualX * cw + (actualX - 1) * sx
  const requiredY = actualY * ch + (actualY - 1) * sy
  const ox = startOffset(0, parentSize, g.padding, g.childAlignment, requiredX)
  const oy = startOffset(1, parentSize, g.padding, g.childAlignment, requiredY)
  const out: V2[] = []
  for (let i = 0; i < count; i++) {
    let px = g.startAxis === 0 ? i % perMain : Math.floor(i / perMain)
    let py = g.startAxis === 0 ? Math.floor(i / perMain) : i % perMain
    if (cornerX === 1) px = actualX - 1 - px
    if (cornerY === 1) py = actualY - 1 - py
    out.push([ox + (cw + sx) * px, oy + (ch + sy) * py])
  }
  return out
}

/** UnityEngine.UI.HorizontalLayoutGroup settings, for groups that neither control nor expand. */
export interface HorizontalLayoutData {
  padding: Padding
  spacing: number
  childAlignment: number
  reverseArrangement: boolean
}

/**
 * Top-left offsets of children of the given sizes in a HorizontalLayoutGroup that does not
 * control or expand them: a port of `HorizontalOrVerticalLayoutGroup.SetChildrenAlongAxis`
 * for that case. Children keep their own size.
 */
export function horizontalLayout(parentSize: V2, h: HorizontalLayoutData, sizes: V2[]): V2[] {
  const n = sizes.length
  const total =
    h.padding.left +
    h.padding.right +
    sizes.reduce((sum, s) => sum + s[0], 0) +
    Math.max(0, n - 1) * h.spacing
  let x = h.padding.left
  if (parentSize[0] - total > 0)
    x = startOffset(
      0,
      parentSize,
      h.padding,
      h.childAlignment,
      total - h.padding.left - h.padding.right,
    )
  const xs: number[] = new Array(n)
  const order = [...sizes.keys()]
  if (h.reverseArrangement) order.reverse()
  for (const i of order) {
    xs[i] = x
    x += sizes[i]![0] + h.spacing
  }
  return sizes.map((s, i) => [
    xs[i]!,
    startOffset(1, parentSize, h.padding, h.childAlignment, s[1]),
  ])
}

/** Rotates `v` by the unit quaternion `q` (the same formula in either handedness). */
export function rotate(q: Quat, v: V3): V3 {
  const [x, y, z, w] = q
  const [vx, vy, vz] = v
  // t = 2 q.xyz × v; v' = v + w t + q.xyz × t
  const tx = 2 * (y * vz - z * vy)
  const ty = 2 * (z * vx - x * vz)
  const tz = 2 * (x * vy - y * vx)
  return [
    vx + w * tx + (y * tz - z * ty),
    vy + w * ty + (z * tx - x * tz),
    vz + w * tz + (x * ty - y * tx),
  ]
}

/** Unity position to three: mirror z (Unity is left-handed, its +z points into the screen). */
export function toThreePosition([x, y, z]: V3): V3 {
  return [x, y, -z]
}

/** Unity rotation to three under the z mirror. */
export function toThreeQuaternion([x, y, z, w]: Quat): Quat {
  return [-x, -y, z, w]
}

/** Unity's `Quaternion.Euler(x, y, z)` in degrees: z, then x, then y, about fixed axes. */
export function unityEuler(x: number, y: number, z: number): Quat {
  const axis = (a: number, i: number): Quat => {
    const h = (a * Math.PI) / 360
    const q: Quat = [0, 0, 0, Math.cos(h)]
    q[i] = Math.sin(h)
    return q
  }
  return multiply(multiply(axis(y, 1), axis(x, 0)), axis(z, 2))
}

/** Hamilton product a · b (b applied first). */
export function multiply(a: Quat, b: Quat): Quat {
  const [ax, ay, az, aw] = a
  const [bx, by, bz, bw] = b
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ]
}

/** One key of a Unity AnimationCurve: time, value, in slope, out slope. */
export type CurveKey = [number, number, number, number]

/** Evaluates a Unity AnimationCurve (unweighted Hermite keys), clamped at both ends. */
export function evaluateCurve(keys: readonly CurveKey[], t: number): number {
  const first = keys[0]
  const last = keys[keys.length - 1]
  if (!first || !last) return 0
  if (t <= first[0]) return first[1]
  if (t >= last[0]) return last[1]
  let i = 0
  while (keys[i + 1]![0] < t) i++
  const [t0, v0, , m0] = keys[i]!
  const [t1, v1, m1] = keys[i + 1]!
  const dt = t1 - t0
  const s = (t - t0) / dt
  const s2 = s * s
  const s3 = s2 * s
  return (
    (2 * s3 - 3 * s2 + 1) * v0 +
    (s3 - 2 * s2 + s) * m0 * dt +
    (-2 * s3 + 3 * s2) * v1 +
    (s3 - s2) * m1 * dt
  )
}
