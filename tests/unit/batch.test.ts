import {
  Group,
  Matrix4,
  Raycaster,
  Scene,
  Texture,
  type Intersection,
  type InterleavedBufferAttribute,
} from 'three/webgpu'
import { describe, expect, test, vi } from 'vitest'
import { FLOATS_PER_INSTANCE, RectMode } from '../../src/core/instanceGeometry.ts'
import { UIRect } from '../../src/core/UIRect.ts'
import { UIRectBatch } from '../../src/core/UIRectBatch.ts'
import { UIRectMask } from '../../src/core/UIRectMask.ts'
import { createUIRectMaterial } from '../../src/core/material.ts'
import { UIRectMaskTable } from '../../src/core/maskTable.ts'

const F = FLOATS_PER_INSTANCE

function bufferOf(batch: UIRectBatch) {
  return (batch.geometry.getAttribute('m0') as InterleavedBufferAttribute).data
}
function arrayOf(batch: UIRectBatch) {
  return bufferOf(batch).array as Float32Array
}
/** a0 of instance i: width, height, mode, effect. */
const a0 = (batch: UIRectBatch, i: number) => [...arrayOf(batch).subarray(i * F + 16, i * F + 20)]
const red = (batch: UIRectBatch, i: number) => arrayOf(batch)[i * F + 24]
const matrixAt = (batch: UIRectBatch, i: number) => new Matrix4().fromArray(arrayOf(batch), i * F)
/** Widths of the drawn instances, in buffer order: a cheap identity per rect. */
const widths = (batch: UIRectBatch) =>
  Array.from({ length: batch.geometry.instanceCount }, (_, i) => a0(batch, i)[0])

/** What a render does after the batch's draw has uploaded its buffer. */
function drawn(batch: UIRectBatch) {
  batch.onAfterRender()
}

function sceneWith(batch: UIRectBatch) {
  const scene = new Scene().add(batch)
  scene.updateMatrixWorld()
  return scene
}

