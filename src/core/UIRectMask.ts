import { Matrix4, Object3D, Vector4, type Vector3 } from 'three/webgpu'
import { sdgRoundedBox } from '../reference/sdf.ts'
import { ALIGN_VALUE } from './style.ts'
import type { UIRect } from './UIRect.ts'

export interface UIRectMaskOptions {
  /** Take the shape from this rect: its frame, size and radii, inset by its border. */
  source?: UIRect
  /** Explicit shape, in the mask's own frame. Ignored when `source` is set. */
  size?: [number, number]
  /** (tl, tr, br, bl), or one radius for all four. With `size` only. */
  borderRadius?: number | [number, number, number, number]
}

/** A mask's rounded rect in its own frame, plus rows 0 and 1 of world → mask-local. */
export interface MaskClip {
  row0: Vector4
  row1: Vector4
  halfSize: [number, number]
  radii: [number, number, number, number]
}

let attached = 0
/** How many masks have a parent. Masks with none clip nothing anywhere. */
export const attachedMasks = (): number => attached
/** Whether any mask is in a scene graph; until then batches skip the ancestor walk. */
export const anyMasks = (): boolean => attached > 0

const _inverse = new Matrix4()

/**
 * Clips every `UIRect` below it in the scene graph to a rounded rect, antialiased, at any
 * rotation and scale. Nested masks intersect, up to four deep (`maskChain`).
 *
 * The shape comes from `source` (a rect: its frame, size and radii, inset by its border so
 * children sit inside it, as UIRect's `UIRectMask`) or from `size` and `borderRadius` in the
 * mask's own frame. Both are read on every update, so animating the source moves the clip in
 * the same frame.
 */
export class UIRectMask extends Object3D {
  readonly isUIRectMask = true
  override type = 'UIRectMask'
  source: UIRect | null
  size: [number, number] | null
  borderRadius: number | [number, number, number, number]
  private _warned = false
  private _attached = false
  /** Set by `copy` when the original's source was its parent: the clone's parent becomes it. */
  private _sourceIsParent = false

  constructor({ source, size, borderRadius = 0 }: UIRectMaskOptions = {}) {
    super()
    this.source = source ?? null
    this.size = size ?? null
    this.borderRadius = borderRadius
    this.addEventListener('added', () => {
      if (!this._attached) attached++
      this._attached = true
      if (this._sourceIsParent) {
        this._sourceIsParent = false
        if ((this.parent as Partial<UIRect>).isUIRect) this.source = this.parent as UIRect
      }
    })
    this.addEventListener('removed', () => {
      if (this._attached) attached--
      this._attached = false
    })
  }

  /**
   * Copies the shape. A source that is the original's own parent becomes the clone's parent
   * once the clone is added (as `clone()` on the parent does); any other source is shared.
   */
  override copy(source: this, recursive?: boolean): this {
    super.copy(source, recursive)
    this.size = source.size ? [...source.size] : null
    const r = source.borderRadius
    this.borderRadius = typeof r === 'number' ? r : [...r]
    this.source = source.source
    this._sourceIsParent = source.source !== null && source.source === source.parent
    return this
  }

  /**
   * Writes the clip into `out`. Returns false, after warning once, when the mask has no shape
   * (no `source` and no `size`): such a mask clips nothing. A degenerate frame or an empty
   * size writes rows that put every point outside an empty rect, so the mask clips everything.
   */
  computeClip(out: MaskClip): boolean {
    let w: number
    let h: number
    let radii: readonly number[]
    let inset = 0
    let frame: Matrix4
    if (this.source) {
      const s = this.source.style
      ;[w, h] = s.size
      radii = s.borderRadius
      inset = Math.max(s.borderWidth, 0) * (1 - ALIGN_VALUE[s.borderAlign])
      frame = this.source.matrixWorld
    } else if (this.size) {
      ;[w, h] = this.size
      const r = this.borderRadius
      radii = typeof r === 'number' ? [r, r, r, r] : r
      frame = this.matrixWorld
    } else {
      if (!this._warned) {
        this._warned = true
        console.warn('uirect-tsl: a UIRectMask needs a source rect or a size; it clips nothing')
      }
      return false
    }
    const halfW = Math.max(w / 2 - inset, 0)
    const halfH = Math.max(h / 2 - inset, 0)
    if (!(halfW > 0 && halfH > 0) || frame.determinant() === 0) {
      out.row0.set(0, 0, 0, 1)
      out.row1.set(0, 0, 0, 0)
      out.halfSize = [0, 0]
      out.radii = [0, 0, 0, 0]
      return true
    }
    // Outer radii clamp as the fill's do; inner radii are concentric with them.
    const outerLimit = Math.min(w, h) / 2
    const innerLimit = Math.min(halfW, halfH)
    const inner = (r: number) => Math.min(Math.max(Math.min(r, outerLimit) - inset, 0), innerLimit)
    out.radii = [inner(radii[0]!), inner(radii[1]!), inner(radii[2]!), inner(radii[3]!)]
    out.halfSize = [halfW, halfH]
    const e = _inverse.copy(frame).invert().elements
    out.row0.set(e[0]!, e[4]!, e[8]!, e[12]!)
    out.row1.set(e[1]!, e[5]!, e[9]!, e[13]!)
    return true
  }
}

/** The masks among `from` and its ancestors, nearest first, at most `depth` of them. */
export function maskChain(from: Object3D | null, depth = 4): UIRectMask[] {
  const chain: UIRectMask[] = []
  for (let o = from; o && chain.length < depth; o = o.parent)
    if ((o as Partial<UIRectMask>).isUIRectMask) chain.push(o as UIRectMask)
  return chain
}

const _clip: MaskClip = {
  row0: new Vector4(),
  row1: new Vector4(),
  halfSize: [0, 0],
  radii: [0, 0, 0, 0],
}
const _point = new Vector4()

/**
 * Whether the world point lies inside every mask of `chain` (on an edge counts as inside).
 * Masks with no shape clip nothing. The CPU side of the shader's clip, for hit tests.
 */
export function insideMasks(point: Vector3, chain: readonly UIRectMask[]): boolean {
  _point.set(point.x, point.y, point.z, 1)
  for (const mask of chain) {
    if (!mask.computeClip(_clip)) continue
    const local = [_clip.row0.dot(_point), _clip.row1.dot(_point)] as const
    if (sdgRoundedBox(local, _clip.halfSize, _clip.radii)[0] > 0) return false
  }
  return true
}
