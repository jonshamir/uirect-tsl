// Golden images: renders are quantised to 8-bit sRGB (top row first) and compared with PNGs
// under tests/gpu/__goldens__/<platform>-<backend>/. The PNG codec is our own (RGBA8 only,
// deflate through CompressionStream) so no browser colour management touches the round trip.
import { expect, inject } from 'vitest'
import { commands } from 'vitest/browser'
import { linearToSrgb } from '../../../src/reference/color.ts'
import type { Backend } from '../backends.ts'

declare module 'vitest' {
  export interface ProvidedContext {
    /** Running in CI: a missing golden fails instead of being written. */
    ci: boolean
    /** UPDATE_GOLDENS=1: rewrite every golden from this run. */
    updateGoldens: boolean
    /** `process.platform` of the machine running the browser. */
    platform: string
  }
}

export interface Image8 {
  width: number
  height: number
  /** RGBA, 8 bits per channel, top row first. */
  data: Uint8Array
}

/** A float render (linear, bottom row first) as 8-bit sRGB, top row first. */
export function toSrgb8(pixels: Float32Array, width: number, height: number): Image8 {
  const data = new Uint8Array(width * height * 4)
  const q = (v: number) => Math.min(255, Math.max(0, Math.round(v * 255)))
  for (let y = 0; y < height; y++) {
    const src = (height - 1 - y) * width * 4
    const dst = y * width * 4
    for (let i = 0; i < width * 4; i += 4) {
      for (let c = 0; c < 3; c++) data[dst + i + c] = q(linearToSrgb(pixels[src + i + c]!))
      data[dst + i + 3] = q(pixels[src + i + 3]!)
    }
  }
  return { width, height, data }
}

// ---- PNG (RGBA8, non-interlaced) ----

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

async function pipe(data: Uint8Array, stream: CompressionStream | DecompressionStream) {
  const body = new Blob([data as BlobPart]).stream().pipeThrough(stream)
  return new Uint8Array(await new Response(body).arrayBuffer())
}

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10]

export async function encodePng(image: Image8): Promise<Uint8Array> {
  const { width, height, data } = image
  const stride = width * 4
  const raw = new Uint8Array((stride + 1) * height)
  for (let y = 0; y < height; y++)
    raw.set(data.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1)
  const ihdr = new Uint8Array(13)
  const view = new DataView(ihdr.buffer)
  view.setUint32(0, width)
  view.setUint32(4, height)
  ihdr.set([8, 6, 0, 0, 0], 8) // 8-bit RGBA, deflate, adaptive filtering, no interlace
  const chunks: [string, Uint8Array][] = [
    ['IHDR', ihdr],
    ['IDAT', await pipe(raw, new CompressionStream('deflate'))],
    ['IEND', new Uint8Array(0)],
  ]
  const size = 8 + chunks.reduce((n, [, d]) => n + 12 + d.length, 0)
  const out = new Uint8Array(size)
  const ov = new DataView(out.buffer)
  out.set(SIGNATURE)
  let at = 8
  for (const [type, body] of chunks) {
    ov.setUint32(at, body.length)
    const typed = new Uint8Array(4 + body.length)
    typed.set([...type].map((ch) => ch.charCodeAt(0)))
    typed.set(body, 4)
    out.set(typed, at + 4)
    ov.setUint32(at + 8 + body.length, crc32(typed))
    at += 12 + body.length
  }
  return out
}

export async function decodePng(bytes: Uint8Array): Promise<Image8> {
  if (!SIGNATURE.every((b, i) => bytes[i] === b)) throw new Error('not a PNG')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let width = 0
  let height = 0
  const idat: Uint8Array[] = []
  for (let at = 8; at < bytes.length;) {
    const length = view.getUint32(at)
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8))
    const body = bytes.subarray(at + 8, at + 8 + length)
    if (type === 'IHDR') {
      width = view.getUint32(at + 8)
      height = view.getUint32(at + 12)
      const [depth, colour, , , interlace] = body.subarray(8, 13)
      if (depth !== 8 || colour !== 6 || interlace !== 0)
        throw new Error('golden PNGs must be 8-bit RGBA, non-interlaced')
    } else if (type === 'IDAT') idat.push(body)
    at += 12 + length
  }
  const joined = new Uint8Array(idat.reduce((n, d) => n + d.length, 0))
  idat.reduce((at, d) => (joined.set(d, at), at + d.length), 0)
  const raw = await pipe(joined, new DecompressionStream('deflate'))
  const stride = width * 4
  const data = new Uint8Array(stride * height)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))
    const row = y * stride
    for (let i = 0; i < stride; i++) {
      const a = i >= 4 ? data[row + i - 4]! : 0
      const b = y > 0 ? data[row - stride + i]! : 0
      const c = i >= 4 && y > 0 ? data[row - stride + i - 4]! : 0
      let p: number
      if (filter === 0) p = 0
      else if (filter === 1) p = a
      else if (filter === 2) p = b
      else if (filter === 3) p = (a + b) >> 1
      else if (filter === 4) {
        const pa = Math.abs(b - c)
        const pb = Math.abs(a - c)
        const pc = Math.abs(a + b - 2 * c)
        p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      } else throw new Error(`PNG filter ${filter}`)
      data[row + i] = (line[i]! + p) & 0xff
    }
  }
  return { width, height, data }
}

const toBase64 = (bytes: Uint8Array) => {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}
const fromBase64 = (b64: string) => Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0))

/** Largest per-channel difference, and how many channels differ by more than `tolerance`. */
export function compare8(a: Image8, b: Image8, tolerance: number) {
  let max = 0
  let over = 0
  for (let i = 0; i < a.data.length; i++) {
    const d = Math.abs(a.data[i]! - b.data[i]!)
    if (d > max) max = d
    if (d > tolerance) over++
  }
  return { max, over }
}

export const goldenPath = (backend: Backend, scene: string, suffix = '') =>
  `tests/gpu/__goldens__/${inject('platform')}-${backend}/${scene}${suffix}.png`

const write = async (path: string, image: Image8) =>
  commands.writeFile(path, toBase64(await encodePng(image)), 'base64')

/** Writes a render beside its golden as `<scene>.actual.png` (git-ignored). */
export const writeActual = (backend: Backend, scene: string, image: Image8) =>
  write(goldenPath(backend, scene, '.actual'), image)

/**
 * Compares `image` with the stored golden for this platform and backend, within 1/255 per
 * channel. A missing golden is written; that passes locally and fails in CI, where goldens
 * must already be committed. On a mismatch the render is written beside the golden as
 * `<scene>.actual.png`.
 */
export async function expectGolden(backend: Backend, scene: string, image: Image8) {
  const path = goldenPath(backend, scene)
  if (inject('updateGoldens')) return write(path, image)
  let stored: Image8
  try {
    stored = await decodePng(fromBase64(await commands.readFile(path, 'base64')))
  } catch {
    await write(path, image)
    // Soft, so every backend's golden is written in the same run.
    if (inject('ci')) expect.soft(`missing golden ${path} (written now; commit it)`).toBeUndefined()
    else console.info(`[uirect-tsl] wrote missing golden ${path}`)
    return
  }
  expect([stored.width, stored.height], `${path} size`).toEqual([image.width, image.height])
  const { max, over } = compare8(image, stored, 1)
  if (over > 0) await writeActual(backend, scene, image)
  expect
    .soft({ max, over }, `${path}: ${over} channels differ by more than 1/255 (largest ${max}/255)`)
    .toEqual({ max: Math.min(max, 1), over: 0 })
}
