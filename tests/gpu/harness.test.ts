import { expect, test } from 'vitest'
import { vec4 } from 'three/tsl'
import { describeBackends } from './backends.ts'
import { evalNode } from './harness.ts'

describeBackends('node harness', (_backend, getRenderer) => {
  test('identity returns its input exactly, in sample order', async () => {
    const count = 200 // not a multiple of the 64-wide input texture
    const input = new Float32Array(count * 4)
    for (let i = 0; i < input.length; i++) input[i] = i * 0.25 - 37.5
    const out = await evalNode(getRenderer(), ([a]) => a!, [input], count)
    expect(out.length).toBe(count * 4)
    expect(Array.from(out)).toEqual(Array.from(input))
  })

  test('combines several inputs', async () => {
    const a = new Float32Array([1, 2, 3, 4, 5, 6, 7, 8])
    const b = new Float32Array([10, 20, 30, 40, 50, 60, 70, 80])
    const out = await evalNode(getRenderer(), ([x, y]) => vec4(x!.add(y!)), [a, b], 2)
    expect(Array.from(out)).toEqual([11, 22, 33, 44, 55, 66, 77, 88])
  })
})