describe('UIRectBatch', () => {
  test('createRect packs a fill at index 0 and parents the rect to the batch', () => {
    const batch = new UIRectBatch()
    const rect = batch.createRect({ size: [40, 20], backgroundColor: '#f00' })
    sceneWith(batch)
    expect(rect).toBeInstanceOf(UIRect)
    expect(rect.parent).toBe(batch)
    expect(rect.batch).toBe(batch)
    expect(batch.geometry.instanceCount).toBe(1)
    expect(a0(batch, 0)).toEqual([40, 20, RectMode.Fill, 0])
    expect(red(batch, 0)).toBe(1)
  })

  test('paint order follows insertion order', () => {
    const batch = new UIRectBatch()
    for (const w of [1, 2, 3]) batch.createRect({ size: [w, 1] })
    sceneWith(batch)
    expect(widths(batch)).toEqual([1, 2, 3])
    expect(batch.rects.map((r) => r.style.size[0])).toEqual([1, 2, 3])
  })

  test('zIndex sorts before insertion order, and changing it reorders', () => {
    const batch = new UIRectBatch()
    const [, , c] = [1, 2, 3].map((w) => batch.createRect({ size: [w, 1] }))
    c!.setStyle({ zIndex: -1 })
    const scene = sceneWith(batch)
    expect(widths(batch)).toEqual([3, 1, 2])
    c!.setStyle({ zIndex: 5 })
    scene.updateMatrixWorld()
    expect(widths(batch)).toEqual([1, 2, 3])
  })

  test('a rect with shadows occupies consecutive instances in paint order', () => {
    const batch = new UIRectBatch()
    batch.createRect({ size: [1, 1] })
    batch.createRect({
      size: [2, 2],
      boxShadow: [{ blur: 4 }, { blur: 5 }, { blur: 6, inset: true }],
    })
    batch.createRect({ size: [3, 3] })
    sceneWith(batch)
    expect(batch.geometry.instanceCount).toBe(6)
    expect([0, 1, 2, 3, 4, 5].map((i) => a0(batch, i).slice(0, 3))).toEqual([
      [1, 1, RectMode.Fill],
      [2, 2, RectMode.DropShadow],
      [2, 2, RectMode.DropShadow],
      [2, 2, RectMode.Fill],
      [2, 2, RectMode.InsetShadow],
      [3, 3, RectMode.Fill],
    ])
  })

  test('a colour change rewrites only that rect: one 36-float update range', () => {
    const batch = new UIRectBatch()
    const rects = [1, 2, 3, 4, 5].map((w) => batch.createRect({ size: [w, 1] }))
    const scene = sceneWith(batch)
    const buffer = bufferOf(batch)
    drawn(batch)
    const version = buffer.version
    rects[2]!.setStyle({ backgroundColor: '#000' })
    scene.updateMatrixWorld()
    expect(buffer.updateRanges).toEqual([{ start: 2 * F, count: F }])
    expect(buffer.version).toBeGreaterThan(version)
    expect(red(batch, 2)).toBe(0)
    expect(red(batch, 1)).toBe(1)
  })

  test('the update range covers a rect’s whole run', () => {
    const batch = new UIRectBatch()
    batch.createRect({ size: [1, 1] })
    const b = batch.createRect({ size: [2, 2], boxShadow: [{ blur: 4 }] })
    batch.createRect({ size: [3, 3] })
    batch.createRect({ size: [4, 4] })
    const scene = sceneWith(batch)
    drawn(batch)
    b.setStyle({ opacity: 0.5 })
    scene.updateMatrixWorld()
    expect(bufferOf(batch).updateRanges).toEqual([{ start: 1 * F, count: 2 * F }])
  })

  test('a change in run length rebuilds and moves the following rects', () => {
    const batch = new UIRectBatch()
    const a = batch.createRect({ size: [1, 1] })
    batch.createRect({ size: [2, 2] })
    const scene = sceneWith(batch)
    a.setStyle({ boxShadow: [{ blur: 3 }] })
    scene.updateMatrixWorld()
    expect(widths(batch)).toEqual([1, 1, 2])
    expect(bufferOf(batch).updateRanges).toEqual([]) // a rebuild uploads the whole buffer
    a.setStyle({ boxShadow: [] })
    scene.updateMatrixWorld()
    expect(widths(batch)).toEqual([1, 2])
  })

  test('removeRect compacts the buffer and leaves the scene graph alone', () => {
    const batch = new UIRectBatch()
    const [, b] = [1, 2, 3].map((w) => batch.createRect({ size: [w, 1] }))
    const scene = sceneWith(batch)
    batch.removeRect(b!)
    scene.updateMatrixWorld()
    expect(widths(batch)).toEqual([1, 3])
    expect(b!.batch).toBeNull()
    expect(b!.parent).toBe(batch) // removeRect unregisters; parenting belongs to the caller
  })

  test('visible = false drops the run, true restores it in place', () => {
    const batch = new UIRectBatch()
    const [, b] = [1, 2, 3].map((w) => batch.createRect({ size: [w, 1] }))
    const scene = sceneWith(batch)
    b!.visible = false
    scene.updateMatrixWorld()
    expect(widths(batch)).toEqual([1, 3])
    b!.visible = true
    scene.updateMatrixWorld()
    expect(widths(batch)).toEqual([1, 2, 3])
  })

  test('a hidden ancestor hides its rects, as in three', () => {
    const batch = new UIRectBatch()
    const panel = new Group()
    const scene = sceneWith(batch).add(panel)
    batch.createRect({ size: [1, 1] })
    const inPanel = batch.createRect({ size: [2, 2] })
    panel.add(inPanel)
    scene.updateMatrixWorld()
    batch.update()
    expect(widths(batch)).toEqual([1, 2])
    panel.visible = false
    scene.updateMatrixWorld()
    expect(widths(batch)).toEqual([1])
    panel.visible = true
    scene.updateMatrixWorld()
    expect(widths(batch)).toEqual([1, 2])
  })

  test('grows past its capacity to the next power of two, keeping order', () => {
    const batch = new UIRectBatch({ capacity: 2 })
    for (const w of [1, 2, 3, 4, 5]) batch.createRect({ size: [w, 1] })
    sceneWith(batch)
    expect(batch.capacity).toBe(8)
    expect(arrayOf(batch).length).toBe(8 * F)
    expect(widths(batch)).toEqual([1, 2, 3, 4, 5])
  })

  test('moving a rect’s parent updates its instance matrix', () => {
    const batch = new UIRectBatch()
    const panel = new Group()
    const scene = sceneWith(batch).add(panel)
    const rect = batch.createRect()
    panel.add(rect)
    panel.position.set(10, 20, 0)
    // The panel is traversed after the batch, so its rect's change lands in the flush that
    // runs just before the batch draws (onBeforeRender), which update() stands in for here.
    scene.updateMatrixWorld()
    batch.update()
    expect(matrixAt(batch, 0).equals(new Matrix4().makeTranslation(10, 20, 0))).toBe(true)
    panel.position.x = 30
    scene.updateMatrixWorld()
    batch.update()
    expect(matrixAt(batch, 0).elements[12]).toBe(30)
  })

  test('instance matrices are relative to the batch', () => {
    const batch = new UIRectBatch()
    const rect = batch.createRect()
    rect.position.set(5, 0, 0)
    const scene = sceneWith(batch)
    batch.position.set(100, 0, 0)
    batch.scale.setScalar(2)
    scene.updateMatrixWorld()
    expect(matrixAt(batch, 0).equals(new Matrix4().makeTranslation(5, 0, 0))).toBe(true)

    // A rect outside the batch's subtree is expressed in the batch's space.
    const outside = new UIRect({ size: [7, 7] })
    outside.position.set(300, 0, 0)
    scene.add(outside)
    batch.addRect(outside)
    scene.updateMatrixWorld()
    batch.update()
    const m = matrixAt(batch, 1)
    expect(m.elements[12]).toBeCloseTo(100) // (300 − 100) / 2
    expect(m.elements[0]).toBeCloseTo(0.5)
  })

  test('addRect moves a rect from another batch without reparenting it', () => {
    const a = new UIRectBatch()
    const b = new UIRectBatch()
    const rect = a.createRect({ size: [9, 9] })
    const scene = new Scene().add(a, b)
    scene.updateMatrixWorld()
    b.addRect(rect)
    scene.updateMatrixWorld()
    expect(rect.batch).toBe(b)
    expect(rect.parent).toBe(a)
    expect(a.geometry.instanceCount).toBe(0)
    expect(b.geometry.instanceCount).toBe(1)
  })

  test('NaN inputs never reach the buffer', () => {
    const batch = new UIRectBatch()
    batch.createRect({
      size: [Number.NaN, 4],
      borderWidth: Number.NaN,
      borderRadius: Number.NaN,
      opacity: Number.NaN,
      boxShadow: [{ blur: Number.NaN, spread: 2, offset: [Number.NaN, 1, 0] }],
    })
    sceneWith(batch)
    const used = arrayOf(batch).subarray(0, batch.geometry.instanceCount * F)
    expect(used.some(Number.isNaN)).toBe(false)
  })

  test('the batch itself is never a raycast hit', () => {
    const batch = new UIRectBatch()
    const hits: Intersection[] = []
    batch.raycast(new Raycaster(), hits)
    expect(hits).toEqual([])
  })

  test('the material is shared between batches', () => {
    expect(new UIRectBatch().material).toBe(new UIRectBatch().material)
  })
})

