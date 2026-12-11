// Texture fill on both backends: 128×128, ortho camera, 1 unit = 1 px, origin at the centre,
// on black. `at(x, y)` reads the RGB of the pixel containing world point (x, y), linear.
import { expect, test, vi } from 'vitest'
import {
  CanvasTexture,
  Color,
  DataTexture,
  NearestFilter,
  NoColorSpace,
  OrthographicCamera,
  SRGBColorSpace,
  Scene,
  type Texture,
} from 'three/webgpu'
import { UIRectBatch } from '../../src/core/UIRectBatch.ts'
import { UIRectMask } from '../../src/core/UIRectMask.ts'
import type { UIRectStyle } from '../../src/core/style.ts'
import { countDrawCalls, describeBackends, renderToFloat } from './backends.ts'

const S = 128

function camera() {
  const c = new OrthographicCamera(-S / 2, S / 2, S / 2, -S / 2, -100, 100)
  c.position.z = 10
  c.updateMatrixWorld()
  return c
}

const reader = (pixels: Float32Array) => (x: number, y: number) => {
  const i = (Math.floor(y + S / 2) * S + Math.floor(x + S / 2)) * 4
  return [pixels[i]!, pixels[i + 1]!, pixels[i + 2]!] as [number, number, number]
}

/** A texture from rows of [r, g, b] bytes, bottom row first (row 0 is v = 0). */
function data(rows: number[][][], colorSpace: string = SRGBColorSpace): Texture {
  const h = rows.length
  const w = rows[0]!.length
  const bytes = new Uint8Array(w * h * 4)
  rows.forEach((row, y) => row.forEach((c, x) => bytes.set([...c, 255], (y * w + x) * 4)))
  const t = new DataTexture(bytes, w, h)
  t.colorSpace = colorSpace
  t.magFilter = t.minFilter = NearestFilter
  t.needsUpdate = true
  return t
}

const RED = [255, 0, 0]
const BLUE = [0, 0, 255]

/** One batch with `map`, its rects at the given positions, on a fresh scene. */
function scene(map: Texture | null, ...rects: [UIRectStyle, [number, number]?][]) {
  const root = new Scene()
  const batch = new UIRectBatch({ map })
  root.add(batch)
  const made = rects.map(([style, at = [0, 0]]) => {
    const rect = batch.createRect(style)
    rect.position.set(at[0], at[1], 0)
    root.add(rect)
    return rect
  })
  return { root, batch, rects: made }
}

const expectRGB = (got: number[], want: number[], tol = 1 / 255) =>
  got.forEach((v, i) => expect(Math.abs(v - want[i]!)).toBeLessThanOrEqual(tol))

