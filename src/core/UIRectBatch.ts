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
  type Texture,
} from 'three/webgpu'
import { FLOATS_PER_INSTANCE, createInstanceGeometry } from './instanceGeometry.ts'
import { createUIRectMaterial } from './material.ts'
import { runLength, writeRun } from './pack.ts'
import {
  ALIGN_VALUE,
  hasBevel,
  isShadowVisible,
  type ResolvedStyle,
  type UIRectStyle,
} from './style.ts'
import { UIRect } from './UIRect.ts'
import { UIRectMaskTable } from './maskTable.ts'
import { anyMasks, maskChain, type UIRectMask } from './UIRectMask.ts'

export interface UIRectBatchOptions {
  /** Initial instance capacity; the batch grows to the next power of two when needed. */
  capacity?: number
  /**
   * How rects with the same `zIndex` are ordered. `'insertion'` (default): the order they were
   * added to the batch. `'tree'`: scene-graph pre-order within the batch's subtree (a parent
   * before its children, siblings in `children` order), as CSS and Unity paint; rects outside
   * the subtree follow, in insertion order. Tree order is re-checked on every update, which
   * walks the subtree. The React components use `'tree'`.
   */
  order?: 'insertion' | 'tree'
  /**
   * Texture drawn by the fills of rects whose style `map` is this same texture; other rects
   * draw untextured. One texture per batch.
   */
  map?: Texture | null
}

const F = FLOATS_PER_INSTANCE
const _rel = new Matrix4()
const NO_MASKS: readonly UIRectMask[] = []
const _shadow = new Matrix4()
const _offset = new Matrix4()
const _corner = new Vector3()

function rootOf(object: Object3D): Object3D {
  let o = object
  while (o.parent !== null) o = o.parent
  return o
}