describe('UIRect', () => {
  test('setStyle merges and returns this; style is resolved', () => {
    const rect = new UIRect({ size: [10, 10] })
    expect(rect.setStyle({ borderWidth: 2 })).toBe(rect)
    expect(rect.style.size).toEqual([10, 10])
    expect(rect.style.borderWidth).toBe(2)
    expect(rect.batch).toBeNull()
  })
})

describe('review fixes', () => {
  test('a ranged write after a rebuild, before it is uploaded, keeps the upload whole', () => {
    const batch = new UIRectBatch()
    const rects = [1, 2, 3, 4, 5, 6, 7, 8].map((w) => batch.createRect({ size: [w, 1] }))
    const scene = sceneWith(batch)
    drawn(batch)
    rects[0]!.setStyle({ zIndex: 1 }) // rebuild: whole upload pending
    scene.updateMatrixWorld()
    rects[3]!.setStyle({ backgroundColor: '#000' }) // small write before any draw
    batch.update()
    expect(bufferOf(batch).updateRanges).toEqual([])
    drawn(batch) // uploaded whole; later writes are ranged again
    rects[4]!.setStyle({ backgroundColor: '#000' })
    batch.update()
    expect(bufferOf(batch).updateRanges).toHaveLength(1)
  })

  test('a rect detached from the scene graph is not drawn, and draws again when re-added', () => {
    const batch = new UIRectBatch()
    batch.createRect({ size: [1, 1] })
    const b = batch.createRect({ size: [2, 2] })
    const scene = sceneWith(batch)
    batch.remove(b)
    scene.updateMatrixWorld()
    expect(widths(batch)).toEqual([1])
    const group = new Group().add(b)
    scene.updateMatrixWorld()
    expect(widths(batch)).toEqual([1]) // in a detached subtree: still not drawn
    scene.add(group)
    scene.updateMatrixWorld()
    batch.update()
    expect(widths(batch)).toEqual([1, 2])
  })

  test('moving the batch does not rewrite rects that move with it', () => {
    const batch = new UIRectBatch()
    for (let i = 0; i < 100; i++) batch.createRect({ size: [1, 1] }).position.set(i, 0, 0)
    const outside = new UIRect({ size: [3, 3] })
    const scene = sceneWith(batch).add(outside)
    batch.addRect(outside)
    scene.updateMatrixWorld()
    batch.update()
    drawn(batch)
    const version = bufferOf(batch).version
    batch.position.x = 50
    scene.updateMatrixWorld()
    batch.update()
    // Only the rect outside the batch's subtree changed relative to the batch.
    expect(bufferOf(batch).updateRanges).toEqual([{ start: 100 * F, count: F }])
    expect(bufferOf(batch).version).toBe(version + 1)
    expect(matrixAt(batch, 100).elements[12]).toBeCloseTo(-50)
  })

  test('clone() gives the copy its own buffer and rects; the original is untouched', () => {
    const batch = new UIRectBatch()
    batch.createRect({ size: [4, 4], backgroundColor: '#f00' })
    batch.createRect({ size: [5, 5] })
    const scene = sceneWith(batch)
    const copy = batch.clone()
    scene.add(copy)
    scene.updateMatrixWorld()
    expect(batch.geometry.instanceCount).toBe(2)
    expect(copy.geometry).not.toBe(batch.geometry)
    expect(copy.geometry.instanceCount).toBe(2)
    expect(widths(copy)).toEqual([4, 5])
    expect(copy.rects.every((r) => r.batch === copy && r.parent === copy)).toBe(true)
  })

  test('UIRect.clone() keeps its style but not its batch', () => {
    const batch = new UIRectBatch()
    const rect = batch.createRect({ size: [7, 8], borderWidth: 2 })
    const copy = rect.clone()
    expect(copy.style.size).toEqual([7, 8])
    expect(copy.style.borderWidth).toBe(2)
    expect(copy.batch).toBeNull()
    copy.setStyle({ size: [1, 1] })
    expect(rect.style.size).toEqual([7, 8])
  })
})

