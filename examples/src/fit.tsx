import { useFrame } from '@react-three/fiber'

/** Zooms an orthographic camera so a `width` × `height` area stays in view at any canvas size. */
export function FitZoom({ width, height }: { width: number; height: number }) {
  useFrame(({ camera, size }) => {
    const zoom = Math.min(size.width / width, size.height / height)
    if ('zoom' in camera && camera.zoom !== zoom) {
      camera.zoom = zoom
      camera.updateProjectionMatrix()
    }
  })
  return null
}
