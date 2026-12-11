// Pointer events through R3F: each card hit-tests with UIRect.raycast (rounded corners and
// outside borders included) and eases between two styles with lerpStyle.
import { useMemo, useRef } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { UIRectBatch, lerpStyle, type UIRect, type UIRectStyle } from 'uirect-tsl'
import { rendererProps } from '../backend.ts'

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

function Card({ rect }: { rect: UIRect }) {
  const target = useRef(0)
  const t = useRef(0)
  useFrame((_, delta) => {
    const next = t.current + (target.current - t.current) * Math.min(1, delta * 12)
    if (Math.abs(next - t.current) < 1e-4) return
    t.current = next
    rect.setStyle(lerpStyle(REST, HOVER, next))
  })
  return (
    <primitive
      object={rect}
      onPointerOver={(e: { stopPropagation(): void }) => {
        e.stopPropagation()
        target.current = 1
      }}
      onPointerOut={() => (target.current = 0)}
    />
  )
}

export function Hover() {
  const { batch, rects } = useMemo(() => {
    const b = new UIRectBatch()
    const rs: UIRect[] = []
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 3; j++) {
        const rect = b.createRect(REST)
        rect.position.set((i - 1.5) * 170, (j - 1) * 120, 0)
        rs.push(rect)
      }
    return { batch: b, rects: rs }
  }, [])
  return (
    <Canvas
      renderer={rendererProps}
      orthographic
      camera={{ position: [0, 0, 10] }}
      background="#16191d"
    >
      <primitive object={batch}>
        {rects.map((rect) => (
          <Card key={rect.id} rect={rect} />
        ))}
      </primitive>
    </Canvas>
  )
}
