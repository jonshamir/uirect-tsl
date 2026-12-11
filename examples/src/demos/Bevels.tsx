// Bevels, after UIRect's bevels.gif: five nested beveled pills in greens on #22281f, each a
// little above its parent, rocking slowly so the bevels' parallax and lighting move.
// `?orbit` swaps the rocking for orbit controls.
import { useRef, type ReactNode } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import type { Group } from 'three/webgpu'
import { UIRect, UIRectBatch } from 'uirect-tsl/react'
import { rendererProps } from '../backend.ts'
import { Orbit, orbit } from '../orbit.tsx'

const PILLS: { size: [number, number]; colour: string }[] = [
  { size: [400, 250], colour: '#2f3b2d' },
  { size: [355, 200], colour: '#36463a' },
  { size: [310, 150], colour: '#3d5543' },
  { size: [265, 100], colour: '#47664f' },
  { size: [220, 45], colour: '#5c8a70' },
]

function Pill({ depth }: { depth: number }): ReactNode {
  const pill = PILLS[depth]
  if (!pill) return null
  return (
    <UIRect
      size={pill.size}
      borderRadius={9999}
      backgroundColor={pill.colour}
      bevelWidth={6}
      bevelStrength={1}
      boxShadow={[{ color: 'rgba(0, 0, 0, 0.35)', blur: 14, offset: [0, -4, 0] }]}
      position={[0, 0, depth === 0 ? 0 : 6]}
    >
      <Pill depth={depth + 1} />
    </UIRect>
  )
}

function Rocking({ children }: { children: ReactNode }) {
  const group = useRef<Group>(null)
  useFrame(({ elapsed }) => {
    const t = elapsed * 0.6
    if (!group.current) return
    group.current.rotation.y = Math.sin(t) * 0.35
    group.current.rotation.x = Math.sin(t * 0.7 + 1) * 0.18
  })
  return <group ref={group}>{children}</group>
}

export function Bevels() {
  const scene = (
    <UIRectBatch>
      <Pill depth={0} />
    </UIRectBatch>
  )
  return (
    <>
      <p
        style={{
          position: 'absolute',
          bottom: 8,
          left: 12,
          zIndex: 1,
          margin: 0,
          color: '#9fb5a4',
        }}
      >
        Five nested pills with 6-unit bevels, lit from above (setBevelLight).{' '}
        {orbit ? <a href={location.hash}>rock</a> : <a href={`?orbit${location.hash}`}>orbit</a>}
      </p>
      <Canvas
        renderer={rendererProps}
        camera={{ position: [0, 0, 620], fov: 45, near: 1, far: 5000 }}
        background="#22281f"
      >
        {orbit ? (
          <>
            <Orbit />
            {scene}
          </>
        ) : (
          <Rocking>{scene}</Rocking>
        )}
      </Canvas>
    </>
  )
}
