// A card built from declarative <UIRect>s, with a button whose hover and press are driven by
// springs: each frame sets the button's style imperatively through its ref, so animation
// costs no React renders.
import { useRef } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { lerpStyle, type UIRect as CoreUIRect, type UIRectStyle } from 'uirect-tsl'
import { UIRect, UIRectBatch } from 'uirect-tsl/react'
import { rendererProps } from '../backend.ts'
import { useSpring } from '../spring.ts'
import { FitZoom } from '../fit.tsx'

const BUTTON_REST: UIRectStyle = {
  size: [132, 44],
  borderRadius: 22,
  backgroundColor: '#3b6fd8',
  boxShadow: [
    { color: 'rgba(28, 54, 110, 0.35)', blur: 10, offset: [0, -3, 0] },
    { inset: true, color: 'rgba(0, 0, 0, 0)', blur: 6, offset: [0, -2, 0] },
  ],
}
const BUTTON_HOVER: UIRectStyle = {
  size: [140, 46],
  borderRadius: 23,
  backgroundColor: '#4b80ec',
  boxShadow: [
    { color: 'rgba(28, 54, 110, 0.45)', blur: 22, offset: [0, -8, 0] },
    { inset: true, color: 'rgba(0, 0, 0, 0)', blur: 6, offset: [0, -2, 0] },
  ],
}
const BUTTON_PRESSED: UIRectStyle = {
  size: [128, 42],
  borderRadius: 21,
  backgroundColor: '#2f5fc4',
  boxShadow: [
    { color: 'rgba(28, 54, 110, 0.3)', blur: 4, offset: [0, -1, 0] },
    { inset: true, color: 'rgba(0, 0, 0, 0.35)', blur: 6, offset: [0, -2, 0] },
  ],
}

function SpringButton(props: { position: [number, number, number] }) {
  const ref = useRef<CoreUIRect>(null)
  const hover = useSpring(0, 500, 0.55)
  const press = useSpring(0, 900, 0.7)
  useFrame((_, delta) => {
    const hovering = hover.step(delta)
    const pressing = press.step(delta)
    if (!(hovering || pressing) || !ref.current) return
    ref.current.setStyle(
      lerpStyle(lerpStyle(BUTTON_REST, BUTTON_HOVER, hover.value), BUTTON_PRESSED, press.value),
    )
  })
  return (
    <UIRect
      ref={ref}
      {...BUTTON_REST}
      position={props.position}
      onPointerOver={(e) => {
        e.stopPropagation()
        hover.target = 1
        document.body.style.cursor = 'pointer'
      }}
      onPointerOut={() => {
        hover.target = 0
        press.target = 0
        document.body.style.cursor = ''
      }}
      onPointerDown={() => (press.target = 1)}
      onPointerUp={() => (press.target = 0)}
    />
  )
}

const bar = (width: number, y: number, x = -160 + 24 + width / 2) => (
  <UIRect size={[width, 10]} borderRadius={5} backgroundColor="#dfe3ea" position={[x, y, 0]} />
)

export function Card() {
  return (
    <Canvas
      renderer={rendererProps}
      orthographic
      camera={{ position: [0, 0, 10] }}
      background="#eceff4"
    >
      <FitZoom width={420} height={300} />
      <UIRectBatch>
        <UIRect
          size={[320, 210]}
          borderRadius={16}
          backgroundColor="#ffffff"
          borderWidth={1}
          borderColor="rgba(0, 0, 0, 0.08)"
          boxShadow={[
            { color: 'rgba(15, 23, 42, 0.12)', blur: 4, offset: [0, -1, 0] },
            { color: 'rgba(15, 23, 42, 0.16)', blur: 32, offset: [0, -12, 0] },
          ]}
        >
          <UIRect
            size={[320, 64]}
            borderRadius={[16, 16, 0, 0]}
            backgroundColor="#1f2a44"
            position={[0, 73, 0]}
          />
          <UIRect
            size={[36, 36]}
            borderRadius={18}
            backgroundColor="#f2b84b"
            borderWidth={2}
            borderColor="#ffffff"
            borderAlign="outside"
            position={[-160 + 24 + 18, 73, 0]}
          />
          {bar(180, 16)}
          {bar(240, -4)}
          {bar(140, -24)}
          <SpringButton position={[160 - 24 - 66, -71, 0]} />
        </UIRect>
      </UIRectBatch>
    </Canvas>
  )
}
