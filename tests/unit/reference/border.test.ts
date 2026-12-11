import { describe, expect, test } from 'vitest'
import { border } from '../../../src/reference/border.ts'

const PW = 0.1

describe('border', () => {
  test('inside alignment: band runs from the edge to width inside it', () => {
    const at = (d: number) => border(d, PW, 2, 0)
    expect(at(0)[0]).toBe(0) // outer iso-line at the shape edge
    expect(at(-1)[1]).toBe(1)
    expect(at(-1.99)[1]).toBe(1)
    expect(at(-3)[1]).toBe(0)
    expect(at(-2.05)[1]).toBeCloseTo(0.5, 6) // inner edge ramps over one pixel
  })

  test('outside alignment: band sits outside the shape edge', () => {
    const [outer] = border(0, PW, 2, 1)
    expect(outer).toBe(2)
    expect(border(0.01, PW, 2, 1)[1]).toBe(1)
    expect(border(-0.2, PW, 2, 1)[1]).toBe(0)
  })

  test('middle alignment: band straddles the edge', () => {
    expect(border(0, PW, 2, 0.5)[0]).toBe(1)
    expect(border(-0.99, PW, 2, 0.5)[1]).toBe(1)
    expect(border(-1.2, PW, 2, 0.5)[1]).toBe(0)
  })

  test('a hairline thinner than a pixel fades by its pixel coverage', () => {
    const [outer, alpha] = border(-0.05, PW, 0.05, 0)
    expect(outer).toBe(0)
    expect(alpha).toBeCloseTo(0.5, 6)
  })

  test('zero width draws nothing', () => {
    for (const d of [-2, -0.05, 0, 1]) expect(border(d, PW, 0, 0)).toEqual([0, 0])
  })

  test('zero width and zero pixel width give no NaN', () => {
    for (const d of [-1, 0, 1]) {
      const r = border(d, 0, 0, 0.5)
      expect(r.some(Number.isNaN)).toBe(false)
      expect(r[1]).toBe(0)
    }
  })

  test('zero pixel width is a hard step, not an inverted band', () => {
    expect(border(-1, 0, 2, 0)[1]).toBe(1) // inside the band
    expect(border(-3, 0, 2, 0)[1]).toBe(0) // fill interior
    expect(border(-1.5, 0, 2, 1)[1]).toBe(0) // outside band sits beyond the edge
    expect(border(0.5, 0, 2, 1)[1]).toBe(1)
  })
})
