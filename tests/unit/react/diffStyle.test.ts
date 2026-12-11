import { describe, expect, test } from 'vitest'
import { DataTexture } from 'three/webgpu'
import { DEFAULT_SHADOW, DEFAULT_STYLE } from '../../../src/core/style.ts'
import { STYLE_KEYS, diffStyle, pickStyle } from '../../../src/react/diffStyle.ts'

describe('diffStyle', () => {
  test('the first render emits every given style key', () => {
    expect(diffStyle(undefined, { size: [10, 10], opacity: 0.5 })).toEqual({
      size: [10, 10],
      opacity: 0.5,
    })
  })

  test('the first render with no style props emits nothing', () => {
    expect(diffStyle(undefined, {})).toBeNull()
  })

  test('the same values in new arrays emit nothing', () => {
    const style = () => ({
      size: [64, 48] as [number, number],
      borderRadius: [1, 2, 3, 4] as [number, number, number, number],
      boxShadow: [{ blur: 4, offset: [0, -2, 0] as [number, number, number] }],
    })
    expect(diffStyle(style(), style())).toBeNull()
  })

  test('only the changed key is emitted', () => {
    expect(diffStyle({ size: [1, 1], opacity: 1 }, { size: [1, 1], opacity: 0.5 })).toEqual({
      opacity: 0.5,
    })
  })

  test('a removed key reverts to its default', () => {
    expect(diffStyle({ borderRadius: 8 }, {})).toEqual({ borderRadius: DEFAULT_STYLE.borderRadius })
    expect(diffStyle({ backgroundColor: '#f00' }, {})).toEqual({
      backgroundColor: DEFAULT_STYLE.backgroundColor,
    })
  })

  test('removing boxShadow clears the shadows', () => {
    expect(diffStyle({ boxShadow: [{ blur: 4 }] }, {})).toEqual({ boxShadow: [] })
  })

  test('a changed shadow list is emitted fully resolved, so dropped fields revert', () => {
    const patch = diffStyle({ boxShadow: [{ blur: 4, spread: 2 }] }, { boxShadow: [{ spread: 2 }] })
    expect(patch).toEqual({ boxShadow: [{ ...DEFAULT_SHADOW, spread: 2 }] })
  })

  test('colours are compared as given', () => {
    expect(diffStyle({ backgroundColor: '#fff' }, { backgroundColor: '#ffffff' })).toEqual({
      backgroundColor: '#ffffff',
    })
  })

  test('a three Color is compared by value', async () => {
    const { Color } = await import('three/webgpu')
    expect(
      diffStyle({ borderColor: new Color(1, 0, 0) }, { borderColor: new Color(1, 0, 0) }),
    ).toBeNull()
  })
})

describe('pickStyle', () => {
  test('splits style props from everything else', () => {
    const onClick = () => {}
    const [style, rest] = pickStyle({
      size: [1, 2],
      zIndex: 3,
      position: [0, 1, 0],
      onClick,
      children: null,
    })
    expect(style).toEqual({ size: [1, 2], zIndex: 3 })
    expect(rest).toEqual({ position: [0, 1, 0], onClick, children: null })
  })
})

test('STYLE_KEYS includes the bevel props', () => {
  expect(STYLE_KEYS).toEqual(expect.arrayContaining(['bevelWidth', 'bevelStrength']))
})

describe('map', () => {
  test('textures compare by identity, not by value', () => {
    const a = new DataTexture(new Uint8Array(4), 1, 1)
    const b = new DataTexture(new Uint8Array(4), 1, 1)
    b.uuid = a.uuid // equal in every field a deep compare would read
    expect(diffStyle({ map: a }, { map: a })).toBeNull()
    expect(diffStyle({ map: a }, { map: b })).toEqual({ map: b })
  })

  test('removing map reverts it to null', () => {
    const a = new DataTexture(new Uint8Array(4), 1, 1)
    expect(diffStyle({ map: a }, {})).toEqual({ map: null })
  })

  test('map is a style key', () => {
    expect(STYLE_KEYS).toContain('map')
  })
})
