// Fixes from the M5 final review: masks of hidden rects, the 16-mask cap, cloning, the
// attached-mask gate and a material clipped to two masks.
import { Group, Raycaster, Scene, Vector3 } from 'three/webgpu'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { UIRectBatch } from '../../src/core/UIRectBatch.ts'
import { UIRect } from '../../src/core/UIRect.ts'
import { UIRectMask, attachedMasks } from '../../src/core/UIRectMask.ts'
import { UIRectMaskTable } from '../../src/core/maskTable.ts'
import { createUIRectMaterial } from '../../src/core/material.ts'
import { applyRoundedClip } from '../../src/core/applyRoundedClip.ts'
import { MeshBasicNodeMaterial } from 'three/webgpu'

afterEach(() => vi.restoreAllMocks())

/** Three tabs of eight masked cards each, in one batch. */
function tabs() {
  const batch = new UIRectBatch()
  const scene = new Scene().add(batch)
  const groups = [0, 1, 2].map(() => {
    const group = new Group()
    scene.add(group)
    const rects: UIRect[] = []
    for (let i = 0; i < 8; i++) {
      const mask = new UIRectMask({ size: [10, 10] })
      group.add(mask)
      const rect = batch.createRect({ size: [20, 20] })
      mask.add(rect)
      rects.push(rect)
    }
    return { group, rects }
  })
  return { batch, scene, groups }
}

describe('masks of rects that are not drawn', () => {
  test('hidden tabs take no slots: the visible tab stays clipped, with no warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { batch, scene, groups } = tabs()
    groups[1]!.group.visible = false
    groups[2]!.group.visible = false
    scene.updateMatrixWorld()
    batch.update()
    expect(groups[0]!.rects.map((r) => r._maskSlot >= 0)).toEqual(Array(8).fill(true))
    expect(batch.maskTable!.size).toBe(8)
    expect(warn).not.toHaveBeenCalled()
  })

  test('switching tabs moves the slots to the newly visible tab', () => {
    const { batch, scene, groups } = tabs()
    groups[1]!.group.visible = false
    groups[2]!.group.visible = false
    scene.updateMatrixWorld()
    batch.update()
    groups[0]!.group.visible = false
    groups[2]!.group.visible = true
    scene.updateMatrixWorld()
    batch.update()
    expect(groups[2]!.rects.every((r) => r._maskSlot >= 0)).toBe(true)
    expect(groups[0]!.rects.every((r) => r._maskSlot === -1)).toBe(true)
  })

  test('detached tabs take no slots either', () => {
    const { batch, scene, groups } = tabs()
    scene.remove(groups[0]!.group, groups[1]!.group)
    scene.updateMatrixWorld()
    batch.update()
    expect(groups[2]!.rects.every((r) => r._maskSlot >= 0)).toBe(true)
  })

  test('removing a masked subtree returns the batch to the shared material', () => {
    const batch = new UIRectBatch()
    const scene = new Scene().add(batch)
    const mask = new UIRectMask({ size: [10, 10] })
    scene.add(mask)
    mask.add(batch.createRect({ size: [20, 20] }))
    scene.updateMatrixWorld()
    batch.update()
    expect(batch.material).not.toBe(createUIRectMaterial())
    scene.remove(mask)
    scene.updateMatrixWorld()
    batch.update()
    expect(batch.material).toBe(createUIRectMaterial())
    expect(batch.maskTable!.size).toBe(0)
  })
})

describe('more than 16 masks in a batch', () => {
  /** A panel mask around 17 card masks, each holding a rect; cards registered first. */
  function crowded() {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const batch = new UIRectBatch()
    const scene = new Scene().add(batch)
    const panel = new UIRectMask({ size: [100, 1000] })
    scene.add(panel)
    const cards = Array.from({ length: 17 }, (_, i) => {
      const card = new UIRectMask({ size: [20, 20] })
      card.position.y = i * 30
      panel.add(card)
      const rect = batch.createRect({ size: [60, 20] })
      card.add(rect)
      return { card, rect }
    })
    scene.updateMatrixWorld()
    batch.update()
    return { batch, panel, cards }
  }

  test('outer masks win the slots: every rect stays clipped by the panel', () => {
    const { batch, panel, cards } = crowded()
    const table = batch.maskTable!
    expect(table.slotOf(panel)).toBeGreaterThanOrEqual(0)
    expect(cards.every(({ rect }) => rect._maskSlot >= 0)).toBe(true)
    const dropped = cards.find(({ card }) => table.slotOf(card) < 0)!
    expect(dropped.rect._maskSlot).toBe(table.slotOf(panel))
  })

  test("hit tests agree with the pixels: a dropped mask doesn't clip hits, the panel does", () => {
    const { batch, cards } = crowded()
    const { card, rect } = cards.find(({ card }) => batch.maskTable!.slotOf(card) < 0)!
    const cast = (x: number) => {
      const p = card.localToWorld(new Vector3(x, 0, 0))
      return new Raycaster(new Vector3(p.x, p.y, 10), new Vector3(0, 0, -1)).intersectObject(rect)
    }
    expect(cast(25)).toHaveLength(1) // outside the card's mask, inside the panel
    expect(cast(-55)).toHaveLength(0) // outside the panel
  })
})

describe('cloning', () => {
  test('a clone keeps the shape, without sharing arrays', () => {
    const mask = new UIRectMask({ size: [10, 20], borderRadius: [1, 2, 3, 4] })
    const clone = mask.clone()
    expect(clone.size).toEqual([10, 20])
    expect(clone.size).not.toBe(mask.size)
    expect(clone.borderRadius).toEqual([1, 2, 3, 4])
    expect(clone.borderRadius).not.toBe(mask.borderRadius)
  })

  test("a cloned panel's mask follows the cloned panel, not the original", () => {
    const panel = new UIRect({ size: [50, 50] })
    panel.add(new UIRectMask({ source: panel }))
    const copy = panel.clone()
    expect((copy.children[0] as UIRectMask).source).toBe(copy)
  })

  test('a clone of a mask whose source is elsewhere keeps that source', () => {
    const elsewhere = new UIRect({ size: [50, 50] })
    const mask = new UIRectMask({ source: elsewhere })
    expect(mask.clone().source).toBe(elsewhere)
  })
})

describe('the attached-mask count', () => {
  test('counts masks with a parent, through add, attach and remove', () => {
    const before = attachedMasks()
    const mask = new UIRectMask({ size: [1, 1] })
    expect(attachedMasks()).toBe(before)
    const a = new Group()
    const b = new Group()
    a.add(mask)
    expect(attachedMasks()).toBe(before + 1)
    b.attach(mask)
    a.add(mask)
    expect(attachedMasks()).toBe(before + 1)
    a.remove(mask)
    expect(attachedMasks()).toBe(before)
    a.remove(mask)
    expect(attachedMasks()).toBe(before)
  })
})

describe('applyRoundedClip on a material clipped before', () => {
  test('warns when the material moves to a different mask', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const material = new MeshBasicNodeMaterial()
    const a = new UIRectMask({ size: [1, 1] })
    const b = new UIRectMask({ size: [1, 1] })
    applyRoundedClip(material, a)
    applyRoundedClip(material, a)
    expect(warn).not.toHaveBeenCalled()
    applyRoundedClip(material, b)
    expect(warn).toHaveBeenCalledOnce()
    expect(warn.mock.calls[0]![0]).toMatch(/one material per mask/)
  })
})

void UIRectMaskTable
