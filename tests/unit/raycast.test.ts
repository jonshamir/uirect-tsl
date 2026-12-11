import { Group, Raycaster, Scene, Vector3 } from 'three/webgpu'
import { describe, expect, test } from 'vitest'
import { UIRect } from '../../src/core/UIRect.ts'
import { UIRectBatch } from '../../src/core/UIRectBatch.ts'
import type { UIRectStyle } from '../../src/core/style.ts'
import { UIRectMask } from '../../src/core/UIRectMask.ts'

/** A batch at the origin holding one rect, scene matrices up to date. */
function setup(style: UIRectStyle) {
  const batch = new UIRectBatch()
  const rect = batch.createRect(style)
  const scene = new Scene().add(batch)
  scene.updateMatrixWorld()
  return { batch, rect, scene }
}

/** Casts from (x, y, 10) straight down −z and returns the hits. */
function castAt(target: UIRect | UIRectBatch | Scene, x: number, y: number) {
  const raycaster = new Raycaster(new Vector3(x, y, 10), new Vector3(0, 0, -1))
  return raycaster.intersectObject(target, true)
}

describe('UIRect.raycast', () => {
  test('hits the centre at the right distance, point and uv', () => {
    const { rect } = setup({ size: [100, 50] })
    const [hit, ...rest] = castAt(rect, 25, 0)
    expect(rest).toHaveLength(0)
    expect(hit!.object).toBe(rect)
    expect(hit!.distance).toBeCloseTo(10)
    expect(hit!.point.toArray()).toEqual([25, 0, 0])
    expect(hit!.uv!.toArray()).toEqual([0.75, 0.5])
  })

  test('misses beyond the edge', () => {
    const { rect } = setup({ size: [100, 50] })
    expect(castAt(rect, 51, 0)).toHaveLength(0)
    expect(castAt(rect, 0, 26)).toHaveLength(0)
  })

  test('misses where a rounded corner is cut and hits just inside it', () => {
    const { rect } = setup({ size: [100, 100], borderRadius: 20 })
    expect(castAt(rect, 48, 48)).toHaveLength(0) // 25.5 from the corner centre (30, 30)
    expect(castAt(rect, 40, 40)).toHaveLength(1) // 14.1 from it
  })

  test('uses each corner’s own radius', () => {
    const { rect } = setup({ size: [100, 100], borderRadius: [0, 40, 0, 0] })
    expect(castAt(rect, -49, 49)).toHaveLength(1) // top-left is square
    expect(castAt(rect, 45, 45)).toHaveLength(0) // top-right is round
  })

  test('a pill radius is clamped as the shader clamps it', () => {
    const { rect } = setup({ size: [100, 40], borderRadius: 9999 })
    expect(castAt(rect, 0, 0)).toHaveLength(1)
    expect(castAt(rect, 49, 19)).toHaveLength(0)
  })

  test('an outside border is hit; an inside border adds nothing', () => {
    expect(
      castAt(setup({ size: [100, 100], borderWidth: 4, borderAlign: 'outside' }).rect, 53, 0),
    ).toHaveLength(1)
    expect(
      castAt(setup({ size: [100, 100], borderWidth: 4, borderAlign: 'middle' }).rect, 51.5, 0),
    ).toHaveLength(1)
    expect(
      castAt(setup({ size: [100, 100], borderWidth: 4, borderAlign: 'inside' }).rect, 51, 0),
    ).toHaveLength(0)
  })

  test('shadows are not hit-tested', () => {
    const { rect } = setup({ size: [20, 20], boxShadow: [{ blur: 0, spread: 30 }] })
    expect(castAt(rect, 30, 0)).toHaveLength(0)
  })

  test('hits where it is drawn under a rotated, scaled parent', () => {
    const batch = new UIRectBatch()
    const panel = new Group()
    panel.rotation.x = -Math.PI / 2 // lie flat, facing +y
    panel.scale.setScalar(0.001)
    const rect = batch.createRect({ size: [100, 100], borderRadius: 20 })
    panel.add(rect)
    const scene = new Scene().add(batch, panel)
    scene.updateMatrixWorld()
    const down = (x: number, z: number) =>
      new Raycaster(new Vector3(x, 5, z), new Vector3(0, -1, 0)).intersectObject(rect)
    const [hit] = down(0.02, 0.02)
    expect(hit!.distance).toBeCloseTo(5)
    expect(hit!.point.y).toBeCloseTo(0)
    expect(down(0.06, 0)).toHaveLength(0)
    expect(down(0.048, 0.048)).toHaveLength(0) // a cut corner
  })

  test('hits from behind', () => {
    const { rect } = setup({ size: [10, 10] })
    const hits = new Raycaster(new Vector3(0, 0, -10), new Vector3(0, 0, 1)).intersectObject(rect)
    expect(hits).toHaveLength(1)
  })

  test('respects near and far', () => {
    const { rect } = setup({ size: [10, 10] })
    const raycaster = new Raycaster(new Vector3(0, 0, 10), new Vector3(0, 0, -1), 0, 5)
    expect(raycaster.intersectObject(rect)).toHaveLength(0)
    raycaster.near = 11
    raycaster.far = 20
    expect(raycaster.intersectObject(rect)).toHaveLength(0)
  })

  test('a ray parallel to the rect misses', () => {
    const { rect } = setup({ size: [10, 10] })
    const hits = new Raycaster(new Vector3(-20, 0, 0), new Vector3(1, 0, 0)).intersectObject(rect)
    expect(hits).toHaveLength(0)
  })

  test('a rect without a batch, or not visible, is not hit', () => {
    const loose = new UIRect({ size: [10, 10] })
    loose.updateMatrixWorld()
    expect(castAt(loose, 0, 0)).toHaveLength(0)
    const { rect } = setup({ size: [10, 10] })
    rect.visible = false
    expect(castAt(rect, 0, 0)).toHaveLength(0)
  })

  test('a rect under a hidden ancestor, or detached, is not hit', () => {
    const { batch, scene } = setup({ size: [10, 10] })
    const panel = new Group()
    scene.add(panel)
    const rect = batch.createRect({ size: [10, 10] })
    panel.add(rect)
    rect.position.x = 100
    scene.updateMatrixWorld()
    expect(castAt(scene, 100, 0)).toHaveLength(1)
    panel.visible = false
    expect(castAt(scene, 100, 0)).toHaveLength(0)
    panel.visible = true
    panel.remove(rect)
    expect(castAt(rect, 100, 0)).toHaveLength(0)
  })

  test('a zero-scale parent never hits and never throws', () => {
    const { rect, scene } = setup({ size: [10, 10] })
    rect.scale.setScalar(0)
    scene.updateMatrixWorld()
    expect(castAt(rect, 0, 0)).toHaveLength(0)
  })

  test('raycasting the scene returns the rect, never the batch', () => {
    const { rect, scene } = setup({ size: [10, 10] })
    const hits = castAt(scene, 0, 0)
    expect(hits.map((h) => h.object)).toEqual([rect])
  })
})

