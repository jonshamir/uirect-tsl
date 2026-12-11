import { expect, test } from 'vitest'
import { OrthographicCamera, Scene, Color } from 'three/webgpu'
import { describeBackends, renderToFloat } from './backends.ts'

describeBackends('float render target readback', (_backend, getRenderer) => {
  test('clear colour reads back exactly', async () => {
    const renderer = getRenderer()
    const scene = new Scene()
    scene.background = null
    renderer.setClearColor(new Color(0.25, 0.5, 0.75), 1)
    const pixels = await renderToFloat(renderer, scene, new OrthographicCamera(), 8, 8)
    expect(pixels.length).toBe(8 * 8 * 4)
    const expected = [0.25, 0.5, 0.75, 1]
    for (let i = 0; i < pixels.length; i++) {
      expect(Math.abs(pixels[i]! - expected[i % 4]!)).toBeLessThan(1e-6)
    }
  })
})
