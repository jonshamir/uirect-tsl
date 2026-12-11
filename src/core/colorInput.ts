import { Color } from 'three/webgpu'
import { linearToSrgb } from '../reference/color.ts'

/** Straight-alpha colour in sRGB, each channel in [0, 1]. */
export type RGBA = [number, number, number, number]

/**
 * A colour as users write it:
 * - a CSS string: `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`, `rgb()` or `rgba()` (comma or
 *   space syntax, optional `/ alpha`, numbers or percentages), `transparent`, or a named colour
 * - a hex number such as `0xff8800` (sRGB, as in three.js)
 * - a three.js `Color` (read from the linear working space)
 * - an `[r, g, b]` or `[r, g, b, a]` tuple in sRGB, each in [0, 1]
 */
export type ColorInput =
  | string
  | number
  | Color
  | readonly [number, number, number]
  | readonly [number, number, number, number]

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)

function invalid(input: unknown): never {
  throw new TypeError(`uirect-tsl: invalid colour ${JSON.stringify(input)}`)
}

function fromHexNumber(hex: number): RGBA {
  return [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255, 1]
}

function parseHex(input: string, digits: string): RGBA {
  if (!/^[0-9a-f]+$/i.test(digits)) invalid(input)
  if (digits.length === 3 || digits.length === 4) {
    const v = [...digits].map((d) => parseInt(d + d, 16) / 255)
    return [v[0]!, v[1]!, v[2]!, v[3] ?? 1]
  }
  if (digits.length === 6 || digits.length === 8) {
    const v = digits.match(/../g)!.map((d) => parseInt(d, 16) / 255)
    return [v[0]!, v[1]!, v[2]!, v[3] ?? 1]
  }
  return invalid(input)
}

/** One channel token: `128` (of 255) or `50%`. Alpha tokens are `0.5` or `50%`. */
function channel(token: string, input: string, isAlpha: boolean): number {
  const percent = token.endsWith('%')
  const text = percent ? token.slice(0, -1) : token
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(text)) invalid(input)
  const n = Number(text)
  return clamp01(percent ? n / 100 : isAlpha ? n : n / 255)
}

function parseFunctional(input: string, args: string): RGBA {
  let tokens: string[]
  let alpha: string | undefined
  if (args.includes(',')) {
    tokens = args.split(',').map((t) => t.trim())
    if (tokens.length === 4) alpha = tokens.pop()
  } else {
    const [main, a, ...rest] = args.split('/').map((t) => t.trim())
    if (rest.length > 0 || main === undefined) invalid(input)
    tokens = main.split(/\s+/)
    alpha = a
  }
  if (tokens.length !== 3) invalid(input)
  return [
    channel(tokens[0]!, input, false),
    channel(tokens[1]!, input, false),
    channel(tokens[2]!, input, false),
    alpha === undefined ? 1 : channel(alpha, input, true),
  ]
}

function parseString(input: string): RGBA {
  const s = input.trim().toLowerCase()
  if (s.startsWith('#')) return parseHex(input, s.slice(1))
  const fn = /^rgba?\((.*)\)$/.exec(s)
  if (fn) return parseFunctional(input, fn[1]!)
  if (s === 'transparent') return [0, 0, 0, 0]
  const named = (Color.NAMES as Record<string, number | undefined>)[s]
  if (named !== undefined) return fromHexNumber(named)
  return invalid(input)
}

/** Converts any {@link ColorInput} to a fresh straight-alpha sRGB {@link RGBA}. */
export function parseColor(input: ColorInput): RGBA {
  if (typeof input === 'string') return parseString(input)
  if (typeof input === 'number') return fromHexNumber(input)
  if ((input as Partial<Color>).isColor === true) {
    // Duck-typed like three itself, so a Color from a second copy of three still works.
    // Its channels are in the linear working space.
    const c = input as Color
    return [clamp01(linearToSrgb(c.r)), clamp01(linearToSrgb(c.g)), clamp01(linearToSrgb(c.b)), 1]
  }
  if (Array.isArray(input) && (input.length === 3 || input.length === 4)) {
    const values = input as readonly number[]
    if (values.some((v) => typeof v !== 'number' || Number.isNaN(v))) invalid(input)
    return [clamp01(values[0]!), clamp01(values[1]!), clamp01(values[2]!), clamp01(values[3] ?? 1)]
  }
  return invalid(input)
}
