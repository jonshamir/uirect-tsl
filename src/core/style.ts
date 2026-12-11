import type { Texture } from 'three/webgpu'
import { parseColor, type ColorInput, type RGBA } from './colorInput.ts'

export type BorderAlign = 'inside' | 'middle' | 'outside'
export type Vec3Tuple = [number, number, number]
export type Radii = [number, number, number, number]

/** Where the border sits relative to the rect's edge, as the shader's align value. */
export const ALIGN_VALUE: Readonly<Record<BorderAlign, number>> = {
  inside: 0,
  middle: 0.5,
  outside: 1,
}

/**
 * One `boxShadow` entry, authored partially: an unset field inherits the shadow currently at
 * that index, or {@link DEFAULT_SHADOW} for a new index. Index 0 is topmost, as in CSS.
 */
export interface ShadowStyle {
  inset?: boolean
  color?: ColorInput
  /** Blur radius; sigma is half of it, as in CSS. */
  blur?: number
  /** Grows the shadow on each side, as in CSS. */
  spread?: number
  offset?: readonly [number, number, number]
}

/** A partial style: unset props keep their current value. */
export interface UIRectStyle {
  size?: readonly [number, number]
  backgroundColor?: ColorInput
  /** Multiplies the alpha of the fill, the border and every shadow. */
  opacity?: number
  /** One radius, or `[topLeft, topRight, bottomRight, bottomLeft]`. */
  borderRadius?: number | readonly [number, number, number, number]
  borderWidth?: number
  borderColor?: ColorInput
  borderAlign?: BorderAlign
  /** `[]` removes every shadow, like CSS `box-shadow: none`. */
  boxShadow?: readonly ShadowStyle[]
  /** Paint order inside the batch; ties keep insertion order. */
  zIndex?: number
  /** Width of the bevel shading inside the edge; 0 for none. */
  bevelWidth?: number
  /** How strongly the bevel shades; 0 for none. */
  bevelStrength?: number
  /**
   * Texture for the fill, tinted by `backgroundColor`. Drawn only by a batch whose `map` is
   * the same texture (one texture per batch); `null` for none.
   */
  map?: Texture | null
}

export interface ResolvedShadow {
  inset: boolean
  color: RGBA
  blur: number
  spread: number
  offset: Vec3Tuple
}

/** Every prop set, colours as sRGB {@link RGBA}. */
export interface ResolvedStyle {
  size: [number, number]
  backgroundColor: RGBA
  opacity: number
  borderRadius: Radii
  borderWidth: number
  borderColor: RGBA
  borderAlign: BorderAlign
  boxShadow: ResolvedShadow[]
  zIndex: number
  bevelWidth: number
  bevelStrength: number
  map: Texture | null
}

/** Unity's `UIRectShadow.Default`. */
export const DEFAULT_SHADOW: Readonly<ResolvedShadow> = Object.freeze({
  inset: false,
  color: [0, 0, 0, 0.5],
  blur: 10,
  spread: 0,
  offset: [0, -5, 0],
} satisfies ResolvedShadow)

export const DEFAULT_STYLE: Readonly<ResolvedStyle> = Object.freeze({
  size: [100, 100],
  backgroundColor: [1, 1, 1, 1],
  opacity: 1,
  borderRadius: [0, 0, 0, 0],
  borderWidth: 0,
  borderColor: [0, 0, 0, 1],
  borderAlign: 'inside',
  boxShadow: [],
  zIndex: 0,
  bevelWidth: 0,
  bevelStrength: 1,
  map: null,
} satisfies ResolvedStyle)

/** Non-negative and finite; NaN and negatives become 0. */
const length = (v: number) => (v > 0 && v !== Infinity ? v : 0)
const finite = (v: number) => (Number.isFinite(v) ? v : 0)
const clamp01 = (v: number) => (v > 0 ? (v < 1 ? v : 1) : 0)

function radii(r: number | readonly [number, number, number, number]): Radii {
  return typeof r === 'number'
    ? [length(r), length(r), length(r), length(r)]
    : [length(r[0]), length(r[1]), length(r[2]), length(r[3])]
}

function align(a: BorderAlign): BorderAlign {
  if (!(a in ALIGN_VALUE))
    throw new TypeError(`uirect-tsl: invalid borderAlign ${JSON.stringify(a)}`)
  return a
}

function copyShadow(s: Readonly<ResolvedShadow>): ResolvedShadow {
  return { ...s, color: [...s.color], offset: [...s.offset] }
}

function resolveShadow(patch: ShadowStyle, base: Readonly<ResolvedShadow>): ResolvedShadow {
  const o = patch.offset
  return {
    inset: patch.inset ?? base.inset,
    color: patch.color === undefined ? [...base.color] : parseColor(patch.color),
    blur: patch.blur === undefined ? base.blur : length(patch.blur),
    spread: patch.spread === undefined ? base.spread : length(patch.spread),
    offset: o === undefined ? [...base.offset] : [finite(o[0]), finite(o[1]), finite(o[2])],
  }
}

/**
 * Applies the set props of `patch` over `current` and returns a new resolved style. Shadows
 * merge by index: each entry inherits unset fields from the current shadow at that index (or
 * {@link DEFAULT_SHADOW}), and the result has exactly as many shadows as `patch.boxShadow`.
 * Port of Unity's `IUIRectExtensions.ApplyStyle`.
 */
export function mergeStyle(current: Readonly<ResolvedStyle>, patch: UIRectStyle): ResolvedStyle {
  const p = patch
  return {
    size: p.size === undefined ? [...current.size] : [length(p.size[0]), length(p.size[1])],
    backgroundColor:
      p.backgroundColor === undefined
        ? [...current.backgroundColor]
        : parseColor(p.backgroundColor),
    opacity: p.opacity === undefined ? current.opacity : clamp01(p.opacity),
    borderRadius: p.borderRadius === undefined ? [...current.borderRadius] : radii(p.borderRadius),
    borderWidth: p.borderWidth === undefined ? current.borderWidth : length(p.borderWidth),
    borderColor: p.borderColor === undefined ? [...current.borderColor] : parseColor(p.borderColor),
    borderAlign: p.borderAlign === undefined ? current.borderAlign : align(p.borderAlign),
    boxShadow:
      p.boxShadow === undefined
        ? current.boxShadow.map(copyShadow)
        : p.boxShadow.map((s, i) => resolveShadow(s, current.boxShadow[i] ?? DEFAULT_SHADOW)),
    zIndex: p.zIndex === undefined ? current.zIndex : finite(p.zIndex),
    bevelWidth: p.bevelWidth === undefined ? current.bevelWidth : length(p.bevelWidth),
    bevelStrength: p.bevelStrength === undefined ? current.bevelStrength : length(p.bevelStrength),
    map: p.map === undefined ? current.map : p.map,
  }
}

/** Whether the rect draws a bevel: it needs both a width and a strength (Unity `UsesBevel`). */
export function hasBevel(style: Readonly<ResolvedStyle>): boolean {
  return Math.min(style.bevelWidth, style.bevelStrength) > 0
}

/** A full style from a partial one, over {@link DEFAULT_STYLE}. */
export function resolveStyle(patch: UIRectStyle = {}): ResolvedStyle {
  return mergeStyle(DEFAULT_STYLE, patch)
}

/** A shadow with no blur, spread or offset draws nothing and is skipped (Unity `IsVisible`). */
export function isShadowVisible(s: Readonly<ResolvedShadow>): boolean {
  return s.blur > 0 || s.spread > 0 || s.offset[0] !== 0 || s.offset[1] !== 0 || s.offset[2] !== 0
}
