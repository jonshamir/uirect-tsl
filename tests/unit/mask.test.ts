import { afterEach, describe, expect, test, vi } from 'vitest'
import { Group, Object3D, Vector3, Vector4 } from 'three/webgpu'
import { UIRect } from '../../src/core/UIRect.ts'
import { UIRectMask, maskChain, type MaskClip } from '../../src/core/UIRectMask.ts'
import type { BorderAlign } from '../../src/core/style.ts'

const clipOf = (mask: UIRectMask) => {
  const out: MaskClip = {
    row0: new Vector4(),
    row1: new Vector4(),
    halfSize: [0, 0],
    radii: [0, 0, 0, 0],
  }
  const ok = mask.computeClip(out)
  // Normalise −0 (from matrix inversion) so rows compare with toEqual.
  out.row0.set(out.row0.x + 0, out.row0.y + 0, out.row0.z + 0, out.row0.w + 0)
  out.row1.set(out.row1.x + 0, out.row1.y + 0, out.row1.z + 0, out.row1.w + 0)
  return { ok, ...out }
}
const local = (c: MaskClip, p: Vector3) => {
  const v = new Vector4(p.x, p.y, p.z, 1)
  return [c.row0.dot(v), c.row1.dot(v)]
}

afterEach(() => vi.restoreAllMocks())

describe('UIRectMask.computeClip', () => {
  test('explicit size and radius, in the mask frame', () => {
    const mask = new UIRectMask({ size: [100, 60], borderRadius: 8 })
    mask.updateMatrixWorld()
    const c = clipOf(mask)
    expect(c.ok).toBe(true)
    expect(c.halfSize).toEqual([50, 30])
    expect(c.radii).toEqual([8, 8, 8, 8])
    expect(c.row0.toArray()).toEqual([1, 0, 0, 0])
    expect(c.row1.toArray()).toEqual([0, 1, 0, 0])
  })

  test.each([
    ['inside', [46, 26], 8],
    ['middle', [48, 28], 10],
    ['outside', [50, 30], 12],
  ] as const)('a source rect insets by its %s border', (align, half, radius) => {
    const rect = new UIRect({
      size: [100, 60],
      borderRadius: 12,
      borderWidth: 4,
      borderAlign: align as BorderAlign,
    })
    const mask = new UIRectMask({ source: rect })
    rect.add(mask)
    rect.updateMatrixWorld()
    const c = clipOf(mask)
    expect(c.halfSize).toEqual(half)
    expect(c.radii).toEqual([radius, radius, radius, radius])
  })

  test('radii clamp to the inner half short side (UIRectMaskTests.Mask_ClampsRadii_ToHalfShortSide)', () => {
    const rect = new UIRect({ size: [100, 40], borderRadius: 9999, borderWidth: 2 })
    const c = clipOf(new UIRectMask({ source: rect }))
    expect(c.radii).toEqual([18, 18, 18, 18])
  })

  test('rotation and translation change only the matrix rows (Mask_ClipIsRotationInvariant)', () => {
    const rect = new UIRect({ size: [100, 100], borderRadius: 40 })
    rect.rotation.z = Math.PI / 6
    rect.position.set(5, 7, 0)
    rect.updateMatrixWorld()
    const c = clipOf(new UIRectMask({ source: rect }))
    expect(c.halfSize).toEqual([50, 50])
    expect(c.radii).toEqual([40, 40, 40, 40])
    const [x, y] = local(c, rect.localToWorld(new Vector3(20, -10, 0)))
    expect(x).toBeCloseTo(20, 5)
    expect(y).toBeCloseTo(-10, 5)
  })

  test('a scaled frame maps world back to local units', () => {
    const group = new Group()
    group.scale.setScalar(0.001)
    const mask = new UIRectMask({ size: [64, 64] })
    group.add(mask)
    group.updateMatrixWorld()
    const [x, y] = local(clipOf(mask), new Vector3(0.02, 0, 0))
    expect(x).toBeCloseTo(20, 6)
    expect(y).toBeCloseTo(0, 6)
  })

  test('a degenerate frame puts every point outside an empty mask', () => {
    const mask = new UIRectMask({ size: [64, 64], borderRadius: 8 })
    mask.scale.setScalar(0)
    mask.updateMatrixWorld()
    const c = clipOf(mask)
    expect(c.row0.toArray()).toEqual([0, 0, 0, 1])
    expect(c.row1.toArray()).toEqual([0, 0, 0, 0])
    expect(c.halfSize).toEqual([0, 0])
    expect(c.radii).toEqual([0, 0, 0, 0])
  })

  test('a zero size is an empty mask too', () => {
    const mask = new UIRectMask({ size: [0, 40], borderRadius: 8 })
    mask.updateMatrixWorld()
    const c = clipOf(mask)
    expect(c.row0.toArray()).toEqual([0, 0, 0, 1])
    expect(c.halfSize).toEqual([0, 0])
  })

  test('a mask with no shape clips nothing and warns once', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const mask = new UIRectMask()
    expect(clipOf(mask).ok).toBe(false)
    expect(clipOf(mask).ok).toBe(false)
    expect(warn).toHaveBeenCalledTimes(1)
  })
})

describe('maskChain', () => {
  test('nearest first, at most four, starting at the object itself', () => {
    const masks = ['A', 'B', 'C', 'D', 'E'].map((name) =>
      Object.assign(new UIRectMask({ size: [1, 1] }), { name }),
    )
    masks.reduce((parent, m) => (parent.add(m), m))
    const child = new Object3D()
    masks[4]!.add(child)
    expect(maskChain(child).map((m) => m.name)).toEqual(['E', 'D', 'C', 'B'])
    expect(maskChain(masks[1]!).map((m) => m.name)).toEqual(['B', 'A'])
    expect(maskChain(child, 1).map((m) => m.name)).toEqual(['E'])
    expect(maskChain(new Object3D())).toEqual([])
    expect(maskChain(null)).toEqual([])
  })
})
