// M0 TSL capability probes. Each test asserts the pattern the library relies on; the
// observed results are written up in docs/renderer-notes.md.
import { afterEach, expect, test, vi } from 'vitest'
import {
  Color,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  InterleavedBufferAttribute,
  InterpolationSamplingType,
  Matrix4,
  Mesh,
  MeshBasicNodeMaterial,
  Scene,
  Vector4,
} from 'three/webgpu'
import {
  Fn,
  If,
  attribute,
  float,
  fwidth,
  mat4,
  positionGeometry,
  uniformArray,
  varying,
  vec3,
  vec4,
} from 'three/tsl'
import {
  MATRIX_SLOTS,
  STYLE_SLOTS,
  createInstanceGeometry,
  writeInstance,
} from '../../../src/core/instanceGeometry.ts'
import { describeBackends, maxAbsDiff, renderToFloat } from '../backends.ts'
import { GRID, makeGridScene, pixelAt, pixelCamera } from '../helpers/grid.ts'
import { createSpikeMaterial } from './spikeMaterial.ts'

afterEach(() => vi.restoreAllMocks())

/** Collects console errors and warnings raised while `fn` runs (three routes WebGPU validation errors there). */
async function captureErrors<T>(fn: () => Promise<T>): Promise<{ result: T; errors: string[] }> {
  const errors: string[] = []
  const record = (...args: unknown[]) => errors.push(args.map(String).join(' '))
  vi.spyOn(console, 'error').mockImplementation(record)
  vi.spyOn(console, 'warn').mockImplementation(record)
  const result = await fn()
  vi.restoreAllMocks()
  return { result, errors: errors.filter((e) => !e.includes('GPU stall')) }
}

/**
 * Unpacks the default interleaved instance geometry into one InstancedBufferAttribute per
 * slot (the layout the spec started from). Only usable with materials that read at most
 * 7 slots: WebGPU allows 8 vertex buffers per pipeline, and `position` takes one.
 */
function perSlot(source: InstancedBufferGeometry): InstancedBufferGeometry {
  const target = new InstancedBufferGeometry()
  target.setAttribute('position', source.getAttribute('position'))
  target.setIndex(source.getIndex())
  for (const name of [...MATRIX_SLOTS, ...STYLE_SLOTS]) {
    const view = source.getAttribute(name) as InterleavedBufferAttribute
    const data = new Float32Array(view.count * 4)
    for (let i = 0; i < view.count; i++)
      data.set([view.getX(i), view.getY(i), view.getZ(i), view.getW(i)], i * 4)
    target.setAttribute(name, new InstancedBufferAttribute(data, 4))
  }
  target.instanceCount = source.instanceCount
  return target
}

describeBackends(
  'probe: interleaved instanced buffer',
  (_backend, getRenderer) => {
    test('one interleaved buffer renders the same as per-slot attributes', async () => {
      const renderer = getRenderer()
      renderer.setClearColor(new Color(0, 0, 0), 1)
      const camera = pixelCamera(GRID.size, GRID.size)
      const { scene, mesh } = makeGridScene(createSpikeMaterial())
      const interleaved = await renderToFloat(renderer, scene, camera, GRID.size, GRID.size)
      mesh.geometry = perSlot(mesh.geometry as InstancedBufferGeometry)
      const { result: separate, errors } = await captureErrors(() =>
        renderToFloat(renderer, scene, camera, GRID.size, GRID.size),
      )
      expect(errors).toEqual([])
      expect(maxAbsDiff(separate, interleaved)).toBeLessThanOrEqual(1 / 255)
    })
  },
  { width: GRID.size, height: GRID.size },
)

/** A 32×32 rect at the origin of a pixel camera, scaled so one rect unit spans `1 / unitsPerPixel` px. */
function derivativeScene(hoisted: boolean, unitsPerPixel: number): Scene {
  const geometry = createInstanceGeometry(1)
  writeInstance(geometry, 0, {
    matrix: new Matrix4().makeTranslation(16, 16, 0),
    a0: [32 * unitsPerPixel, 32 * unitsPerPixel, 0, 0],
    a1: [0, 0, 0, 0],
    a2: [1, 1, 1, 1],
    a3: [0, 0, 0, 0],
    a4: [0, 0, 0, -1],
  })
  geometry.instanceCount = 1
  const material = new MeshBasicNodeMaterial()
  const a0 = attribute('a0', 'vec4')
  const p = positionGeometry.xy.mul(a0.xy)
  const scale = 1 / unitsPerPixel
  material.positionNode = mat4(
    attribute('m0', 'vec4'),
    attribute('m1', 'vec4'),
    attribute('m2', 'vec4'),
    attribute('m3', 'vec4'),
  ).mul(vec4(p.mul(scale), 0, 1)).xyz
  const vP = varying(p, 'vP')
  const mode = varying(a0.z, 'vMode')
  material.colorNode = Fn(() => {
    const out = float(-1).toVar('probeValue')
    if (hoisted) {
      const w = fwidth(vP.x).toVar('probeWidth')
      If(mode.equal(0), () => {
        out.assign(w)
      })
    } else {
      If(mode.equal(0), () => {
        out.assign(fwidth(vP.x))
      })
    }
    return vec4(vec3(out), 1)
  })()
  const mesh = new Mesh(geometry, material)
  mesh.frustumCulled = false
  const scene = new Scene()
  scene.add(mesh)
  return scene
}

