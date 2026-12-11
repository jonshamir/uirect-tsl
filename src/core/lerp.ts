import { parseColor, type ColorInput, type RGBA } from './colorInput.ts'
import { DEFAULT_SHADOW, type ShadowStyle, type UIRectStyle } from './style.ts'

const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const clamp01 = (t: number) => (t > 0 ? (t < 1 ? t : 1) : 0)

function lerpNumber(a: number | undefined, b: number | undefined, t: number) {
  return a === undefined || b === undefined ? undefined : lerp(a, b, t)
}

function lerpTuple<T extends readonly number[]>(a: T | undefined, b: T | undefined, t: number) {
  return a === undefined || b === undefined
    ? undefined
    : (a.map((v, i) => lerp(v, b[i]!, t)) as unknown as T)
}

function lerpColor(
  a: ColorInput | undefined,
  b: ColorInput | undefined,
  t: number,
): RGBA | undefined {
  return a === undefined || b === undefined ? undefined : lerpTuple(parseColor(a), parseColor(b), t)
}

type RadiusInput = NonNullable<UIRectStyle['borderRadius']>
const radiusTuple = (r: RadiusInput): readonly [number, number, number, number] =>
  typeof r === 'number' ? [r, r, r, r] : r

function lerpShadow(a: ShadowStyle, b: ShadowStyle, t: number): ShadowStyle {
  return {
    inset: b.inset, // booleans cannot interpolate: the target wins
    color: lerpColor(a.color, b.color, t),
    blur: lerpNumber(a.blur, b.blur, t),
    spread: lerpNumber(a.spread, b.spread, t),
    offset: lerpTuple(a.offset, b.offset, t),
  }
}

/** A copy of `s` with its colour's alpha replaced; an unset colour uses the default's. */
function withAlpha(s: ShadowStyle, alpha: number): ShadowStyle {
  const color = s.color === undefined ? ([...DEFAULT_SHADOW.color] as RGBA) : parseColor(s.color)
  color[3] = alpha
  return { ...s, color, offset: s.offset && [...s.offset] }
}

const baseAlpha = (s: ShadowStyle) =>
  s.color === undefined ? DEFAULT_SHADOW.color[3] : parseColor(s.color)[3]

function lerpShadows(
  a: readonly ShadowStyle[] | undefined,
  b: readonly ShadowStyle[] | undefined,
  t: number,
  buffer: ShadowStyle[] | undefined,
): ShadowStyle[] | undefined {
  if (a === undefined || b === undefined) return undefined
  const shared = Math.min(a.length, b.length)
  const out = buffer ?? []
  out.length = 0
  for (let i = 0; i < shared; i++) out.push(lerpShadow(a[i]!, b[i]!, t))
  // Count changes fade alpha with a clamped t so an overshooting curve cannot push alpha past
  // its endpoints. Source-only shadows are dropped once fully faded at t >= 1.
  const fade = clamp01(t)
  if (t < 1)
    for (let i = shared; i < a.length; i++)
      out.push(withAlpha(a[i]!, lerp(baseAlpha(a[i]!), 0, fade)))
  for (let i = shared; i < b.length; i++)
    out.push(withAlpha(b[i]!, lerp(0, baseAlpha(b[i]!), fade)))
  return out
}

/**
 * Interpolates two partial styles, unclamped, for tweens and springs. A prop unset on either
 * side comes out unset, so `setStyle` leaves it alone. Colours interpolate in sRGB, as in Unity
 * and CSS. `borderAlign` and `zIndex` do not interpolate and come out unset. Shadows match by
 * index; extra shadows fade their alpha in or out so count changes animate. Pass
 * `shadowBuffer` to reuse one array per frame. Port of Unity's `UIRectStyle.Lerp`.
 */
export function lerpStyle(
  a: UIRectStyle,
  b: UIRectStyle,
  t: number,
  shadowBuffer?: ShadowStyle[],
): UIRectStyle {
  return {
    size: lerpTuple(a.size, b.size, t),
    backgroundColor: lerpColor(a.backgroundColor, b.backgroundColor, t),
    opacity: lerpNumber(a.opacity, b.opacity, t),
    borderRadius:
      a.borderRadius === undefined || b.borderRadius === undefined
        ? undefined
        : lerpTuple(radiusTuple(a.borderRadius), radiusTuple(b.borderRadius), t),
    borderWidth: lerpNumber(a.borderWidth, b.borderWidth, t),
    borderColor: lerpColor(a.borderColor, b.borderColor, t),
    boxShadow: lerpShadows(a.boxShadow, b.boxShadow, t, shadowBuffer),
    bevelWidth: lerpNumber(a.bevelWidth, b.bevelWidth, t),
    bevelStrength: lerpNumber(a.bevelStrength, b.bevelStrength, t),
  }
}
