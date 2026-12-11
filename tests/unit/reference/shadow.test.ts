import { describe, expect, test } from 'vitest'
import { sdgRoundedBox, type Vec2, type Vec4 } from '../../../src/reference/sdf.ts'
import { blurredRoundedBoxCoverage, erf, roundedBoxShadow } from '../../../src/reference/shadow.ts'

/** erf to ~1e-12 (Abramowitz–Stegun 7.1.26 is too coarse to be a reference). */
function erfExact(x: number): number {
  // Series for small |x|, continued fraction would be overkill here: integrate numerically.
  const n = 2000
  const h = x / n
  let sum = 0
  for (let i = 0; i < n; i++) {
    const a = i * h
    const b = a + h
    const m = (a + b) / 2
    sum += (h / 6) * (Math.exp(-a * a) + 4 * Math.exp(-m * m) + Math.exp(-b * b))
  }
  return (2 / Math.sqrt(Math.PI)) * sum
}

/**
 * Brute-force blurred coverage: the rounded rect rasterised with area coverage on a grid of
 * step h, then blurred with a separable Gaussian (normalised discrete weights, 4σ support).
 */
function bruteForce(halfSize: Vec2, radii: Vec4, sigma: number) {
  const h = Math.max(sigma / 8, 0.05)
  const ex = halfSize[0] + 4 * sigma
  const ey = halfSize[1] + 4 * sigma
  const nx = Math.ceil((2 * ex) / h) + 1
  const ny = Math.ceil((2 * ey) / h) + 1
  const xs = Array.from({ length: nx }, (_, i) => -ex + i * h)
  const ys = Array.from({ length: ny }, (_, j) => -ey + j * h)
  const mask = new Float64Array(nx * ny)
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const d = sdgRoundedBox([xs[i]!, ys[j]!], halfSize, radii)[0]
      mask[j * nx + i] = Math.min(1, Math.max(0, 0.5 - d / h))
    }
  const radius = Math.ceil((4 * sigma) / h)
  const kernel = Array.from({ length: 2 * radius + 1 }, (_, k) => {
    const x = (k - radius) * h
    return Math.exp((-x * x) / (2 * sigma * sigma))
  })
  const total = kernel.reduce((a, b) => a + b, 0)
  const w = kernel.map((v) => v / total)
  const rows = new Float64Array(nx * ny)
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      let s = 0
      for (let k = -radius; k <= radius; k++) {
        const ii = i + k
        if (ii >= 0 && ii < nx) s += mask[j * nx + ii]! * w[k + radius]!
      }
      rows[j * nx + i] = s
    }
  const out = new Float64Array(nx * ny)
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      let s = 0
      for (let k = -radius; k <= radius; k++) {
        const jj = j + k
        if (jj >= 0 && jj < ny) s += rows[jj * nx + i]! * w[k + radius]!
      }
      out[j * nx + i] = s
    }
  return { xs, ys, nx, values: out }
}

/** Largest |twin − brute force| over the grid points within the box ± 3σ. */
function worstError(halfSize: Vec2, radii: Vec4, sigma: number) {
  const { xs, ys, nx, values } = bruteForce(halfSize, radii, sigma)
  let worst = 0
  let at: Vec2 = [0, 0]
  ys.forEach((y, j) => {
    if (Math.abs(y) > halfSize[1] + 3 * sigma) return
    xs.forEach((x, i) => {
      if (Math.abs(x) > halfSize[0] + 3 * sigma) return
      const e = Math.abs(
        blurredRoundedBoxCoverage([x, y], halfSize, sigma, radii) - values[j * nx + i]!,
      )
      if (e > worst) {
        worst = e
        at = [x, y]
      }
    })
  })
  return { worst, at }
}

