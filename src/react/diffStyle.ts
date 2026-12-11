import { DEFAULT_SHADOW, DEFAULT_STYLE, type ShadowStyle, type UIRectStyle } from '../core/style.ts'

/** Every key of {@link UIRectStyle}: the props a `<UIRect>` turns into `setStyle` calls. */
export const STYLE_KEYS = [
  'size',
  'backgroundColor',
  'opacity',
  'borderRadius',
  'borderWidth',
  'borderColor',
  'borderAlign',
  'boxShadow',
  'zIndex',
  'bevelWidth',
  'bevelStrength',
  'map',
] as const satisfies readonly (keyof UIRectStyle)[]

const styleKeys: ReadonlySet<string> = new Set(STYLE_KEYS)

/** Splits component props into style props and everything else (transforms, events, children). */
export function pickStyle<P extends object>(props: P): [UIRectStyle, Omit<P, keyof UIRectStyle>] {
  const style: Record<string, unknown> = {}
  const rest: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(props)) {
    if (styleKeys.has(key)) style[key] = value
    else rest[key] = value
  }
  return [style as UIRectStyle, rest as Omit<P, keyof UIRectStyle>]
}

function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a)) {
    return Array.isArray(b) && a.length === b.length && a.every((v, i) => equal(v, b[i]))
  }
  if (Array.isArray(b)) return false
  // A texture is a GPU resource: the same one or a different one, never "equal by value".
  if ((a as { isTexture?: boolean }).isTexture || (b as { isTexture?: boolean }).isTexture) {
    return false
  }
  const ca = a as { isColor?: boolean; r: number; g: number; b: number }
  const cb = b as typeof ca
  if (ca.isColor || cb.isColor) {
    return ca.isColor === cb.isColor && ca.r === cb.r && ca.g === cb.g && ca.b === cb.b
  }
  const ka = Object.keys(a).filter((k) => (a as Record<string, unknown>)[k] !== undefined)
  const kb = Object.keys(b).filter((k) => (b as Record<string, unknown>)[k] !== undefined)
  return (
    ka.length === kb.length &&
    ka.every((k) => equal((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
  )
}

/** A shadow with every unset field taken from {@link DEFAULT_SHADOW}, not from the current one. */
function resolveShadow(shadow: ShadowStyle): ShadowStyle {
  const out: Record<string, unknown> = { ...DEFAULT_SHADOW }
  for (const [key, value] of Object.entries(shadow)) if (value !== undefined) out[key] = value
  return out as ShadowStyle
}

/**
 * The `setStyle` patch that takes a rect from declared style `prev` to declared style `next`,
 * or `null` if nothing changed. Values are compared by value, so arrays rebuilt every render
 * cost nothing. A key that is no longer declared reverts to its default, and a changed
 * `boxShadow` list is emitted with every field resolved against the default shadow, so the
 * result is the same as applying `next` to a fresh rect. Keys that stay unchanged are left
 * alone, so imperative `setStyle` calls on them (animation) survive re-renders.
 */
export function diffStyle(prev: UIRectStyle | undefined, next: UIRectStyle): UIRectStyle | null {
  const patch: Record<string, unknown> = {}
  let changed = false
  for (const key of STYLE_KEYS) {
    const before = prev?.[key]
    const after = next[key]
    if (equal(before, after)) continue
    changed = true
    if (after === undefined) patch[key] = DEFAULT_STYLE[key]
    else if (key === 'boxShadow') patch[key] = (after as readonly ShadowStyle[]).map(resolveShadow)
    else patch[key] = after
  }
  return changed ? (patch as UIRectStyle) : null
}
