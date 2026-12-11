import { describe, expect, test } from 'vitest'
import { linearToSrgb, over, srgbToLinear } from '../../../src/reference/color.ts'

function expectClose(actual: readonly number[], expected: readonly number[], digits = 6) {
  expect(actual).toHaveLength(expected.length)
  actual.forEach((v, i) => expect(v, `component ${i}`).toBeCloseTo(expected[i]!, digits))
}

describe('over', () => {
  test('composites straight-alpha colours', () => {
    expectClose(over([1, 0, 0, 1], [0, 0, 1, 0.5]), [0.5, 0, 0.5, 1])
  })

  test('a translucent border over a transparent fill keeps the border colour', () => {
    expectClose(over([0, 0, 0, 0], [0, 1, 0, 0.5]), [0, 1, 0, 0.5])
  })

  test('a transparent top leaves the base unchanged', () => {
    expectClose(over([0.2, 0.4, 0.6, 0.8], [1, 1, 1, 0]), [0.2, 0.4, 0.6, 0.8])
  })

  test('two transparent colours give transparent black, not NaN', () => {
    expect(over([0, 0, 0, 0], [0, 0, 0, 0])).toEqual([0, 0, 0, 0])
    expect(over([1, 1, 1, 0], [1, 1, 1, 0])).toEqual([0, 0, 0, 0])
  })
})

describe('sRGB transfer', () => {
  test('known values', () => {
    expect(linearToSrgb(0.5)).toBeCloseTo(0.735357, 6)
    expect(linearToSrgb(0)).toBe(0)
    expect(linearToSrgb(1)).toBeCloseTo(1, 6)
    expect(linearToSrgb(0.001)).toBeCloseTo(0.01292, 6) // linear segment
    expect(srgbToLinear(0.5)).toBeCloseTo(0.214041, 6)
  })

  test('round trip is the identity within 1e-6', () => {
    for (let i = 0; i <= 1000; i++) {
      const x = i / 1000
      expect(Math.abs(srgbToLinear(linearToSrgb(x)) - x)).toBeLessThan(1e-6)
    }
  })
})
