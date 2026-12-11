import {
  Box3,
  Matrix4,
  Mesh,
  Sphere,
  Vector3,
  type InstancedBufferGeometry,
  type Intersection,
  type Raycaster,
  type InterleavedBuffer,
  type InterleavedBufferAttribute,
  type MeshBasicNodeMaterial,
  type Object3D,
} from 'three/webgpu'
import { FLOATS_PER_INSTANCE, createInstanceGeometry } from './instanceGeometry.ts'
import { createUIRectMaterial } from './material.ts'
import { runLength, writeRun } from './pack.ts'
import { ALIGN_VALUE, isShadowVisible, type ResolvedStyle, type UIRectStyle } from './style.ts'
import { UIRect } from './UIRect.ts'

export interface UIRectBatchOptions {
  /** Initial instance capacity; the batch grows to the next power of two when needed. */
  capacity?: number
}

const F = FLOATS_PER_INSTANCE
const _rel = new Matrix4()
const _shadow = new Matrix4()
const _corner = new Vector3()

/** A rect draws when it and every ancestor are visible, as three does for meshes. */
function shown(rect: UIRect): boolean {
  for (let o: Object3D | null = rect; o !== null; o = o.parent) if (!o.visible) return false
  return true
}

/** Above this share of dirty rects, one whole-buffer upload beats many ranges. */
const FULL_UPLOAD_SHARE = 0.25

function sameExtent(a: Readonly<ResolvedStyle>, b: Readonly<ResolvedStyle>): boolean {
  if (
    a.size[0] !== b.size[0] ||
    a.size[1] !== b.size[1] ||
    a.borderWidth !== b.borderWidth ||
    a.borderAlign !== b.borderAlign ||
    a.boxShadow.length !== b.boxShadow.length
  )
    return false
  return a.boxShadow.every((s, i) => {
    const t = b.boxShadow[i]!
    return (
      s.inset === t.inset &&
      s.blur === t.blur &&
      s.spread === t.spread &&
      s.offset[0] === t.offset[0] &&
      s.offset[1] === t.offset[1] &&
      s.offset[2] === t.offset[2]
    )
  })
}

/**
 * Draws any number of {@link UIRect}s, with all their borders and shadows, in one draw call.
 * Add it to the scene once; rects can live anywhere in the graph. Instance order is paint
 * order: `zIndex`, then insertion order.
 *
 * The batch syncs dirty rects at the end of its own `updateMatrixWorld` (before culling) and
 * again just before it draws, so changes made in a frame loop show in the same frame.
 */
export class UIRectBatch extends Mesh<InstancedBufferGeometry, MeshBasicNodeMaterial> {
  readonly isUIRectBatch = true
  override readonly type: string = 'UIRectBatch'

  private _capacity: number
  private readonly _registered: UIRect[] = []
  private _ordered: UIRect[] = []
  private _seq = 0
  private _topologyDirty = true
  private _boundsDirty = true
  private readonly _dirty = new Set<UIRect>()
  private readonly _lastWorld = new Matrix4()
  private readonly _inverse = new Matrix4()

  constructor({ capacity = 256 }: UIRectBatchOptions = {}) {
    const initial = Math.max(1, Math.floor(capacity))
    super(createInstanceGeometry(initial), createUIRectMaterial())
    this._capacity = initial
    this.onBeforeRender = () => this.update()
  }

  /** Instances the current buffer holds before it must grow. */
  get capacity(): number {
    return this._capacity
  }

  /** Drawn rects in paint order, as of the last {@link update}. */
  get rects(): readonly UIRect[] {
    return this._ordered
  }

  /** Creates a rect drawn by this batch and adds it as a child of the batch. */
  createRect(style?: UIRectStyle): UIRect {
    const rect = new UIRect(style)
    this.addRect(rect)
    this.add(rect)
    return rect
  }

  /** Registers a rect with this batch, taking it from any other batch. Does not reparent it. */
  addRect(rect: UIRect): UIRect {
    if (rect.batch === this) return rect
    rect.batch?._unregister(rect)
    rect.batch = this
    rect._seq = this._seq++
    rect._drawn = false
    rect._first = -1
    rect._count = 0
    this._registered.push(rect)
    this._topologyDirty = true
    return rect
  }

  /** Stops drawing a rect and removes it from its parent. */
  removeRect(rect: UIRect): void {
    if (rect.batch !== this) return
    this._unregister(rect)
    rect.removeFromParent()
  }

  /** @internal */
  _unregister(rect: UIRect): void {
    const i = this._registered.indexOf(rect)
    if (i >= 0) this._registered.splice(i, 1)
    this._dirty.delete(rect)
    rect.batch = null
    rect._first = -1
    rect._count = 0
    this._topologyDirty = true
  }