describe('UIRect.raycast under masks', () => {
  function masked(rotation = 0) {
    const batch = new UIRectBatch()
    const scene = new Scene().add(batch)
    const mask = new UIRectMask({ size: [64, 64] })
    mask.rotation.z = rotation
    scene.add(mask)
    const rect = batch.createRect({ size: [100, 100] })
    mask.add(rect)
    scene.updateMatrixWorld()
    return { scene, mask, rect }
  }

  test('hits inside the mask and misses where the mask clips the rect', () => {
    const { rect } = masked()
    expect(castAt(rect, 20, 0)).toHaveLength(1)
    expect(castAt(rect, 40, 0)).toHaveLength(0)
  })

  test('a point on the mask edge hits', () => {
    const { rect } = masked()
    expect(castAt(rect, 32, 0)).toHaveLength(1)
  })

  test('follows a rotated mask', () => {
    const { mask, rect } = masked(Math.PI / 6)
    const outside = mask.localToWorld(new Vector3(40, 0, 0))
    const inside = mask.localToWorld(new Vector3(28, 0, 0))
    expect(castAt(rect, outside.x, outside.y)).toHaveLength(0)
    expect(castAt(rect, inside.x, inside.y)).toHaveLength(1)
  })

  test('nested masks intersect', () => {
    const batch = new UIRectBatch()
    const scene = new Scene().add(batch)
    const a = new UIRectMask({ size: [64, 64] })
    const b = new UIRectMask({ size: [64, 64] })
    a.position.x = -10
    b.position.x = 20
    scene.add(a)
    a.add(b)
    const rect = batch.createRect({ size: [100, 100] })
    b.add(rect)
    scene.updateMatrixWorld()
    expect(castAt(rect, 0, 0)).toHaveLength(1)
    expect(castAt(rect, -36, 0)).toHaveLength(0) // inside A, outside B
    expect(castAt(rect, 36, 0)).toHaveLength(0) // inside B, outside A
  })

  test("a source rect's inside border insets the hit area of its clipped children", () => {
    const batch = new UIRectBatch()
    const scene = new Scene().add(batch)
    const card = batch.createRect({ size: [80, 80], borderWidth: 6 })
    scene.add(card)
    const mask = new UIRectMask({ source: card })
    card.add(mask)
    const rect = batch.createRect({ size: [100, 100] })
    mask.add(rect)
    scene.updateMatrixWorld()
    expect(castAt(rect, 30, 0)).toHaveLength(1)
    expect(castAt(rect, 37, 0)).toHaveLength(0)
  })
})

describe('UIRectBatch bounds', () => {
  test('contain every corner, an outside border and a drop shadow’s blur', () => {
    const { batch, rect, scene } = setup({
      size: [20, 10],
      borderWidth: 4,
      borderAlign: 'outside',
      boxShadow: [{ blur: 10, spread: 2, offset: [0, -30, 0] }],
    })
    rect.position.set(100, 0, 0)
    scene.updateMatrixWorld()
    const box = batch.geometry.boundingBox!
    expect(box.min.x).toBeCloseTo(100 - 10 - 15 - 2) // shadow: half width + 3σ + spread
    expect(box.max.x).toBeCloseTo(100 + 10 + 15 + 2)
    expect(box.max.y).toBeCloseTo(5 + 4) // fill + outside border
    expect(box.min.y).toBeCloseTo(-30 - 5 - 15 - 2)
    const sphere = batch.geometry.boundingSphere!
    for (const corner of [
      [box.min.x, box.min.y],
      [box.max.x, box.max.y],
    ]) {
      expect(sphere.containsPoint(new Vector3(corner[0], corner[1], 0))).toBe(true)
    }
  })

  test('follow a style change that grows the rect', () => {
    const { batch, rect, scene } = setup({ size: [20, 10] })
    rect.setStyle({ size: [200, 10] })
    scene.updateMatrixWorld()
    expect(batch.geometry.boundingBox!.max.x).toBeCloseTo(100)
  })

  test('an empty batch has an empty sphere and draws nothing', () => {
    const batch = new UIRectBatch()
    new Scene().add(batch).updateMatrixWorld()
    expect(batch.geometry.instanceCount).toBe(0)
    expect(batch.geometry.boundingSphere!.radius).toBe(0)
  })
})