describe("UIRectBatch order: 'tree'", () => {
  test('ties on zIndex paint in scene-graph pre-order, whatever the registration order', () => {
    const batch = new UIRectBatch({ order: 'tree' })
    const parent = new UIRect({ size: [1, 1] })
    const a = new UIRect({ size: [2, 2] })
    const b = new UIRect({ size: [3, 3] })
    parent.add(a, b)
    batch.add(parent)
    // React registers children before their parent.
    batch.addRect(b)
    batch.addRect(a)
    batch.addRect(parent)
    batch.update()
    expect(batch.rects).toEqual([parent, a, b])
  })

  test('reordering siblings reorders paint on the next update', () => {
    const batch = new UIRectBatch({ order: 'tree' })
    const a = batch.createRect({ size: [1, 1] })
    const b = batch.createRect({ size: [2, 2] })
    batch.update()
    expect(batch.rects).toEqual([a, b])
    batch.children.reverse()
    batch.update()
    expect(batch.rects).toEqual([b, a])
  })

  test('zIndex still wins over tree order', () => {
    const batch = new UIRectBatch({ order: 'tree' })
    const a = batch.createRect({ size: [1, 1], zIndex: 1 })
    const b = batch.createRect({ size: [2, 2] })
    batch.update()
    expect(batch.rects).toEqual([b, a])
  })

  test("rects outside the batch's subtree paint after those inside, in insertion order", () => {
    const scene = new Group()
    const batch = new UIRectBatch({ order: 'tree' })
    const outside = new UIRect({ size: [1, 1] })
    scene.add(batch, outside)
    batch.addRect(outside)
    const inside = batch.createRect({ size: [2, 2] })
    batch.update()
    expect(batch.rects).toEqual([inside, outside])
  })

  test('clone keeps the order mode', () => {
    expect(new UIRectBatch({ order: 'tree' }).clone().order).toBe('tree')
  })

  test('the default order stays insertion order', () => {
    const batch = new UIRectBatch()
    const parent = new UIRect({ size: [1, 1] })
    const child = new UIRect({ size: [2, 2] })
    parent.add(child)
    batch.add(parent)
    batch.addRect(child)
    batch.addRect(parent)
    batch.update()
    expect(batch.rects).toEqual([child, parent])
  })
})

