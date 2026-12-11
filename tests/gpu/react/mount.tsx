import type { ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { Canvas, type RootState } from '@react-three/fiber'
import { Color, NoToneMapping, type Object3D, type WebGPURenderer } from 'three/webgpu'
import { UIRectBatch } from '../../../src/core/UIRectBatch.ts'
import { renderToFloat, type Backend } from '../backends.ts'

export const SIZE = 128

/** Waits for React and R3F to commit: two animation frames and a macrotask. */
export async function settle(): Promise<void> {
  for (let i = 0; i < 2; i++) await new Promise((r) => requestAnimationFrame(r))
  await new Promise((r) => setTimeout(r, 30))
}

export interface Mounted {
  state: RootState
  renderer: WebGPURenderer
  /** Re-renders the Canvas with new children, then settles. */
  render(children: ReactNode): Promise<void>
  /** Renders the scene into a float target (black clear) and returns RGBA, bottom row first. */
  pixels(): Promise<Float32Array>
  unmount(): Promise<void>
}

/**
 * Mounts an R3F v10 `<Canvas>` (ortho camera, 1 unit = 1 px, origin at the canvas centre) with
 * `frameloop="never"`: tests render into a float target themselves, which works on every
 * adapter, where presenting a WebGPU canvas does not (docs/renderer-notes.md).
 */
export async function mount(backend: Backend, children: ReactNode): Promise<Mounted> {
  const div = document.createElement('div')
  div.style.cssText = `position:fixed;left:0;top:0;width:${SIZE}px;height:${SIZE}px`
  document.body.append(div)
  let onCreated!: (state: RootState) => void
  const created = new Promise<RootState>((resolve) => (onCreated = resolve))
  const root: Root = createRoot(div)
  const tree = (content: ReactNode) => (
    <Canvas
      renderer={{ forceWebGL: backend === 'webgl', toneMapping: NoToneMapping, antialias: false }}
      orthographic
      camera={{ position: [0, 0, 100], zoom: 1, near: 0.1, far: 1000 }}
      dpr={1}
      frameloop="never"
      onCreated={onCreated}
    >
      {content}
    </Canvas>
  )
  root.render(tree(children))
  const state = await created
  await settle()
  const renderer = (state as unknown as { renderer: WebGPURenderer }).renderer
  return {
    state,
    renderer,
    async render(next) {
      root.render(tree(next))
      await settle()
    },
    async pixels() {
      renderer.setClearColor(new Color(0, 0, 0), 1)
      return renderToFloat(renderer, state.scene, state.camera, SIZE, SIZE)
    },
    async unmount() {
      root.unmount()
      div.remove()
      await settle()
    },
  }
}

/**
 * Every UIRectBatch in the scene graph, each flushed first: `rects` lists the drawn rects as
 * of the last update, and these tests do not render between steps.
 */
export function batchesIn(scene: Object3D): UIRectBatch[] {
  const out: UIRectBatch[] = []
  scene.updateMatrixWorld()
  scene.traverse((o) => {
    if (o instanceof UIRectBatch) out.push(o)
  })
  for (const batch of out) batch.update()
  return out
}

/** RGB at canvas pixel (x, y), y up from the bottom; (64, 64) is just up-right of the origin. */
export function rgbAt(px: Float32Array, x: number, y: number): number[] {
  const o = (y * SIZE + x) * 4
  return [px[o]!, px[o + 1]!, px[o + 2]!].map((v) => Math.round(v * 1000) / 1000)
}

/** Dispatches a pointer event at world (x, y) (1 unit = 1 px, origin at the canvas centre). */
export function fire(m: Mounted, type: string, x: number, y: number) {
  const canvas = m.renderer.domElement
  const init = {
    bubbles: true,
    cancelable: true,
    clientX: SIZE / 2 + x,
    clientY: SIZE / 2 - y,
    pointerId: 1,
    pointerType: 'mouse',
    isPrimary: true,
    button: 0,
    buttons: type === 'pointerdown' ? 1 : 0,
  }
  canvas.dispatchEvent(type === 'click' ? new MouseEvent(type, init) : new PointerEvent(type, init))
}
