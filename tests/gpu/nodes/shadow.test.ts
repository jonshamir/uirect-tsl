import { expect, test } from 'vitest'
import { vec4 } from 'three/tsl'
import { blurredRoundedBoxCoverage, erf, roundedBoxShadow } from '../../../src/nodes/shadow.ts'
import * as ref from '../../../src/reference/shadow.ts'
import type { Vec2, Vec4 } from '../../../src/reference/sdf.ts'
import { describeBackends, maxAbsDiff } from '../backends.ts'
import { evalNode } from '../harness.ts'

// Per case: p on a 31×31 grid over the box ± 4σ (offset off the axes and quadrant seams).
// Radii are pre-clamped to min(halfSize), as the material clamps them.
const CASES: [Vec2, Vec4][] = [
  [
    [30, 20],
    [5, 20, 20, 0],
  ],
  [
    [60, 5],
    [0, 5, 0, 5],
  ],
  [
    [15, 15],
    [0, 0, 0, 0],
  ],
]
const SIGMAS = [0.5, 2, 8, 30]

const a: number[] = []
const b: number[] = []
const c: number[] = []
const push = (p: Vec2, h: Vec2, r: Vec4, sigma: number) => {
  a.push(p[0], p[1], h[0], h[1])
  b.push(...r)
  c.push(sigma, 0, 0, 0)
}
for (const [h, r] of CASES)
  for (const sigma of SIGMAS)
    for (let i = 0; i <= 30; i++)
      for (let j = 0; j <= 30; j++) {
        const ex = h[0] + 4 * sigma
        const ey = h[1] + 4 * sigma
        push([-ex + (2 * ex * i) / 30 + 0.0137, -ey + (2 * ey * j) / 30 + 0.0071], h, r, sigma)
      }
// Degenerate inputs: σ = 0 (zero pixel width) and a zero-size box.
for (const p of [
  [0, 0],
  [10, 0],
  [3, 4],
  [-0.2, 0.1],
] as Vec2[]) {
  push(p, [10, 10], [2, 2, 2, 2], 0)
  push(p, [0, 0], [0, 0, 0, 0], 2)
  push(p, [0, 0], [0, 0, 0, 0], 0)
}
const posHalf = new Float32Array(a)
const radii = new Float32Array(b)
const sigma = new Float32Array(c)
const count = posHalf.length / 4

describeBackends('nodes: shadow', (_backend, getRenderer) => {
  test('erf, roundedBoxShadow and blurredRoundedBoxCoverage match their CPU twins within 1e-4', async () => {
    const out = await evalNode(
      getRenderer(),
      ([ph, r, s]) =>
        vec4(
          blurredRoundedBoxCoverage(ph!.xy, ph!.zw, s!.x, r!),
          roundedBoxShadow(ph!.xy, ph!.zw, s!.x, r!),
          erf(ph!.x.div(10)),
          0,
        ),
      [posHalf, radii, sigma],
      count,
    )
    const expected = new Float32Array(count * 4)
    for (let i = 0; i < count; i++) {
      const o = i * 4
      const p: Vec2 = [posHalf[o]!, posHalf[o + 1]!]
      const h: Vec2 = [posHalf[o + 2]!, posHalf[o + 3]!]
      const r: Vec4 = [radii[o]!, radii[o + 1]!, radii[o + 2]!, radii[o + 3]!]
      expected[o] = ref.blurredRoundedBoxCoverage(p, h, sigma[o]!, r)
      expected[o + 1] = ref.roundedBoxShadow(p, h, sigma[o]!, r)
      expected[o + 2] = ref.erf(p[0] / 10)
    }
    expect(out.some(Number.isNaN)).toBe(false)
    expect(maxAbsDiff(out, expected)).toBeLessThanOrEqual(1e-4)
  })
})
