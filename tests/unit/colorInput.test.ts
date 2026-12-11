import { Color } from 'three/webgpu'
import { describe, expect, test } from 'vitest'
import { parseColor } from '../../src/core/colorInput.ts'

function close(actual: readonly number[], expected: readonly number[], eps = 1e-4) {
  expect(actual).toHaveLength(4)
  actual.forEach((v, i) => expect(v).toBeCloseTo(expected[i]!, -Math.log10(eps)))
}

describe('parseColor', () => {
  test('hex strings: 3, 4, 6 and 8 digits', () => {
    close(parseColor('#fff'), [1, 1, 1, 1])
    close(parseColor('#0004'), [0, 0, 0, 0x44 / 255])
    close(parseColor('#336699'), [0.2, 0.4, 0.6, 1])
    close(parseColor('#33669980'), [0.2, 0.4, 0.6, 128 / 255])
    close(parseColor('#ABCDEF'), [0xab / 255, 0xcd / 255, 0xef / 255, 1])
  })

  test('functional rgb() and rgba()', () => {
    close(parseColor('rgba(255, 0, 0, 0.12)'), [1, 0, 0, 0.12])
    close(parseColor('rgb(0 128 255 / 50%)'), [0, 128 / 255, 1, 0.5])
    close(parseColor('rgb(100%, 0%, 0%)'), [1, 0, 0, 1])
    close(parseColor('  RGB( 10 , 20 , 30 )  '), [10 / 255, 20 / 255, 30 / 255, 1])
  })

  test('keywords', () => {
    close(parseColor('transparent'), [0, 0, 0, 0])
    close(parseColor('rebeccapurple'), [0x66 / 255, 0x33 / 255, 0x99 / 255, 1])
    close(parseColor('White'), [1, 1, 1, 1])
  })

  test('hex number is sRGB', () => {
    close(parseColor(0x336699), [0.2, 0.4, 0.6, 1])
  })

  test('three Color is read from the linear working space', () => {
    close(parseColor(new Color(0.5, 0.5, 0.5)), [0.735357, 0.735357, 0.735357, 1])
  })

  test('a Color from another copy of three is recognised by isColor', () => {
    const foreign = { isColor: true, r: 0.5, g: 0.5, b: 0.5 }
    close(parseColor(foreign as unknown as Color), [0.735357, 0.735357, 0.735357, 1])
  })

  test('tuples are sRGB, alpha optional', () => {
    close(parseColor([0.2, 0.4, 0.6]), [0.2, 0.4, 0.6, 1])
    close(parseColor([0.2, 0.4, 0.6, 0.3]), [0.2, 0.4, 0.6, 0.3])
  })

  test('alpha and channels clamp to [0, 1]', () => {
    close(parseColor([2, -1, 0.5, 3]), [1, 0, 0.5, 1])
    close(parseColor('rgba(300, 0, 0, -1)'), [1, 0, 0, 0])
  })

  test('the result is a fresh array', () => {
    const a = parseColor('#fff')
    a[0] = 0
    expect(parseColor('#fff')[0]).toBe(1)
  })

  test.each(['#ggg', 'nope', 'rgb(1,2)', '#12345', '', 'rgb(a, b, c)'])(
    'invalid %j throws a TypeError naming the input',
    (input) => {
      expect(() => parseColor(input)).toThrow(TypeError)
      expect(() => parseColor(input)).toThrow(JSON.stringify(input))
    },
  )

  test('NaN in a tuple throws', () => {
    expect(() => parseColor([Number.NaN, 0, 0])).toThrow(TypeError)
  })
})
