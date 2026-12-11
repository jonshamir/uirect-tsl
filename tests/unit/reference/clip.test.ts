import { describe, expect, test } from 'vitest'
import { roundedClipCoverage } from '../../../src/reference/clip.ts'

const box = (x: number, y = 0, pw = 1) => roundedClipCoverage([x, y], [10, 10], [0, 0, 0, 0], pw)

describe('roundedClipCoverage', () => {
  test('a ramp centred on the edge, one pixel wide', () => {
    expect(box(0)).toBe(1)
    expect(box(9.5)).toBe(1)
    expect(box(10)).toBe(0.5)
    expect(box(10.25)).toBeCloseTo(0.25, 12)
    expect(box(10.5)).toBe(0)
  })

  test('a zero pixel width is a step, with 0.5 on the edge and no NaN', () => {
    expect(box(9.999, 0, 0)).toBe(1)
    expect(box(10, 0, 0)).toBe(0.5)
    expect(box(10.001, 0, 0)).toBe(0)
  })

  test('rounded corners cut', () => {
    // Corner centre (6, 6): distance 4√2 − 4 ≈ 1.657 outside.
    expect(roundedClipCoverage([10, 10], [10, 10], [4, 4, 4, 4], 1)).toBe(0)
    expect(roundedClipCoverage([5, 5], [10, 10], [4, 4, 4, 4], 1)).toBe(1)
  })

  test('a zero-size mask covers only its centre, half', () => {
    expect(roundedClipCoverage([0, 0], [0, 0], [0, 0, 0, 0], 1)).toBe(0.5)
    expect(roundedClipCoverage([1, 0], [0, 0], [0, 0, 0, 0], 1)).toBe(0)
  })
})
