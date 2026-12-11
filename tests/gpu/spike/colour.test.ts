// M0 colour pipeline probes: tone mapping with toneMapped = false, and the space the canvas
// blends in. Results are written up in docs/renderer-notes.md.
import { beforeAll, expect, test } from 'vitest'
import {
  ACESFilmicToneMapping,
  Color,
  Mesh,
  MeshBasicNodeMaterial,
  NoToneMapping,
  PlaneGeometry,
  SRGBColorSpace,
  Scene,
  type ToneMapping,
  type WebGPURenderer,
} from 'three/webgpu'
import { canvasReadable, describeBackends, readCanvas } from '../backends.ts'
import { pixelCamera } from '../helpers/grid.ts'

const S = 16

/** Renders a full-canvas quad of `colour` (linear) at `opacity` over opaque black; returns the centre canvas pixel. */
function renderQuad(
  renderer: WebGPURenderer,
  opts: { colour: number; opacity: number; toneMapping: ToneMapping; toneMapped: boolean },
): number[] {
  renderer.toneMapping = opts.toneMapping
  renderer.outputColorSpace = SRGBColorSpace
  renderer.setClearColor(new Color(0, 0, 0), 1)
  const material = new MeshBasicNodeMaterial({
    color: new Color().setRGB(opts.colour, opts.colour, opts.colour),
    transparent: opts.opacity < 1,
    opacity: opts.opacity,
    depthWrite: false,
  })
  material.toneMapped = opts.toneMapped
  const mesh = new Mesh(new PlaneGeometry(S, S), material)
  mesh.position.set(S / 2, S / 2, 0)
  const scene = new Scene()
  scene.add(mesh)
  renderer.render(scene, pixelCamera(S, S))
  const data = readCanvas(renderer)
  const o = ((S / 2) * S + S / 2) * 4
  return [data[o]!, data[o + 1]!, data[o + 2]!, data[o + 3]!]
}

describeBackends(
  'colour pipeline',
  (backend, getRenderer) => {
    let readable = false
    beforeAll(() => {
      readable = canvasReadable(getRenderer())
    })

    test('canvas output is sRGB-encoded: linear 0.5 reads 188', (ctx) => {
      if (!readable) ctx.skip()
      const [r] = renderQuad(getRenderer(), {
        colour: 0.5,
        opacity: 1,
        toneMapping: NoToneMapping,
        toneMapped: true,
      })
      expect(r).toBeGreaterThanOrEqual(187)
      expect(r).toBeLessThanOrEqual(189)
    })

    // Pins the r187 behaviour: tone mapping runs in the output pass over the whole frame, so a
    // material's toneMapped flag is ignored. If this starts failing, three fixed it: update the notes.
    test('toneMapped = false is ignored under ACES', (ctx) => {
      if (!readable) ctx.skip()
      const [r] = renderQuad(getRenderer(), {
        colour: 0.5,
        opacity: 1,
        toneMapping: ACESFilmicToneMapping,
        toneMapped: false,
      })
      const [aces] = renderQuad(getRenderer(), {
        colour: 0.5,
        opacity: 1,
        toneMapping: ACESFilmicToneMapping,
        toneMapped: true,
      })
      console.info(`[colour] ${backend} ACES: toneMapped=false → ${r}, toneMapped=true → ${aces}`)
      expect(r).toBe(aces)
      expect(Math.abs(r! - 188)).toBeGreaterThan(2)
    })

    test('the canvas blends in linear space: 50% white over black reads 188', (ctx) => {
      if (!readable) ctx.skip()
      const [r] = renderQuad(getRenderer(), {
        colour: 1,
        opacity: 0.5,
        toneMapping: NoToneMapping,
        toneMapped: true,
      })
      console.info(
        `[colour] ${backend} 50% white over black → ${r} (188 linear blend, 128 sRGB blend)`,
      )
      expect(r).toBeGreaterThanOrEqual(187)
      expect(r).toBeLessThanOrEqual(189)
    })
  },
  { width: S, height: S },
)
