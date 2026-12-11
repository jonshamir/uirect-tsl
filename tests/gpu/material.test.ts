import { describe, expect, test } from 'vitest'
import { Color, Group, Matrix4, Mesh, OrthographicCamera, Scene, type Object3D } from 'three/webgpu'
import { createInstanceGeometry } from '../../src/core/instanceGeometry.ts'
import { createUIRectMaterial } from '../../src/core/material.ts'
import { runLength, writeRun } from '../../src/core/pack.ts'
import { resolveStyle, type UIRectStyle } from '../../src/core/style.ts'
import {
  countDrawCalls,
  createRenderer,
  describeBackends,
  maxAbsDiff,
  renderToFloat,
  webgpuAvailable,
} from './backends.ts'
import { pixelAt, pixelCamera } from './helpers/grid.ts'
import { makeRectMesh, type TestRect } from './helpers/rects.ts'

const S = 128
const CLEAR = [0, 0, 0, 1]
const BLUE = [0, 0, 1, 1] as const
const RED = [1, 0, 0, 1] as const
const TOL = 1 / 255

function sceneOf(...objects: Object3D[]): Scene {
  const scene = new Scene()
  scene.add(...objects)
  return scene
}

describeBackends(
  'UIRect material, fill mode',
  (_backend, getRenderer) => {
    async function render(rects: TestRect[]): Promise<Float32Array> {
      const renderer = getRenderer()
      renderer.setClearColor(new Color(0, 0, 0), 1)
      return renderToFloat(renderer, sceneOf(makeRectMesh(rects)), pixelCamera(S, S), S, S)
    }
    const at = (px: Float32Array, x: number, y: number) => pixelAt(px, S, x, y)
    const centred = (r: Omit<TestRect, 'position'>): TestRect => ({ ...r, position: [64, 64, 0] })

    /** One rect at the canvas centre, packed by writeRun (fill plus shadow instances). */
    async function renderStyle(style: UIRectStyle): Promise<Float32Array> {
      const resolved = resolveStyle(style)
      const geometry = createInstanceGeometry(8)
      const array = (geometry.getAttribute('m0') as unknown as { data: { array: Float32Array } })
        .data.array
      geometry.instanceCount = writeRun(
        array,
        0,
        resolved,
        new Matrix4().makeTranslation(64, 64, 0),
      )
      expect(geometry.instanceCount).toBe(runLength(resolved))
      const mesh = new Mesh(geometry, createUIRectMaterial())
      mesh.frustumCulled = false
      const renderer = getRenderer()
      renderer.setClearColor(new Color(0, 0, 0), 1)
      return renderToFloat(renderer, sceneOf(mesh), pixelCamera(S, S), S, S)
    }

    test('shadow instances (modes 1 and 2) draw nothing until M3', async () => {
      const px = await renderStyle({
        size: [32, 32],
        backgroundColor: 'transparent',
        boxShadow: [
          { color: '#f00', blur: 0, spread: 0, offset: [40, 0, 0] },
          { inset: true, color: '#0f0', blur: 0, spread: 4, offset: [0, 0, 0] },
        ],
      })
      expect(at(px, 104, 64)).toEqual(CLEAR) // where the drop shadow would be
      expect(at(px, 64, 64)).toEqual(CLEAR) // where the inset shadow would be
    })

    test('draws in a single pass despite being transparent and double-sided', () => {
      const scene = sceneOf(makeRectMesh([centred({ size: [8, 8], fill: BLUE })]))
      expect(countDrawCalls(getRenderer(), scene, pixelCamera(S, S))).toBe(1)
    })

    test('fills the centre with the fill colour', async () => {
      const fill = [0.2, 0.5, 0.8, 1] as const
      const px = await render([centred({ size: [64, 64], fill })])
      expect(maxAbsDiff(at(px, 64, 64), fill)).toBeLessThanOrEqual(TOL)
    })

    test('leaves pixels beyond the edge clear', async () => {
      const px = await render([centred({ size: [64, 64], fill: BLUE })])
      expect(at(px, 96, 64)).toEqual(CLEAR) // edge at x = 96
      expect(at(px, 64, 31)).toEqual(CLEAR) // edge at y = 32
      expect(maxAbsDiff(at(px, 94, 64), BLUE)).toBeLessThanOrEqual(TOL)
    })

    test('cuts rounded corners', async () => {
      const px = await render([centred({ size: [64, 64], radii: [16, 16, 16, 16], fill: BLUE })])
      expect(at(px, 34, 34)).toEqual(CLEAR)
      expect(at(px, 93, 93)).toEqual(CLEAR)
      expect(maxAbsDiff(at(px, 40, 40), BLUE)).toBeLessThanOrEqual(TOL)
    })

    describe('border alignment (8 px red border on a blue fill, right edge at x = 96)', () => {
      const cases = [
        { align: 0, red: 92, blue: 84, clear: 97 },
        { align: 0.5, red: 96, blue: 88, clear: 101 },
        { align: 1, red: 100, blue: 92, clear: 105 }, // outside: the quad grows
      ] as const
      for (const c of cases) {
        test(`align ${c.align}`, async () => {
          const px = await render([
            centred({
              size: [64, 64],
              fill: BLUE,
              border: { width: 8, color: RED, align: c.align },
            }),
          ])
          expect(maxAbsDiff(at(px, c.red, 64), RED)).toBeLessThanOrEqual(TOL)
          expect(maxAbsDiff(at(px, c.blue, 64), BLUE)).toBeLessThanOrEqual(TOL)
          expect(at(px, c.clear, 64)).toEqual(CLEAR)
        })
      }
    })

    test('draws an outline when the fill is transparent', async () => {
      const px = await render([
        centred({ size: [64, 64], fill: [0, 0, 1, 0], border: { width: 8, color: RED, align: 0 } }),
      ])
      expect(maxAbsDiff(at(px, 92, 64), RED)).toBeLessThanOrEqual(TOL)
      expect(at(px, 64, 64)).toEqual(CLEAR)
    })

    test('clamps radii to half the shorter side (pill)', async () => {
      const px = await render([
        centred({ size: [64, 32], radii: [9999, 9999, 9999, 9999], fill: BLUE }),
      ])
      expect(maxAbsDiff(at(px, 64, 64), BLUE)).toBeLessThanOrEqual(TOL)
      expect(maxAbsDiff(at(px, 40, 64), BLUE)).toBeLessThanOrEqual(TOL)
      expect(at(px, 33, 49)).toEqual(CLEAR)
    })

    test('a zero-size rect draws nothing and produces no NaN', async () => {
      const px = await render([centred({ size: [0, 0], radii: [4, 4, 4, 4], fill: BLUE })])
      expect(px.some(Number.isNaN)).toBe(false)
      for (let i = 0; i < px.length; i += 4)
        expect([px[i], px[i + 1], px[i + 2], px[i + 3]]).toEqual(CLEAR)
    })

    test('a zero-size rect with an outside border draws only a small dot, no NaN', async () => {
      const px = await render([
        centred({ size: [0, 0], fill: BLUE, border: { width: 2, color: RED, align: 1 } }),
      ])
      expect(px.some(Number.isNaN)).toBe(false)
      for (let y = 0; y < S; y++)
        for (let x = 0; x < S; x++)
          if (Math.abs(x + 0.5 - 64) > 2 || Math.abs(y + 0.5 - 64) > 2)
            expect(at(px, x, y), `pixel ${x},${y}`).toEqual(CLEAR)
    })

    test('is scale-free: a 0.001-scaled group with a matched camera renders the same', async () => {
      const rect = centred({
        size: [64, 48],
        radii: [16, 4, 0, 24],
        fill: [0.9, 0.6, 0.1, 0.8],
        border: { width: 3, color: [0.1, 0.2, 0.9, 0.7], align: 0.5 },
      })
      const renderer = getRenderer()
      renderer.setClearColor(new Color(0, 0, 0), 1)
      const unit = await renderToFloat(
        renderer,
        sceneOf(makeRectMesh([rect])),
        pixelCamera(S, S),
        S,
        S,
      )
      const group = new Group()
      group.scale.setScalar(0.001)
      group.add(makeRectMesh([rect]))
      const k = 0.001 * S
      const camera = new OrthographicCamera(0, k, k, 0, -1, 1)
      camera.position.z = 0.5
      camera.updateMatrixWorld()
      const scaled = await renderToFloat(renderer, sceneOf(group), camera, S, S)
      expect(maxAbsDiff(unit, scaled)).toBeLessThanOrEqual(TOL)
    })
  },
  { width: S, height: S },
)

