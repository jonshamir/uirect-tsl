import { expect, test } from 'vitest'
import { Color, Group, Scene, type InterleavedBufferAttribute } from 'three/webgpu'
import { UIRectBatch } from '../../src/core/UIRectBatch.ts'
import type { ColorInput } from '../../src/core/colorInput.ts'
import { linearToSrgb } from '../../src/reference/color.ts'
import { countDrawCalls, describeBackends, maxAbsDiff, renderToFloat } from './backends.ts'
import { pixelAt, pixelCamera } from './helpers/grid.ts'
import { makeRectMesh, type TestRect } from './helpers/rects.ts'
import { countUploadBytes } from './helpers/uploads.ts'

const S = 128
const TOL = 1 / 255

/** TestRect colours are linear; batch inputs are sRGB tuples. */
const srgb = (c: readonly number[]): ColorInput => [
  linearToSrgb(c[0]!),
  linearToSrgb(c[1]!),
  linearToSrgb(c[2]!),
  c[3]!,
]

describeBackends(
  'UIRectBatch',
  (_backend, getRenderer) => {
    const camera = pixelCamera(S, S)
    const render = (scene: Scene) => {
      getRenderer().setClearColor(new Color(0, 0, 0), 1)
      return renderToFloat(getRenderer(), scene, camera, S, S)
    }

    test('10,000 rects draw in one call', () => {
      const batch = new UIRectBatch()
      for (let i = 0; i < 10_000; i++) {
        batch.createRect({ size: [1, 1], borderRadius: 0.25 }).position.set(i % 100, i / 100, 0)
      }
      const scene = new Scene().add(batch)
      expect(countDrawCalls(getRenderer(), scene, camera)).toBe(1)
      expect(batch.geometry.instanceCount).toBe(10_000)
      batch.dispose()
    })

    test('changing one rect’s colour uploads only that rect (144 bytes)', async () => {
      const batch = new UIRectBatch()
      const rects = Array.from({ length: 10_000 }, (_, i) => {
        const rect = batch.createRect({ size: [1, 1] })
        rect.position.set(i % 100, Math.floor(i / 100), 0)
        return rect
      })
      const scene = new Scene().add(batch)
      await render(scene)
      await render(scene) // settle: nothing pending
      const buffer = (batch.geometry.getAttribute('m0') as InterleavedBufferAttribute).data
      const bytes = await countUploadBytes(getRenderer(), buffer, async () => {
        rects[4321]!.setStyle({ backgroundColor: '#f00' })
        await render(scene)
      })
      expect(bytes).toBe(144)
      batch.dispose()
    })

    test('a rect moved into view from outside the last bounds shows in the next render', async () => {
      const batch = new UIRectBatch()
      const rect = batch.createRect({ size: [32, 32], backgroundColor: '#00f' })
      rect.position.set(10_000, 64, 0)
      const scene = new Scene().add(batch)
      expect(pixelAt(await render(scene), S, 64, 64)).toEqual([0, 0, 0, 1])
      rect.position.x = 64
      expect(pixelAt(await render(scene), S, 64, 64)).toEqual([0, 0, 1, 1])
      batch.dispose()
    })

    test('a rebuild followed by a late ranged write still uploads the rebuild', async () => {
      // A zIndex change rebuilds in the pre-cull flush; a rect in a panel traversed after the
      // batch then moves, which is written as a range in the pre-draw flush.
      const batch = new UIRectBatch()
      const rects = Array.from({ length: 8 }, (_, i) => {
        const r = batch.createRect({ size: [12, 12], backgroundColor: '#00f' })
        r.position.set(8 + i * 16, 64, 0)
        return r
      })
      const panel = new Group()
      const scene = new Scene().add(batch, panel)
      panel.add(rects[7]!)
      await render(scene)
      rects[0]!.setStyle({ zIndex: 1, backgroundColor: '#f00' })
      panel.position.y = 1
      const px = await render(scene)
      expect(pixelAt(px, S, 8, 64)).toEqual([1, 0, 0, 1]) // the rebuilt rect, now red
      // The moved rect spans y 59–71 now (58–70 before): pixel row 70 is half a pixel inside
      // its new top edge, partly covered; it would read 0 if the move were lost.
      expect(pixelAt(px, S, 120, 70)[2]).toBeGreaterThan(0.3)
      expect(pixelAt(px, S, 120, 65)).toEqual([0, 0, 1, 1])
      expect(pixelAt(px, S, 24, 64)).toEqual([0, 0, 1, 1])
      batch.dispose()
    })

    test('growing past capacity after the first render keeps every rect, in order', async () => {
      const batch = new UIRectBatch({ capacity: 2 })
      const scene = new Scene().add(batch)
      const add = (i: number) =>
        batch
          .createRect({ size: [12, 12], backgroundColor: i % 2 ? '#f00' : '#00f' })
          .position.set(8 + i * 16, 64, 0)
      add(0)
      add(1)
      await render(scene)
      for (let i = 2; i < 8; i++) add(i)
      const px = await render(scene)
      expect(batch.capacity).toBe(8)
      for (let i = 0; i < 8; i++) {
        expect(pixelAt(px, S, 8 + i * 16, 64)).toEqual(i % 2 ? [1, 0, 0, 1] : [0, 0, 1, 1])
      }
      batch.dispose()
    })

    test('a style set in the frame loop shows in that frame', async () => {
      const batch = new UIRectBatch()
      const rect = batch.createRect({ size: [32, 32], backgroundColor: '#00f' })
      rect.position.set(64, 64, 0)
      const scene = new Scene().add(batch)
      await render(scene)
      rect.setStyle({ backgroundColor: '#f00', size: [64, 64] })
      const px = await render(scene)
      expect(pixelAt(px, S, 64, 64)).toEqual([1, 0, 0, 1])
      expect(pixelAt(px, S, 92, 64)).toEqual([1, 0, 0, 1])
      batch.dispose()
    })

    test('renders the same image as raw instances (≤ 1/255)', async () => {
      const rects: TestRect[] = [
        {
          position: [32, 96, 0],
          size: [48, 40],
          radii: [16, 4, 0, 20],
          fill: [0.9, 0.6, 0.1, 0.8],
          border: { width: 3, color: [0.1, 0.2, 0.9, 0.7], align: 0.5 },
        },
        {
          position: [96, 96, 0],
          size: [52, 20],
          radii: [10, 10, 10, 10],
          fill: [0.2, 0.7, 0.3, 1],
        },
        {
          position: [32, 32, 0],
          size: [44, 44],
          radii: [8, 8, 8, 8],
          fill: [0, 0, 1, 0],
          border: { width: 1, color: [1, 1, 1, 1], align: 0 },
        },
        {
          position: [96, 40, 0],
          size: [36, 28],
          radii: [6, 6, 6, 6],
          fill: [0.8, 0.1, 0.4, 1],
          border: { width: 6, color: [0.05, 0.05, 0.05, 0.6], align: 1 },
        },
      ]
      const expected = await render(new Scene().add(makeRectMesh(rects)))
      const batch = new UIRectBatch()
      const align = { 0: 'inside', 0.5: 'middle', 1: 'outside' } as const
      for (const r of rects) {
        batch
          .createRect({
            size: r.size,
            borderRadius: r.radii,
            backgroundColor: srgb(r.fill),
            borderWidth: r.border?.width ?? 0,
            borderColor: srgb(r.border?.color ?? [0, 0, 0, 0]),
            borderAlign: align[r.border?.align ?? 0],
          })
          .position.set(...r.position!)
      }
      const actual = await render(new Scene().add(batch))
      expect(maxAbsDiff(actual, expected)).toBeLessThanOrEqual(TOL)
      batch.dispose()
    })
  },
  { width: S, height: S },
)
