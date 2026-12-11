import { describe, expect, test } from 'vitest'
import { Color, Matrix4, Mesh, PerspectiveCamera, Scene, type Camera } from 'three/webgpu'
import { createInstanceGeometry } from '../../src/core/instanceGeometry.ts'
import { createUIRectMaterial } from '../../src/core/material.ts'
import { writeRun } from '../../src/core/pack.ts'
import { resolveStyle, type UIRectStyle } from '../../src/core/style.ts'
import { sdgRoundedBox, type Vec2, type Vec4 } from '../../src/reference/sdf.ts'
import { edgeCoverage } from '../../src/reference/ramp.ts'
import { blurredRoundedBoxCoverage } from '../../src/reference/shadow.ts'
import { UIRectBatch } from '../../src/core/UIRectBatch.ts'
import {
  createRenderer,
  describeBackends,
  maxAbsDiff,
  renderToFloat,
  webgpuAvailable,
} from './backends.ts'
import { pixelAt, pixelCamera } from './helpers/grid.ts'

const S = 128
const C = 64 // rect centre, in pixels

/** Renders one rect at the canvas centre (fill plus shadow instances) over black. */
async function renderStyle(
  renderer: Parameters<typeof renderToFloat>[0],
  style: UIRectStyle,
  matrix = new Matrix4().makeTranslation(C, C, 0),
  camera: Camera = pixelCamera(S, S),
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

interface InsetCase {
  size: Vec2
  radii: Vec4
  blur: number
  spread: number
  offset: Vec2
  /** Depth offset: an orthographic view shows no parallax, so it must not change the image. */
  z?: number
}

/**
 * The inset shadow's expected alpha at pixel (x, y) in the ortho front view (no parallax):
 * `(1 − coverage of the inner box) · edge coverage`, with the inner box `half − spread`
 * shifted by the offset, and pixel width and σ as for drop shadows.
 */
function expectedInset(c: InsetCase, x: number, y: number): number {
  const p: Vec2 = [x + 0.5 - C, y + 0.5 - C]
  const half: Vec2 = [c.size[0] / 2, c.size[1] / 2]
  const limit = Math.min(half[0], half[1])
  const radii = c.radii.map((r) => Math.min(Math.max(r, 0), limit)) as unknown as Vec4
  const [d, gx, gy] = sdgRoundedBox(p, half, radii)
  const pw = (Math.abs(gx) + Math.abs(gy)) * 1.1
  const sigma = Math.max(c.blur / 2, pw / 3)
  const inner: Vec2 = [half[0] - c.spread, half[1] - c.spread]
  const innerLimit = Math.max(0, Math.min(inner[0], inner[1]))
  const innerRadii = radii.map((r) =>
    Math.min(Math.max(r - c.spread, 0), innerLimit),
  ) as unknown as Vec4
  const q: Vec2 = [p[0] - c.offset[0], p[1] - c.offset[1]]
  return (1 - blurredRoundedBoxCoverage(q, inner, sigma, innerRadii)) * edgeCoverage(d, 0, pw)
}

const INSET_CASES: [string, InsetCase][] = [
  ['hard band', { size: [64, 48], radii: [0, 0, 0, 0], blur: 0, spread: 8, offset: [0, 0] }],
  ['offset', { size: [64, 48], radii: [12, 12, 12, 12], blur: 4, spread: 0, offset: [6, -3] }],
  [
    'mixed radii, blur and spread',
    { size: [80, 60], radii: [4, 24, 30, 0], blur: 12, spread: 3, offset: [0, 0] },
  ],
  [
    'depth offset under an orthographic camera (no parallax)',
    { size: [64, 48], radii: [8, 8, 8, 8], blur: 2, spread: 4, offset: [0, 0], z: -30 },
  ],
  [
    'spread larger than the rect',
    { size: [40, 30], radii: [8, 8, 8, 8], blur: 0, spread: 1000, offset: [0, 0] },
  ],
]

/** Sum of red along the middle row, left and right of the canvas centre. */
function rowHalves(px: Float32Array): [number, number] {
  let left = 0
  let right = 0
  for (let x = 0; x < S; x++) {
    const r = pixelAt(px, S, x, S / 2)[0]!
    if (x < S / 2) left += r
    else right += r
  }
  return [left, right]
}

function perspective(x: number, z: number): PerspectiveCamera {
  const camera = new PerspectiveCamera(40, 1, 1, 1000)
  camera.position.set(x, 0, z)
  camera.lookAt(0, 0, 0)
  camera.updateMatrixWorld()
  return camera
}

describeBackends(
  'UIRect material, inset shadows',
  (_backend, getRenderer) => {
    test.each(INSET_CASES)('%s matches the CPU twin at every pixel (≤ 2/255)', async (_name, c) => {
      const px = await renderStyle(getRenderer(), {
        size: c.size,
        borderRadius: c.radii,
        backgroundColor: 'transparent',
        boxShadow: [
          {
            inset: true,
            color: '#f00',
            blur: c.blur,
            spread: c.spread,
            offset: [...c.offset, c.z ?? 0],
          },
        ],
      })
      expect(px.some(Number.isNaN)).toBe(false)
      let worst = 0
      let at = ''
      for (let y = 0; y < S; y++)
        for (let x = 0; x < S; x++) {
          const [r, g, b] = pixelAt(px, S, x, y)
          const e = Math.max(Math.abs(r! - expectedInset(c, x, y)), g!, b!)
          if (!(e <= worst)) {
            worst = e
            at = `(${x}, ${y}): got ${r}, want ${expectedInset(c, x, y)}`
          }
        }
      expect(worst, at).toBeLessThanOrEqual(2 / 255)
    })

    test('paints over the fill, inside the rect only', async () => {
      const px = await renderStyle(getRenderer(), {
        size: [64, 64],
        backgroundColor: '#00f',
        boxShadow: [{ inset: true, color: '#f00', blur: 0, spread: 8, offset: [0, 0, 0] }],
      })
      expect(pixelAt(px, S, C - 28, C).slice(0, 3)).toEqual([1, 0, 0]) // 4 px inside the edge
      expect(pixelAt(px, S, C, C).slice(0, 3)).toEqual([0, 0, 1]) // centre: the fill
      expect(pixelAt(px, S, C - 36, C).slice(0, 3)).toEqual([0, 0, 0]) // outside the rect
    })

    describe('depth offset (negative z: behind the surface)', () => {
      const style = (z: number): UIRectStyle => ({
        size: [60, 60],
        backgroundColor: 'transparent',
        boxShadow: [{ inset: true, color: '#f00', blur: 0, spread: 3, offset: [0, 0, z] }],
      })
      const identity = new Matrix4()

      test('does not shift the shadow seen straight on', async () => {
        const [left, right] = rowHalves(
          await renderStyle(getRenderer(), style(-10), identity, perspective(0, 150)),
        )
        expect(Math.abs(left - right)).toBeLessThan(0.5)
      })

      test('seen from +x, thickens the shadow on the −x inner edge; mirrored from −x', async () => {
        const [l1, r1] = rowHalves(
          await renderStyle(getRenderer(), style(-10), identity, perspective(60, 150)),
        )
        expect(l1).toBeGreaterThan(r1 + 4)
        const [l2, r2] = rowHalves(
          await renderStyle(getRenderer(), style(-10), identity, perspective(-60, 150)),
        )
        expect(r2).toBeGreaterThan(l2 + 4)
        expect(l1).toBeCloseTo(r2, 0)
      })

      test('has no effect at z = 0 seen from the side', async () => {
        const [a, b] = rowHalves(
          await renderStyle(getRenderer(), style(0), identity, perspective(60, 150)),
        )
        // Perspective alone makes the nearer (+x) band slightly wider on screen.
        expect(Math.abs(a - b)).toBeLessThan(2)
      })

      test('seen obliquely from behind, mirrors the parallax instead of flooding the rect', async () => {
        const px = await renderStyle(getRenderer(), style(-10), identity, perspective(60, -150))
        const [left, right] = rowHalves(px)
        expect(left).toBeGreaterThan(right + 4)
        expect(pixelAt(px, S, S / 2, S / 2)[0]).toBeLessThan(0.01) // the centre stays clear
      })

      test('at a grazing angle that still rasterises, stays finite and draws', async () => {
        const px = await renderStyle(
          getRenderer(),
          { ...style(-10), size: [100, 100] },
          identity,
          perspective(150, 25),
        )
        expect(px.some((v) => !Number.isFinite(v))).toBe(false)
        const red = Array.from({ length: S * S }, (_, i) => px[i * 4]!).reduce((a, b) => a + b, 0)
        expect(red).toBeGreaterThan(1)
      })

      test('a non-uniformly scaled rect parallaxes like an unscaled one of the same world size', async () => {
        const band: UIRectStyle = {
          backgroundColor: 'transparent',
          boxShadow: [{ inset: true, color: '#f00', blur: 0, spread: 0, offset: [0, 0, -10] }],
        }
        const camera = perspective(60, 150)
        const [plain] = rowHalves(
          await renderStyle(getRenderer(), { ...band, size: [60, 60] }, identity, camera),
        )
        const [scaled] = rowHalves(
          await renderStyle(
            getRenderer(),
            { ...band, size: [30, 60] },
            new Matrix4().makeScale(2, 1, 1),
            camera,
          ),
        )
        expect(plain).toBeGreaterThan(3)
        expect(Math.abs(scaled - plain)).toBeLessThan(plain * 0.15)
      })

      test('stays finite seen from behind and nearly edge-on', async () => {
        for (const camera of [
          perspective(0, -150),
          perspective(150, 0.01),
          perspective(150, -0.01),
        ]) {
          const px = await renderStyle(getRenderer(), style(-10), identity, camera)
          expect(px.some((v) => !Number.isFinite(v))).toBe(false)
        }
      })
    })
  },
  { width: S, height: S },
)

test('the shadow coverage function evaluates the rounded-box SDF once', async () => {
  const renderer = (await createRenderer('webgl', S, S))!
  const geometry = createInstanceGeometry(1)
  geometry.instanceCount = 1
  const mesh = new Mesh(geometry, createUIRectMaterial())
  const scene = new Scene()
  scene.add(mesh)
  const fragmentShader =
    (await renderer.debug.getShaderAsync(scene, pixelCamera(S, S), mesh)).fragmentShader ?? ''
  renderer.dispose()
  const start = fragmentShader.search(/float uirectBlurredRoundedBoxCoverage\s*\(/)
  expect(start).toBeGreaterThan(-1)
  const body = fragmentShader.slice(start, fragmentShader.indexOf('\n}', start))
  expect(body.match(/uirectSdgRoundedBox\s*\(/g)).toHaveLength(1)
})

test.skipIf(!webgpuAvailable)(
  'a shadow scene drawn through UIRectBatch renders the same on WebGPU and WebGL2 (≤ 1/255)',
  async () => {
    const batch = new UIRectBatch()
    const rects: [number, number, UIRectStyle][] = [
      [32, 96, { size: [40, 30], borderRadius: 8, boxShadow: [{ blur: 12, offset: [0, -4, 0] }] }],
      [
        96,
        96,
        { size: [40, 30], borderRadius: [0, 15, 0, 15], boxShadow: [{ blur: 2, spread: 4 }] },
      ],
      [
        32,
        32,
        {
          size: [44, 34],
          borderRadius: 10,
          boxShadow: [{ inset: true, blur: 6, offset: [3, -3, 0] }],
        },
      ],
      [
        96,
        32,
        {
          size: [44, 34],
          backgroundColor: '#4a90e2',
          borderWidth: 2,
          borderColor: '#fff',
          boxShadow: [
            { color: 'rgba(255, 0, 0, 0.6)', blur: 20, spread: 2 },
            { inset: true, color: 'rgba(0, 0, 0, 0.7)', blur: 0, spread: 5, offset: [0, 0, -6] },
          ],
        },
      ],
    ]
    for (const [x, y, style] of rects) batch.createRect(style).position.set(x, y, 0)
    const scene = new Scene()
    scene.add(batch)
    const camera = new PerspectiveCamera(50, 1, 1, 1000)
    camera.position.set(90, 40, 150)
    camera.lookAt(64, 64, 0)
    camera.updateMatrixWorld()
    const images: Float32Array[] = []
    for (const backend of ['webgpu', 'webgl'] as const) {
      const renderer = (await createRenderer(backend, S, S))!
      renderer.setClearColor(new Color(0.8, 0.8, 0.8), 1)
      images.push(await renderToFloat(renderer, scene, camera, S, S))
      renderer.dispose()
    }
    batch.dispose()
    // Guard against a vacuous pass: shadows must have darkened a good part of the frame.
    const shaded = images[0]!.filter((v, i) => i % 4 === 0 && v < 0.79).length
    expect(shaded).toBeGreaterThan(2000)
    expect(maxAbsDiff(images[0]!, images[1]!)).toBeLessThanOrEqual(1 / 255)
  },
)
