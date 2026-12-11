import { expect, test } from 'vitest'
import { vec4 } from 'three/tsl'
import { border } from '../../../src/nodes/border.ts'
import * as ref from '../../../src/reference/border.ts'
import { describeBackends, maxAbsDiff } from '../backends.ts'
import { evalNode } from '../harness.ts'

// dist over [−3, 3] × pixel width {0, 0.1, 1} × width {0, 0.05, 0.5, 2} × align {0, 0.5, 1}.
const samples: number[] = []
for (const pw of [0, 0.1, 1])
  for (const width of [0, 0.05, 0.5, 2])
    for (const align of [0, 0.5, 1])
      for (let k = 0; k < 120; k++) samples.push(-3.0113 + k * 0.05, pw, width, align)
const input = new Float32Array(samples)
const count = input.length / 4

describeBackends('nodes: border', (_backend, getRenderer) => {
  test('matches its CPU twin within 1e-4', async () => {
    const out = await evalNode(
      getRenderer(),
      ([s]) => vec4(border(s!.x, s!.y, s!.z, s!.w), 0, 0),
      [input],
      count,
    )
    const expected = new Float32Array(count * 4)
    for (let i = 0; i < count; i++) {
      const o = i * 4
      expected.set(ref.border(input[o]!, input[o + 1]!, input[o + 2]!, input[o + 3]!), o)
    }
    expect(maxAbsDiff(out, expected)).toBeLessThanOrEqual(1e-4)
  })
})
