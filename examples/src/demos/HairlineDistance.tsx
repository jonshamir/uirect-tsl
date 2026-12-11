// Sub-pixel borders as the camera dollies away: borders thinner than a pixel should fade
// smoothly rather than break up or shimmer.
import { useMemo, useState } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { UIRectBatch } from 'uirect-tsl'
import { rendererProps } from '../backend.ts'

const WIDTHS = [0.25, 0.5, 1, 2]

function Rig({ distance }: { distance: number }) {
  useFrame(({ camera }) => {
    camera.position.set(0, 0, 700 * distance)
    camera.lookAt(0, 0, 0)
  })
  return null
}

export function HairlineDistance() {
  const [distance, setDistance] = useState(1)
  const batch = useMemo(() => {
    const b = new UIRectBatch()
    WIDTHS.forEach((w, i) =>
      b
        .createRect({
          size: [200, 120],
          borderRadius: 16,
          backgroundColor: '#f2f2f5',
          borderWidth: w,
          borderColor: '#111',
        })
        .position.set((i - 1.5) * 220, 0, 0),
    )
    return b
  }, [])
  return (
    <>
      <label style={{ position: 'absolute', top: 40, left: 12, zIndex: 1 }}>
        Borders 0.25, 0.5, 1, 2 units · distance {distance.toFixed(1)}×{' '}
        <input
          type="range"
          min={1}
          max={50}
          step={0.1}
          value={distance}
          onChange={(e) => setDistance(Number(e.target.value))}
        />
      </label>
      <Canvas
        renderer={rendererProps}
        camera={{ fov: 50, near: 1, far: 100000 }}
        background="#3a3f47"
      >
        <Rig distance={distance} />
        <primitive object={batch} />
      </Canvas>
    </>
  )
}
