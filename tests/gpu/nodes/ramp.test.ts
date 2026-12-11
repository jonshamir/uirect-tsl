import { expect, test } from 'vitest'
import { abs, vec4 } from 'three/tsl'
import { edgeCoverage, smoothRamp } from '../../../src/nodes/ramp.ts'
import * as ref from '../../../src/reference/ramp.ts'
import { describeBackends, maxAbsDiff } from '../backends.ts'
import { evalNode } from '../harness.ts'

// edge0, edge1 ∈ {−1, 0, 0.5, 1, 2} (increasing, reversed and equal pairs) × 160 values of x.
const EDGES = [-1, 0, 0.5, 1, 2]
const samples: number[] = []
for (const e0 of EDGES)
  for (const e1 of EDGES) for (let k = 0; k < 160; k++) samples.push(e0, e1, -2.0123 + k / 40, 0)
const input = new Float32Array(samples)
const count = input.length / 4

describeBackends('nodes: smoothRamp and edgeCoverage', (_backend, getRenderer) => {
  test('match their CPU twins within 1e-4', async () => {
    const out = await evalNode(
      getRenderer(),
      ([s]) => vec4(smoothRamp(s!.x, s!.y, s!.z), edgeCoverage(s!.z, s!.x, abs(s!.y)), 0, 0),
      [input],
      count,
    )
    const expected = new Float32Array(count * 4)
    for (let i = 0; i < count; i++) {
      const [e0, e1, x] = [input[i * 4]!, input[i * 4 + 1]!, input[i * 4 + 2]!]
      expected[i * 4] = ref.smoothRamp(e0, e1, x)
      expected[i * 4 + 1] = ref.edgeCoverage(x, e0, Math.abs(e1))
    }
    expect(maxAbsDiff(out, expected)).toBeLessThanOrEqual(1e-4)
  })
})
