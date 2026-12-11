import { expect, test } from 'vitest'
import { Color, Matrix4, Mesh, Scene } from 'three/webgpu'
import { createInstanceGeometry } from '../../src/core/instanceGeometry.ts'
import { createUIRectMaterial } from '../../src/core/material.ts'
import { writeRun } from '../../src/core/pack.ts'
import { resolveStyle, type UIRectStyle } from '../../src/core/style.ts'
import { sdgRoundedBox, type Vec2, type Vec4 } from '../../src/reference/sdf.ts'
import { blurredRoundedBoxCoverage } from '../../src/reference/shadow.ts'
import { describeBackends, renderToFloat } from './backends.ts'
import { pixelAt, pixelCamera } from './helpers/grid.ts'

const S = 128
const C = 64 // rect centre, in pixels

/** Renders one rect at the canvas centre (fill plus shadow instances) over black. */
async function renderStyle(
  renderer: Parameters<typeof renderToFloat>[0],
  style: UIRectStyle,
  matrix = new Matrix4().makeTranslation(C, C, 0),
  camera = pixelCamera(S, S),
): Promise<Float32Array> {
  const geometry = createInstanceGeometry(8)
  const array = (geometry.getAttribute('m0') as unknown as { data: { array: Float32Array } }).data
    .array
  geometry.instanceCount = writeRun(array, 0, resolveStyle(style), matrix)
  const mesh = new Mesh(geometry, createUIRectMaterial())
  mesh.frustumCulled = false
  const scene = new Scene()
  scene.add(mesh)
  renderer.setClearColor(new Color(0, 0, 0), 1)
  return renderToFloat(renderer, scene, camera, S, S)
}

interface DropCase {
  size: Vec2
  radii: Vec4
  blur: number
  spread: number
  offset: Vec2
}

/**
 * The drop shadow's expected alpha at pixel (x, y), from the validated CPU twin, as the
 * material computes it: pixel width from the shadow instance's own rect SDF (one unit is one
 * pixel, so ∂p/∂x = (1, 0) and ∂p/∂y = (0, 1)), σ = max(blur/2, pw/3), box = half + spread − pw.
 */
function expectedDrop(c: DropCase, x: number, y: number): number {
  const p: Vec2 = [x + 0.5 - C - c.offset[0], y + 0.5 - C - c.offset[1]]
  const half: Vec2 = [c.size[0] / 2, c.size[1] / 2]
  const limit = Math.min(half[0], half[1])
  const radii = c.radii.map((r) => Math.min(Math.max(r, 0), limit)) as unknown as Vec4
  const [, gx, gy] = sdgRoundedBox(p, half, radii)
  const pw = (Math.abs(gx) + Math.abs(gy)) * 1.1
  const sigma = Math.max(c.blur / 2, pw / 3)
  const grow = c.spread - pw
  const box: Vec2 = [Math.max(half[0] + grow, 0), Math.max(half[1] + grow, 0)]
  const boxLimit = Math.min(box[0], box[1])
  const boxRadii = radii.map((r) => Math.min(Math.max(r + grow, 0), boxLimit)) as unknown as Vec4
  return blurredRoundedBoxCoverage(p, box, sigma, boxRadii)
}

const DROP_CASES: [string, DropCase][] = [
  [
    'hard edge, offset',
    { size: [32, 32], radii: [0, 0, 0, 0], blur: 0, spread: 0, offset: [20, 10] },
  ],
  ['CSS spread', { size: [32, 32], radii: [0, 0, 0, 0], blur: 0, spread: 10, offset: [0, 0] }],
  ['blur', { size: [64, 40], radii: [8, 8, 8, 8], blur: 16, spread: 0, offset: [0, -6] }],
  [
    'small blur, large radius',
    { size: [96, 96], radii: [40, 40, 40, 40], blur: 2, spread: 0, offset: [0, 0] },
  ],
  [
    'thin bar, differing corners',
    { size: [100, 10], radii: [0, 40, 0, 40], blur: 6, spread: 2, offset: [0, 0] },
  ],
  [
    'mixed radii, wide blur',
    { size: [60, 40], radii: [5, 20, 30, 0], blur: 40, spread: 4, offset: [4, 4] },
  ],
]

describeBackends(
  'UIRect material, drop shadows',
  (_backend, getRenderer) => {
    test.each(DROP_CASES)('%s matches the CPU twin at every pixel (≤ 2/255)', async (_name, c) => {
      const px = await renderStyle(getRenderer(), {
        size: c.size,
        borderRadius: c.radii,
        backgroundColor: 'transparent',
        boxShadow: [{ color: '#f00', blur: c.blur, spread: c.spread, offset: [...c.offset, 0] }],
      })
      let worst = 0
      let at = ''
      for (let y = 0; y < S; y++)
        for (let x = 0; x < S; x++) {
          const [r, g, b] = pixelAt(px, S, x, y)
          const e = Math.max(Math.abs(r! - expectedDrop(c, x, y)), g!, b!)
          if (!(e <= worst)) {
            worst = e
            at = `(${x}, ${y}): got ${r}, want ${expectedDrop(c, x, y)}`
          }
        }
      expect(worst, at).toBeLessThanOrEqual(2 / 255)
    })

    test('an opaque fill hides the drop shadow under it', async () => {
      const px = await renderStyle(getRenderer(), {
        size: [32, 32],
        backgroundColor: '#00f',
        boxShadow: [{ color: '#f00', blur: 8, spread: 0, offset: [0, 0, 0] }],
      })
      const [r, g, b] = pixelAt(px, S, C, C)
      expect([r, g, b]).toEqual([0, 0, 1])
      expect(pixelAt(px, S, C + 18, C)[0]).toBeGreaterThan(0.1) // the blur shows beyond the fill
    })

    test('a sub-pixel-thin pixel width gives a hard, finite edge (no NaN)', async () => {
      // Zoom so the canvas spans 0.01 units across the shadow's right edge at x = 1 + spread.
      const camera = pixelCamera(S, S)
      camera.left = 2 - 0.005
      camera.right = 2 + 0.005
      camera.top = 0.005
      camera.bottom = -0.005
      camera.updateProjectionMatrix()
      const px = await renderStyle(
        getRenderer(),
        {
          size: [2, 2],
          backgroundColor: 'transparent',
          boxShadow: [{ color: '#f00', blur: 0, spread: 1, offset: [0, 0, 0] }],
        },
        new Matrix4(),
        camera,
      )
      expect(px.some(Number.isNaN)).toBe(false)
      expect(pixelAt(px, S, 10, S / 2)[0]).toBeCloseTo(1, 3)
      expect(pixelAt(px, S, S - 10, S / 2)[0]).toBe(0)
    })
  },
  { width: S, height: S },
)
