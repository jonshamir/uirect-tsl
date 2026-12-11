// Masked rects on both backends: 128×128, ortho camera, 1 unit = 1 px, origin at the centre,
// on black. `at(x, y)` reads the red channel of the pixel containing world point (x, y).
import { expect, test } from 'vitest'
import { Color, Group, OrthographicCamera, Scene, Vector3, type Object3D } from 'three/webgpu'
import { UIRectBatch } from '../../src/core/UIRectBatch.ts'
import { UIRectMask } from '../../src/core/UIRectMask.ts'
import type { UIRect } from '../../src/core/UIRect.ts'
import {
  countDrawCalls,
  createRenderer,
  describeBackends,
  maxAbsDiff,
  renderToFloat,
  webgpuAvailable,
} from './backends.ts'

const S = 128
const RED = '#ff0000'

function camera(scale = 1) {
  const c = new OrthographicCamera(
    (-S / 2) * scale,
    (S / 2) * scale,
    (S / 2) * scale,
    (-S / 2) * scale,
    -100,
    100,
  )
  c.position.z = 10
  c.updateMatrixWorld()
  return c
}

const reader = (pixels: Float32Array) => (x: number, y: number) => {
  const px = Math.floor(x + S / 2)
  const py = Math.floor(y + S / 2)
  return pixels[(py * S + px) * 4]!
}

/** The rotated scene: a mask rotated 30°, its 100×100 red child rotated a further 15°. */
function rotatedScene(root: Object3D = new Scene()) {
  const batch = new UIRectBatch()
  root.add(batch)
  const mask = new UIRectMask({ size: [64, 64] })
  mask.rotation.z = Math.PI / 6
  root.add(mask)
  const child = batch.createRect({ size: [100, 100], backgroundColor: RED })
  child.rotation.z = Math.PI / 12
  mask.add(child)
  return { batch, mask, child }
}

/** World position of a point given in the mask's local frame. */
const worldOf = (mask: UIRectMask, x: number, y: number) => {
  mask.updateWorldMatrix(true, false)
  return mask.localToWorld(new Vector3(x, y, 0))
}

