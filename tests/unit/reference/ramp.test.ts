import { describe, expect, test } from 'vitest'
import { edgeCoverage, smoothRamp } from '../../../src/reference/ramp.ts'

describe('smoothRamp', () => {
  test('is a Hermite ramp between increasing edges', () => {
    expect(smoothRamp(0, 1, 0.25)).toBeCloseTo(0.15625, 6)
    expect(smoothRamp(0, 1, -1)).toBe(0)
    expect(smoothRamp(0, 1, 2)).toBe(1)
  })

  test('is defined for reversed edges (GLSL/WGSL smoothstep is not)', () => {
    expect(smoothRamp(1, 0, 0.5)).toBeCloseTo(0.5, 6)
    expect(smoothRamp(1, 0, 1)).toBe(0)
    expect(smoothRamp(1, 0, 0)).toBe(1)
  })

  test('becomes a step for equal edges, without NaN', () => {
    expect(smoothRamp(2, 2, 1)).toBe(0)
    expect(smoothRamp(2, 2, 3)).toBe(1)
    expect(Number.isNaN(smoothRamp(2, 2, 2))).toBe(false)
  })
})

describe('edgeCoverage', () => {
  test('ramps from 0 at the outer iso-line to 1 one pixel inside', () => {
    expect(edgeCoverage(0, 0, 1)).toBe(0)
    expect(edgeCoverage(-1, 0, 1)).toBe(1)
    expect(edgeCoverage(-0.5, 0, 1)).toBeCloseTo(0.5, 6)
    expect(edgeCoverage(0.5, 0, 1)).toBe(0)
  })

  test('follows a shifted outer iso-line', () => {
    expect(edgeCoverage(2, 2, 1)).toBe(0)
    expect(edgeCoverage(1, 2, 1)).toBe(1)
  })

  test('is a hard step at zero pixel width, without NaN', () => {
    expect(edgeCoverage(-1e-3, 0, 0)).toBe(1)
    expect(edgeCoverage(1e-3, 0, 0)).toBe(0)
    expect(Number.isNaN(edgeCoverage(0, 0, 0))).toBe(false)
  })
})
