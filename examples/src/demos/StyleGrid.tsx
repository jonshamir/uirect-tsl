// Radius × border width × alignment grid, on a light and a dark panel. Compare against the
// equivalent UIRect sample scene in Unity.
import { useMemo } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { Color } from 'three/webgpu'
import { makeRectMesh, type TestRect } from '@test-helpers/rects.ts'
import { rendererProps } from '../backend.ts'

const RADII = [0, 8, 32, 9999]
const WIDTHS = [0, 1, 4, 12]
const ALIGNS = [0, 0.5, 1] as const
const CELL = { w: 96, h: 80 }
const RECT: [number, number] = [64, 48]

const linear = (hex: string, alpha = 1): [number, number, number, number] => {
  const c = new Color(hex) // three converts sRGB hex to linear working space
  return [c.r, c.g, c.b, alpha]
}

function panel(dark: boolean, top: number): TestRect[] {
  const cols = WIDTHS.length * ALIGNS.length
  const width = cols * CELL.w
  const height = RADII.length * CELL.h
  const rects: TestRect[] = [
    {
      position: [0, top - height / 2, 0],
      size: [width + 32, height + 32],
      radii: [24, 24, 24, 24],
      fill: linear(dark ? '#1f2329' : '#eef0f3'),
    },
  ]
  RADII.forEach((r, row) =>
    WIDTHS.forEach((w, wi) =>
      ALIGNS.forEach((align, ai) => {
        const col = wi * ALIGNS.length + ai
        rects.push({
          position: [(col + 0.5) * CELL.w - width / 2, top - (row + 0.5) * CELL.h, 0],
          size: RECT,
          radii: [r, r, r, r],
          fill: linear('#4a90e2'),
          border: {
            width: w,
            align,
            color: dark ? linear('#ffffff', 0.8) : linear('#000000', 0.6),
          },
        })
      }),
    ),
  )
  return rects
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
  const mesh = useMemo(() => {
    const h = RADII.length * CELL.h
    return makeRectMesh([...panel(false, h + 24), ...panel(true, -24)])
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
        <primitive object={mesh} />
      </Canvas>
    </>
  )
}