describe('masks', () => {
  /** a4.w (mask slot) of every drawn instance, in buffer order. */
  const slots = (batch: UIRectBatch) =>
    Array.from({ length: batch.geometry.instanceCount }, (_, i) => arrayOf(batch)[i * F + 35])

  function masked() {
    const batch = new UIRectBatch()
    const scene = new Scene().add(batch)
    const mask = new UIRectMask({ size: [64, 64] })
    scene.add(mask)
    const inside = batch.createRect({
      size: [100, 100],
      boxShadow: [{ blur: 4 }, { inset: true, blur: 2 }],
    })
    mask.add(inside)
    const outside = batch.createRect({ size: [10, 10] })
    scene.add(outside)
    scene.updateMatrixWorld()
    batch.update()
    return { batch, scene, mask, inside, outside }
  }

  test("every instance of a masked rect's run carries its mask slot; others carry -1", () => {
    const { batch, mask } = masked()
    const slot = batch.maskTable!.slotOf(mask)
    expect(slot).toBe(0)
    // inside: drop shadow, fill, inset shadow; outside: fill.
    expect(slots(batch)).toEqual([slot, slot, slot, -1])
  })

  test('the batch draws with the masked material while a rect needs a mask', () => {
    const { batch, scene, inside } = masked()
    expect(batch.material).toBe(createUIRectMaterial({ mask: batch.maskTable! }))
    expect(batch.material).not.toBe(createUIRectMaterial())
    scene.attach(inside)
    scene.updateMatrixWorld()
    batch.update()
    expect(batch.material).toBe(createUIRectMaterial())
  })

  test('a rect moved out of its mask is rewritten with -1 on the next update', () => {
    const { batch, scene, inside } = masked()
    scene.attach(inside)
    scene.updateMatrixWorld()
    batch.update()
    expect(slots(batch)).toEqual([-1, -1, -1, -1])
  })

  test('a rect moved into a mask is rewritten with its slot', () => {
    const { batch, scene, mask, outside } = masked()
    mask.attach(outside)
    scene.updateMatrixWorld()
    batch.update()
    expect(slots(batch)[3]).toBe(batch.maskTable!.slotOf(mask))
  })

  test('the source rect of a mask is not clipped by it', () => {
    const batch = new UIRectBatch()
    const scene = new Scene().add(batch)
    const card = batch.createRect({ size: [64, 64] })
    scene.add(card)
    const mask = new UIRectMask({ source: card })
    card.add(mask)
    mask.add(batch.createRect({ size: [100, 100] }))
    scene.updateMatrixWorld()
    batch.update()
    expect(slots(batch)).toEqual([-1, batch.maskTable!.slotOf(mask)])
  })

  test('nested masks are all in the table, the nearest in a4.w', () => {
    const batch = new UIRectBatch()
    const scene = new Scene().add(batch)
    const outer = new UIRectMask({ size: [64, 64] })
    const inner = new UIRectMask({ size: [32, 32] })
    scene.add(outer)
    outer.add(inner)
    inner.add(batch.createRect({ size: [100, 100] }))
    scene.updateMatrixWorld()
    batch.update()
    const table = batch.maskTable!
    expect(table.size).toBe(2)
    expect(slots(batch)).toEqual([table.slotOf(inner)])
  })
})

