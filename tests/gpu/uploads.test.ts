import { expect, test } from 'vitest'
import { Matrix4, Mesh, Scene, type InterleavedBufferAttribute } from 'three/webgpu'
import {
  FLOATS_PER_INSTANCE,
  createInstanceGeometry,
  writeInstance,
} from '../../src/core/instanceGeometry.ts'
import { createUIRectMaterial } from '../../src/core/material.ts'
import { describeBackends, renderToFloat } from './backends.ts'
import { pixelCamera } from './helpers/grid.ts'
import { countUploadBytes } from './helpers/uploads.ts'

const N = 1000
const RECORD = {
  matrix: new Matrix4().makeTranslation(16, 16, 0),
  a0: [8, 8, 0, 0],
  a1: [0, 0, 0, 0],
  a2: [1, 0, 0, 1],
  a3: [0, 0, 0, 0],
  a4: [0, 0, 0, -1],
} as const

describeBackends(
  'instance buffer uploads',
  (_backend, getRenderer) => {
    function setup() {
      const geometry = createInstanceGeometry(N)
      for (let i = 0; i < N; i++) writeInstance(geometry, i, RECORD)
      geometry.instanceCount = N
      const buffer = (geometry.getAttribute('m0') as InterleavedBufferAttribute).data
      buffer.clearUpdateRanges() // bulk setup uploads whole (see writeInstance)
      const mesh = new Mesh(geometry, createUIRectMaterial())
      mesh.frustumCulled = false
      const scene = new Scene().add(mesh)
      const render = () => renderToFloat(getRenderer(), scene, pixelCamera(32, 32), 32, 32)
      return { geometry, buffer, render }
    }

    test('a render with no writes uploads nothing', async () => {
      const { buffer, render } = setup()
      await render()
      expect(await countUploadBytes(getRenderer(), buffer, render)).toBe(0)
    })

    test('writing one instance uploads exactly that instance (144 bytes)', async () => {
      const { geometry, buffer, render } = setup()
      await render()
      const bytes = await countUploadBytes(getRenderer(), buffer, async () => {
        writeInstance(geometry, 500, { ...RECORD, a2: [0, 1, 0, 1] })
        await render()
      })
      expect(bytes).toBe(FLOATS_PER_INSTANCE * 4)
    })
  },
  { width: 32, height: 32 },
)
