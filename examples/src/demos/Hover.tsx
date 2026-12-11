// Pointer events through R3F on declarative <UIRect>s: each card hit-tests exactly (rounded
// corners and outside borders included) and springs between two styles with lerpStyle,
// applied through its ref so animation causes no React renders.
import { useRef } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { lerpStyle, type UIRect as CoreUIRect, type UIRectStyle } from 'uirect-tsl'
import { UIRect, UIRectBatch } from 'uirect-tsl/react'
import { rendererProps } from '../backend.ts'
import { useSpring } from '../spring.ts'

const REST: UIRectStyle = {
  size: [120, 80],
  borderRadius: 40,
  backgroundColor: '#2d3440',
  borderWidth: 1,
  borderColor: 'rgba(255, 255, 255, 0.15)',
}
const HOVER: UIRectStyle = {
  size: [132, 88],
  borderRadius: 16,
  backgroundColor: '#4a90e2',
  borderWidth: 3,
  borderColor: '#ffffff',
}

function Card({ position }: { position: [number, number, number] }) {
  const ref = useRef<CoreUIRect>(null)
  const spring = useSpring(0, 300, 0.8)
  useFrame((_, delta) => {
    if (spring.step(delta)) ref.current?.setStyle(lerpStyle(REST, HOVER, spring.value))
  })
  return (
    <UIRect
      ref={ref}
      {...REST}
      position={position}
      onPointerOver={(e) => {
        e.stopPropagation()
        spring.target = 1
      }}
      onPointerOut={() => (spring.target = 0)}
    />
  )
}

export function Hover() {
  const cards: [number, number, number][] = []
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 3; j++) cards.push([(i - 1.5) * 170, (j - 1) * 120, 0])
  return (
    <Canvas
      renderer={rendererProps}
      orthographic
      camera={{ position: [0, 0, 10] }}
      background="#16191d"
    >
      <UIRectBatch>
        {cards.map((p) => (
          <Card key={p.join()} position={p} />
        ))}
      </UIRectBatch>
    </Canvas>
  )
}
