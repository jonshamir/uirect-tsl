// Golden images: seven fixed scenes through UIRectBatch at 256×256. Each must agree across
// backends (within 1/255 on hardware, wherever WebGPU exists) and with the committed golden for this
// platform and backend (within 1/255 in 8-bit sRGB). See tests/gpu/helpers/golden.ts.
import { expect, test } from 'vitest'
import {
  Color,
  DataTexture,
  NearestFilter,
  PerspectiveCamera,
  SRGBColorSpace,
  Scene,
  type Camera,
} from 'three/webgpu'
import { UIRectBatch } from '../../src/core/UIRectBatch.ts'
import { UIRectMask } from '../../src/core/UIRectMask.ts'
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
  /** Adds rects to `batch`; anything else (masks) goes in `root`, which already holds the batch. */
  build(batch: UIRectBatch, root: Scene): void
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
  // A bordered panel rotated 12° clips rotated cards to the inside of its border; each card
  // clips an overflowing circle (two nested masks), and one card straddles the panel's edge.
  'rotated-mask': {
    clear: '#d9dde5',
    camera: pixelCamera(S, S),
    build(batch, root) {
      const panel = batch.createRect({
        size: [170, 200],
        borderRadius: 24,
        backgroundColor: '#f4f1ec',
        borderWidth: 5,
        borderColor: '#1f2233',
      })
      panel.position.set(128, 128, 0)
      panel.rotation.z = (12 * Math.PI) / 180
      root.add(panel)
      const clip = new UIRectMask({ source: panel })
      panel.add(clip)
      const colours = ['#e5484d', '#ffc53d', '#12a594', '#6e56cf']
      colours.forEach((colour, i) => {
        const card = batch.createRect({
          size: [150, 54],
          borderRadius: 14,
          backgroundColor: '#ffffff',
        })
        card.position.set(i === 3 ? 40 : 0, 75 - i * 62, 1)
        card.rotation.z = (-5 * Math.PI) / 180
        clip.add(card)
        const inner = new UIRectMask({ source: card })
        card.add(inner)
        const circle = batch.createRect({
          size: [60, 60],
          borderRadius: 30,
          backgroundColor: colour,
        })
        circle.position.set(-70, 8, 1)
        inner.add(circle)
        const line = batch.createRect({
          size: [90, 8],
          borderRadius: 4,
          backgroundColor: '#dfe3ea',
        })
        line.position.set(20, 6, 1)
        inner.add(line)
      })
    },
  },
  // Three nested beveled pills on a dark background, straight on (default light).
  bevels: {
    clear: '#22281f',
    camera: pixelCamera(S, S),
    build(batch) {
      const pills: [number, number, string][] = [
        [220, 150, '#36463a'],
        [170, 96, '#47664f'],
        [120, 44, '#5c8a70'],
      ]
      pills.forEach(([w, h, colour], i) => {
        batch
          .createRect({
            size: [w, h],
            borderRadius: 9999,
            backgroundColor: colour,
            bevelWidth: 8 - i * 2,
            bevelStrength: 1 + i * 0.5,
          })
          .position.set(128, 128, i)
      })
    },
  },
  // A 4 × 4 gradient texture on a rounded rect with an inside border, and the same texture on
  // a rect clipped by a rounded mask.
  textured: {
    clear: '#f0f0f0',
    camera: pixelCamera(S, S),
    build(batch, root) {
      const bytes = new Uint8Array(4 * 4 * 4)
      for (let y = 0; y < 4; y++)
        for (let x = 0; x < 4; x++) bytes.set([x * 80, y * 80, 255 - x * 40, 255], (y * 4 + x) * 4)
      const map = new DataTexture(bytes, 4, 4)
      map.colorSpace = SRGBColorSpace
      map.magFilter = map.minFilter = NearestFilter
      map.needsUpdate = true
      batch.map = map
      batch
        .createRect({
          size: [200, 100],
          borderRadius: 20,
          map,
          borderWidth: 6,
          borderColor: '#1f2233',
        })
        .position.set(128, 180, 0)
      const holder = batch.createRect({
        size: [120, 80],
        borderRadius: 40,
        backgroundColor: '#888',
      })
      holder.position.set(128, 64, 0)
      root.add(holder)
      const clip = new UIRectMask({ source: holder })
      holder.add(clip)
      const clipped = batch.createRect({ size: [140, 90], map })
      clipped.position.set(20, 10, 1)
      clipped.rotation.z = (10 * Math.PI) / 180
      clip.add(clipped)
    },
  },
}

for (const [name, scene] of Object.entries(SCENES)) {
  test(`golden: ${name}`, async () => {
    const batch = new UIRectBatch()
    const root = new Scene()
    root.add(batch)
    scene.build(batch, root)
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
