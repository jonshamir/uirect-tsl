import { useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Canvas, useFrame } from '@react-three/fiber'
import { NoToneMapping } from 'three/webgpu'
import { lerpStyle } from 'uirect-tsl'
import { UIRect, UIRectBatch } from 'uirect-tsl/react'

const REST = {
  size: [140, 44],
  borderRadius: 22,
  backgroundColor: '#3b6fd8',
  boxShadow: [{ color: 'rgba(28, 54, 110, 0.35)', blur: 10, offset: [0, -3, 0] }],
}
const HOVER = {
  size: [148, 46],
  borderRadius: 23,
  backgroundColor: '#4b80ec',
  boxShadow: [{ color: 'rgba(28, 54, 110, 0.45)', blur: 22, offset: [0, -8, 0] }],
}

const DOTS = [
  '#e5484d',
  '#f76b15',
  '#ffc53d',
  '#46a758',
  '#12a594',
  '#0090ff',
  '#6e56cf',
  '#d6409f',
]

// Hover eases through the ref: no React render per frame.
function Button({ onClick, ...props }) {
  const ref = useRef(null)
  const target = useRef(0)
  const t = useRef(0)
  useFrame((_, delta) => {
    const next = t.current + (target.current - t.current) * Math.min(1, delta * 14)
    if (Math.abs(next - t.current) < 1e-4) return
    t.current = next
    ref.current?.setStyle(lerpStyle(REST, HOVER, next))
  })
  return (
    <UIRect
      ref={ref}
      {...REST}
      {...props}
      onPointerOver={(e) => (e.stopPropagation(), (target.current = 1))}
      onPointerOut={() => (target.current = 0)}
      onClick={onClick}
    />
  )
}

function App() {
  const [count, setCount] = useState(0)
  return (
    <Canvas
      renderer={{ toneMapping: NoToneMapping }}
      orthographic
      camera={{ position: [0, 0, 10] }}
      style={{ background: '#eceff4' }}
    >
      <UIRectBatch>
        <UIRect
          size={[320, 200]}
          borderRadius={16}
          backgroundColor="#ffffff"
          borderWidth={1}
          borderColor="rgba(0, 0, 0, 0.08)"
          boxShadow={[{ color: 'rgba(15, 23, 42, 0.16)', blur: 32, offset: [0, -12, 0] }]}
        >
          {/* One dot per click: declarative props re-render cheaply. */}
          {Array.from({ length: Math.min(count, 8) }, (_, i) => (
            <UIRect
              key={i}
              size={[16, 16]}
              borderRadius={8}
              backgroundColor={DOTS[i]}
              position={[-112 + i * 32, 40, 0]}
            />
          ))}
          <Button position={[0, -40, 0]} onClick={() => setCount((c) => c + 1)} />
        </UIRect>
      </UIRectBatch>
    </Canvas>
  )
}

createRoot(document.getElementById('root')).render(<App />)