describe('erf', () => {
  test('is odd, zero at zero, and bounded by ±1', () => {
    expect(erf(0)).toBe(0)
    expect(erf(-1.3)).toBeCloseTo(-erf(1.3), 12)
    expect(erf(50)).toBeCloseTo(1, 6)
    expect(erf(-50)).toBeCloseTo(-1, 6)
  })
  test('matches the exact erf within 5e-4', () => {
    for (const x of [0.1, 0.5, 1, 1.5, 2, 3])
      expect(Math.abs(erf(x) - erfExact(x))).toBeLessThan(5e-4)
  })
})

describe('blurredRoundedBoxCoverage', () => {
  const half: Vec2 = [30, 20]
  const r: Vec4 = [0, 0, 0, 0]

  test('is 1 deep inside and 0 far outside (the 3σ early-out is exact)', () => {
    expect(blurredRoundedBoxCoverage([0, 0], half, 2, r)).toBe(1)
    expect(blurredRoundedBoxCoverage([37, 0], half, 2, r)).toBe(0)
    expect(blurredRoundedBoxCoverage([22, 0], half, 2, r)).toBe(1)
  })

  test('is one half on a straight edge', () => {
    expect(blurredRoundedBoxCoverage([30, 0], half, 3, r)).toBeCloseTo(0.5, 2)
    expect(blurredRoundedBoxCoverage([30, 0], half, 3, [10, 10, 10, 10])).toBeCloseTo(0.5, 2)
  })

  test('roundedBoxShadow reaches 1 inside a wide box', () => {
    // Within the erf approximation's error, summed over the strata.
    expect(Math.abs(roundedBoxShadow([0, 0], [100, 100], 4, [10, 10, 10, 10]) - 1)).toBeLessThan(
      1e-3,
    )
  })

  test('never returns NaN for σ = 0 or a zero-size box', () => {
    for (const [p, h, s] of [
      [[0, 0], [10, 10], 0],
      [[10, 0], [10, 10], 0],
      [[0, 0], [0, 0], 2],
      [[0, 0], [0, 0], 0],
      [[1, 1], [0, 5], 1],
    ] as [Vec2, Vec2, number][]) {
      const v = blurredRoundedBoxCoverage(p, h, s, [0, 0, 0, 0])
      expect(Number.isNaN(v)).toBe(false)
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThanOrEqual(1 + 1e-6)
    }
  })
})

/**
 * Unity's four strata are a coarse quadrature. Against a true Gaussian their error depends on
 * σ / radius and peaks at about 8.5/255 near σ/r ≈ 0.12 (radius 20, blur 5), as a small bump
 * along each edge just past the corner (at that ratio six strata give 4.3/255, eight 2.7/255).
 * We keep four for parity with Unity and per-pixel cost; seams, sign errors or a wrong corner
 * choice show up as errors several times larger than this bound.
 */
const BRUTE_FORCE_TOLERANCE = 9 / 255

describe('blurredRoundedBoxCoverage against brute-force Gaussian convolution', () => {
  const cases: [string, Vec2, Vec4, number][] = [
    ['uniform radius, small σ', [40, 30], [10, 10, 10, 10], 2],
    ['uniform radius, large σ', [40, 30], [10, 10, 10, 10], 8],
    ['small blur, large radius (banding case)', [50, 50], [40, 40, 40, 40], 1],
    ['thin box, differing corners (seam case)', [60, 5], [0, 40, 0, 40], 3],
    ['mixed radii, large σ', [30, 20], [5, 20, 30, 0], 12],
    ['square corners', [15, 15], [0, 0, 0, 0], 4],
    ['σ/r ≈ 0.12, the worst case for four strata', [40, 40], [20, 20, 20, 20], 2.5],
  ]
  test.each(cases)('%s', (_name, halfSize, radii, sigma) => {
    // Radii clamped as the material clamps them.
    const limit = Math.min(halfSize[0], halfSize[1])
    const clamped = radii.map((v) => Math.min(v, limit)) as unknown as Vec4
    const { worst, at } = worstError(halfSize, clamped, sigma)
    expect(worst, `worst error at ${at}`).toBeLessThanOrEqual(BRUTE_FORCE_TOLERANCE)
  })
})