  /** @internal Called by {@link UIRect.setStyle}. */
  _styleChanged(rect: UIRect, previous: Readonly<ResolvedStyle>): void {
    const style = rect._style
    if (!sameExtent(previous, style)) this._boundsDirty = true
    if (!rect._drawn) return
    if (style.zIndex !== previous.zIndex || runLength(style) !== rect._count) {
      this._topologyDirty = true
    } else {
      this._dirty.add(rect)
    }
  }

  /** @internal Called when a rect's `matrixWorld` changes. */
  _matrixChanged(rect: UIRect): void {
    this._boundsDirty = true
    if (rect._drawn) this._dirty.add(rect)
  }

  override updateMatrixWorld(force?: boolean): void {
    super.updateMatrixWorld(force)
    this.update()
  }

  /**
   * Writes pending changes to the instance buffer. Runs automatically before culling and
   * before drawing; call it yourself only to read the buffer or bounds in between.
   */
  update(): void {
    if (!this.matrixWorld.equals(this._lastWorld)) {
      this._lastWorld.copy(this.matrixWorld)
      this._inverse.copy(this.matrixWorld).invert()
      for (const rect of this._ordered) this._dirty.add(rect)
      this._boundsDirty = true
    }
    for (const rect of this._registered) {
      if (shown(rect) !== rect._drawn) {
        this._topologyDirty = true
        break
      }
    }
    if (this._topologyDirty) this._rebuild()
    else if (this._dirty.size > 0) this._writeDirty()
    if (this._boundsDirty) this._computeBounds()
  }

  private get _buffer(): InterleavedBuffer {
    return (this.geometry.getAttribute('m0') as InterleavedBufferAttribute).data
  }

  private _relative(rect: UIRect): Matrix4 {
    return _rel.multiplyMatrices(this._inverse, rect.matrixWorld)
  }

  private _rebuild(): void {
    for (const rect of this._registered) {
      rect._drawn = shown(rect)
      if (!rect._drawn) {
        rect._first = -1
        rect._count = 0
      }
    }
    this._ordered = this._registered
      .filter((r) => r._drawn)
      .sort((a, b) => a._style.zIndex - b._style.zIndex || a._seq - b._seq)
    let total = 0
    for (const rect of this._ordered) total += runLength(rect._style)
    if (total > this._capacity) {
      let capacity = this._capacity
      while (capacity < total) capacity *= 2
      this.geometry.dispose()
      this.geometry = createInstanceGeometry(capacity)
      this._capacity = capacity
    }
    const buffer = this._buffer
    const array = buffer.array as Float32Array
    let i = 0
    for (const rect of this._ordered) {
      rect._first = i
      rect._count = writeRun(array, i, rect._style, this._relative(rect))
      i += rect._count
    }
    this.geometry.instanceCount = total
    buffer.clearUpdateRanges()
    buffer.needsUpdate = true
    this._dirty.clear()
    this._topologyDirty = false
    this._boundsDirty = true
  }

  private _writeDirty(): void {
    const buffer = this._buffer
    const array = buffer.array as Float32Array
    const ranged = this._dirty.size <= this._ordered.length * FULL_UPLOAD_SHARE
    if (!ranged) buffer.clearUpdateRanges()
    for (const rect of this._dirty) {
      writeRun(array, rect._first, rect._style, this._relative(rect))
      if (ranged) buffer.addUpdateRange(rect._first * F, rect._count * F)
    }
    buffer.needsUpdate = true
    this._dirty.clear()
  }

  /** Box and sphere over every instance's quad, including border and shadow growth. */
  private _computeBounds(): void {
    const box = (this.geometry.boundingBox ??= new Box3())
    box.makeEmpty()
    const expand = (m: Matrix4, w: number, h: number, pad: number) => {
      const x = w / 2 + pad
      const y = h / 2 + pad
      for (const [sx, sy] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ] as const) {
        box.expandByPoint(_corner.set(sx * x, sy * y, 0).applyMatrix4(m))
      }
    }
    for (const rect of this._ordered) {
      const s = rect._style
      const m = this._relative(rect)
      const [w, h] = s.size
      expand(m, w, h, ALIGN_VALUE[s.borderAlign] * s.borderWidth)
      for (const sh of s.boxShadow) {
        if (sh.inset || !isShadowVisible(sh)) continue
        _shadow.copy(m).multiply(new Matrix4().makeTranslation(...sh.offset))
        expand(_shadow, w, h, 1.5 * sh.blur + sh.spread) // 3σ + spread, σ = blur / 2
      }
    }
    const sphere = (this.geometry.boundingSphere ??= new Sphere())
    if (box.isEmpty()) sphere.set(new Vector3(), 0)
    else box.getBoundingSphere(sphere)
    this._boundsDirty = false
  }

  /** Rects hit-test themselves; the batch's quad geometry is never a hit. */
  override raycast(_raycaster: Raycaster, _intersects: Intersection[]): void {}

  /** Releases the instance buffer. The shared material is kept. */
  dispose(): void {
    for (const rect of [...this._registered]) this._unregister(rect)
    this.geometry.dispose()
  }
}