/** Matrices equal within float error (relative matrices are recomputed from world ones). */
function nearlyEqual(a: Matrix4, b: Matrix4): boolean {
  const x = a.elements
  const y = b.elements
  for (let i = 0; i < 16; i++) {
    if (Math.abs(x[i]! - y[i]!) > 1e-6 * Math.max(1, Math.abs(x[i]!))) return false
  }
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
 * order: `zIndex`, then insertion order (or scene-graph order, see {@link UIRectBatchOptions.order}).
 *
 * The batch syncs dirty rects at the end of its own `updateMatrixWorld` (before culling) and
 * again just before it draws, so changes made in a frame loop show in the same frame.
 */
export class UIRectBatch extends Mesh<InstancedBufferGeometry, MeshBasicNodeMaterial> {
  readonly isUIRectBatch = true
  override readonly type: string = 'UIRectBatch'

  /** Tie-break for equal `zIndex`; see {@link UIRectBatchOptions.order}. */
  readonly order: 'insertion' | 'tree'
  private _capacity: number
  private readonly _registered: UIRect[] = []
  private _ordered: UIRect[] = []
  private _seq = 0
  private _topologyDirty = true
  private _boundsDirty = true
  /** Rects whose style changed: always rewritten. */
  private readonly _dirty = new Set<UIRect>()
  /** Rects whose world matrix changed: rewritten only if their batch-relative matrix did. */
  private readonly _moved = new Set<UIRect>()
  /**
   * A whole-buffer upload is queued and has not happened yet (no draw since). Until it does,
   * writes add no update ranges: both backends upload only the ranges when there are any,
   * which would drop the rest of the queued upload.
   */
  private _fullUploadPending = false
  private readonly _lastWorld = new Matrix4()
  private readonly _inverse = new Matrix4()
  private _maskTable: UIRectMaskTable | null = null
  /** Whether any drawn rect has a mask slot, as of the last mask walk. */
  private _anyMasked = false
  /** Registered rects whose style has a bevel; the bevel variant draws while one is drawn. */
  private readonly _bevelled = new Set<UIRect>()
  private _map: Texture | null
  private _warnedMap = false

  constructor({ capacity = 256, order = 'insertion', map = null }: UIRectBatchOptions = {}) {
    const initial = Math.max(1, Math.floor(capacity))
    super(createInstanceGeometry(initial), createUIRectMaterial({ map: map ?? undefined }))
    this._map = map
    this._capacity = initial
    this.order = order
  }

  /**
   * The masks this batch's rects are clipped by, created when a rect first has a mask
   * ancestor. Null until then.
   */
  get maskTable(): UIRectMaskTable | null {
    return this._maskTable
  }

  /** The texture this batch's matching rects draw; see {@link UIRectBatchOptions.map}. */
  get map(): Texture | null {
    return this._map
  }

  set map(map: Texture | null) {
    if (map === this._map) return
    this._map = map
    this._warnedMap = false
    // Fill modes depend on the map: rewrite every drawn rect (run lengths are unchanged).
    for (const rect of this._registered) if (rect._drawn && rect._first >= 0) this._dirty.add(rect)
  }

  /** Whether `rect`'s fill samples this batch's map; warns once about a mismatched map. */
  private _textured(rect: UIRect): boolean {
    const map = rect._style.map
    if (map === null) return false
    if (map === this._map) return true
    if (!this._warnedMap) {
      this._warnedMap = true
      console.warn(
        "uirect-tsl: a rect's map differs from its batch's map; it draws untextured (each texture needs its own batch)",
      )
    }
    return false
  }

  /** Last chance to sync rects that updated after the batch in this frame's traversal. */
  override onBeforeRender(): void {
    this._update(false)
  }

  /** The draw has uploaded the buffer, so later writes can use update ranges again. */
  override onAfterRender(): void {
    this._fullUploadPending = false
  }

  /**
   * Whether `rect` is drawn: it and every ancestor are visible, as three requires for meshes,
   * and it is attached to the same scene graph as the batch.
   */
  isShown(rect: UIRect, root: Object3D = rootOf(this)): boolean {
    let o: Object3D = rect
    for (;;) {
      if (!o.visible) return false
      if (o.parent === null) return o === root
      o = o.parent
    }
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
    if (hasBevel(rect._style)) this._bevelled.add(rect)
    this._topologyDirty = true
    return rect
  }

  /**
   * Stops drawing a rect. Like {@link addRect}, it leaves the scene graph alone: detaching the
   * rect is its parent's business. (Detached rects are not drawn either way.)
   */
  removeRect(rect: UIRect): void {
    if (rect.batch !== this) return
    this._unregister(rect)
  }

  /** @internal */
  _unregister(rect: UIRect): void {
    const i = this._registered.indexOf(rect)
    if (i >= 0) this._registered.splice(i, 1)
    this._dirty.delete(rect)
    this._moved.delete(rect)
    this._bevelled.delete(rect)
    rect.batch = null
    rect._treeIndex = Infinity
    rect._first = -1
    rect._count = 0
    rect._maskSlot = -1
    this._topologyDirty = true
  }

  /** @internal Called by {@link UIRect.setStyle}. */
  _styleChanged(rect: UIRect, previous: Readonly<ResolvedStyle>): void {
    const style = rect._style
    if (!sameExtent(previous, style)) this._boundsDirty = true
    if (hasBevel(style)) this._bevelled.add(rect)
    else this._bevelled.delete(rect)
    if (!rect._drawn) return
    if (style.zIndex !== previous.zIndex || runLength(style) !== rect._count) {
      this._topologyDirty = true
    } else {
      this._dirty.add(rect)
    }
  }

  /** @internal Called when a rect's `matrixWorld` changes. */
  _matrixChanged(rect: UIRect): void {
    if (rect._drawn) this._moved.add(rect)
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
    this._update(true)
  }

  /**
   * `walkMasks`: find each rect's masks again. Done once a frame (from `updateMatrixWorld`) and
   * on explicit calls; the pre-draw update only refreshes the masks' current shapes.
   */
  private _update(walkMasks: boolean): void {
    if (!this.matrixWorld.equals(this._lastWorld)) {
      this._lastWorld.copy(this.matrixWorld)
      this._inverse.copy(this.matrixWorld).invert()
      // Rects that move with the batch keep their relative matrix and are filtered out later.
      for (const rect of this._ordered) this._moved.add(rect)
    }
    if (this.order === 'tree' && this._treeOrderChanged()) this._topologyDirty = true
    const root = rootOf(this)
    const table = this._maskTable
    const walk = walkMasks && (anyMasks() || (table !== null && table.size > 0))
    // The mask walk needs every rect's visibility; otherwise the first change is enough.
    const shown: boolean[] | null = walk ? [] : null
    for (const rect of this._registered) {
      const isShown = this.isShown(rect, root)
      shown?.push(isShown)
      if (isShown !== rect._drawn) {
        this._topologyDirty = true
        if (!shown) break
      }
    }
    if (shown) this._syncMasks(shown)
    else if (table !== null && table.size > 0) table.refresh()
    if (this._topologyDirty) this._rebuild()
    else if (this._dirty.size > 0 || this._moved.size > 0) this._writeDirty()
    if (this._boundsDirty) this._computeBounds()
    this._pickMaterial()
  }

  /**
   * Finds the mask chain (nearest four mask ancestors) of each drawn rect, gives those masks
   * table slots, outermost first so that past 16 the innermost go without, rewrites rects whose
   * slot changed, refreshes the table and picks the masked or the shared material. A rect's
   * slot is its nearest mask that has one; hidden and detached rects take none.
   */
  private _syncMasks(shown: readonly boolean[]): void {
    const union = new Set<UIRectMask>()
    const chains: (readonly UIRectMask[])[] = []
    // Each object's chain is built from its parent's, so every ancestor is visited once.
    const memo = new Map<Object3D, readonly UIRectMask[]>()
    const chainOf = (o: Object3D | null): readonly UIRectMask[] => {
      if (!o) return NO_MASKS
      let chain = memo.get(o)
      if (!chain) {
        const up = chainOf(o.parent)
        chain = (o as Partial<UIRectMask>).isUIRectMask ? [o as UIRectMask, ...up].slice(0, 4) : up
        memo.set(o, chain)
      }
      return chain
    }
    for (const [i, rect] of this._registered.entries()) {
      if (!shown[i]) {
        chains.push(NO_MASKS)
        continue
      }
      const chain = chainOf(rect.parent)
      for (const m of chain) union.add(m)
      chains.push(chain)
    }
    if (union.size === 0 && !this._maskTable) return
    const table = (this._maskTable ??= new UIRectMaskTable())
    const depth = new Map<UIRectMask, number>()
    for (const m of union) depth.set(m, maskChain(m.parent, Infinity).length)
    table.assign([...union].sort((a, b) => depth.get(a)! - depth.get(b)!))
    let anyMasked = false
    this._registered.forEach((rect, i) => {
      const nearest = chains[i]!.find((m) => table.slotOf(m) >= 0)
      const slot = table.slotOf(nearest)
      if (slot >= 0) anyMasked = true
      if (slot === rect._maskSlot) return
      rect._maskSlot = slot
      if (rect._drawn && rect._first >= 0) this._dirty.add(rect)
    })
    if (table.size > 0) table.refresh()
    this._anyMasked = anyMasked
  }

  /** The variant for what is drawn now: bevel while a drawn rect has one, mask while masked. */
  private _pickMaterial(): void {
    let bevel = false
    for (const rect of this._bevelled)
      if (rect._drawn) {
        bevel = true
        break
      }
    const mask = this._anyMasked && this._maskTable ? this._maskTable : undefined
    const material = createUIRectMaterial({ bevel, mask, map: this._map ?? undefined })
    if (this.material !== material) this.material = material
  }

  /**
   * The masks that clip `rect` as drawn: from its nearest mask with a slot in this batch's
   * table, up through parent masks that have one, at most four. For hit tests.
   */
  clipChain(rect: UIRect): UIRectMask[] {
    const table = this._maskTable
    const all = maskChain(rect.parent, Infinity)
    if (!table) return all.slice(0, 4)
    const first = all.slice(0, 4).findIndex((m) => table.slotOf(m) >= 0)
    if (first < 0) return []
    const chain: UIRectMask[] = []
    for (let i = first; i < all.length && chain.length < 4 && table.slotOf(all[i]) >= 0; i++)
      chain.push(all[i]!)
    return chain
  }

  private get _buffer(): InterleavedBuffer {
    return (this.geometry.getAttribute('m0') as InterleavedBufferAttribute).data
  }

  private _relative(rect: UIRect): Matrix4 {
    return _rel.multiplyMatrices(this._inverse, rect.matrixWorld)
  }

  private _rebuild(): void {
    const root = rootOf(this)
    for (const rect of this._registered) {
      rect._drawn = this.isShown(rect, root)
      if (!rect._drawn) {
        rect._first = -1
        rect._count = 0
      }
    }
    this._ordered = this._registered
      .filter((r) => r._drawn)
      .sort(
        (a, b) =>
          a._style.zIndex - b._style.zIndex || a._treeIndex - b._treeIndex || a._seq - b._seq,
      )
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
      rect._count = writeRun(
        array,
        i,
        rect._style,
        rect._relativeMatrix.copy(this._relative(rect)),
        rect._maskSlot,
        this._textured(rect),
      )
      i += rect._count
    }
    this.geometry.instanceCount = total
    buffer.clearUpdateRanges()
    buffer.needsUpdate = true
    this._fullUploadPending = true
    this._dirty.clear()
    this._moved.clear()
    this._topologyDirty = false
    this._boundsDirty = true
  }

  private _writeDirty(): void {
    for (const rect of this._moved) {
      const rel = this._relative(rect)
      if (nearlyEqual(rel, rect._relativeMatrix)) continue
      rect._relativeMatrix.copy(rel)
      this._dirty.add(rect)
      this._boundsDirty = true
    }
    this._moved.clear()
    if (this._dirty.size === 0) return
    const buffer = this._buffer
    const array = buffer.array as Float32Array
    const ranged =
      !this._fullUploadPending && this._dirty.size <= this._ordered.length * FULL_UPLOAD_SHARE
    if (!ranged) {
      buffer.clearUpdateRanges()
      this._fullUploadPending = true
    }
    for (const rect of this._dirty) {
      writeRun(
        array,
        rect._first,
        rect._style,
        rect._relativeMatrix,
        rect._maskSlot,
        this._textured(rect),
      )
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
      const m = rect._relativeMatrix
      const [w, h] = s.size
      expand(m, w, h, ALIGN_VALUE[s.borderAlign] * s.borderWidth)
      for (const sh of s.boxShadow) {
        if (sh.inset || !isShadowVisible(sh)) continue
        _shadow.copy(m).multiply(_offset.makeTranslation(...sh.offset))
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

  /**
   * Gives the copy its own instance buffer and registers the copied rects in its subtree that
   * the source drew, in the source's order. Without this, `clone()` would share (and corrupt)
   * the source's buffer.
   */
  override copy(source: this, recursive?: boolean): this {
    super.copy(source, recursive)
    ;(this as { order: UIRectBatch['order'] }).order = source.order
    this._map = source._map
    this._capacity = source._capacity
    this.geometry = createInstanceGeometry(this._capacity)
    const pairs = new Map<Object3D, Object3D>()
    const walk = (a: Object3D, b: Object3D) => {
      pairs.set(a, b)
      a.children.forEach((child, i) => {
        const twin = b.children[i]
        if (twin) walk(child, twin)
      })
    }
    if (recursive !== false) walk(source, this)
    for (const rect of source._registered) {
      const twin = pairs.get(rect)
      if (twin instanceof UIRect) this.addRect(twin)
    }
    return this
  }

  /** Re-numbers registered rects in subtree pre-order; true if any position changed. */
  private _treeOrderChanged(): boolean {
    let changed = false
    let index = 0
    const visit = (object: Object3D) => {
      const rect = object as UIRect
      if (rect.isUIRect === true && rect.batch === this) {
        if (rect._treeIndex !== index) changed = true
        rect._treeIndex = index
        rect._treeSeen = true
      }
      index++
      for (const child of object.children) visit(child)
    }
    for (const rect of this._registered) rect._treeSeen = false
    visit(this)
    for (const rect of this._registered) {
      if (!rect._treeSeen && rect._treeIndex !== Infinity) {
        rect._treeIndex = Infinity
        changed = true
      }
    }
    return changed
  }

  /** Unregisters every rect and releases the instance buffer. The shared material is kept. */
  dispose(): void {
    for (const rect of [...this._registered]) this._unregister(rect)
    this._release()
  }

  /**
   * @internal Frees what the renderer holds for this batch (its instance buffer and render
   * objects, which otherwise stay reachable from the shared material) but keeps its rects. It
   * draws again on its next render, rebuilt from the CPU copy.
   */
  _release(): void {
    this.geometry.dispose()
    // three's render objects drop their listeners on the shared material only on this event.
    ;(this as unknown as { dispatchEvent(e: { type: string }): void }).dispatchEvent({
      type: 'dispose',
    })
  }
}
