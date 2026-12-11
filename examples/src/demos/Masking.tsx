// Rounded masking: a panel rotated 12° clips a scrolling list to the inside of its border.
// Each card clips its own decoration (a second, nested mask), and the list heading is a plain
// three.js mesh (text drawn to a canvas texture) clipped by the same function through
// useRoundedClip. Drag or scroll to move the list; `?orbit` views it in perspective.
import { useEffect, useMemo, useRef } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { CanvasTexture, MeshBasicNodeMaterial, SRGBColorSpace, type Group } from 'three/webgpu'
import { UIRect, UIRectBatch, UIRectMask, useRoundedClip } from 'uirect-tsl/react'
import { rendererProps } from '../backend.ts'
import { FitZoom } from '../fit.tsx'
import { Orbit, orbit } from '../orbit.tsx'

const PANEL: [number, number] = [300, 400]
const CARD: [number, number] = [256, 76]
const GAP = 14
const COLOURS = [
  '#e5484d',
  '#f76b15',
  '#ffc53d',
  '#46a758',
  '#12a594',
  '#0090ff',
  '#6e56cf',
  '#d6409f',
]
const LIST_TOP = PANEL[1] / 2 - 24

/** Text as a textured plane: the kind of mesh third-party UI text libraries draw. */
function Label({ text, position }: { text: string; position: [number, number, number] }) {
  const material = useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 1024
    canvas.height = 160
    const g = canvas.getContext('2d')!
    g.font = '600 96px system-ui, sans-serif'
    g.fillStyle = '#1f2233'
    g.textBaseline = 'middle'
    g.fillText(text, 8, 84)
    const map = new CanvasTexture(canvas)
    map.colorSpace = SRGBColorSpace
    return new MeshBasicNodeMaterial({ map, transparent: true })
  }, [text])
  useRoundedClip(material)
  return (
    <mesh material={material} position={position}>
      <planeGeometry args={[256, 40]} />
    </mesh>
  )
}

function Card({ index, y }: { index: number; y: number }) {
  const colour = COLOURS[index % COLOURS.length]!
  return (
    <UIRect
      size={CARD}
      borderRadius={18}
      backgroundColor="#ffffff"
      boxShadow={[{ color: 'rgba(31, 34, 51, 0.12)', blur: 10, offset: [0, -3, 0] }]}
      position={[0, y, 0]}
    >
      <UIRectMask>
        {/* Overflows the card's left edge: the card clips it, then the panel. */}
        <UIRect
          size={[96, 96]}
          borderRadius={48}
          backgroundColor={colour}
          position={[-128, 6, 0]}
        />
        <UIRect
          size={[120, 10]}
          borderRadius={5}
          backgroundColor="#dfe3ea"
          position={[10, 12, 0]}
        />
        <UIRect
          size={[170, 10]}
          borderRadius={5}
          backgroundColor="#eceff4"
          position={[35, -10, 0]}
        />
      </UIRectMask>
    </UIRect>
  )
}

function List() {
  const scroller = useRef<Group>(null)
  const renderer = useThree((s) => s.renderer) as unknown as { domElement: HTMLElement }
  const scroll = useRef({ offset: 0, target: 0, dragging: false, lastY: 0 })
  const count = 9
  const content = 56 + count * (CARD[1] + GAP)
  const maxOffset = Math.max(0, content - PANEL[1] + 24)

  useEffect(() => {
    const el = renderer.domElement
    const s = scroll.current
    const clamp = (v: number) => Math.min(maxOffset + 40, Math.max(-40, v))
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      s.target = clamp(s.target + e.deltaY * 0.6)
    }
    const down = (e: PointerEvent) => {
      s.dragging = true
      s.lastY = e.clientY
    }
    const move = (e: PointerEvent) => {
      if (!s.dragging) return
      s.target = clamp(s.target + (e.clientY - s.lastY))
      s.lastY = e.clientY
    }
    const up = () => {
      s.dragging = false
      s.target = Math.min(maxOffset, Math.max(0, s.target))
    }
    el.addEventListener('wheel', wheel, { passive: false })
    el.addEventListener('pointerdown', down)
    addEventListener('pointermove', move)
    addEventListener('pointerup', up)
    return () => {
      el.removeEventListener('wheel', wheel)
      el.removeEventListener('pointerdown', down)
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', up)
    }
  }, [renderer, maxOffset])

  useFrame((_, delta) => {
    const s = scroll.current
    if (!s.dragging)
      s.target += (Math.min(maxOffset, Math.max(0, s.target)) - s.target) * Math.min(1, delta * 10)
    s.offset += (s.target - s.offset) * Math.min(1, delta * 14)
    if (scroller.current) scroller.current.position.y = s.offset
  })

  return (
    <group ref={scroller}>
      <Label text="Messages" position={[0, LIST_TOP - 18, 1]} />
      {Array.from({ length: count }, (_, i) => (
        <Card key={i} index={i} y={LIST_TOP - 56 - CARD[1] / 2 - i * (CARD[1] + GAP)} />
      ))}
    </group>
  )
}

function Panel() {
  return (
    <UIRectBatch>
      <UIRect
        size={PANEL}
        borderRadius={32}
        backgroundColor="#f4f1ec"
        borderWidth={6}
        borderColor="#1f2233"
        boxShadow={[{ color: 'rgba(31, 34, 51, 0.25)', blur: 40, offset: [0, -16, 0] }]}
        rotation={[0, 0, (12 * Math.PI) / 180]}
      >
        <UIRectMask>
          <List />
        </UIRectMask>
      </UIRect>
    </UIRectBatch>
  )
}

export function Masking() {
  return (
    <>
      <p
        style={{
          position: 'absolute',
          bottom: 8,
          left: 12,
          zIndex: 1,
          margin: 0,
          color: '#1f2233',
        }}
      >
        Drag or scroll the list. The panel clips the cards inside its border; each card clips its
        circle; the heading is a three.js mesh clipped by the same function.{' '}
        {orbit ? <a href={location.hash}>flat</a> : <a href={`?orbit${location.hash}`}>orbit</a>}
      </p>
      {orbit ? (
        <Canvas
          renderer={rendererProps}
          camera={{ position: [0, 0, 720], fov: 45, near: 1, far: 5000 }}
          background="#d9dde5"
        >
          <Orbit />
          <Panel />
        </Canvas>
      ) : (
        <Canvas
          renderer={rendererProps}
          orthographic
          camera={{ position: [0, 0, 10] }}
          background="#d9dde5"
        >
          <FitZoom width={480} height={500} />
          <Panel />
        </Canvas>
      )}
    </>
  )
}
