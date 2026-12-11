import { expect, test } from 'vitest'
import { vec4 } from 'three/tsl'
import { sdgRoundedBox } from '../../../src/nodes/sdf.ts'
import * as ref from '../../../src/reference/sdf.ts'
import { describeBackends, maxAbsDiff } from '../backends.ts'
import { evalNode } from '../harness.ts'

// p on a 41×41 grid over [−3, 3]², offset so no sample sits exactly on a gradient seam,
// × half sizes (square, wide, zero) × radii (sharp, uniform, mixed).
const HALVES: ref.Vec2[] = [
  [1, 1],
  [2, 0.5],
  [0, 0],
]
const RADII: ref.Vec4[] = [
  [0, 0, 0, 0],
  [0.5, 0.5, 0.5, 0.5],
  [0.5, 0.1, 0.3, 0],
]
const a: number[] = []
const b: number[] = []
for (const h of HALVES)
  for (const r of RADII)
    for (let i = 0; i <= 40; i++)
      for (let j = 0; j <= 40; j++) {
        a.push(-3 + i * 0.15 + 0.0037, -3 + j * 0.15 + 0.0071, h[0], h[1])
        b.push(...r)
      }
const posHalf = new Float32Array(a)
const radii = new Float32Array(b)
const count = posHalf.length / 4

describeBackends('nodes: sdgRoundedBox', (_backend, getRenderer) => {
  test('matches its CPU twin within 1e-4', async () => {
    const out = await evalNode(
      getRenderer(),
      ([ph, r]) => vec4(sdgRoundedBox(ph!.xy, ph!.zw, r!), 0),
      [posHalf, radii],
      count,
    )
    const expected = new Float32Array(count * 4)
    for (let i = 0; i < count; i++) {
      const o = i * 4
      const sdg = ref.sdgRoundedBox(
        [posHalf[o]!, posHalf[o + 1]!],
        [posHalf[o + 2]!, posHalf[o + 3]!],
        [radii[o]!, radii[o + 1]!, radii[o + 2]!, radii[o + 3]!],
      )
      expected.set(sdg, o)
    }
    expect(maxAbsDiff(out, expected)).toBeLessThanOrEqual(1e-4)
  })
})
