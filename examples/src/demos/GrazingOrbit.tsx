// A horizontal panel seen from an auto-orbiting camera that dips to 85° incidence. Edges and
// hairlines should stay clean at grazing angles.
import { useEffect, useMemo } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { makeRectMesh, type TestRect } from '@test-helpers/rects.ts'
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
  const mesh = useMemo(() => {
    const rects: TestRect[] = [
      {
        size: [520, 360],
        radii: [32, 32, 32, 32],
        fill: [0.85, 0.87, 0.9, 1],
        border: { width: 0.5, align: 0, color: [0, 0, 0, 1] },
      },
    ]
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 2; j++)
        rects.push({
          position: [(i - 1) * 160, (j - 0.5) * 150, 0.01],
          size: [140, 120],
          radii: [12, 24, 12, 4],
          fill: [0.05, 0.25, 0.75, 1],
          border: {
            width: [0.5, 2, 6][i]!,
            align: ([0, 0.5, 1] as const)[i]!,
            color: [1, 0.45, 0.1, 1],
          },
        })
    const m = makeRectMesh(rects)
    m.rotation.x = -Math.PI / 2 // lie flat, facing +Y
    return m
  }, [])
  return (
    <Canvas
      renderer={rendererProps}
      camera={{ position: [0, 500, 500], fov: 45, near: 1, far: 5000 }}
      background="#2b2f36"
    >
      <Controls />
      <primitive object={mesh} />
    </Canvas>
  )
}
