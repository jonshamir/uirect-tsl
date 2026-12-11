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

interface AdapterInfoLike {
  vendor?: string
  architecture?: string
  description?: string
  isFallbackAdapter?: boolean
}
const gpu = (
  navigator as Navigator & {
    gpu?: {
      requestAdapter(): Promise<{ info?: AdapterInfoLike; isFallbackAdapter?: boolean } | null>
    }
  }
).gpu
const adapter = gpu ? await gpu.requestAdapter() : null
/** Whether this browser exposes a WebGPU adapter. Resolved once, at module load. */
export const webgpuAvailable: boolean = !!adapter
/**
 * Whether the WebGPU adapter is a software one (SwiftShader on Linux CI). Rendering to a
 * WebGPU canvas there drops the GPU instance, so canvas tests must not try it.
 */
export const webgpuSoftware: boolean = (() => {
  const info = (adapter?.info ?? {}) as AdapterInfoLike
  const text = `${info.vendor ?? ''} ${info.architecture ?? ''} ${info.description ?? ''}`
  return !!(
    info.isFallbackAdapter ||
    (adapter as { isFallbackAdapter?: boolean } | null)?.isFallbackAdapter ||
    /swiftshader/i.test(text)
  )
})()
if (adapter) {
  const info = (adapter.info ?? {}) as AdapterInfoLike
  console.info(
    `[uirect-tsl] WebGPU adapter: ${info.vendor}/${info.architecture}${webgpuSoftware ? ' (software)' : ''}`,
  )
}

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

/** Renders into an RGBA float target and returns its pixels, bottom row first on both backends. */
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
  renderer.setRenderTarget(previous)
  const pixels = await readTarget(renderer, target)
  target.dispose()
  return pixels
}

/** Reads a float render target back, unpadded and bottom row first on both backends. */
export async function readTarget(
  renderer: WebGPURenderer,
  target: RenderTarget,
): Promise<Float32Array> {
  const { width, height } = target
  const raw = (await renderer.readRenderTargetPixelsAsync(
    target,
    0,
    0,
    width,
    height,
  )) as Float32Array
  const pixels = unpadRows(raw, width, height)
  // WebGPU textures are top-row-first, WebGL's bottom-row-first. Normalise to bottom-first.
  if ((renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend) {
    flipRows(pixels, width, height)
  }
  return pixels
}

/**
 * three < 0.187 returns WebGPU readbacks with each row padded to WebGPU's 256-byte
 * `bytesPerRow` alignment (and the last row unpadded). Strip the padding.
 */
function unpadRows(pixels: Float32Array, width: number, height: number): Float32Array {
  const row = width * 4
  if (pixels.length === row * height) return pixels
  const stride = (pixels.length - row) / (height - 1)
  const out = new Float32Array(row * height)
  for (let y = 0; y < height; y++) out.set(pixels.subarray(y * stride, y * stride + row), y * row)
  return out
}

export function flipRows(pixels: Float32Array, width: number, height: number): void {
  const row = width * 4
  const tmp = new Float32Array(row)
  for (let y = 0; y < height >> 1; y++) {
    const a = y * row
    const b = (height - 1 - y) * row
    tmp.set(pixels.subarray(a, a + row))
    pixels.copyWithin(a, b, b + row)
    pixels.set(tmp, b)
  }
}

/**
 * Draw calls issued by rendering `scene` into an offscreen target, counted synchronously.
 * Rendering to the canvas adds one more: WebGPURenderer draws the scene into an
 * intermediate target and then runs an output pass to the canvas.
 */
export function countDrawCalls(renderer: WebGPURenderer, scene: Object3D, camera: Camera): number {
  const target = new RenderTarget(1, 1)
  const previous = renderer.getRenderTarget()
  const autoReset = renderer.info.autoReset
  renderer.info.autoReset = false
  renderer.info.reset()
  renderer.setRenderTarget(target)
  renderer.render(scene, camera)
  const calls = renderer.info.render.drawCalls
  renderer.setRenderTarget(previous)
  renderer.info.autoReset = autoReset
  target.dispose()
  return calls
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

/**
 * Whether this renderer's canvas can be read back with `readCanvas`. Software WebGPU (Linux CI)
 * renders correctly into targets, but presenting its canvas drops the GPU instance, so it is
 * never tried there.
 */
export function canvasReadable(renderer: WebGPURenderer): boolean {
  const isWebGPU = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend
  const readable = !(isWebGPU && webgpuSoftware)
  if (!readable)
    console.info('[uirect-tsl] canvas readback unavailable on software WebGPU; skipping')
  return readable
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
