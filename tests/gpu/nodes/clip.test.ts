import { expect, test } from 'vitest'
import { vec2, vec4 } from 'three/tsl'
import { roundedClipCoverage } from '../../../src/nodes/clip.ts'
import * as ref from '../../../src/reference/clip.ts'
import type { FloatNode, Vec2Node, Vec4Node } from '../../../src/nodes/types.ts'
import { describeBackends, maxAbsDiff } from '../backends.ts'
import { evalNode } from '../harness.ts'

// Per sample: (x, y, pixel width, half size) and (radius, 0, 0, 0); local over [−15, 15]².
const a: number[] = []
const b: number[] = []
for (const half of [0, 5, 10])
  for (const radius of [0, 3, 10])
    for (const pw of [0, 0.5, 2])
      for (let k = 0; k < 152; k++) {
        a.push(-15.013 + (k % 19) * 1.66, -15.007 + Math.floor(k / 19) * 3.71, pw, half)
        b.push(radius, 0, 0, 0)
      }
const inputA = new Float32Array(a)
const inputB = new Float32Array(b)
const count = inputA.length / 4

describeBackends('nodes: roundedClipCoverage', (_backend, getRenderer) => {
  test('matches its CPU twin within 1e-4', async () => {
    const out = await evalNode(
      getRenderer(),
      ([s, t]) => {
        const half = vec2(s!.w, s!.w) as Vec2Node
        const radii = vec4(t!.x, t!.x, t!.x, t!.x) as Vec4Node
        return vec4(roundedClipCoverage(s!.xy as Vec2Node, half, radii, s!.z as FloatNode), 0, 0, 0)
      },
      [inputA, inputB],
      count,
    )
    const expected = new Float32Array(count * 4)
    for (let i = 0; i < count; i++) {
      const o = i * 4
      const h = inputA[o + 3]!
      const r = inputB[o]!
      expected[o] = ref.roundedClipCoverage(
        [inputA[o]!, inputA[o + 1]!],
        [h, h],
        [r, r, r, r],
        inputA[o + 2]!,
      )
    }
    expect(maxAbsDiff(out, expected)).toBeLessThanOrEqual(1e-4)
  })
})
