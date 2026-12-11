import { afterAll, beforeAll, describe } from 'vitest'
import {
  Color,
  FloatType,
  NoColorSpace,
  OrthographicCamera,
  RenderTarget,
  Scene,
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
  let pixels = (await renderer.readRenderTargetPixelsAsync(
    target,
    0,
    0,
    width,
    height,
  )) as Float32Array
  renderer.setRenderTarget(previous)
  target.dispose()
  pixels = unpadRows(pixels, width, height)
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

function flipRows(pixels: Float32Array, width: number, height: number): void {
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
 * Whether this renderer's canvas can be read back with `readCanvas`. On Linux CI, Chromium's
 * software WebGPU renders correctly into targets but its canvas reads back as zeros.
 */
export function canvasReadable(renderer: WebGPURenderer): boolean {
  const clear = new Color()
  renderer.getClearColor(clear)
  const alpha = renderer.getClearAlpha()
  renderer.setClearColor(new Color(1, 1, 1), 1)
  renderer.render(new Scene(), new OrthographicCamera())
  const readable = readCanvas(renderer)[0]! > 0
  renderer.setClearColor(clear, alpha)
  if (!readable) console.info('[uirect-tsl] canvas readback unavailable on this backend; skipping')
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
