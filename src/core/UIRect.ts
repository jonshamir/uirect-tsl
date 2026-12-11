import {
  Matrix4,
  Object3D,
  Plane,
  Ray,
  Vector2,
  Vector3,
  type Intersection,
  type Raycaster,
} from 'three/webgpu'
import { sdgRoundedBox } from '../reference/sdf.ts'
import {
  ALIGN_VALUE,
  mergeStyle,
  resolveStyle,
  type ResolvedStyle,
  type UIRectStyle,
} from './style.ts'
import type { UIRectBatch } from './UIRectBatch.ts'
import { insideMasks, maskChain } from './UIRectMask.ts'

const _inverse = new Matrix4()
const _ray = new Ray()
const _plane = new Plane(new Vector3(0, 0, 1), 0)
const _local = new Vector3()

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
  /** @internal Pre-order position in the batch's subtree (`order: 'tree'`); Infinity outside it. */
  _treeIndex = Infinity
  /** @internal Scratch flag for the tree-order walk. */
  _treeSeen = false
  /** @internal `visible` as last seen by the batch. */
  _drawn = false
  /** @internal Slot of the nearest mask in the batch's mask table (a4.w), −1 for none. */
  _maskSlot = -1
  /** @internal Batch-relative matrix as last written. */
  readonly _relativeMatrix = new Matrix4()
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

  /** Copies the style; the copy belongs to no batch until one adds it. */
  override copy(source: this, recursive?: boolean): this {
    super.copy(source, recursive)
    this._style = mergeStyle(source._style, {})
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

  /**
   * Exact hit test: intersects the rect's plane from either side, then evaluates the rounded
   * box SDF on the CPU, so cut corners miss and outside borders hit. Shadows are not hit, as in
   * CSS. A rect is hit only where it is drawn: it has a batch, it and its ancestors are
   * visible, and it is attached to the batch's scene graph.
   */
  override raycast(raycaster: Raycaster, intersects: Intersection[]): void {
    if (this.batch === null || !this.batch.isShown(this)) return
    if (this.matrixWorld.determinant() === 0) return
    _inverse.copy(this.matrixWorld).invert()
    _ray.copy(raycaster.ray).applyMatrix4(_inverse)
    if (_ray.intersectPlane(_plane, _local) === null) return
    const s = this._style
    const [w, h] = s.size
    const limit = Math.min(w, h) / 2
    const r = s.borderRadius.map((v) => Math.min(v, limit)) as [number, number, number, number]
    const [d] = sdgRoundedBox([_local.x, _local.y], [w / 2, h / 2], r)
    if (d > ALIGN_VALUE[s.borderAlign] * s.borderWidth) return
    const point = _local.clone().applyMatrix4(this.matrixWorld)
    // Clipped-off parts are not hit, as they are not drawn.
    if (!insideMasks(point, maskChain(this.parent))) return
    const distance = raycaster.ray.origin.distanceTo(point)
    if (distance < raycaster.near || distance > raycaster.far) return
    intersects.push({
      distance,
      point,
      object: this,
      uv: new Vector2(w > 0 ? _local.x / w + 0.5 : 0.5, h > 0 ? _local.y / h + 0.5 : 0.5),
    })
  }
}
