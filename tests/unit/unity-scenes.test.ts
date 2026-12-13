// The maths behind examples/scripts/unity-scenes.ts, which ports UIRect's Unity demo scenes:
// RectTransform anchors, Unity's layout groups, and the left- to right-handed axis change.
// Expected values are worked by hand from Unity's uGUI source and the scenes' settings.
import { describe, expect, it } from 'vitest'
import {
  evaluateCurve,
  gridLayout,
  horizontalLayout,
  placeFromTopLeft,
  resolveRect,
  rotate,
  toThreePosition,
  toThreeQuaternion,
  unityEuler,
  type Quat,
  type V2,
  type V3,
} from '../../examples/src/unity/layout.ts'

const closeTo = (actual: readonly number[], expected: readonly number[]) =>
  actual.forEach((v, i) => expect(v).toBeCloseTo(expected[i]!, 6))

describe('resolveRect', () => {
  it('stretches with anchors (Comp3 Background (0))', () => {
    const r = resolveRect([2000, 1000], [0.5, 0.5], {
      anchorMin: [0, 0],
      anchorMax: [1, 1],
      anchoredPosition: [50, 0],
      sizeDelta: [-100, 0],
      pivot: [0.5, 0.5],
    })
    expect(r).toEqual({ pivotPos: [50, 0], size: [1900, 1000] })
  })

  it('places a corner-anchored rect by its pivot', () => {
    const r = resolveRect([400, 200], [0.5, 0.5], {
      anchorMin: [0, 1],
      anchorMax: [0, 1],
      anchoredPosition: [10, -20],
      sizeDelta: [100, 50],
      pivot: [0, 1],
    })
    expect(r).toEqual({ pivotPos: [-190, 80], size: [100, 50] })
  })

  it('measures from an off-centre parent pivot', () => {
    const r = resolveRect([400, 200], [0, 0], {
      anchorMin: [0.5, 0.5],
      anchorMax: [0.5, 0.5],
      anchoredPosition: [0, 0],
      sizeDelta: [10, 10],
      pivot: [0.5, 0.5],
    })
    expect(r.pivotPos).toEqual([200, 100])
  })
})

describe('gridLayout', () => {
  // Grid1: 1000 × 1000, padding 100, cells 100, spacing 15, 5 fixed columns, vertical start
  // axis, middle-centre alignment. 5 × 100 + 4 × 15 = 560, so the block starts at
  // 100 + (1000 - 760) / 2 = 220 from the top-left.
  const grid = {
    padding: { left: 100, right: 100, top: 100, bottom: 100 },
    cellSize: [100, 100] as V2,
    spacing: [15, 15] as V2,
    startCorner: 0,
    startAxis: 1,
    constraint: 1,
    constraintCount: 5,
    childAlignment: 4,
  }
  const centre = (left: number, top: number) =>
    placeFromTopLeft([1000, 1000], [0.5, 0.5], left, top, [100, 100], [0.5, 0.5]).pivotPos

  it('centres the block and fills columns first on a vertical start axis', () => {
    const cells = gridLayout([1000, 1000], grid, 25)
    expect(cells[0]).toEqual([220, 220])
    expect(centre(...cells[0]!)).toEqual([-230, 230])
    expect(centre(...cells[1]!)).toEqual([-230, 115]) // next row down, same column
    expect(centre(...cells[5]!)).toEqual([-115, 230]) // next column
    expect(centre(...cells[24]!)).toEqual([230, -230])
  })

  it('fills rows first on a horizontal start axis, and mirrors from the lower right', () => {
    const rows = gridLayout([1000, 1000], { ...grid, startAxis: 0 }, 25)
    expect(centre(...rows[1]!)).toEqual([-115, 230])
    const flipped = gridLayout([1000, 1000], { ...grid, startAxis: 0, startCorner: 3 }, 25)
    expect(centre(...flipped[0]!)).toEqual([230, -230])
  })

  it('sizes a partial last column to the children it has', () => {
    // 7 children in 5 fixed columns: 2 rows; the block is 5 wide and 2 high.
    const cells = gridLayout([1000, 1000], { ...grid, startAxis: 0 }, 7)
    expect(cells[0]).toEqual([220, 100 + (1000 - 200 - 215) / 2])
  })
})

describe('horizontalLayout', () => {
  const h = {
    padding: { left: 0, right: 0, top: 0, bottom: 0 },
    spacing: 30,
    childAlignment: 4,
    reverseArrangement: false,
  }
  const sizes: V2[] = Array.from({ length: 5 }, () => [100, 100])

  it('centres children that keep their size (LineupFeatures)', () => {
    // 5 × 100 + 4 × 30 = 620, starting (1000 - 620) / 2 = 190 in.
    const out = horizontalLayout([1000, 400], h, sizes)
    expect(out.map((p) => p[0])).toEqual([190, 320, 450, 580, 710])
    expect(out.every((p) => p[1] === 150)).toBe(true)
  })

  it('aligns each child on the cross axis by its own height', () => {
    const out = horizontalLayout([1000, 400], h, [
      [100, 100],
      [100, 300],
    ])
    expect(out.map((p) => p[1])).toEqual([150, 50])
  })

  it('reverses', () => {
    const out = horizontalLayout([1000, 400], { ...h, reverseArrangement: true }, sizes)
    expect(out.map((p) => p[0])).toEqual([710, 580, 450, 320, 190])
  })
})

describe('axes', () => {
  it('mirrors z for positions and rotations alike', () => {
    const qs: Quat[] = [unityEuler(30, -50, 10), unityEuler(-75, 20, 140), unityEuler(0, 90, 0)]
    const vs: V3[] = [
      [1, 0, 0],
      [0.3, -2, 5],
    ]
    for (const q of qs)
      for (const v of vs)
        closeTo(rotate(toThreeQuaternion(q), toThreePosition(v)), toThreePosition(rotate(q, v)))
  })

  it("turns Unity's +90° yaw (x toward -z, into the viewer) into x toward three's +z", () => {
    closeTo(rotate(toThreeQuaternion(unityEuler(0, 90, 0)), [1, 0, 0]), [0, 0, 1])
  })

  it('composes Euler angles as Unity does: z, then x, then y', () => {
    const q = unityEuler(90, 90, 0)
    // x first: +y turns to +z; then y: +z turns to +x.
    closeTo(rotate(q, [0, 1, 0]), [1, 0, 0])
  })
})

describe('evaluateCurve', () => {
  // Anim1's Timeline: radius 31.07 → 100 over 4.516667 s, flat tangents.
  const keys: [number, number, number, number][] = [
    [0, 31.07, 0, 0],
    [4.516667, 100, 0, 0],
  ]

  it('eases between flat keys and clamps at both ends', () => {
    expect(evaluateCurve(keys, -1)).toBe(31.07)
    expect(evaluateCurve(keys, 4.516667 / 2)).toBeCloseTo((31.07 + 100) / 2, 6)
    expect(evaluateCurve(keys, 4.516667 / 4)).toBeCloseTo(31.07 + 68.93 * 0.15625, 6)
    expect(evaluateCurve(keys, 9)).toBe(100)
  })

  it('follows slopes', () => {
    expect(
      evaluateCurve(
        [
          [0, 0, 1, 1],
          [2, 2, 1, 1],
        ],
        0.5,
      ),
    ).toBeCloseTo(0.5, 9)
  })
})
