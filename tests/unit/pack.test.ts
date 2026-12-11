import { Matrix4 } from 'three/webgpu'
import { describe, expect, test } from 'vitest'
import { FLOATS_PER_INSTANCE, RectMode } from '../../src/core/instanceGeometry.ts'
import { runLength, writeRun } from '../../src/core/pack.ts'
import { resolveStyle, type UIRectStyle } from '../../src/core/style.ts'
import { srgbToLinear } from '../../src/reference/color.ts'

function decode(array: Float32Array, i: number) {
  const b = i * FLOATS_PER_INSTANCE
  const slot = (s: number) => [...array.subarray(b + 16 + s * 4, b + 20 + s * 4)]
  return {
    matrix: new Matrix4().fromArray(array, b),
    a0: slot(0),
    a1: slot(1),
    a2: slot(2),
    a3: slot(3),
    a4: slot(4),
  }
}

function pack(style: UIRectStyle, matrix = new Matrix4()) {
  const resolved = resolveStyle(style)
  const n = runLength(resolved)
  const array = new Float32Array((n + 1) * FLOATS_PER_INSTANCE).fill(-99)
  const written = writeRun(array, 1, resolved, matrix) // offset 1 proves `first` is honoured
  expect(written).toBe(n)
  expect([...array.subarray(0, FLOATS_PER_INSTANCE)].every((v) => v === -99)).toBe(true)
  return Array.from({ length: n }, (_, i) => decode(array, i + 1))
}

const close = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 5))

describe('writeRun', () => {
  test('the fill carries the bevel in a4.y and a4.z; shadows carry none', () => {
    const [shadow, fill] = pack({ bevelWidth: 6, bevelStrength: 0.5, boxShadow: [{ blur: 4 }] })
    expect(fill!.a4.slice(1, 3)).toEqual([6, 0.5])
    expect(shadow!.a4.slice(1, 3)).toEqual([0, 0])
  })

  // UIRectRendererTests.Populate_NullShadowList_DrawsFillOnly
  test('no shadows packs the fill only', () => {
    const [fill, ...rest] = pack({
      size: [40, 20],
      borderRadius: [1, 2, 3, 4],
      borderWidth: 3,
      borderAlign: 'middle',
    })
    expect(rest).toHaveLength(0)
    expect(fill!.a0).toEqual([40, 20, RectMode.Fill, 3])
    expect(fill!.a1).toEqual([1, 2, 3, 4])
    expect(fill!.a4).toEqual([0.5, 0, 1, -1]) // align, bevel width 0, default strength 1, no mask
  })

  test('colours are packed linear, alpha times opacity, for fill and border', () => {
    const [fill] = pack({
      backgroundColor: [0.5, 0.25, 1, 0.8],
      borderColor: [0.2, 0.4, 0.6, 0.5],
      opacity: 0.5,
    })
    close(fill!.a2, [srgbToLinear(0.5), srgbToLinear(0.25), 1, 0.4])
    close(fill!.a3, [srgbToLinear(0.2), srgbToLinear(0.4), srgbToLinear(0.6), 0.25])
  })

  test('the fill carries the matrix as given', () => {
    const m = new Matrix4().makeTranslation(5, 6, 7)
    const [fill] = pack({}, m)
    expect(fill!.matrix.equals(m)).toBe(true)
  })

  // UIRectRendererTests.Populate_ShadowQuad_PacksShadowSpreadNotBevelStrength
  test('a drop shadow packs mode, blur, colour, spread, and its offset in the matrix', () => {
    const m = new Matrix4().makeScale(2, 2, 2)
    const [shadow, fill] = pack(
      {
        size: [40, 20],
        borderRadius: 4,
        opacity: 0.5,
        boxShadow: [{ color: [0, 0, 0, 0.6], blur: 8, spread: 3, offset: [1, -2, 0.5] }],
      },
      m,
    )
    expect(shadow!.a0).toEqual([40, 20, RectMode.DropShadow, 8])
    expect(shadow!.a1).toEqual([4, 4, 4, 4])
    close(shadow!.a2, [0, 0, 0, 0.3])
    expect(shadow!.a3).toEqual([3, 0, 0, 0])
    expect(shadow!.a4).toEqual([0, 0, 0, -1])
    const expected = m.clone().multiply(new Matrix4().makeTranslation(1, -2, 0.5))
    expect(shadow!.matrix.equals(expected)).toBe(true)
    expect(fill!.a0[2]).toBe(RectMode.Fill)
  })

  // UIRectRendererTests.Populate_InnerShadowQuad_IsEmittedOnTopWithInnerShadowMode
  // UIRectRendererTests.Populate_InnerShadowQuad_PacksOffsetIntoFreeUVSlots
  test('an inset shadow comes after the fill, mode 2, offset and spread in a3, fill matrix', () => {
    const m = new Matrix4().makeTranslation(9, 0, 0)
    const [fill, inset] = pack(
      { boxShadow: [{ inset: true, blur: 6, spread: 2, offset: [3, -4, 5] }] },
      m,
    )
    expect(fill!.a0[2]).toBe(RectMode.Fill)
    expect(inset!.a0[2]).toBe(RectMode.InsetShadow)
    expect(inset!.a0[3]).toBe(6)
    expect(inset!.a3).toEqual([3, -4, 5, 2])
    expect(inset!.matrix.equals(m)).toBe(true)
  })

  // UIRectRendererTests.Populate_MultipleShadows_EmitsQuadPerVisibleShadow
  // UIRectRendererTests.Populate_OuterShadows_FirstListEntryRendersOnTop
  test('paint order: drop shadows last to first, fill, inset shadows last to first', () => {
    const run = pack({
      boxShadow: [{ blur: 1 }, { blur: 2, inset: true }, { blur: 3 }, { blur: 4, inset: true }],
    })
    expect(run.map((r) => [r.a0[2], r.a0[3]])).toEqual([
      [RectMode.DropShadow, 3],
      [RectMode.DropShadow, 1],
      [RectMode.Fill, 0],
      [RectMode.InsetShadow, 4],
      [RectMode.InsetShadow, 2],
    ])
  })

  // UIRectRendererTests.Populate_ShadowWithZeroSizeAndOffset_IsSkipped
  test('an invisible shadow is skipped and runLength counts only visible ones', () => {
    const style = resolveStyle({
      boxShadow: [{ blur: 0, spread: 0, offset: [0, 0, 0] }, { blur: 5 }],
    })
    expect(runLength(style)).toBe(2)
    expect(pack({ boxShadow: [{ blur: 0, spread: 0, offset: [0, 0, 0] }] })).toHaveLength(1)
  })
})