/**
 * Every material feature in one frame: radii, pill, outline, each alignment, translucency,
 * plus a row of small rects, where the SDF's medial axis lies within a pixel or two of the
 * edge (the case where fwidth(d) made the backends disagree in M0).
 */
const SMALL: TestRect[] = Array.from({ length: 16 }, (_, i) => ({
  // the M0 spike's geometry: 6×6 rects centred on 8 px cells
  position: [4 + i * 8, 4 + (i % 2) * 8, 0] as [number, number, number],
  size: [6, 6] as [number, number],
  radii: [(i % 4) * 0.75, (i % 4) * 0.75, (i % 4) * 0.75, (i % 4) * 0.75] as const,
  fill: [((i * 37) % 10) / 9, ((i * 53) % 10) / 9, ((i * 71) % 10) / 9, 1] as const,
}))

const MIXED: TestRect[] = [
  ...SMALL,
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
    radii: [9999, 9999, 9999, 9999],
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
  {
    position: [64, 64, 0],
    size: [30, 30],
    radii: [15, 0, 15, 0],
    fill: [1, 1, 1, 0.5],
    border: { width: 0.4, color: [0, 0, 0, 1], align: 0 },
  },
]

test.skipIf(!webgpuAvailable)(
  'the material renders the same on WebGPU and WebGL2 (≤ 1/255)',
  async () => {
    const images: Float32Array[] = []
    for (const backend of ['webgpu', 'webgl'] as const) {
      const renderer = (await createRenderer(backend, S, S))!
      renderer.setClearColor(new Color(0.3, 0.3, 0.3), 1)
      images.push(
        await renderToFloat(renderer, sceneOf(makeRectMesh(MIXED)), pixelCamera(S, S), S, S),
      )
      renderer.dispose()
    }
    // Guard against a vacuous pass: the frame must contain drawn pixels.
    const drawn = images[0]!.filter((v, i) => i % 4 === 0 && Math.abs(v - 0.3) > 0.01).length
    expect(drawn).toBeGreaterThan(1000)
    expect(maxAbsDiff(images[0]!, images[1]!)).toBeLessThanOrEqual(TOL)
  },
)

describe('createUIRectMaterial', () => {
  test('returns one cached material per feature key', () => {
    expect(createUIRectMaterial()).toBe(createUIRectMaterial())
    expect(createUIRectMaterial({})).toBe(createUIRectMaterial({ bevel: false }))
  })

  test('rejects 0.2 features', () => {
    expect(() => createUIRectMaterial({ bevel: true })).toThrow(
      'uirect-tsl: bevel, map and mask arrive in 0.2',
    )
    expect(() => createUIRectMaterial({ map: true })).toThrow()
    expect(() => createUIRectMaterial({ mask: true })).toThrow()
  })
})
