// Beveled rects on both backends: 128×128, ortho camera, 1 unit = 1 px, origin at the centre,
// on black. A 100 × 40 grey pill with an 8-unit bevel.
import { afterEach, expect, test } from 'vitest'
import { Color, OrthographicCamera, PerspectiveCamera, Scene, type Camera } from 'three/webgpu'
import { UIRectBatch } from '../../src/core/UIRectBatch.ts'
import { bevelLight, setBevelLight } from '../../src/core/bevelLight.ts'
import type { UIRectStyle } from '../../src/core/style.ts'
import {
  createRenderer,
  describeBackends,
  maxAbsDiff,
  renderToFloat,
  webgpuAvailable,
} from './backends.ts'

const S = 128
const PILL: UIRectStyle = {
  size: [100, 40],
  borderRadius: 20,
  backgroundColor: '#808080',
  bevelWidth: 8,
  bevelStrength: 1,
}

function ortho(): Camera {
  const c = new OrthographicCamera(-S / 2, S / 2, S / 2, -S / 2, -100, 100)
  c.position.z = 10
  c.updateMatrixWorld()
  return c
}

/** Red channel of the pixel containing world point (x, y). */
const reader = (pixels: Float32Array) => (x: number, y: number) =>
  pixels[(Math.floor(y + S / 2) * S + Math.floor(x + S / 2)) * 4]!

function scene(...styles: UIRectStyle[]) {
  const root = new Scene()
  const batch = new UIRectBatch()
  root.add(batch)
  const rects = styles.map((s) => batch.createRect(s))
  root.add(...rects)
  return { root, batch, rects }
}

afterEach(() => setBevelLight(0, 1, 1))

describeBackends(
  'bevel',
  (_backend, getRenderer) => {
    const render = (root: Scene, camera = ortho()) => {
      const renderer = getRenderer()
      renderer.setClearColor(new Color(0, 0, 0), 1)
      return renderToFloat(renderer, root, camera, S, S)
    }

    test('the bevel shades the edges and leaves the middle alone', async () => {
      const { root } = scene(PILL)
      const at = reader(await render(root))
      const plain = reader(await render(scene({ ...PILL, bevelWidth: 0 }).root))
      expect(at(0, 0)).toBeCloseTo(plain(0, 0), 3)
      expect(Math.abs(at(0, 17) - plain(0, 17))).toBeGreaterThan(2 / 255)
      expect(Math.abs(at(0, -18) - plain(0, -18))).toBeGreaterThan(2 / 255)
    })

    test('the light, read in the rect frame, swaps top and bottom when its y flips', async () => {
      const { root, batch } = scene(PILL)
      const a = reader(await render(root))
      const material = batch.material
      setBevelLight(0, -1, 1)
      const b = reader(await render(root))
      expect(batch.material).toBe(material) // a uniform change, no new material
      expect(Math.abs(a(0, 17) - a(0, -18))).toBeGreaterThan(2 / 255)
      expect(b(0, 17)).toBeCloseTo(a(0, -18), 2)
      expect(b(0, -18)).toBeCloseTo(a(0, 17), 2)
    })

    test('a rect with no width or no strength draws as if unbevelled, in a bevelled batch', async () => {
      const far = { ...PILL, size: [20, 20] as [number, number] }
      for (const off of [{ bevelWidth: 0 }, { bevelStrength: 0 }]) {
        const mixed = scene({ ...PILL, ...off }, far)
        mixed.rects[1]!.position.set(0, 50, 0)
        const alone = scene({ ...PILL, bevelWidth: 0 }, { ...far, bevelWidth: 0 })
        alone.rects[1]!.position.set(0, 50, 0)
        const a = await render(mixed.root)
        expect(mixed.batch.material).not.toBe(alone.batch.material)
        const b = await render(alone.root)
        // Rows −30..30 hold the pill under test; the small rect at y = 50 differs on purpose.
        const rows = (img: Float32Array) => img.subarray((S / 2 - 30) * S * 4, (S / 2 + 30) * S * 4)
        expect(maxAbsDiff(rows(a), rows(b))).toBeLessThanOrEqual(1 / 255)
      }
    })

    test('grazing and back-side views, huge widths, sharp corners and strong bevels stay finite', async () => {
      const cameras: Camera[] = [89, 180].map((deg) => {
        const c = new PerspectiveCamera(40, 1, 1, 1000)
        const a = (deg * Math.PI) / 180
        c.position.set(0, -200 * Math.sin(a), 200 * Math.cos(a) || -200)
        if (deg === 180) c.position.set(0, 0, -200)
        c.up.set(0, 0, 1)
        c.lookAt(0, 0, 0)
        c.updateMatrixWorld()
        return c
      })
      const { root } = scene(
        { ...PILL, bevelWidth: 1000 },
        { ...PILL, borderRadius: 0, bevelStrength: 10 },
      )
      for (const camera of [...cameras, ortho()]) {
        const pixels = await render(root, camera)
        expect(pixels.every(Number.isFinite)).toBe(true)
      }
    })
  },
  { width: S, height: S },
)

test('beveled scene agrees across backends within 1/255', async () => {
  if (!webgpuAvailable) return
  const images: Float32Array[] = []
  for (const backend of ['webgpu', 'webgl'] as const) {
    const renderer = (await createRenderer(backend, S, S))!
    renderer.setClearColor(new Color(0, 0, 0), 1)
    const { root } = scene(PILL, { ...PILL, size: [60, 30], bevelWidth: 4, bevelStrength: 2 })
    root.children[2]!.position.set(0, -42, 0)
    images.push(await renderToFloat(renderer, root, ortho(), S, S))
    renderer.dispose()
  }
  expect(maxAbsDiff(images[0]!, images[1]!)).toBeLessThanOrEqual(1 / 255)
})

test('setBevelLight normalises and ignores a zero vector', () => {
  setBevelLight(0, 2, 0)
  expect(bevelLight.value.toArray()).toEqual([0, 1, 0])
  setBevelLight(0, 0, 0)
  expect(bevelLight.value.toArray()).toEqual([0, 1, 0])
})
