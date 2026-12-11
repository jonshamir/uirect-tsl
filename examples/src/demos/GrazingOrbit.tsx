// A horizontal panel seen from an auto-orbiting camera that dips to 85° incidence. Edges and
// hairlines should stay clean at grazing angles.
import { useEffect, useMemo } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { UIRectBatch, type BorderAlign } from 'uirect-tsl'
import { rendererProps } from '../backend.ts'

/** `?polar=<degrees>` freezes the camera's elevation, for inspecting one angle. */
const fixedPolar = new URLSearchParams(location.search).get('polar')

function Controls() {
  const camera = useThree((s) => s.camera)
  const renderer = useThree((s) => s.renderer)
  const controls = useMemo(() => new OrbitControls(camera, renderer.domElement), [camera, renderer])
  useEffect(() => {
    controls.autoRotate = true
    controls.autoRotateSpeed = 1.5
    controls.minPolarAngle = 0
    controls.maxPolarAngle = (85 * Math.PI) / 180
    return () => controls.dispose()
  }, [controls])
  useFrame(({ elapsed }) => {
    // Sweep elevation between overhead and 85° incidence while orbiting.
    const t = (Math.sin(elapsed * 0.3) + 1) / 2
    const degrees = fixedPolar === null ? t * 85 : Number(fixedPolar)
    const polar = (degrees * Math.PI) / 180
    const r = camera.position.length()
    const az = controls.getAzimuthalAngle()
    camera.position.set(
      r * Math.sin(polar) * Math.sin(az),
      r * Math.cos(polar),
      r * Math.sin(polar) * Math.cos(az),
    )
    controls.update()
  })
  return null
}

export function GrazingOrbit() {
  const batch = useMemo(() => {
    const b = new UIRectBatch()
    b.rotation.x = -Math.PI / 2 // lie flat, facing +Y
    b.createRect({
      size: [520, 360],
      borderRadius: 32,
      backgroundColor: '#eef0f3',
      borderWidth: 0.5,
      borderColor: '#000',
    })
    // Paint order keeps the cards over the panel without a depth offset.
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 2; j++)
        b.createRect({
          size: [140, 120],
          borderRadius: [12, 24, 12, 4],
          backgroundColor: '#3f88e0',
          borderWidth: [0.5, 2, 6][i]!,
          borderAlign: (['inside', 'middle', 'outside'] as BorderAlign[])[i]!,
          borderColor: '#ffb070',
        }).position.set((i - 1) * 160, (j - 0.5) * 150, 0)
    return b
  }, [])
  return (
    <Canvas
      renderer={rendererProps}
      camera={{ position: [0, 500, 500], fov: 45, near: 1, far: 5000 }}
      background="#2b2f36"
    >
      <Controls />
      <primitive object={batch} />
    </Canvas>
  )
}
