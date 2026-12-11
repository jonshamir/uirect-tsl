// Shadow gallery: drop shadows (blur × spread, mixed radii, a thin bar, small blur under a large
// radius) and inset shadows (spread, offset, depth). Orthographic by default, for comparison
// with the equivalent UIRect scene in Unity; `?orbit` switches to an orbiting perspective
// camera, where the inset shadows with a depth offset show their parallax.
import { useEffect, useMemo } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import type { ShadowStyle, UIRectStyle } from 'uirect-tsl'
import { UIRect, UIRectBatch } from 'uirect-tsl/react'
import { rendererProps } from '../backend.ts'

const orbit = new URLSearchParams(location.search).has('orbit')

const CELL = { w: 150, h: 130 }
const SHADOW = 'rgba(0, 0, 0, 0.45)'
const CARD = { size: [96, 72] as [number, number], borderRadius: 14, backgroundColor: '#ffffff' }

interface Item {
  label: string
  style: UIRectStyle
}

const drop = (s: ShadowStyle): ShadowStyle => ({ color: SHADOW, offset: [0, -6, 0], ...s })
const inset = (s: ShadowStyle): ShadowStyle => ({ inset: true, color: SHADOW, ...s })

const ROWS: Item[][] = [
  [0, 4, 16, 48].map((blur) => ({
    label: `blur ${blur}`,
    style: { ...CARD, boxShadow: [drop({ blur, spread: 0 })] },
  })),
  [0, 4, 16, 48].map((blur) => ({
    label: `blur ${blur}, spread 8`,
    style: { ...CARD, boxShadow: [drop({ blur, spread: 8 })] },
  })),
  [
    {
      label: 'mixed radii',
      style: { ...CARD, borderRadius: [0, 32, 0, 32], boxShadow: [drop({ blur: 12 })] },
    },
    {
      label: 'thin bar',
      style: {
        size: [120, 10],
        borderRadius: [0, 40, 0, 40],
        backgroundColor: '#ffffff',
        boxShadow: [drop({ blur: 6, offset: [0, -3, 0] })],
      },
    },
    {
      label: 'small blur, radius 40',
      style: {
        size: [96, 96],
        borderRadius: 40,
        backgroundColor: '#ffffff',
        boxShadow: [drop({ blur: 2, offset: [0, -2, 0] })],
      },
    },
    {
      label: 'two shadows',
      style: {
        ...CARD,
        boxShadow: [
          drop({ blur: 4, offset: [0, -2, 0], color: 'rgba(0, 0, 0, 0.3)' }),
          drop({ blur: 32, offset: [0, -16, 0], color: 'rgba(0, 0, 0, 0.25)' }),
        ],
      },
    },
  ],
  [
    { label: 'inset blur 8', style: { ...CARD, boxShadow: [inset({ blur: 8 })] } },
    { label: 'inset spread 6', style: { ...CARD, boxShadow: [inset({ blur: 0, spread: 6 })] } },
    {
      label: 'inset offset',
      style: { ...CARD, boxShadow: [inset({ blur: 6, offset: [4, -4, 0] })] },
    },
    {
      label: 'inset depth −12',
      style: { ...CARD, boxShadow: [inset({ blur: 4, spread: 2, offset: [0, 0, -12] })] },
    },
  ],
]

const GRID_W = 4 * CELL.w + 48
const GRID_H = ROWS.length * CELL.h + 48

function Gallery() {
  return (
    <UIRectBatch>
      <UIRect
        size={[GRID_W, GRID_H]}
        borderRadius={24}
        backgroundColor="#e4e7ec"
        position={[0, 0, -1]}
      />
      {ROWS.flatMap((row, r) =>
        row.map((item, c) => (
          <UIRect
            key={`${r}-${c}`}
            {...item.style}
            position={[(c - 1.5) * CELL.w, ((ROWS.length - 1) / 2 - r) * CELL.h + 8, 0]}
          />
        )),
      )}
    </UIRectBatch>
  )
}

function Labels() {
  return (
    <p
      style={{
        position: 'absolute',
        bottom: 8,
        left: 12,
        zIndex: 1,
        margin: 0,
        padding: '4px 8px',
        borderRadius: 6,
        background: 'rgba(0, 0, 0, 0.65)',
      }}
    >
      Rows: drop blur 0/4/16/48; with spread 8; mixed radii, thin bar, small blur under radius 40,
      two shadows; inset blur, spread, offset, depth.{' '}
      {orbit ? (
        <a href={location.pathname.replace(/\?.*/, '') + location.hash}>orthographic</a>
      ) : (
        <a href={`?orbit${location.hash}`}>orbit (parallax)</a>
      )}
    </p>
  )
}

/** Keeps the whole gallery in view at any canvas size. */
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

function Orbit() {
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

export function Shadows() {
  return (
    <>
      <Labels />
      {orbit ? (
        <Canvas
          renderer={rendererProps}
          camera={{ position: [0, 0, 720], fov: 45, near: 1, far: 5000 }}
          background="#808080"
        >
          <Orbit />
          <Gallery />
        </Canvas>
      ) : (
        <Canvas
          renderer={rendererProps}
          orthographic
          camera={{ position: [0, 0, 10] }}
          background="#808080"
        >
          <FitZoom />
          <Gallery />
        </Canvas>
      )}
    </>
  )
}
