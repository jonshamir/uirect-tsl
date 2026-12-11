import { describe, expect, test } from 'vitest'
import { sdgRoundedBox, type Vec4 } from '../../../src/reference/sdf.ts'

function expectSdg(actual: readonly number[], expected: readonly number[]) {
  expect(actual).toHaveLength(3)
  actual.forEach((v, i) => expect(v, `component ${i}`).toBeCloseTo(expected[i]!, 4))
}

const HALF = [1, 1] as const
const ZERO: Vec4 = [0, 0, 0, 0]

describe('sdgRoundedBox', () => {
  test('square box: inside, outside along an axis', () => {
    expectSdg(sdgRoundedBox([0, 0], HALF, ZERO), [-1, 0, 1])
    expectSdg(sdgRoundedBox([2, 0], HALF, ZERO), [1, 1, 0])
    expectSdg(sdgRoundedBox([0, -3], HALF, ZERO), [2, 0, -1])
  })

  test('rounded corners: distance and diagonal gradient', () => {
    expectSdg(sdgRoundedBox([2, 2], HALF, [0.5, 0.5, 0.5, 0.5]), [1.6213, 0.7071, 0.7071])
  })

  test('each radius applies to its own corner (tl, tr, br, bl), +y up', () => {
    expectSdg(sdgRoundedBox([-1, 1], HALF, [0.5, 0, 0, 0]), [0.2071, -0.7071, 0.7071])
    expectSdg(sdgRoundedBox([1, 1], HALF, [0, 0.5, 0, 0]), [0.2071, 0.7071, 0.7071])
    expectSdg(sdgRoundedBox([1, -1], HALF, [0, 0, 0.5, 0]), [0.2071, 0.7071, -0.7071])
    expectSdg(sdgRoundedBox([-1, -1], HALF, [0, 0, 0, 0.5]), [0.2071, -0.7071, -0.7071])
    // the other corners stay sharp
    expectSdg(sdgRoundedBox([1, 1], HALF, [0.5, 0, 0, 0]), [0, 0, 1])
  })

  test('works in local units on non-square boxes', () => {
    expectSdg(sdgRoundedBox([0, 0], [100, 50], [16, 16, 16, 16]), [-50, 0, 1])
    expectSdg(sdgRoundedBox([110, 0], [100, 50], [16, 16, 16, 16]), [10, 1, 0])
  })

  test('never returns NaN, even for a zero-size box', () => {
    for (let i = 0; i <= 100; i++)
      for (let j = 0; j <= 100; j++) {
        const r = sdgRoundedBox([(i - 50) / 25, (j - 50) / 25], [0, 0], ZERO)
        expect(r.some(Number.isNaN), `at ${i},${j}`).toBe(false)
      }
  })
})
