// Radius × border width × alignment grid, on a light and a dark panel. Compare against the
// equivalent UIRect sample scene in Unity.
import { useMemo } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { UIRectBatch, type BorderAlign } from 'uirect-tsl'
import { rendererProps } from '../backend.ts'

const RADII = [0, 8, 32, 9999]
const WIDTHS = [0, 1, 4, 12]
const ALIGNS: BorderAlign[] = ['inside', 'middle', 'outside']
const CELL = { w: 96, h: 80 }
const RECT: [number, number] = [64, 48]

function addPanel(batch: UIRectBatch, dark: boolean, top: number) {
  const cols = WIDTHS.length * ALIGNS.length
  const width = cols * CELL.w
  const height = RADII.length * CELL.h
  batch
    .createRect({
      size: [width + 32, height + 32],
      borderRadius: 24,
      backgroundColor: dark ? '#1f2329' : '#eef0f3',
    })
    .position.set(0, top - height / 2, 0)
  RADII.forEach((r, row) =>
    WIDTHS.forEach((w, wi) =>
      ALIGNS.forEach((align, ai) => {
        const col = wi * ALIGNS.length + ai
        batch
          .createRect({
            size: RECT,
            borderRadius: r,
            backgroundColor: '#4a90e2',
            borderWidth: w,
            borderAlign: align,
            borderColor: dark ? 'rgba(255, 255, 255, 0.8)' : 'rgba(0, 0, 0, 0.6)',
          })
          .position.set((col + 0.5) * CELL.w - width / 2, top - (row + 0.5) * CELL.h, 0)
      }),
    ),
  )
}

const GRID_W = WIDTHS.length * ALIGNS.length * CELL.w + 64
const GRID_H = 2 * (RADII.length * CELL.h + 48) + 48

/** Keeps the whole grid in view at any canvas size. */
function FitZoom() {
  useFrame(({ camera, size }) => {
    const zoom = Math.min(size.width / GRID_W, size.height / GRID_H)
    if ('zoom' in camera && camera.zoom !== zoom) {
      camera.zoom = zoom
      camera.updateProjectionMatrix()
    }
  })
  return null
}

export function StyleGrid() {
  const batch = useMemo(() => {
    const b = new UIRectBatch()
    const h = RADII.length * CELL.h
    addPanel(b, false, h + 24)
    addPanel(b, true, -24)
    return b
  }, [])
  return (
    <>
      <p style={{ position: 'absolute', bottom: 8, left: 12, zIndex: 1, margin: 0 }}>
        Rows: radius 0, 8, 32, pill. Column groups: border 0, 1, 4, 12 px; within each, align
        inside, middle, outside.
      </p>
      <Canvas
        renderer={rendererProps}
        orthographic
        camera={{ position: [0, 0, 10] }}
        background="#808080"
      >
        <FitZoom />
        <primitive object={batch} />
      </Canvas>
    </>
  )
}
