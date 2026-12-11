import { describe, expect, test } from 'vitest'
import { lerpStyle } from '../../src/core/lerp.ts'
import type { ShadowStyle, UIRectStyle } from '../../src/core/style.ts'

const BLACK = [0, 0, 0, 1] as const
const WHITE = [1, 1, 1, 1] as const

const alpha = (c: unknown) => (c as number[])[3]

function closeArray(actual: unknown, expected: readonly number[]) {
  expect(Array.isArray(actual)).toBe(true)
  const a = actual as number[]
  expect(a).toHaveLength(expected.length)
  a.forEach((v, i) => expect(v).toBeCloseTo(expected[i]!, 4))
}

// Ports of Unity UIRectStyleTests, with CSS prop names.
describe('lerpStyle', () => {
  test('Lerp_WithFullStyles_InterpolatesAllProperties', () => {
    const a: UIRectStyle = {
      backgroundColor: BLACK,
      borderRadius: 0,
      borderWidth: 0,
      boxShadow: [{ blur: 0 }],
      size: [10, 20],
      opacity: 0,
      borderColor: BLACK,
    }
    const b: UIRectStyle = {
      backgroundColor: WHITE,
      borderRadius: [20, 20, 20, 20],
      borderWidth: 10,
      boxShadow: [{ blur: 20 }],
      size: [30, 40],
      opacity: 1,
      borderColor: WHITE,
    }
    const r = lerpStyle(a, b, 0.5)
    closeArray(r.backgroundColor, [0.5, 0.5, 0.5, 1])
    closeArray(r.borderColor, [0.5, 0.5, 0.5, 1])
    expect(r.borderRadius).toEqual([10, 10, 10, 10])
    expect(r.borderWidth).toBe(5)
    expect(r.boxShadow![0]!.blur).toBe(10)
    expect(r.size).toEqual([20, 30])
    expect(r.opacity).toBe(0.5)
  })

  test('Lerp_AtZero_ReturnsFirstStyle', () => {
    closeArray(
      lerpStyle({ backgroundColor: 'red' }, { backgroundColor: 'blue' }, 0).backgroundColor,
      [1, 0, 0, 1],
    )
  })

  test('Lerp_AtOne_ReturnsSecondStyle', () => {
    closeArray(
      lerpStyle({ backgroundColor: 'red' }, { backgroundColor: 'blue' }, 1).backgroundColor,
      [0, 0, 1, 1],
    )
  })

  test('Lerp_WithNullProperty_ReturnsNull', () => {
    expect(lerpStyle({ backgroundColor: 'red' }, {}, 0.5).backgroundColor).toBeUndefined()
    expect(lerpStyle({}, { borderWidth: 2 }, 0.5).borderWidth).toBeUndefined()
  })

  test('Lerp_WithOvershoot_AllowsValuesAboveOne', () => {
    expect(lerpStyle({ borderWidth: 0 }, { borderWidth: 10 }, 1.5).borderWidth).toBe(15)
  })

  test('Lerp_RadiusVector_InterpolatesAllCorners', () => {
    const r = lerpStyle({ borderRadius: [0, 10, 20, 30] }, { borderRadius: [40, 50, 60, 70] }, 0.5)
    expect(r.borderRadius).toEqual([20, 30, 40, 50])
  })

  test('radius number and tuple mix', () => {
    expect(
      lerpStyle({ borderRadius: 0 }, { borderRadius: [4, 8, 12, 16] }, 0.5).borderRadius,
    ).toEqual([2, 4, 6, 8])
  })

  test('colours lerp in sRGB, as Unity and CSS do', () => {
    closeArray(
      lerpStyle({ backgroundColor: '#000' }, { backgroundColor: '#fff' }, 0.5).backgroundColor,
      [0.5, 0.5, 0.5, 1],
    )
  })

  test('borderAlign and zIndex are not interpolated', () => {
    const r = lerpStyle(
      { borderAlign: 'inside', zIndex: 0 },
      { borderAlign: 'outside', zIndex: 2 },
      0.5,
    )
    expect(r.borderAlign).toBeUndefined()
    expect(r.zIndex).toBeUndefined()
  })

  test('Lerp_Shadows_InterpolatesByIndex', () => {
    const r = lerpStyle(
      { boxShadow: [{ color: BLACK, blur: 0, offset: [0, 0, 0] }] },
      { boxShadow: [{ color: WHITE, blur: 20, offset: [10, -10, 4] }] },
      0.5,
    )
    expect(r.boxShadow).toHaveLength(1)
    closeArray(r.boxShadow![0]!.color, [0.5, 0.5, 0.5, 1])
    expect(r.boxShadow![0]!.blur).toBe(10)
    expect(r.boxShadow![0]!.offset).toEqual([5, -5, 2])
  })

  test('Lerp_ShadowUnsetProp_StaysNull', () => {
    const r = lerpStyle(
      { boxShadow: [{ color: BLACK, blur: 0, offset: [0, 0, 0] }] },
      { boxShadow: [{ blur: 20 }] },
      0.5,
    )
    expect(r.boxShadow![0]!.blur).toBe(10)
    expect(r.boxShadow![0]!.color).toBeUndefined()
    expect(r.boxShadow![0]!.offset).toBeUndefined()
  })

  test('Lerp_ShadowCountMismatch_ExtraShadowFadesAlpha', () => {
    const shared: ShadowStyle = { color: BLACK, blur: 10 }
    const extra: ShadowStyle = { color: [1, 0, 0, 0.8], blur: 6, spread: 3 }
    const grow = lerpStyle({ boxShadow: [shared] }, { boxShadow: [shared, extra] }, 0.5)
    expect(grow.boxShadow).toHaveLength(2)
    expect(alpha(grow.boxShadow![1]!.color)).toBeCloseTo(0.4, 4)
    expect(grow.boxShadow![1]!.blur).toBe(6)
    expect(grow.boxShadow![1]!.spread).toBe(3)

    const shrink = lerpStyle({ boxShadow: [shared, extra] }, { boxShadow: [shared] }, 0.5)
    expect(shrink.boxShadow).toHaveLength(2)
    expect(alpha(shrink.boxShadow![1]!.color)).toBeCloseTo(0.4, 4)
  })

  test('Lerp_ShadowCountMismatch_AtOne_MatchesTargetCount', () => {
    const shared: ShadowStyle = { color: BLACK, blur: 10 }
    const extra: ShadowStyle = { color: [1, 0, 0, 0.8], blur: 6 }
    expect(
      lerpStyle({ boxShadow: [shared, extra] }, { boxShadow: [shared] }, 1).boxShadow,
    ).toHaveLength(1)
    const grown = lerpStyle({ boxShadow: [shared] }, { boxShadow: [shared, extra] }, 1)
    expect(grown.boxShadow).toHaveLength(2)
    expect(alpha(grown.boxShadow![1]!.color)).toBeCloseTo(0.8, 4)
  })

  test('fade clamps t: an overshoot never pushes alpha past its endpoints', () => {
    const extra: ShadowStyle = { color: [1, 0, 0, 0.8], blur: 6 }
    const r = lerpStyle({ boxShadow: [] }, { boxShadow: [extra] }, 1.5)
    expect(alpha(r.boxShadow![0]!.color)).toBeCloseTo(0.8, 4)
    const under = lerpStyle({ boxShadow: [extra] }, { boxShadow: [] }, -0.5)
    expect(alpha(under.boxShadow![0]!.color)).toBeCloseTo(0.8, 4)
  })

  test('a fading shadow with no colour falls back to the default shadow colour', () => {
    const r = lerpStyle({ boxShadow: [] }, { boxShadow: [{ blur: 6 }] }, 0.5)
    closeArray(r.boxShadow![0]!.color, [0, 0, 0, 0.25])
  })

  test('Lerp_Shadows_NullSide_ReturnsNull', () => {
    expect(lerpStyle({ boxShadow: [{ blur: 5 }] }, {}, 0.5).boxShadow).toBeUndefined()
  })

  test('Lerp_IntoBuffer_MatchesAllocatingLerp', () => {
    const shared: ShadowStyle = { color: BLACK, blur: 10 }
    const extra: ShadowStyle = { color: [1, 0, 0, 0.8], blur: 6, spread: 3 }
    const cases: [ShadowStyle[], ShadowStyle[]][] = [
      [[shared], [{ color: WHITE, blur: 20 }]],
      [[shared], [shared, extra]],
      [[shared, extra], [shared]],
    ]
    for (const [a, b] of cases) {
      const allocating = lerpStyle({ boxShadow: a }, { boxShadow: b }, 0.5)
      const buffered = lerpStyle({ boxShadow: a }, { boxShadow: b }, 0.5, [])
      expect(buffered.boxShadow).toEqual(allocating.boxShadow)
    }
  })

  test('Lerp_IntoBuffer_ReturnsSameBufferInstance', () => {
    const buffer: ShadowStyle[] = []
    const a: UIRectStyle = { boxShadow: [{ blur: 0 }] }
    const first = lerpStyle(a, { boxShadow: [{ blur: 20 }] }, 0.25, buffer)
    expect(first.boxShadow).toBe(buffer)
    const second = lerpStyle(a, { boxShadow: [{}, {}, {}] }, 0.5, buffer)
    expect(second.boxShadow).toBe(buffer)
    expect(buffer).toHaveLength(3)
  })

  test('Lerp_IntoBuffer_NullSide_ReturnsNull_LeavesBufferUntouched', () => {
    const buffer: ShadowStyle[] = [{ blur: 99 }]
    const r = lerpStyle({ boxShadow: [{ blur: 5 }] }, {}, 0.5, buffer)
    expect(r.boxShadow).toBeUndefined()
    expect(buffer).toEqual([{ blur: 99 }])
  })

  // UIRectShadowTests.Lerp_InterpolatesAllFields_TargetWinsIsInner
  test('shadow lerp: every field interpolates and inset takes the target value', () => {
    const r = lerpStyle(
      { boxShadow: [{ inset: false, color: BLACK, blur: 0, spread: 0, offset: [0, 0, 0] }] },
      { boxShadow: [{ inset: true, color: WHITE, blur: 20, spread: 8, offset: [10, -10, 4] }] },
      0.5,
    ).boxShadow![0]!
    expect(r.inset).toBe(true)
    closeArray(r.color, [0.5, 0.5, 0.5, 1])
    expect(r.blur).toBe(10)
    expect(r.spread).toBe(4)
    expect(r.offset).toEqual([5, -5, 2])
  })
})

test('bevel width and strength interpolate', () => {
  expect(
    lerpStyle({ bevelWidth: 0, bevelStrength: 1 }, { bevelWidth: 10, bevelStrength: 0 }, 0.5),
  ).toMatchObject({
    bevelWidth: 5,
    bevelStrength: 0.5,
  })
})
