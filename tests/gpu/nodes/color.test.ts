import { expect, test } from 'vitest'
import { vec4 } from 'three/tsl'
import { linearToSrgb, over, srgbToLinear } from '../../../src/nodes/color.ts'
import * as ref from '../../../src/reference/color.ts'
import { describeBackends, maxAbsDiff } from '../backends.ts'
import { evalNode } from '../harness.ts'

// Deterministic pseudo-random colours, with alpha forced to 0 or 1 on some samples.
function colours(count: number, seed: number): Float32Array {
  const out = new Float32Array(count * 4)
  let s = seed
  const rand = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646
  for (let i = 0; i < count; i++) {
    for (let c = 0; c < 3; c++) out[i * 4 + c] = rand()
    out[i * 4 + 3] = i % 7 === 0 ? 0 : i % 5 === 0 ? 1 : rand()
  }
  return out
}

const COUNT = 2048
const base = colours(COUNT, 7)
const top = colours(COUNT, 1234)
// Transfer inputs: [−0.1, 1.1] including both linear segments and their thresholds.
const ramp = new Float32Array(COUNT * 4)
for (let i = 0; i < COUNT * 4; i++) ramp[i] = -0.1 + (1.2 * i) / (COUNT * 4)
ramp.set([0.0031308, 0.04045, 0, 1], 0)

describeBackends('nodes: over and sRGB transfer', (_backend, getRenderer) => {
  test('over matches its CPU twin within 1e-4', async () => {
    const out = await evalNode(getRenderer(), ([b, t]) => over(b!, t!), [base, top], COUNT)
    const expected = new Float32Array(COUNT * 4)
    for (let i = 0; i < COUNT; i++) {
      const o = i * 4
      expected.set(
        ref.over(
          Array.from(base.subarray(o, o + 4)) as never,
          Array.from(top.subarray(o, o + 4)) as never,
        ),
        o,
      )
    }
    expect(maxAbsDiff(out, expected)).toBeLessThanOrEqual(1e-4)
  })

  test('linearToSrgb and srgbToLinear match their CPU twins within 1e-4', async () => {
    const enc = await evalNode(getRenderer(), ([c]) => vec4(linearToSrgb(c!.xyz), 0), [ramp], COUNT)
    const dec = await evalNode(getRenderer(), ([c]) => vec4(srgbToLinear(c!.xyz), 0), [ramp], COUNT)
    const expEnc = new Float32Array(COUNT * 4)
    const expDec = new Float32Array(COUNT * 4)
    for (let i = 0; i < COUNT; i++)
      for (let c = 0; c < 3; c++) {
        expEnc[i * 4 + c] = ref.linearToSrgb(ramp[i * 4 + c]!)
        expDec[i * 4 + c] = ref.srgbToLinear(ramp[i * 4 + c]!)
      }
    expect(maxAbsDiff(enc, expEnc)).toBeLessThanOrEqual(1e-4)
    expect(maxAbsDiff(dec, expDec)).toBeLessThanOrEqual(1e-4)
  })
})