describeBackends(
  'probe: fwidth and branches',
  (backend, getRenderer) => {
    for (const unitsPerPixel of [1, 0.5]) {
      test(`hoisted fwidth reads ${unitsPerPixel} unit/px`, async () => {
        const renderer = getRenderer()
        const { result, errors } = await captureErrors(() =>
          renderToFloat(
            renderer,
            derivativeScene(true, unitsPerPixel),
            pixelCamera(32, 32),
            32,
            32,
          ),
        )
        expect(errors).toEqual([])
        expect(pixelAt(result, 32, 16, 16)[0]).toBeCloseTo(unitsPerPixel, 2)
      })
    }

    test('fwidth inside If (recorded, not relied on)', async () => {
      const renderer = getRenderer()
      const { result, errors } = await captureErrors(() =>
        renderToFloat(renderer, derivativeScene(false, 1), pixelCamera(32, 32), 32, 32),
      )
      console.info(
        `[probe] ${backend} fwidth-in-If: errors=${errors.length}, value=${pixelAt(result, 32, 16, 16)[0]}`,
      )
    })
  },
  { width: 32, height: 32 },
)

describeBackends(
  'probe: per-object uniformArray',
  (_backend, getRenderer) => {
    test('each material reads its own array, and mutations upload', async () => {
      const renderer = getRenderer()
      renderer.setClearColor(new Color(0, 0, 0), 1)
      const scene = new Scene()
      const arrays: Vector4[][] = []
      for (const [x, colour] of [
        [8, new Vector4(1, 0, 0, 1)],
        [24, new Vector4(0, 1, 0, 1)],
      ] as const) {
        const values = Array.from({ length: 16 }, () => new Vector4())
        values[3]!.copy(colour)
        arrays.push(values)
        const geometry = createInstanceGeometry(1)
        writeInstance(geometry, 0, {
          matrix: new Matrix4().makeTranslation(x, 16, 0),
          a0: [16, 32, 0, 0],
          a1: [0, 0, 0, 0],
          a2: [1, 1, 1, 1],
          a3: [0, 0, 0, 0],
          a4: [0, 0, 0, -1],
        })
        geometry.instanceCount = 1
        const material = createSpikeMaterial()
        material.colorNode = uniformArray<'vec4'>(values, 'vec4').element(3)
        const mesh = new Mesh(geometry, material)
        mesh.frustumCulled = false
        scene.add(mesh)
      }
      const camera = pixelCamera(32, 32)
      const before = await renderToFloat(renderer, scene, camera, 32, 32)
      expect(pixelAt(before, 32, 8, 16)).toEqual([1, 0, 0, 1])
      expect(pixelAt(before, 32, 24, 16)).toEqual([0, 1, 0, 1])
      arrays[0]![3]!.set(0, 0, 1, 1)
      const after = await renderToFloat(renderer, scene, camera, 32, 32)
      expect(pixelAt(after, 32, 8, 16)).toEqual([0, 0, 1, 1])
      expect(pixelAt(after, 32, 24, 16)).toEqual([0, 1, 0, 1])
    })
  },
  { width: 32, height: 32 },
)

describeBackends(
  'probe: flat varyings',
  (_backend, getRenderer) => {
    test('flat-interpolated style slots render the same as smooth', async () => {
      const renderer = getRenderer()
      renderer.setClearColor(new Color(0, 0, 0), 1)
      const camera = pixelCamera(GRID.size, GRID.size)
      const smooth = await renderToFloat(
        renderer,
        makeGridScene(createSpikeMaterial()).scene,
        camera,
        GRID.size,
        GRID.size,
      )
      const material = createSpikeMaterial()
      const fill = varying(attribute('a2', 'vec4'), 'vFillFlat').setInterpolation(
        InterpolationSamplingType.FLAT,
      )
      material.colorNode = vec4(fill.rgb, 1)
      const { result: flat, errors } = await captureErrors(() =>
        renderToFloat(renderer, makeGridScene(material).scene, camera, GRID.size, GRID.size),
      )
      expect(errors).toEqual([])
      expect(maxAbsDiff(smooth, flat)).toBeLessThanOrEqual(1 / 255)
    })
  },
  { width: GRID.size, height: GRID.size },
)
