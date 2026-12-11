import { afterEach, expect, test } from 'vitest'
import { createRef } from 'react'
import {
  CanvasTexture,
  DataTexture,
  NearestFilter,
  REVISION,
  SRGBColorSpace,
  type Texture,
} from 'three/webgpu'
import type { UIRect as CoreUIRect } from '../../../src/core/UIRect.ts'
import type { UIRectBatch as CoreUIRectBatch } from '../../../src/core/UIRectBatch.ts'
import { UIRect, UIRectBatch } from '../../../src/react/index.ts'
import { createUIRectMaterial } from '../../../src/core/material.ts'
import { describeBackends } from '../backends.ts'
import { mount, rgbAt, type Mounted } from './mount.tsx'

const RED = [1, 0, 0]
const GREEN = [0, 1, 0]
const BLUE = [0, 0, 1]

function solid(r: number, g: number, b: number): Texture {
  const t = new DataTexture(new Uint8Array([r, g, b, 255]), 1, 1)
  t.colorSpace = SRGBColorSpace
  t.magFilter = t.minFilter = NearestFilter
  t.needsUpdate = true
  return t
}

describeBackends('React map and bevel', (backend) => {
  let m: Mounted | undefined
  afterEach(async () => {
    await m?.unmount()
    m = undefined
  })

  test('<UIRect map> draws its texture, and its children draw over it', async () => {
    const red = solid(255, 0, 0)
    m = await mount(
      backend,
      <UIRectBatch>
        <UIRect size={[80, 80]} map={red}>
          <UIRect size={[20, 20]} backgroundColor="#00f" />
        </UIRect>
      </UIRectBatch>,
    )
    const px = await m.pixels()
    expect(rgbAt(px, 64, 64)).toEqual(BLUE)
    expect(rgbAt(px, 64 + 30, 64)).toEqual(RED)
  })

  test('changing map swaps the texture without remounting; removing it returns the rect to the batch', async () => {
    const red = solid(255, 0, 0)
    const blue = solid(0, 0, 255)
    const rect = createRef<CoreUIRect>()
    const batch = createRef<CoreUIRectBatch>()
    const scene = (map: Texture | undefined) => (
      <UIRectBatch ref={batch}>
        <UIRect ref={rect} size={[60, 60]} backgroundColor={map ? '#fff' : '#0f0'} map={map} />
      </UIRectBatch>
    )
    m = await mount(backend, scene(red))
    const first = rect.current
    expect(first!.batch).not.toBe(batch.current)
    expect(rgbAt(await m.pixels(), 64, 64)).toEqual(RED)
    await m.render(scene(blue))
    expect(rect.current).toBe(first)
    expect(rgbAt(await m.pixels(), 64, 64)).toEqual(BLUE)
    await m.render(scene(undefined))
    expect(rect.current!.batch).toBe(batch.current)
    expect(rgbAt(await m.pixels(), 64, 64)).toEqual(GREEN)
  })

  test('<UIRectBatch map> follows the prop', async () => {
    const red = solid(255, 0, 0)
    const blue = solid(0, 0, 255)
    const batch = createRef<CoreUIRectBatch>()
    const scene = (map: Texture) => (
      <UIRectBatch ref={batch} map={map}>
        <UIRect size={[60, 60]} map={map} />
      </UIRectBatch>
    )
    m = await mount(backend, scene(red))
    m.state.scene.updateMatrixWorld()
    await m.render(scene(blue))
    expect(batch.current!.map).toBe(blue)
  })

  test.skipIf(Number.parseInt(REVISION, 10) < 186)(
    'unmounting a <UIRect> leaves no render objects on the shared material (three 0.186+)',
    async () => {
      const material = createUIRectMaterial()
      const count = () =>
        (
          (material as unknown as { _listeners?: Record<string, unknown[]> })._listeners?.dispose ??
          []
        ).length
      m = await mount(backend, null)
      await m.pixels()
      const before = count()
      for (let i = 0; i < 3; i++) {
        await m.render(<UIRect size={[20, 20]} />)
        await m.pixels()
        await m.render(null)
        await m.pixels()
      }
      expect(count()).toBe(before)
    },
  )

  test('rects whose map is their <UIRectBatch> map share it, and so do their nested twins', async () => {
    const red = solid(255, 0, 0)
    const batch = createRef<CoreUIRectBatch>()
    const a = createRef<CoreUIRect>()
    const b = createRef<CoreUIRect>()
    const c = createRef<CoreUIRect>()
    m = await mount(
      backend,
      <UIRectBatch ref={batch} map={red}>
        <UIRect ref={a} size={[30, 30]} map={red} position={[-30, 0, 0]} />
        <UIRect ref={b} size={[30, 30]} map={red} position={[30, 0, 0]}>
          <UIRect ref={c} size={[10, 10]} map={red} />
        </UIRect>
      </UIRectBatch>,
    )
    expect(a.current!.batch).toBe(batch.current)
    expect(b.current!.batch).toBe(batch.current)
    expect(c.current!.batch).toBe(batch.current)
    const px = await m.pixels()
    expect(rgbAt(px, 64 - 30, 64)).toEqual(RED)
    expect(rgbAt(px, 64 + 30, 64)).toEqual(RED)
  })

  test('a private textured batch is shared by nested rects with the same map', async () => {
    const red = solid(255, 0, 0)
    const outer = createRef<CoreUIRect>()
    const inner = createRef<CoreUIRect>()
    m = await mount(
      backend,
      <UIRect ref={outer} size={[60, 60]} map={red}>
        <UIRect ref={inner} size={[20, 20]} map={red} />
      </UIRect>,
    )
    expect(inner.current!.batch).toBe(outer.current!.batch)
  })

  test('bevel props shade the edge', async () => {
    const scene = (bevelWidth: number) => (
      <UIRect
        size={[100, 40]}
        borderRadius={20}
        backgroundColor="#808080"
        bevelWidth={bevelWidth}
      />
    )
    m = await mount(backend, scene(0))
    const plain = rgbAt(await m.pixels(), 64, 64 + 17)
    await m.render(scene(8))
    const bevelled = rgbAt(await m.pixels(), 64, 64 + 17)
    expect(Math.abs(bevelled[0]! - plain[0]!)).toBeGreaterThan(2 / 255)
  })

  test('a canvas texture redrawn with needsUpdate shows the new content on the next render', async () => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 4
    const g = canvas.getContext('2d')!
    g.fillStyle = '#f00'
    g.fillRect(0, 0, 4, 4)
    const map = new CanvasTexture(canvas)
    map.colorSpace = SRGBColorSpace
    m = await mount(backend, <UIRect size={[60, 60]} map={map} />)
    expect(rgbAt(await m.pixels(), 64, 64)).toEqual(RED)
    g.fillStyle = '#0f0'
    g.fillRect(0, 0, 4, 4)
    map.needsUpdate = true
    expect(rgbAt(await m.pixels(), 64, 64)).toEqual(GREEN)
  })
})
