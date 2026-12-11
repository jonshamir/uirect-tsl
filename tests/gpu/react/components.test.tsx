import { afterEach, expect, test, vi } from 'vitest'
import { Activity, createRef, useState } from 'react'
import { UIRect as CoreUIRect } from '../../../src/core/UIRect.ts'
import { UIRect, UIRectBatch } from '../../../src/react/index.ts'
import { describeBackends } from '../backends.ts'
import { batchesIn, mount, rgbAt, type Mounted } from './mount.tsx'

const RED = [1, 0, 0]
const BLUE = [0, 0, 1]
const BLACK = [0, 0, 0]

describeBackends('React components', (backend) => {
  let m: Mounted | undefined
  afterEach(async () => {
    await m?.unmount()
    m = undefined
  })

  test('a <UIRect> inside <UIRectBatch> draws, registered with that batch', async () => {
    m = await mount(
      backend,
      <UIRectBatch>
        <UIRect size={[32, 32]} backgroundColor="#f00" />
      </UIRectBatch>,
    )
    expect(rgbAt(await m.pixels(), 64, 64)).toEqual(RED)
    const batches = batchesIn(m.state.scene)
    expect(batches).toHaveLength(1)
    expect(batches[0]!.rects).toHaveLength(1)
  })

  test('the ref is the core UIRect, registered with the context batch', async () => {
    const ref = createRef<CoreUIRect>()
    m = await mount(
      backend,
      <UIRectBatch>
        <UIRect ref={ref} size={[32, 32]} />
      </UIRectBatch>,
    )
    expect(ref.current).toBeInstanceOf(CoreUIRect)
    expect(ref.current!.batch).toBe(batchesIn(m.state.scene)[0])
  })

  test('prop changes restyle the same rect; equal props cause no setStyle', async () => {
    const ref = createRef<CoreUIRect>()
    const scene = (color: string, x: number) => (
      <UIRectBatch>
        <UIRect ref={ref} size={[32, 32]} backgroundColor={color} position={[x, 0, 0]} />
      </UIRectBatch>
    )
    m = await mount(backend, scene('#f00', 0))
    const first = ref.current!
    const spy = vi.spyOn(first, 'setStyle')
    await m.render(scene('#f00', 1)) // same style props, new arrays, new position
    expect(spy).not.toHaveBeenCalled()
    await m.render(scene('#00f', 1))
    expect(ref.current).toBe(first)
    expect(spy).toHaveBeenCalledTimes(1)
    expect(rgbAt(await m.pixels(), 64, 64)).toEqual(BLUE)
  })

  test('a removed prop reverts: dropping boxShadow removes the shadow', async () => {
    const shadow = [
      { color: '#f00', blur: 0, spread: 0, offset: [30, 0, 0] as [number, number, number] },
    ]
    const scene = (withShadow: boolean) => (
      <UIRectBatch>
        <UIRect
          size={[16, 16]}
          backgroundColor="#00f"
          boxShadow={withShadow ? shadow : undefined}
        />
      </UIRectBatch>
    )
    m = await mount(backend, scene(true))
    expect(rgbAt(await m.pixels(), 64 + 30, 64)).toEqual(RED)
    await m.render(scene(false))
    expect(rgbAt(await m.pixels(), 64 + 30, 64)).toEqual(BLACK)
  })

  test('an imperative setStyle on an undeclared key survives an unrelated re-render', async () => {
    const ref = createRef<CoreUIRect>()
    const scene = (x: number) => (
      <UIRectBatch>
        <UIRect ref={ref} size={[32, 32]} backgroundColor="#00f" position={[x, 0, 0]} />
      </UIRectBatch>
    )
    m = await mount(backend, scene(0))
    ref.current!.setStyle({ borderWidth: 4, borderColor: '#f00' })
    await m.render(scene(1))
    expect(ref.current!.style.borderWidth).toBe(4)
  })

  // R3F's reconciler never double-invokes effects, even under StrictMode; <Activity> hiding
  // and showing is what really runs cleanup then setup again (as a re-suspending Suspense does).
  test('after an Activity hide/show, a batch and its nested rects draw once', async () => {
    const scene = (mode: 'visible' | 'hidden') => (
      <Activity mode={mode}>
        <UIRectBatch>
          <UIRect size={[32, 32]} backgroundColor="#f00">
            <UIRect size={[8, 8]} backgroundColor="#00f" />
          </UIRect>
        </UIRectBatch>
      </Activity>
    )
    m = await mount(backend, scene('visible'))
    await m.render(scene('hidden'))
    await m.render(scene('visible'))
    const batches = batchesIn(m.state.scene)
    expect(batches).toHaveLength(1)
    expect(batches[0]!.rects).toHaveLength(2)
    const px = await m.pixels()
    expect(rgbAt(px, 64 + 12, 64)).toEqual(RED)
    expect(rgbAt(px, 64, 64)).toEqual(BLUE)
  })

  test('rects created imperatively on a <UIRectBatch> survive an Activity hide/show', async () => {
    let made: CoreUIRect | undefined
    const scene = (mode: 'visible' | 'hidden') => (
      <Activity mode={mode}>
        <UIRectBatch
          ref={(batch) => {
            if (batch && !made) made = batch.createRect({ size: [32, 32], backgroundColor: '#f00' })
          }}
        />
      </Activity>
    )
    m = await mount(backend, scene('visible'))
    await m.render(scene('hidden'))
    await m.render(scene('visible'))
    expect(batchesIn(m.state.scene)[0]!.rects).toEqual([made])
    expect(rgbAt(await m.pixels(), 64, 64)).toEqual(RED)
  })

  test('unmounting a rect stops it drawing; the batch stays', async () => {
    const scene = (show: boolean) => (
      <UIRectBatch>{show && <UIRect size={[32, 32]} backgroundColor="#f00" />}</UIRectBatch>
    )
    m = await mount(backend, scene(true))
    await m.render(scene(false))
    const batches = batchesIn(m.state.scene)
    expect(batches[0]!.rects).toHaveLength(0)
    expect(rgbAt(await m.pixels(), 64, 64)).toEqual(BLACK)
  })

  test('a rect moved to another batch is registered only there', async () => {
    const ref = createRef<CoreUIRect>()
    function Scene({ inA }: { inA: boolean }) {
      const rect = <UIRect ref={ref} key="r" size={[32, 32]} backgroundColor="#f00" />
      return (
        <>
          <UIRectBatch name="a">{inA && rect}</UIRectBatch>
          <UIRectBatch name="b">{!inA && rect}</UIRectBatch>
        </>
      )
    }
    m = await mount(backend, <Scene inA />)
    await m.render(<Scene inA={false} />)
    const [a, b] = batchesIn(m.state.scene)
    expect(a!.name).toBe('a')
    expect(a!.rects).toHaveLength(0)
    expect(b!.rects).toEqual([ref.current])
    expect(rgbAt(await m.pixels(), 64, 64)).toEqual(RED)
  })

  test('a <UIRect> outside any batch draws itself and its nested rects in one private batch', async () => {
    m = await mount(
      backend,
      <UIRect size={[60, 60]} backgroundColor="#00f">
        <UIRect size={[10, 10]} position={[-15, 0, 0]} backgroundColor="#f00" />
        <UIRect size={[10, 10]} position={[15, 0, 0]} backgroundColor="#f00" />
      </UIRect>,
    )
    const batches = batchesIn(m.state.scene)
    expect(batches).toHaveLength(1)
    expect(batches[0]!.rects).toHaveLength(3)
    const px = await m.pixels()
    expect(rgbAt(px, 64 - 15, 64)).toEqual(RED)
    expect(rgbAt(px, 64 + 15, 64)).toEqual(RED)
    expect(rgbAt(px, 64, 64)).toEqual(BLUE)
  })

  test('after an Activity hide/show, a bare <UIRect> draws through one private batch', async () => {
    const scene = (mode: 'visible' | 'hidden') => (
      <Activity mode={mode}>
        <UIRect size={[32, 32]} backgroundColor="#f00">
          <UIRect size={[8, 8]} backgroundColor="#00f" />
        </UIRect>
      </Activity>
    )
    m = await mount(backend, scene('visible'))
    await m.render(scene('hidden'))
    await m.render(scene('visible'))
    const batches = batchesIn(m.state.scene)
    expect(batches).toHaveLength(1)
    expect(batches[0]!.rects).toHaveLength(2)
    const px = await m.pixels()
    expect(rgbAt(px, 64 + 12, 64)).toEqual(RED)
    expect(rgbAt(px, 64, 64)).toEqual(BLUE)
  })

  test('a component that animates through a ref keeps one rect across state updates', async () => {
    const ref = createRef<CoreUIRect>()
    let bump!: () => void
    function Counter() {
      const [n, setN] = useState(0)
      bump = () => setN((v) => v + 1)
      return (
        <UIRectBatch>
          <UIRect ref={ref} size={[32, 32]} backgroundColor="#f00" userData={{ n }} />
        </UIRectBatch>
      )
    }
    m = await mount(backend, <Counter />)
    const first = ref.current
    bump()
    bump()
    await new Promise((r) => setTimeout(r, 50))
    expect(ref.current).toBe(first)
    expect(batchesIn(m.state.scene)[0]!.rects).toHaveLength(1)
  })
})
