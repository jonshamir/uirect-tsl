import { Matrix4, Object3D } from 'three/webgpu'
import { mergeStyle, resolveStyle, type ResolvedStyle, type UIRectStyle } from './style.ts'
import type { UIRectBatch } from './UIRectBatch.ts'

/**
 * A rounded, bordered, shadowed rect. It is an invisible `Object3D`: put it anywhere in the
 * scene graph and its batch draws it at its world transform. Create one with
 * `batch.createRect(style)`, or construct it and pass it to `batch.addRect`.
 */
export class UIRect extends Object3D {
  readonly isUIRect = true
  override readonly type: string = 'UIRect'

  /** The batch that draws this rect, or null. Set by the batch. */
  batch: UIRectBatch | null = null

  /** @internal Resolved style; read through {@link style}. */
  _style: ResolvedStyle
  /** @internal First instance index of this rect's run, −1 when not drawn. */
  _first = -1
  /** @internal Instances in this rect's run as last written. */
  _count = 0
  /** @internal Insertion sequence in the batch, for stable paint order. */
  _seq = 0
  /** @internal `visible` as last seen by the batch. */
  _drawn = false
  private readonly _lastWorld = new Matrix4()

  constructor(style: UIRectStyle = {}) {
    super()
    this._style = resolveStyle(style)
  }

  /** The current, fully resolved style. Read-only: change it with {@link setStyle}. */
  get style(): Readonly<ResolvedStyle> {
    return this._style
  }

  /** Applies a partial style; unset props keep their value. Port of Unity `ApplyStyle`. */
  setStyle(patch: UIRectStyle): this {
    const previous = this._style
    this._style = mergeStyle(previous, patch)
    this.batch?._styleChanged(this, previous)
    return this
  }

  override updateMatrixWorld(force?: boolean): void {
    super.updateMatrixWorld(force)
    this._checkMatrix()
  }

  override updateWorldMatrix(updateParents: boolean, updateChildren: boolean): void {
    super.updateWorldMatrix(updateParents, updateChildren)
    this._checkMatrix()
  }

  private _checkMatrix() {
    if (this.matrixWorld.equals(this._lastWorld)) return
    this._lastWorld.copy(this.matrixWorld)
    this.batch?._matrixChanged(this)
  }
}
