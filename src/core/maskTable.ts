import { Vector4 } from 'three/webgpu'
import { uniformArray } from 'three/tsl'
import { maskChain, type MaskClip, type UIRectMask } from './UIRectMask.ts'

const _clip: MaskClip = {
  row0: new Vector4(),
  row1: new Vector4(),
  halfSize: [0, 0],
  radii: [0, 0, 0, 0],
}

/**
 * Up to 16 masks as one uniform array of 64 vec4, four per slot: rows 0 and 1 of world →
 * mask-local, then (halfW, halfH, parentSlot, 0), then the radii (tl, tr, br, bl). A
 * `parentSlot` of −1 ends the chain. Each batch owns one; `applyRoundedClip` builds its own.
 */
export class UIRectMaskTable {
  static readonly CAPACITY = 16
  readonly node = uniformArray(
    Array.from({ length: UIRectMaskTable.CAPACITY * 4 }, () => new Vector4()),
    'vec4',
  )
  private readonly _slots: (UIRectMask | null)[] = new Array(UIRectMaskTable.CAPACITY).fill(null)
  private _warned = false

  get size(): number {
    return this._slots.reduce((n, m) => n + (m ? 1 : 0), 0)
  }

  slotOf(mask: UIRectMask | null | undefined): number {
    return mask ? this._slots.indexOf(mask) : -1
  }

  /**
   * Makes the table hold exactly the first 16 of `masks`, keeping the slots of masks already
   * held. Returns true if any slot changed. Masks past 16 get no slot, with one warning per
   * table; batches list masks outermost first, so the innermost go without.
   */
  assign(masks: readonly UIRectMask[]): boolean {
    if (masks.length > UIRectMaskTable.CAPACITY && !this._warned) {
      this._warned = true
      console.warn(
        `uirect-tsl: more than ${UIRectMaskTable.CAPACITY} masks in one batch; the innermost clip nothing`,
      )
    }
    const wanted = new Set(masks.slice(0, UIRectMaskTable.CAPACITY))
    let changed = false
    for (let i = 0; i < this._slots.length; i++) {
      const held = this._slots[i]
      if (held && !wanted.has(held)) {
        this._slots[i] = null
        changed = true
      }
    }
    for (const mask of wanted) {
      if (this._slots.includes(mask)) continue
      const free = this._slots.indexOf(null)
      this._slots[free] = mask
      changed = true
    }
    return changed
  }

  /** Rewrites every held mask's data from its current frame and shape. */
  refresh(): void {
    const values = this.node.array as Vector4[]
    this._slots.forEach((mask, slot) => {
      if (!mask) return
      const base = slot * 4
      if (mask.computeClip(_clip)) {
        values[base]!.copy(_clip.row0)
        values[base + 1]!.copy(_clip.row1)
        const parent = this.slotOf(maskChain(mask.parent, 1)[0])
        values[base + 2]!.set(_clip.halfSize[0], _clip.halfSize[1], parent, 0)
        values[base + 3]!.fromArray(_clip.radii)
      } else {
        // No shape: every point maps to the centre of a huge rect, so nothing is clipped.
        values[base]!.set(0, 0, 0, 0)
        values[base + 1]!.set(0, 0, 0, 0)
        values[base + 2]!.set(1e9, 1e9, this.slotOf(maskChain(mask.parent, 1)[0]), 0)
        values[base + 3]!.set(0, 0, 0, 0)
      }
    })
  }
}
