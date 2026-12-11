import { afterAll, beforeAll, describe } from 'vitest'
import {
  FloatType,
  NoColorSpace,
  RenderTarget,
  WebGPURenderer,
  type Camera,
  type Object3D,
} from 'three/webgpu'

export type Backend = 'webgpu' | 'webgl'

const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu
/** Whether this browser exposes a WebGPU adapter. Resolved once, at module load. */
export const webgpuAvailable: boolean = !!(gpu && (await gpu.requestAdapter()))

export async function createRenderer(
  backend: Backend,
  width: number,
  height: number,
): Promise<WebGPURenderer | null> {
  if (backend === 'webgpu' && !webgpuAvailable) return null
  const renderer = new WebGPURenderer({ antialias: false, forceWebGL: backend === 'webgl' })
  renderer.setPixelRatio(1)
  renderer.setSize(width, height, false)
  await renderer.init()
  return renderer
}

/**
 * Declares one `describe` block per backend. The renderer is created in `beforeAll`
 * and disposed in `afterAll`; when a backend is unavailable its block is skipped.
 */
export function describeBackends(
  name: string,
  fn: (backend: Backend, getRenderer: () => WebGPURenderer) => void,
  size: { width: number; height: number } = { width: 64, height: 64 },
): void {
  for (const backend of ['webgpu', 'webgl'] as const) {
    const available = backend === 'webgl' || webgpuAvailable
    if (!available) console.info(`[uirect-tsl] ${name}: WebGPU unavailable, skipping`)
    describe.skipIf(!available)(`${name} [${backend}]`, () => {
      let renderer: WebGPURenderer | null = null
      beforeAll(async () => {
        renderer = await createRenderer(backend, size.width, size.height)
      })
      afterAll(() => renderer?.dispose())
      fn(backend, () => {
        if (!renderer) throw new Error(`renderer for ${backend} not initialised`)
        return renderer
      })
    })
  }
}

/** Renders into an RGBA float target and returns its pixels, bottom row first. */
export async function renderToFloat(
  renderer: WebGPURenderer,
  scene: Object3D,
  camera: Camera,
  width: number,
  height: number,
): Promise<Float32Array> {
  const target = new RenderTarget(width, height, { type: FloatType, depthBuffer: true })
  target.texture.colorSpace = NoColorSpace
  const previous = renderer.getRenderTarget()
  renderer.setRenderTarget(target)
  renderer.render(scene, camera)
  const pixels = (await renderer.readRenderTargetPixelsAsync(
    target,
    0,
    0,
    width,
    height,
  )) as Float32Array
  renderer.setRenderTarget(previous)
  target.dispose()
  return pixels
}

/** Copies the renderer's canvas onto a 2D canvas. Call in the same task as `render`. */
export function readCanvas(renderer: WebGPURenderer): Uint8ClampedArray {
  const source = renderer.domElement
  const canvas = document.createElement('canvas')
  canvas.width = source.width
  canvas.height = source.height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(source, 0, 0)
  return ctx.getImageData(0, 0, canvas.width, canvas.height).data
}

export function maxAbsDiff(a: ArrayLike<number>, b: ArrayLike<number>): number {
  if (a.length !== b.length) throw new Error(`length mismatch: ${a.length} vs ${b.length}`)
  let max = 0
  for (let i = 0; i < a.length; i++) {
    const d = Math.abs(a[i]! - b[i]!)
    if (!(d <= max)) max = Number.isNaN(d) ? Infinity : d
  }
  return max
}
