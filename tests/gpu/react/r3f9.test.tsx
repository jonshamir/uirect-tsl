// R3F v9 hosts the same components: they import React at runtime and only types from R3F.
// v9 takes WebGPURenderer through an async `gl` factory.
import { afterEach, expect, test, vi } from 'vitest'
import type { ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
// r3f9 is an npm alias of @react-three/fiber@9.
import { Canvas } from 'r3f9'
import { Color, WebGPURenderer } from 'three/webgpu'
import { UIRect, UIRectBatch } from '../../../src/react/index.ts'
import { describeBackends, renderToFloat } from '../backends.ts'
import { SIZE, rgbAt, settle } from './mount.tsx'

interface V9State {
  gl: WebGPURenderer
  scene: import('three/webgpu').Scene
  camera: import('three/webgpu').Camera
}

async function mountV9(backend: 'webgpu' | 'webgl', children: ReactNode) {
  const div = document.createElement('div')
  div.style.cssText = `position:fixed;left:0;top:0;width:${SIZE}px;height:${SIZE}px`
  document.body.append(div)
  let onCreated!: (state: V9State) => void
  const created = new Promise<V9State>((resolve) => (onCreated = resolve))
  const root: Root = createRoot(div)
  root.render(
    <Canvas
      gl={async ({ canvas }) => {
        const renderer = new WebGPURenderer({
          canvas: canvas as HTMLCanvasElement,
          forceWebGL: backend === 'webgl',
          antialias: false,
        })
        await renderer.init()
        return renderer
      }}
      flat
      orthographic
      camera={{ position: [0, 0, 100], zoom: 1, near: 0.1, far: 1000 }}
      dpr={1}
      frameloop="never"
      onCreated={(state) => onCreated(state as unknown as V9State)}
    >
      {children}
    </Canvas>,
  )
  const state = await created
  await settle()
  return {
    state,
    async pixels() {
      state.gl.setClearColor(new Color(0, 0, 0), 1)
      return renderToFloat(state.gl, state.scene, state.camera, SIZE, SIZE)
    },
    async unmount() {
      root.unmount()
      div.remove()
      await settle()
    },
  }
}

describeBackends('R3F v9 with an async gl factory', (backend) => {
  let m: Awaited<ReturnType<typeof mountV9>> | undefined
  afterEach(async () => {
    await m?.unmount()
    m = undefined
  })

  test('renders through WebGPURenderer', async () => {
    m = await mountV9(
      backend,
      <UIRectBatch>
        <UIRect size={[32, 32]} backgroundColor="#f00" />
      </UIRectBatch>,
    )
    expect(m.state.gl).toBeInstanceOf(WebGPURenderer)
    expect(rgbAt(await m.pixels(), 64, 64)).toEqual([1, 0, 0])
  })

  test('delivers pointer events to a rect', async () => {
    const over = vi.fn()
    m = await mountV9(backend, <UIRect size={[40, 40]} borderRadius={20} onPointerOver={over} />)
    await m.pixels()
    m.state.gl.domElement.dispatchEvent(
      new PointerEvent('pointermove', {
        bubbles: true,
        clientX: SIZE / 2,
        clientY: SIZE / 2,
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
      }),
    )
    await settle()
    expect(over).toHaveBeenCalledTimes(1)
  })
})
