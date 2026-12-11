import { Matrix4 } from 'three/webgpu'
import { srgbToLinear } from '../reference/color.ts'
import type { RGBA } from './colorInput.ts'
import { FLOATS_PER_INSTANCE, RectMode } from './instanceGeometry.ts'
import { ALIGN_VALUE, isShadowVisible, type ResolvedShadow, type ResolvedStyle } from './style.ts'

const _shadowMatrix = new Matrix4()
const _offset = new Matrix4()

/** Instances one rect occupies: its fill plus one per visible shadow. */
export function runLength(style: Readonly<ResolvedStyle>): number {
  let n = 1
  for (const s of style.boxShadow) if (isShadowVisible(s)) n++
  return n
}

function writeColor(array: Float32Array, at: number, c: RGBA, opacity: number) {
  array[at] = srgbToLinear(c[0])
  array[at + 1] = srgbToLinear(c[1])
  array[at + 2] = srgbToLinear(c[2])
  array[at + 3] = c[3] * opacity
}

function writeInstanceFloats(
  array: Float32Array,
  index: number,
  style: Readonly<ResolvedStyle>,
  matrix: Matrix4,
  mode: RectMode,
  effect: number,
  color: RGBA,
  maskSlot: number,
): number {
  const b = index * FLOATS_PER_INSTANCE
  array.set(matrix.elements, b)
  array[b + 16] = style.size[0]
  array[b + 17] = style.size[1]
  array[b + 18] = mode
  array[b + 19] = effect
  array.set(style.borderRadius, b + 20)
  writeColor(array, b + 24, color, style.opacity)
  array[b + 32] = 0 // a4: align (fill only), bevel width, bevel strength, mask index
  array[b + 33] = 0
  array[b + 34] = 0
  array[b + 35] = maskSlot
  return b
}

function writeShadow(
  array: Float32Array,
  index: number,
  style: Readonly<ResolvedStyle>,
  matrix: Matrix4,
  s: ResolvedShadow,
  maskSlot: number,
) {
  if (s.inset) {
    const b = writeInstanceFloats(
      array,
      index,
      style,
      matrix,
      RectMode.InsetShadow,
      s.blur,
      s.color,
      maskSlot,
    )
    array.set(s.offset, b + 28)
    array[b + 31] = s.spread
  } else {
    // A drop shadow is the rect moved by its offset, in rect-local units.
    const m = _shadowMatrix.copy(matrix).multiply(_offset.makeTranslation(...s.offset))
    const b = writeInstanceFloats(
      array,
      index,
      style,
      m,
      RectMode.DropShadow,
      s.blur,
      s.color,
      maskSlot,
    )
    array[b + 28] = s.spread
    array[b + 29] = 0
    array[b + 30] = 0
    array[b + 31] = 0
  }
}
/**
 * Writes one rect's instances at `first` in paint order: visible drop shadows last to first,
 * then the fill, then visible inset shadows last to first (index 0 is topmost, as in CSS).
 * `matrix` is the rect's transform relative to the batch. Returns the instance count, which
 * equals {@link runLength}. `maskSlot` (a4.w) is the rect's nearest mask in the batch's
 * mask table, or −1; `textured` makes the fill sample the batch's map. Port of Unity's
 * `UIRectRenderer.Populate`.
 */
export function writeRun(
  array: Float32Array,
  first: number,
  style: Readonly<ResolvedStyle>,
  matrix: Matrix4,
  maskSlot = -1,
  textured = false,
): number {
  const shadows = style.boxShadow
  let i = first
  for (let k = shadows.length - 1; k >= 0; k--) {
    const s = shadows[k]!
    if (!s.inset && isShadowVisible(s)) writeShadow(array, i++, style, matrix, s, maskSlot)
  }
  const b = writeInstanceFloats(
    array,
    i++,
    style,
    matrix,
    textured ? RectMode.TexturedFill : RectMode.Fill,
    style.borderWidth,
    style.backgroundColor,
    maskSlot,
  )
  writeColor(array, b + 28, style.borderColor, style.opacity)
  array[b + 32] = ALIGN_VALUE[style.borderAlign]
  array[b + 33] = style.bevelWidth
  array[b + 34] = style.bevelStrength
  for (let k = shadows.length - 1; k >= 0; k--) {
    const s = shadows[k]!
    if (s.inset && isShadowVisible(s)) writeShadow(array, i++, style, matrix, s, maskSlot)
  }
  return i - first
}
