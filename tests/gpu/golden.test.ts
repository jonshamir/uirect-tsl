// Golden images: four fixed scenes through UIRectBatch at 256×256. Each must agree across
// backends (within 1/255 on hardware, wherever WebGPU exists) and with the committed golden for this
// platform and backend (within 1/255 in 8-bit sRGB). See tests/gpu/helpers/golden.ts.
import { expect, test } from 'vitest'
import { Color, PerspectiveCamera, Scene, type Camera } from 'three/webgpu'
import { UIRectBatch } from '../../src/core/UIRectBatch.ts'
import type { BorderAlign, UIRectStyle } from '../../src/core/style.ts'
import {
  createRenderer,
  maxAbsDiff,
  renderToFloat,
  webgpuAvailable,
  webgpuSoftware,
} from './backends.ts'
import { pixelCamera } from './helpers/grid.ts'
import { expectGolden, toSrgb8, writeActual } from './helpers/golden.ts'

const S = 256

interface GoldenScene {
  clear: string
  camera: Camera
  build(batch: UIRectBatch): void
  /** Cross-backend tolerance on a software adapter (SwiftShader in CI), if not 1/255. */
  softwareTolerance?: number
}

const ALIGNS: BorderAlign[] = ['inside', 'middle', 'outside']
const FILLS = ['#4a90e2', '#ffffff', '#f2b84b', 'rgba(220, 60, 90, 0.6)']

const SCENES: Record<string, GoldenScene> = {
  // Radii 0/6/16/pill down, border width 0/1/4/10 across, alignments cycling.
  'style-grid': {
    clear: '#e9ecf1',
    camera: pixelCamera(S, S),
    build(batch) {
      const radii = [0, 6, 16, 9999]
      const widths = [0, 1, 4, 10]
      radii.forEach((radius, r) =>
        widths.forEach((width, c) => {
          batch
            .createRect({
              size: [44, 34],
              borderRadius: radius,
              backgroundColor: FILLS[(r + c) % 4],
              borderWidth: width,
              borderColor: 'rgba(20, 24, 32, 0.85)',
              borderAlign: ALIGNS[(r + c) % 3],
            })
            .position.set(32 + c * 64, S - 32 - r * 64, 0)
        }),
      )
      // Mixed corner radii.
      batch
        .createRect({ size: [30, 30], borderRadius: [15, 0, 8, 2], backgroundColor: '#2d3440' })
        .position.set(128, 128, 1)
    },
  },
  // Drop blur, spread (positive and negative), offsets, two shadows, inset blur, spread and depth.
  'shadow-gallery': {
    clear: '#dfe3ea',
    camera: pixelCamera(S, S),
    build(batch) {
      const shadow = 'rgba(15, 23, 42, 0.45)'
      const styles: UIRectStyle['boxShadow'][] = [
        [{ color: shadow, blur: 0, offset: [5, -5, 0] }],
        [{ color: shadow, blur: 8, offset: [0, -3, 0] }],
        [{ color: shadow, blur: 24, offset: [0, -6, 0] }],
        [{ color: shadow, blur: 4, spread: 6 }],
        [{ color: shadow, blur: 12, spread: -4, offset: [0, -8, 0] }],
        [
          { color: 'rgba(255, 60, 60, 0.7)', blur: 6, offset: [-4, 4, 0] },
          { color: 'rgba(60, 60, 255, 0.7)', blur: 6, offset: [4, -4, 0] },
        ],
        [{ inset: true, color: shadow, blur: 10 }],
        [{ inset: true, color: shadow, blur: 2, spread: 6, offset: [3, -3, 0] }],
        [{ inset: true, color: 'rgba(200, 40, 40, 0.8)', blur: 6, offset: [0, 0, -6] }],
      ]
      styles.forEach((boxShadow, i) => {
        batch
          .createRect({ size: [50, 40], borderRadius: 10, backgroundColor: '#ffffff', boxShadow })
          .position.set(43 + (i % 3) * 85, S - 43 - Math.floor(i / 3) * 85, 0)
      })
    },
  },
  // A grid of bordered rects seen at 80° from the normal, under perspective.
  grazing: {
    clear: '#16191d',
    // SwiftShader's two backends differ by up to 0.028 (5/255 in sRGB) in the far rows, where
    // rects are a few pixels tall; hardware (Metal) agrees within 1/255.
    softwareTolerance: 8 / 255,
    camera: (() => {
      const camera = new PerspectiveCamera(50, 1, 1, 2000)
      const angle = (80 * Math.PI) / 180
      camera.position.set(0, -320 * Math.sin(angle), 320 * Math.cos(angle))
      camera.up.set(0, 0, 1)
      camera.lookAt(0, 0, 0)
      camera.updateMatrixWorld()
      return camera
    })(),
    build(batch) {
      for (let i = 0; i < 7; i++)
        for (let j = 0; j < 7; j++)
          batch
            .createRect({
              size: [30, 30],
              borderRadius: 8,
              backgroundColor: FILLS[(i + j) % 4],
              borderWidth: 2,
              borderColor: '#ffffff',
            })
            .position.set((i - 3) * 40, (j - 3) * 40, 0)
    },
  },
  // 0.5-unit borders at one unit per pixel: axis-aligned, rotated, and on a pill.
  hairline: {
    clear: '#ffffff',
    camera: pixelCamera(S, S),
    build(batch) {
      const hairline = { borderWidth: 0.5, borderColor: '#000000', backgroundColor: '#f4f6f9' }
      batch.createRect({ size: [200, 70], borderRadius: 12, ...hairline }).position.set(128, 190, 0)
      const rotated = batch.createRect({ size: [160, 60], borderRadius: 4, ...hairline })
      rotated.position.set(128, 105, 0)
      rotated.rotation.z = (7 * Math.PI) / 180
      batch
        .createRect({ size: [180, 28], borderRadius: 9999, ...hairline, borderAlign: 'outside' })
        .position.set(128, 34, 0)
    },
  },
}

for (const [name, scene] of Object.entries(SCENES)) {
  test(`golden: ${name}`, async () => {
    const batch = new UIRectBatch()
    scene.build(batch)
    const root = new Scene()
    root.add(batch)
    const backends = webgpuAvailable ? (['webgpu', 'webgl'] as const) : (['webgl'] as const)
    const images: Float32Array[] = []
    for (const backend of backends) {
      const renderer = (await createRenderer(backend, S, S))!
      renderer.setClearColor(new Color(scene.clear), 1)
      images.push(await renderToFloat(renderer, root, scene.camera, S, S))
      renderer.dispose()
    }
    batch.dispose()
    // Guard against a vacuous pass: the scene must draw something besides the clear colour.
    const clear = images[0]!.slice(0, 4)
    const drawn = images[0]!.filter((v, i) => Math.abs(v - clear[i % 4]!) > 0.02).length
    expect(drawn).toBeGreaterThan(2000)
    const renders = backends.map((backend, i) => [backend, toSrgb8(images[i]!, S, S)] as const)
    if (images.length === 2) {
      const cross = maxAbsDiff(images[0]!, images[1]!)
      // On a mismatch keep both renders (<scene>.actual.png) for the CI artifact.
      const tolerance = webgpuSoftware ? (scene.softwareTolerance ?? 1 / 255) : 1 / 255
      if (cross > tolerance)
        for (const [backend, image] of renders) await writeActual(backend, name, image)
      expect.soft(cross, 'WebGPU vs WebGL2').toBeLessThanOrEqual(tolerance)
    }
    for (const [backend, image] of renders) await expectGolden(backend, name, image)
  })
}