describe('bevel variant', () => {
  function bevelled() {
    const batch = new UIRectBatch()
    const scene = new Scene().add(batch)
    const plain = batch.createRect({ size: [10, 10] })
    const rect = batch.createRect({ size: [10, 10], bevelWidth: 4 })
    scene.add(plain, rect)
    scene.updateMatrixWorld()
    batch.update()
    return { batch, scene, rect }
  }

  test('a batch draws with the bevel variant while a drawn rect has a bevel', () => {
    const { batch, rect } = bevelled()
    expect(batch.material).toBe(createUIRectMaterial({ bevel: true }))
    rect.setStyle({ bevelStrength: 0 })
    batch.update()
    expect(batch.material).toBe(createUIRectMaterial())
    rect.setStyle({ bevelStrength: 1 })
    batch.update()
    expect(batch.material).toBe(createUIRectMaterial({ bevel: true }))
  })

  test('hiding or removing the bevelled rect returns the batch to the plain material', () => {
    const { batch, scene, rect } = bevelled()
    rect.visible = false
    scene.updateMatrixWorld()
    batch.update()
    expect(batch.material).toBe(createUIRectMaterial())
    rect.visible = true
    scene.updateMatrixWorld()
    batch.update()
    expect(batch.material).toBe(createUIRectMaterial({ bevel: true }))
    batch.removeRect(rect)
    batch.update()
    expect(batch.material).toBe(createUIRectMaterial())
  })

  test('bevel and mask combine into one variant', () => {
    const { batch, scene, rect } = bevelled()
    const mask = new UIRectMask({ size: [100, 100] })
    scene.add(mask)
    mask.add(rect)
    scene.updateMatrixWorld()
    batch.update()
    expect(batch.material).toBe(createUIRectMaterial({ bevel: true, mask: batch.maskTable! }))
  })

  test('every bevel × mask key is its own stable material', () => {
    const table = new UIRectMaskTable()
    const keys = [{}, { bevel: true }, { mask: table }, { bevel: true, mask: table }]
    const materials = keys.map((k) => createUIRectMaterial(k))
    expect(new Set(materials).size).toBe(4)
    keys.forEach((k, i) => expect(createUIRectMaterial(k)).toBe(materials[i]))
  })
})

describe('map', () => {
  /** Fill-instance mode (a0.z) of every drawn instance, in buffer order. */
  const modes = (batch: UIRectBatch) =>
    Array.from({ length: batch.geometry.instanceCount }, (_, i) => arrayOf(batch)[i * F + 18])

  function textured() {
    const map = new Texture()
    const batch = new UIRectBatch({ map })
    const scene = new Scene().add(batch)
    const image = batch.createRect({ size: [10, 10], map })
    const plain = batch.createRect({ size: [10, 10] })
    scene.add(image, plain)
    scene.updateMatrixWorld()
    batch.update()
    return { map, batch, scene, image, plain }
  }

  test("a rect whose map is its batch's draws a textured fill; others a plain one", () => {
    const { batch } = textured()
    expect(modes(batch)).toEqual([RectMode.TexturedFill, RectMode.Fill])
  })

  test('the batch draws with the map variant while it has a map', () => {
    const { batch, map } = textured()
    expect(batch.material).toBe(createUIRectMaterial({ map }))
    batch.map = null
    batch.update()
    expect(batch.material).toBe(createUIRectMaterial())
  })

  test("a rect whose map differs from its batch's draws untextured, with one warning", () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { batch, scene } = textured()
    const other = new Texture()
    scene.add(batch.createRect({ map: other }), batch.createRect({ map: other }))
    scene.updateMatrixWorld()
    batch.update()
    expect(modes(batch)).toEqual([
      RectMode.TexturedFill,
      RectMode.Fill,
      RectMode.Fill,
      RectMode.Fill,
    ])
    expect(warn).toHaveBeenCalledOnce()
    expect(warn.mock.calls[0]![0]).toMatch(/each texture needs its own batch/)
    warn.mockRestore()
  })

  test("changing the batch's map rewrites the modes on the next update", () => {
    const { batch, image } = textured()
    batch.map = new Texture()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    batch.update()
    expect(modes(batch)).toEqual([RectMode.Fill, RectMode.Fill])
    batch.map = image.style.map
    batch.update()
    expect(modes(batch)[0]).toBe(RectMode.TexturedFill)
    vi.restoreAllMocks()
  })

  test("setting a rect's map to its batch's textures it without a rebuild", () => {
    const { batch, plain, map } = textured()
    plain.setStyle({ map })
    batch.update()
    expect(modes(batch)).toEqual([RectMode.TexturedFill, RectMode.TexturedFill])
  })

  test('every bevel × map × mask key is its own stable material', () => {
    const table = new UIRectMaskTable()
    const map = new Texture()
    const keys = [false, true].flatMap((bevel) =>
      [undefined, map].flatMap((m) => [undefined, table].map((mask) => ({ bevel, map: m, mask }))),
    )
    const materials = keys.map((k) => createUIRectMaterial(k))
    expect(new Set(materials).size).toBe(8)
    keys.forEach((k, i) => expect(createUIRectMaterial(k)).toBe(materials[i]))
  })
})