describeBackends(
  'map',
  (_backend, getRenderer) => {
    const render = (root: Scene) => {
      const renderer = getRenderer()
      renderer.setClearColor(new Color(0, 0, 0), 1)
      return renderToFloat(renderer, root, camera(), S, S)
    }

    test('the top of the image is at the top of the rect, for canvas and data textures', async () => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 2
      const g = canvas.getContext('2d')!
      g.fillStyle = '#f00'
      g.fillRect(0, 0, 2, 1)
      g.fillStyle = '#00f'
      g.fillRect(0, 1, 2, 1)
      const fromCanvas = new CanvasTexture(canvas)
      fromCanvas.colorSpace = SRGBColorSpace
      fromCanvas.magFilter = fromCanvas.minFilter = NearestFilter
      const fromData = data([
        [BLUE, BLUE],
        [RED, RED],
      ])
      for (const map of [fromCanvas, fromData]) {
        const at = reader(await render(scene(map, [{ size: [80, 80], map }]).root))
        expectRGB(at(0, 20), [1, 0, 0])
        expectRGB(at(0, -20), [0, 0, 1])
      }
    })

    test('an sRGB texel shows as that sRGB colour; a linear one as its value', async () => {
      const srgb = data([[[188, 188, 188]]])
      const linear = data([[[188, 188, 188]]], NoColorSpace)
      const plain = reader(
        await render(scene(null, [{ size: [40, 40], backgroundColor: '#bcbcbc' }]).root),
      )
      const a = reader(await render(scene(srgb, [{ size: [40, 40], map: srgb }]).root))
      const b = reader(await render(scene(linear, [{ size: [40, 40], map: linear }]).root))
      expectRGB(a(0, 0), plain(0, 0))
      expectRGB(b(0, 0), [188 / 255, 188 / 255, 188 / 255])
    })

    test('backgroundColor tints the texture', async () => {
      const white = data([[[255, 255, 255]]])
      const at = reader(
        await render(scene(white, [{ size: [40, 40], map: white, backgroundColor: '#f00' }]).root),
      )
      expectRGB(at(0, 0), [1, 0, 0])
    })

    test('a border composites over the texture as over a fill', async () => {
      const blue = data([[BLUE]])
      const style: UIRectStyle = { size: [60, 60], borderWidth: 6, borderColor: '#f00' }
      const at = reader(await render(scene(blue, [{ ...style, map: blue }]).root))
      expectRGB(at(0, 0), [0, 0, 1])
      expectRGB(at(27, 0), [1, 0, 0])
    })

    test('under an outside border the fill is the tint alone, not stretched edge texels', async () => {
      const halves = data([[RED, BLUE]])
      const style: UIRectStyle = {
        size: [60, 60],
        map: halves,
        borderWidth: 8,
        borderAlign: 'outside',
        borderColor: 'rgba(0, 0, 0, 0.5)',
      }
      const [r, g, b] = reader(await render(scene(halves, [style]).root))(-34, 0)
      expect(Math.abs(r - g)).toBeLessThanOrEqual(1 / 255)
      expect(Math.abs(g - b)).toBeLessThanOrEqual(1 / 255)
      expect(r).toBeGreaterThan(0.1)
    })

    test('untextured children draw over the textured rect, in one draw call', async () => {
      const blue = data([[BLUE]])
      const { root, batch } = scene(
        blue,
        [{ size: [80, 80], map: blue }],
        [{ size: [20, 20], backgroundColor: '#f00' }],
      )
      const at = reader(await render(root))
      expectRGB(at(0, 0), [1, 0, 0])
      expectRGB(at(30, 0), [0, 0, 1])
      expect(await countDrawCalls(getRenderer(), root, camera())).toBe(1)
      expect(batch.geometry.instanceCount).toBe(2)
    })

    test('swapping the batch map changes the pixels on the next render', async () => {
      const red = data([[RED]])
      const blue = data([[BLUE]])
      const { root, batch, rects } = scene(red, [{ size: [40, 40], map: red }])
      const rect = rects[0]!
      expectRGB(reader(await render(root))(0, 0), [1, 0, 0])
      batch.map = blue
      rect.setStyle({ map: blue })
      expectRGB(reader(await render(root))(0, 0), [0, 0, 1])
    })

    test('every bevel × map × mask combination renders, finite, with no errors', async () => {
      const error = vi.spyOn(console, 'error')
      const tex = data([[RED, BLUE]])
      for (const bevel of [false, true])
        for (const map of [null, tex])
          for (const masked of [false, true]) {
            const root = new Scene()
            const batch = new UIRectBatch({ map })
            root.add(batch)
            const holder = masked ? new UIRectMask({ size: [50, 50] }) : new Scene()
            root.add(holder)
            holder.add(
              batch.createRect({
                size: [70, 40],
                borderRadius: 12,
                map,
                ...(bevel ? { bevelWidth: 6 } : {}),
              }),
            )
            const pixels = await render(root)
            expect(pixels.every(Number.isFinite)).toBe(true)
            expect(reader(pixels)(0, 0).some((v) => v > 0.1)).toBe(true)
          }
      expect(error).not.toHaveBeenCalled()
      error.mockRestore()
    })
  },
  { width: S, height: S },
)

test('the test texture helper puts row 0 at the bottom', () => {
  const t = data([[RED], [BLUE]])
  expect((t.image as { data: Uint8Array }).data.slice(0, 3)).toEqual(new Uint8Array(RED))
})
