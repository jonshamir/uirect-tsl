import { useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'

/** `?orbit` in the URL: demos that support it add orbit controls to their camera. */
export const orbit = new URLSearchParams(location.search).has('orbit')

/** Orbit controls: drag to turn the camera, within ±0.6 rad of the front view. It stays put otherwise. */
export function Orbit() {
  const camera = useThree((s) => s.camera)
  const renderer = useThree((s) => s.renderer)
  const controls = useMemo(() => new OrbitControls(camera, renderer.domElement), [camera, renderer])
  useEffect(() => {
    controls.enableDamping = true
    controls.maxPolarAngle = Math.PI / 2 + 0.6
    controls.minPolarAngle = Math.PI / 2 - 0.6
    controls.minAzimuthAngle = -0.6
    controls.maxAzimuthAngle = 0.6
    return () => controls.dispose()
  }, [controls])
  useFrame(() => controls.update())
  return null
}
