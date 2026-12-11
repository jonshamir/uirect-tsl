import { expect, test } from 'vitest'
import { Color } from 'three/webgpu'
import {
  countDrawCalls,
  createRenderer,
  describeBackends,
  maxAbsDiff,
  renderToFloat,
  webgpuAvailable,
} from '../backends.ts'
import {
  GRID,
  gridCentre,
  gridColour,
  makeGridScene,
  pixelAt,
  pixelCamera,
} from '../helpers/grid.ts'
import { createSpikeMaterial } from './spikeMaterial.ts'

const S = GRID.size

describeBackends(
  '1,000 instanced SDF rects',
  (_backend, getRenderer) => {
    test('draw in one call with the right colours', async () => {
      const renderer = getRenderer()
      renderer.setClearColor(new Color(0, 0, 0), 1)
      const { scene } = makeGridScene(createSpikeMaterial())
      const camera = pixelCamera(S, S)
      expect(countDrawCalls(renderer, scene, camera)).toBe(1)
      const pixels = await renderToFloat(renderer, scene, camera, S, S)
      for (const i of [0, 1, 37, 500, 999]) {
        const [x, y] = gridCentre(i)
        const got = pixelAt(pixels, S, x, y)
        expect(
          maxAbsDiff(got, [...gridColour(i), 1]),
          `rect ${i} at ${x},${y}`,
        ).toBeLessThanOrEqual(1 / 255)
      }
      // the 1 px gutter between cells is clear
      const [x0, y0] = gridCentre(37)
      expect(pixelAt(pixels, S, x0 - GRID.cell / 2, y0)).toEqual([0, 0, 0, 1])
      // the 24 empty cells after index 999 are clear
      const [xe, ye] = gridCentre(1010)
      expect(pixelAt(pixels, S, xe, ye)).toEqual([0, 0, 0, 1])
    })
  },
  { width: S, height: S },
)

test.skipIf(!webgpuAvailable)('WebGPU and WebGL2 agree within 1/255', async () => {
  const images: Float32Array[] = []
  for (const backend of ['webgpu', 'webgl'] as const) {
    const renderer = (await createRenderer(backend, S, S))!
    renderer.setClearColor(new Color(0, 0, 0), 1)
    const { scene } = makeGridScene(createSpikeMaterial())
    images.push(await renderToFloat(renderer, scene, pixelCamera(S, S), S, S))
    renderer.dispose()
  }
  expect(maxAbsDiff(images[0]!, images[1]!)).toBeLessThanOrEqual(1 / 255)
})