describeBackends(
  'masking',
  (_backend, getRenderer) => {
    const render = async (scene: Object3D, scale = 1) => {
      const renderer = getRenderer()
      renderer.setClearColor(new Color(0, 0, 0), 1)
      return renderToFloat(renderer, scene, camera(scale), S, S)
    }

    test('an axis-aligned mask clips its child, with a half-covered edge pixel', async () => {
      const scene = new Scene()
      const batch = new UIRectBatch()
      const mask = new UIRectMask({ size: [65, 65] })
      scene.add(batch, mask)
      mask.add(batch.createRect({ size: [100, 100], backgroundColor: RED }))
      const at = reader(await render(scene))
      expect(at(0, 0)).toBeCloseTo(1, 3)
      expect(at(30, 0)).toBeCloseTo(1, 3)
      expect(at(34, 0)).toBe(0)
      expect(at(0, 40)).toBe(0)
      expect(at(32.5, 0)).toBeGreaterThan(0.2)
      expect(at(32.5, 0)).toBeLessThan(0.8)
    })

    test('a rotated mask clips a rotated child, with antialiased edges', async () => {
      const scene = new Scene()
      const { mask } = rotatedScene(scene)
      const pixels = await render(scene)
      const at = reader(pixels)
      const inside = worldOf(mask, 28, 0)
      const outside = worldOf(mask, 36, 0)
      expect(at(inside.x, inside.y)).toBeCloseTo(1, 3)
      expect(at(outside.x, outside.y)).toBe(0)
      let partial = 0
      for (let i = 0; i < S * S; i++) if (pixels[i * 4]! > 0.05 && pixels[i * 4]! < 0.95) partial++
      expect(partial).toBeGreaterThanOrEqual(20)
    })

    test('rounded mask corners cut', async () => {
      const scene = new Scene()
      const batch = new UIRectBatch()
      const mask = new UIRectMask({ size: [64, 64], borderRadius: 16 })
      scene.add(batch, mask)
      mask.add(batch.createRect({ size: [100, 100], backgroundColor: RED }))
      const at = reader(await render(scene))
      expect(at(30, 30)).toBe(0)
      expect(at(20, 20)).toBeCloseTo(1, 3)
    })

    test('nested masks intersect', async () => {
      const scene = new Scene()
      const batch = new UIRectBatch()
      const a = new UIRectMask({ size: [64, 64] })
      const b = new UIRectMask({ size: [64, 64] })
      a.position.x = -10
      b.position.x = 20 // world +10
      scene.add(batch, a)
      a.add(b)
      b.add(batch.createRect({ size: [100, 100], backgroundColor: RED }))
      const at = reader(await render(scene))
      expect(at(0, 0)).toBeCloseTo(1, 3)
      expect(at(-36, 0)).toBe(0)
      expect(at(36, 0)).toBe(0)
    })

    test("a source rect's inside border frames the clipped children", async () => {
      const scene = new Scene()
      const batch = new UIRectBatch()
      scene.add(batch)
      const card = batch.createRect({
        size: [80, 80],
        backgroundColor: '#000000',
        borderWidth: 6,
        borderColor: '#0000ff',
      })
      scene.add(card)
      const mask = new UIRectMask({ source: card })
      card.add(mask)
      mask.add(batch.createRect({ size: [100, 100], backgroundColor: RED }))
      const pixels = await render(scene)
      const blue = (x: number) => pixels[(Math.floor(S / 2) * S + Math.floor(x + S / 2)) * 4 + 2]!
      expect(reader(pixels)(37, 0)).toBe(0)
      expect(blue(37)).toBeCloseTo(1, 3)
      expect(reader(pixels)(30, 0)).toBeCloseTo(1, 3)
    })

    test('pixel authoring under scale 0.001 draws the same clip', async () => {
      const plain = new Scene()
      rotatedScene(plain)
      const scaled = new Scene()
      const group = new Group()
      group.scale.setScalar(0.001)
      scaled.add(group)
      rotatedScene(group)
      const a = await render(plain)
      const b = await render(scaled, 0.001)
      expect(maxAbsDiff(a, b)).toBeLessThanOrEqual(1 / 255)
    })

    test('the clip edge ramps over about one pixel at any zoom', async () => {
      const scene = new Scene()
      const batch = new UIRectBatch()
      const mask = new UIRectMask({ size: [20, 20] })
      scene.add(batch, mask)
      mask.add(batch.createRect({ size: [100, 100], backgroundColor: RED }))
      // 4 px per unit: a ramp one unit wide would cover about 4 pixels.
      const pixels = await render(scene, 0.25)
      const row = Array.from({ length: S }, (_, x) => pixels[((S / 2) * S + x) * 4]!)
      const partial = row.filter((r) => r > 0.02 && r < 0.98).length
      expect(partial).toBeGreaterThanOrEqual(1)
      expect(partial).toBeLessThanOrEqual(4) // two edges, at most two pixels each
      expect(row[S / 2]).toBeCloseTo(1, 3)
    })

    test('a non-uniformly scaled mask clips in its own scaled frame', async () => {
      const scene = new Scene()
      const batch = new UIRectBatch()
      const mask = new UIRectMask({ size: [64, 64] })
      mask.scale.set(1.5, 1, 1)
      scene.add(batch, mask)
      // 140 wide in world units: without the clip it would reach x = 70.
      const child = batch.createRect({ size: [140, 100], backgroundColor: RED })
      child.scale.set(1 / 1.5, 1, 1)
      mask.add(child)
      const at = reader(await render(scene))
      expect(at(44, 0)).toBeCloseTo(1, 3)
      expect(at(52, 0)).toBe(0)
    })

    test.each([
      ['size 0', () => new UIRectMask({ size: [0, 0] })],
      [
        'a zero-scale source frame',
        () => {
          // The source is not the child's ancestor, so only the clip frame is degenerate.
          const card = new UIRectBatch().createRect({ size: [64, 64] })
          card.scale.setScalar(0)
          card.updateMatrixWorld()
          return new UIRectMask({ source: card })
        },
      ],
    ])('a degenerate mask (%s) clips everything, without NaN', async (_name, make) => {
      const scene = new Scene()
      const batch = new UIRectBatch()
      const mask = make()
      scene.add(batch, mask)
      mask.add(batch.createRect({ size: [100, 100], backgroundColor: RED }))
      const pixels = await render(scene)
      expect(pixels.every(Number.isFinite)).toBe(true)
      expect(Math.max(...pixels.filter((_, i) => i % 4 === 0))).toBe(0)
    })

    test("the clip follows its source rect's style in the same frame", async () => {
      const scene = new Scene()
      const batch = new UIRectBatch()
      scene.add(batch)
      const card = batch.createRect({ size: [64, 64], backgroundColor: '#000000' })
      scene.add(card)
      const mask = new UIRectMask({ source: card })
      card.add(mask)
      mask.add(batch.createRect({ size: [100, 100], backgroundColor: RED }))
      expect(reader(await render(scene))(25, 0)).toBeCloseTo(1, 3)
      card.setStyle({ size: [40, 40] })
      const at = reader(await render(scene))
      expect(at(25, 0)).toBe(0)
      expect(at(15, 0)).toBeCloseTo(1, 3)
    })

    test('a rect moved out of its mask draws unclipped on the next frame', async () => {
      const scene = new Scene()
      const batch = new UIRectBatch()
      const mask = new UIRectMask({ size: [64, 64] })
      scene.add(batch, mask)
      const child = batch.createRect({ size: [100, 100], backgroundColor: RED })
      mask.add(child)
      expect(reader(await render(scene))(40, 0)).toBe(0)
      scene.attach(child)
      expect(reader(await render(scene))(40, 0)).toBeCloseTo(1, 3)
    })

    test("a mask clips children in another batch than its source rect's", async () => {
      const scene = new Scene()
      const a = new UIRectBatch()
      const b = new UIRectBatch()
      scene.add(a, b)
      const card = a.createRect({ size: [64, 64], backgroundColor: '#000000' })
      scene.add(card)
      const mask = new UIRectMask({ source: card })
      card.add(mask)
      mask.add(b.createRect({ size: [100, 100], backgroundColor: RED }))
      const at = reader(await render(scene))
      expect(at(20, 0)).toBeCloseTo(1, 3)
      expect(at(40, 0)).toBe(0)
    })

    test('masked rects still draw in one call', () => {
      const scene = new Scene()
      const batch = new UIRectBatch()
      scene.add(batch)
      const masks = [0, 1, 2].map((i) => {
        const m = new UIRectMask({ size: [30, 30] })
        m.position.x = (i - 1) * 40
        scene.add(m)
        return m
      })
      const rects: UIRect[] = []
      for (let i = 0; i < 50; i++) {
        const r = batch.createRect({ size: [10, 10], backgroundColor: RED })
        masks[i % 3]!.add(r)
        rects.push(r)
      }
      expect(countDrawCalls(getRenderer(), scene, camera())).toBe(1)
    })
  },
  { width: S, height: S },
)

test.skipIf(!webgpuAvailable)('masked: WebGPU and WebGL2 agree within 1/255', async () => {
  const scene = new Scene()
  rotatedScene(scene)
  const images: Float32Array[] = []
  for (const backend of ['webgpu', 'webgl'] as const) {
    const renderer = (await createRenderer(backend, S, S))!
    renderer.setClearColor(new Color(0, 0, 0), 1)
    images.push(await renderToFloat(renderer, scene, camera(), S, S))
    renderer.dispose()
  }
  expect(maxAbsDiff(images[0]!, images[1]!)).toBeLessThanOrEqual(1 / 255)
})
