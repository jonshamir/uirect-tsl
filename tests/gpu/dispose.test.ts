// Disposing batches and textures releases what three's renderer holds for them.
import { expect, test } from 'vitest'
import {
  Color,
  DataTexture,
  OrthographicCamera,
  REVISION,
  SRGBColorSpace,
  Scene,
} from 'three/webgpu'
import type { Material } from 'three/webgpu'
import { UIRectBatch } from '../../src/core/UIRectBatch.ts'
import { createUIRectMaterial } from '../../src/core/material.ts'
import { describeBackends, renderToFloat } from './backends.ts'

const S = 32
/** three 0.186 added the object 'dispose' event that frees an object's render objects. */
const objectDispose = Number.parseInt(REVISION, 10) >= 186
const camera = () => {
  const c = new OrthographicCamera(-S / 2, S / 2, S / 2, -S / 2, -100, 100)
  c.position.z = 10
  c.updateMatrixWorld()
  return c
}
/** How many render objects listen for this material's disposal (each holds its object). */
const listeners = (m: Material) =>
  ((m as unknown as { _listeners?: Record<string, unknown[]> })._listeners?.dispose ?? []).length

describeBackends(
  'dispose',
  (_backend, getRenderer) => {
    const render = async (root: Scene) => {
      const renderer = getRenderer()
      renderer.setClearColor(new Color(0, 0, 0), 1)
      await renderToFloat(renderer, root, camera(), S, S)
    }

    test.skipIf(!objectDispose)(
      "a disposed batch no longer hangs on its shared material's listeners",
      async () => {
        const material = createUIRectMaterial()
        const before = listeners(material)
        for (let i = 0; i < 3; i++) {
          const root = new Scene()
          const batch = new UIRectBatch()
          root.add(batch, batch.createRect({ size: [10, 10] }))
          await render(root)
          batch.dispose()
        }
        expect(listeners(material)).toBe(before)
      },
    )

    test('disposing a texture evicts its materials from the cache', async () => {
      const map = new DataTexture(new Uint8Array([255, 0, 0, 255]), 1, 1)
      map.colorSpace = SRGBColorSpace
      map.needsUpdate = true
      const root = new Scene()
      const batch = new UIRectBatch({ map })
      root.add(batch, batch.createRect({ size: [10, 10], map }))
      await render(root)
      const material = createUIRectMaterial({ map })
      batch.dispose()
      map.dispose()
      expect(createUIRectMaterial({ map })).not.toBe(material)
      expect(listeners(material)).toBe(0)
    })
  },
  { width: S, height: S },
)
