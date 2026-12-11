import { afterEach, expect, test, vi } from 'vitest'
import { useState } from 'react'
import { MeshBasicNodeMaterial } from 'three/webgpu'
import { UIRect, UIRectBatch, UIRectMask, useRoundedClip } from '../../../src/react/index.ts'
import { describeBackends } from '../backends.ts'
import { fire, mount, rgbAt, settle, type Mounted } from './mount.tsx'

const RED = [1, 0, 0]
const BLACK = [0, 0, 0]

describeBackends('React masks', (backend) => {
  let m: Mounted | undefined
  afterEach(async () => {
    await m?.unmount()
    m = undefined
  })

  test('<UIRectMask> inside a <UIRect> clips to that rect', async () => {
    m = await mount(
      backend,
      <UIRectBatch>
        <UIRect size={[64, 64]} backgroundColor="#000">
          <UIRectMask>
            <UIRect size={[100, 100]} backgroundColor="#f00" />
          </UIRectMask>
        </UIRect>
      </UIRectBatch>,
    )
    const px = await m.pixels()
    expect(rgbAt(px, 64 + 20, 64)).toEqual(RED)
    expect(rgbAt(px, 64 + 40, 64)).toEqual(BLACK)
  })

  test('<UIRectMask size> clips on its own, outside any rect', async () => {
    m = await mount(
      backend,
      <UIRectMask size={[40, 40]}>
        <UIRect size={[100, 100]} backgroundColor="#f00" />
      </UIRectMask>,
    )
    const px = await m.pixels()
    expect(rgbAt(px, 64 + 15, 64)).toEqual(RED)
    expect(rgbAt(px, 64 + 25, 64)).toEqual(BLACK)
  })

  test("a change to the parent rect's size re-clips", async () => {
    const scene = (size: number) => (
      <UIRectBatch>
        <UIRect size={[size, size]} backgroundColor="#000">
          <UIRectMask>
            <UIRect size={[100, 100]} backgroundColor="#f00" />
          </UIRectMask>
        </UIRect>
      </UIRectBatch>
    )
    m = await mount(backend, scene(64))
    expect(rgbAt(await m.pixels(), 64 + 25, 64)).toEqual(RED)
    await m.render(scene(40))
    expect(rgbAt(await m.pixels(), 64 + 25, 64)).toEqual(BLACK)
  })

  test('without the mask, the content draws unclipped', async () => {
    const scene = (masked: boolean) => {
      const child = <UIRect size={[100, 100]} backgroundColor="#f00" />
      return (
        <UIRectBatch>
          {masked ? <UIRectMask size={[40, 40]}>{child}</UIRectMask> : child}
        </UIRectBatch>
      )
    }
    m = await mount(backend, scene(true))
    expect(rgbAt(await m.pixels(), 64 + 30, 64)).toEqual(BLACK)
    await m.render(scene(false))
    expect(rgbAt(await m.pixels(), 64 + 30, 64)).toEqual(RED)
  })

  test('useRoundedClip clips a mesh to the nearest mask, until it unmounts', async () => {
    const material = new MeshBasicNodeMaterial({ color: '#ff0000' })
    function Clipped() {
      useRoundedClip(material)
      return null
    }
    const scene = (clipped: boolean) => (
      <UIRectMask size={[40, 40]}>
        <mesh material={material}>
          <planeGeometry args={[100, 100]} />
        </mesh>
        {clipped && <Clipped />}
      </UIRectMask>
    )
    m = await mount(backend, scene(true))
    expect(rgbAt(await m.pixels(), 64 + 30, 64)).toEqual(BLACK)
    expect(rgbAt(await m.pixels(), 64 + 10, 64)).toEqual(RED)
    await m.render(scene(false))
    expect(rgbAt(await m.pixels(), 64 + 30, 64)).toEqual(RED)
  })

  test('clicks on a clipped-off part of a rect do not reach it', async () => {
    const click = vi.fn()
    function Scene() {
      const [, setN] = useState(0)
      return (
        <UIRectBatch>
          <UIRectMask size={[40, 40]}>
            <UIRect
              size={[100, 100]}
              backgroundColor="#f00"
              onClick={() => (click(), setN((n) => n + 1))}
            />
          </UIRectMask>
        </UIRectBatch>
      )
    }
    m = await mount(backend, <Scene />)
    await m.pixels()
    for (const type of ['pointerdown', 'pointerup', 'click']) fire(m, type, 30, 0)
    await settle()
    expect(click).not.toHaveBeenCalled()
    for (const type of ['pointerdown', 'pointerup', 'click']) fire(m, type, 10, 0)
    await settle()
    expect(click).toHaveBeenCalledTimes(1)
  })
})
