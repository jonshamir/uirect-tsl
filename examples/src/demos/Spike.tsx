import { useMemo } from 'react'
import { Canvas } from '@react-three/fiber'
import { makeGridScene, GRID } from '@test-helpers/grid.ts'
import { createSpikeMaterial } from '../../../tests/gpu/spike/spikeMaterial.ts'
import { rendererProps } from '../backend.ts'

export function Spike() {
  const half = GRID.size / 2
  const mesh = useMemo(() => {
    const m = makeGridScene(createSpikeMaterial()).mesh
    m.position.set(-half, -half, 0)
    return m
  }, [half])
  return (
    <Canvas
      renderer={rendererProps}
      orthographic
      camera={{ position: [0, 0, 10], zoom: 2 }}
      background="#000"
    >
      <primitive object={mesh} />
    </Canvas>
  )
}
