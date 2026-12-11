import { describe, expect, test } from 'vitest'
import {
  DEFAULT_SHADOW,
  DEFAULT_STYLE,
  isShadowVisible,
  mergeStyle,
  resolveStyle,
  type ResolvedShadow,
  hasBevel,
} from '../../src/core/style.ts'

const shadow = (s: Partial<ResolvedShadow>): ResolvedShadow => ({ ...DEFAULT_SHADOW, ...s })

describe('mergeStyle', () => {
  test('defaults are CSS-like', () => {
    expect(DEFAULT_STYLE).toEqual({
      size: [100, 100],
      backgroundColor: [1, 1, 1, 1],
      opacity: 1,
      borderRadius: [0, 0, 0, 0],
      borderWidth: 0,
      borderColor: [0, 0, 0, 1],
      borderAlign: 'inside',
      boxShadow: [],
      zIndex: 0,
      bevelWidth: 0,
      bevelStrength: 1,
      map: null,
    })
  })

  test('bevel lengths are non-negative and finite, like other lengths', () => {
    const s = resolveStyle({ bevelWidth: -1, bevelStrength: NaN })
    expect([s.bevelWidth, s.bevelStrength]).toEqual([0, 0])
    expect(resolveStyle({ bevelWidth: 6, bevelStrength: 0.5 })).toMatchObject({
      bevelWidth: 6,
      bevelStrength: 0.5,
    })
  })

  test('hasBevel needs both a width and a strength (Unity UsesBevel)', () => {
    expect(hasBevel(resolveStyle({}))).toBe(false)
    expect(hasBevel(resolveStyle({ bevelWidth: 4 }))).toBe(true)
    expect(hasBevel(resolveStyle({ bevelWidth: 4, bevelStrength: 0 }))).toBe(false)
  })

  // UIRectRawImageTests.SetStyle_PartialStyle_OnlyChangesSpecifiedProperties
  test('a partial patch changes only the given props', () => {
    const current = resolveStyle({ backgroundColor: '#f00', borderWidth: 2 })
    const next = mergeStyle(current, { borderWidth: 10 })
    expect(next.backgroundColor).toEqual([1, 0, 0, 1])
    expect(next.borderWidth).toBe(10)
  })

  test('colours resolve to sRGB RGBA', () => {
    const s = resolveStyle({ backgroundColor: '#0ff', borderColor: 'rgba(0,0,0,0.12)' })
    expect(s.backgroundColor).toEqual([0, 1, 1, 1])
    expect(s.borderColor[3]).toBeCloseTo(0.12)
  })

  test('borderRadius accepts a number or a [tl, tr, br, bl] tuple', () => {
    expect(resolveStyle({ borderRadius: 8 }).borderRadius).toEqual([8, 8, 8, 8])
    expect(resolveStyle({ borderRadius: [1, 2, 3, 4] }).borderRadius).toEqual([1, 2, 3, 4])
  })

  test('boxShadow undefined keeps shadows; [] removes them', () => {
    const current = resolveStyle({ boxShadow: [{ blur: 4 }] })
    expect(mergeStyle(current, {}).boxShadow).toHaveLength(1)
    expect(mergeStyle(current, { boxShadow: [] }).boxShadow).toEqual([])
  })

  // UIRectRawImageTests.SetStyle_PartialShadow_InheritsCurrentProps
  test('a partial shadow inherits the current shadow at that index', () => {
    const current = resolveStyle({
      boxShadow: [{ color: '#f0f', blur: 4, offset: [1, 2, 3] }],
    })
    const s = mergeStyle(current, { boxShadow: [{ blur: 12 }] }).boxShadow[0]!
    expect(s.blur).toBe(12)
    expect(s.color).toEqual([1, 0, 1, 1])
    expect(s.offset).toEqual([1, 2, 3])
  })

  // UIRectRawImageTests.SetStyle_ShorterShadowList_DropsExtras
  test('a shorter shadow list drops the extras', () => {
    const current = resolveStyle({ boxShadow: [{ blur: 4 }, { blur: 5, inset: true }] })
    const next = mergeStyle(current, { boxShadow: [{ blur: 12 }] })
    expect(next.boxShadow).toHaveLength(1)
    expect(next.boxShadow[0]!.blur).toBe(12)
  })

  // UIRectRawImageTests.SetStyle_NewShadowIndex_FallsBackToDefault
  test('a new shadow index falls back to DEFAULT_SHADOW', () => {
    const s = resolveStyle({ boxShadow: [{ blur: 12 }] }).boxShadow[0]!
    expect(s.blur).toBe(12)
    expect(s.color).toEqual(DEFAULT_SHADOW.color)
    expect(s.offset).toEqual(DEFAULT_SHADOW.offset)
  })

  // UIRectShadowTests.Default_MatchesLegacySingleShadowDefaults
  test('DEFAULT_SHADOW matches Unity UIRectShadow.Default', () => {
    expect(DEFAULT_SHADOW).toEqual({
      inset: false,
      color: [0, 0, 0, 0.5],
      blur: 10,
      spread: 0,
      offset: [0, -5, 0],
    })
  })

  test('sanitises negative and NaN lengths and clamps opacity', () => {
    const s = resolveStyle({
      size: [-5, Number.NaN],
      borderWidth: -1,
      borderRadius: [Number.NaN, -2, 3, 4],
      opacity: 7,
      boxShadow: [{ blur: -3, spread: Number.NaN, offset: [Number.NaN, 1, 2] }],
      zIndex: Number.NaN,
    })
    expect(s.size).toEqual([0, 0])
    expect(s.borderWidth).toBe(0)
    expect(s.borderRadius).toEqual([0, 0, 3, 4])
    expect(s.opacity).toBe(1)
    expect(s.boxShadow[0]).toMatchObject({ blur: 0, spread: 0, offset: [0, 1, 2] })
    expect(s.zIndex).toBe(0)
    expect(resolveStyle({ opacity: -1 }).opacity).toBe(0)
  })

  test('rejects an unknown borderAlign', () => {
    // @ts-expect-error invalid on purpose
    expect(() => resolveStyle({ borderAlign: 'center' })).toThrow(TypeError)
  })

  test('never mutates its arguments or shares arrays with them', () => {
    const current = resolveStyle({ size: [10, 20], boxShadow: [{ blur: 4 }] })
    const frozen = structuredClone(current)
    const patch = { size: [30, 40] as [number, number], boxShadow: [{ blur: 8 }] }
    const next = mergeStyle(current, patch)
    expect(current).toEqual(frozen)
    expect(patch).toEqual({ size: [30, 40], boxShadow: [{ blur: 8 }] })
    next.size[0] = 99
    expect(patch.size[0]).toBe(30)
    next.boxShadow[0]!.offset[0] = 99
    expect(DEFAULT_SHADOW.offset[0]).toBe(0)
    expect(resolveStyle().backgroundColor).toEqual([1, 1, 1, 1])
  })
})

// UIRectShadowTests.IsVisible_*
describe('isShadowVisible', () => {
  test('zero blur, spread and offset is invisible', () => {
    expect(isShadowVisible(shadow({ blur: 0, offset: [0, 0, 0] }))).toBe(false)
  })
  test('any blur, spread or offset makes it visible', () => {
    const zero = { blur: 0, spread: 0, offset: [0, 0, 0] as [number, number, number] }
    expect(isShadowVisible(shadow({ ...zero, blur: 1 }))).toBe(true)
    expect(isShadowVisible(shadow({ ...zero, spread: 1 }))).toBe(true)
    expect(isShadowVisible(shadow({ ...zero, offset: [0, -2, 0] }))).toBe(true)
    expect(isShadowVisible(shadow({ ...zero, offset: [0, 0, 1] }))).toBe(true)
  })
})
