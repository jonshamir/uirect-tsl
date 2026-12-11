import { afterEach, expect, test, vi } from 'vitest'
import type { ThreeEvent } from '@react-three/fiber'
import { UIRect as CoreUIRect } from '../../../src/core/UIRect.ts'
import { UIRect, UIRectBatch } from '../../../src/react/index.ts'
import { describeBackends } from '../backends.ts'
import { SIZE, mount, settle, type Mounted } from './mount.tsx'

/** Dispatches a pointer event at world (x, y) (1 unit = 1 px, origin at the canvas centre). */
function fire(m: Mounted, type: string, x: number, y: number) {
  const canvas = (m.state.gl as unknown as { domElement: HTMLCanvasElement }).domElement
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

async function moveTo(m: Mounted, x: number, y: number) {
  fire(m, 'pointermove', x, y)
  await settle()
}

describeBackends('React pointer events', (backend) => {
  let m: Mounted | undefined
  afterEach(async () => {
    await m?.unmount()
    m = undefined
  })

  /** Mounts, then renders once so the camera and every matrix are current for raycasting. */
  async function mountAndRender(children: React.ReactNode) {
    m = await mount(backend, children)
    await m.pixels()
    return m
  }

  test('onPointerOver fires on the rect, with the core UIRect as event.object', async () => {
    const over = vi.fn<(e: ThreeEvent<PointerEvent>) => void>()
    const m = await mountAndRender(
      <UIRectBatch>
        <UIRect size={[64, 64]} borderRadius={24} onPointerOver={over} />
      </UIRectBatch>,
    )
    await moveTo(m, 0, 0)
    expect(over).toHaveBeenCalledTimes(1)
    expect(over.mock.calls[0]![0].object).toBeInstanceOf(CoreUIRect)
  })

  test('a cut corner is not hit; moving inside then fires over, and leaving fires out', async () => {
    const over = vi.fn()
    const out = vi.fn()
    const m = await mountAndRender(
      <UIRectBatch>
        <UIRect size={[64, 64]} borderRadius={24} onPointerOver={over} onPointerOut={out} />
      </UIRectBatch>,
    )
    await moveTo(m, 30, 30) // inside the quad, outside the rounded corner
    expect(over).not.toHaveBeenCalled()
    await moveTo(m, 20, 20)
    expect(over).toHaveBeenCalledTimes(1)
    await moveTo(m, 30, 30)
    expect(out).toHaveBeenCalledTimes(1)
  })

  test('onClick fires on press and release over the rect', async () => {
    const click = vi.fn()
    const m = await mountAndRender(
      <UIRectBatch>
        <UIRect size={[40, 40]} onClick={click} />
      </UIRectBatch>,
    )
    await moveTo(m, 5, 5)
    fire(m, 'pointerdown', 5, 5)
    fire(m, 'pointerup', 5, 5)
    fire(m, 'click', 5, 5)
    await settle()
    expect(click).toHaveBeenCalledTimes(1)
  })

  test('a rect drawn by a private batch receives events', async () => {
    const over = vi.fn()
    const m = await mountAndRender(
      <UIRect size={[60, 60]}>
        <UIRect size={[10, 10]} position={[20, 0, 1]} onPointerOver={over} />
      </UIRect>,
    )
    await moveTo(m, 20, 0)
    expect(over).toHaveBeenCalledTimes(1)
  })

  test('a hidden rect gets no events', async () => {
    const over = vi.fn()
    const m = await mountAndRender(
      <UIRectBatch>
        <UIRect size={[40, 40]} visible={false} onPointerOver={over} />
      </UIRectBatch>,
    )
    await moveTo(m, 0, 0)
    expect(over).not.toHaveBeenCalled()
  })
})
