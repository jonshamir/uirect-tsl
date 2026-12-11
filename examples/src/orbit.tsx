import { useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'

/** `?orbit` in the URL: demos that support it swap in a camera that swings left and right. */
export const orbit = new URLSearchParams(location.search).has('orbit')

/** Orbit controls that auto-rotate, bouncing between ±0.6 rad of azimuth. */
export function Orbit() {
  const camera = useThree((s) => s.camera)
  const renderer = useThree((s) => s.renderer)
  const controls = useMemo(() => new OrbitControls(camera, renderer.domElement), [camera, renderer])
  useEffect(() => {
    controls.autoRotate = true
    controls.autoRotateSpeed = 2
    controls.maxPolarAngle = Math.PI / 2 + 0.6
    controls.minPolarAngle = Math.PI / 2 - 0.6
    controls.minAzimuthAngle = -0.6
    controls.maxAzimuthAngle = 0.6
    return () => controls.dispose()
  }, [controls])
  useFrame(() => {
    // Bounce between the azimuth limits.
    const a = controls.getAzimuthalAngle()
    if (Math.abs(a) >= 0.59) controls.autoRotateSpeed = a > 0 ? 2 : -2
    controls.update()
  })
  return null
}
