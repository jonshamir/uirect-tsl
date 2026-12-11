// Sub-pixel borders as the camera dollies away: borders thinner than a pixel should fade
// smoothly rather than break up or shimmer.
import { useMemo, useState } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { makeRectMesh } from '@test-helpers/rects.ts'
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
  const mesh = useMemo(
    () =>
      makeRectMesh(
        WIDTHS.map((w, i) => ({
          position: [(i - 1.5) * 220, 0, 0] as [number, number, number],
          size: [200, 120] as [number, number],
          radii: [16, 16, 16, 16] as const,
          fill: [0.9, 0.9, 0.92, 1] as const,
          border: { width: w, align: 0 as const, color: [0.02, 0.02, 0.02, 1] as const },
        })),
      ),
    [],
  )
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
        <primitive object={mesh} />
      </Canvas>
    </>
  )
}
