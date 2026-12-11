// 10,000 rects in one batch. "One" animates a single rect's colour (one 144-byte range per
// frame); "all" restyles every rect each frame (whole-buffer upload). Reads frame time and
// draw calls; the canvas adds one draw call for WebGPURenderer's output pass.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { UIRectBatch, lerpStyle, type UIRect } from 'uirect-tsl'
import { rendererProps } from '../backend.ts'

const SIDE = 100
const CELL = 8
const REST = { backgroundColor: '#4a90e2', borderRadius: 1 }
const HOT = { backgroundColor: '#ff7a3d', borderRadius: 3 }

type Mode = 'idle' | 'one' | 'all'

function Driver({
  batch,
  rects,
  mode,
  readout,
}: {
  batch: UIRectBatch
  rects: UIRect[]
  mode: Mode
  readout: React.RefObject<HTMLSpanElement | null>
}) {
  const stats = useRef({ frames: 0, time: 0, calls: 0, cpu: 0 })
  const scene = useThree((s) => s.scene)
  const renderer = useThree((s) => s.renderer)
  useEffect(() => {
    // The animation loop resets renderer.info before useFrame runs; read it after the render.
    scene.onAfterRender = () => (stats.current.calls = renderer.info.render.drawCalls)
    return () => {
      scene.onAfterRender = () => {}
    }
  }, [scene, renderer])
  useFrame(({ elapsed }, delta) => {
    const t = (Math.sin(elapsed * 3) + 1) / 2
    const start = performance.now()
    if (mode === 'one') rects[5050]!.setStyle(lerpStyle(REST, HOT, t))
    if (mode === 'all') {
      const style = lerpStyle(REST, HOT, t)
      for (const rect of rects) rect.setStyle(style)
    }
    batch.update() // the flush the render would run, timed here
    const s = stats.current
    s.cpu += performance.now() - start
    s.frames++
    s.time += delta
    if (s.time > 0.5 && readout.current) {
      const ms = ((s.time / s.frames) * 1000).toFixed(2)
      const cpu = (s.cpu / s.frames).toFixed(2)
      readout.current.textContent = `${ms} ms/frame · restyle + flush ${cpu} ms · draw calls ${s.calls} (1 batch + 1 output pass)`
      s.frames = 0
      s.time = 0
      s.cpu = 0
    }
  })
  return null
}

export function Bench() {
  const [mode, setMode] = useState<Mode>('one')
  const readout = useRef<HTMLSpanElement>(null)
  const { batch, rects } = useMemo(() => {
    const b = new UIRectBatch({ capacity: SIDE * SIDE })
    const rs: UIRect[] = []
    for (let i = 0; i < SIDE * SIDE; i++) {
      const rect = b.createRect({ size: [6, 6], ...REST })
      rect.position.set(
        ((i % SIDE) - SIDE / 2 + 0.5) * CELL,
        (Math.floor(i / SIDE) - SIDE / 2 + 0.5) * CELL,
        0,
      )
      rs.push(rect)
    }
    return { batch: b, rects: rs }
  }, [])
  return (
    <>
      <div style={{ position: 'absolute', top: 40, left: 12, zIndex: 1 }}>
        10,000 rects · animate{' '}
        {(['idle', 'one', 'all'] as Mode[]).map((m) => (
          <button key={m} onClick={() => setMode(m)} disabled={m === mode}>
            {m}
          </button>
        ))}{' '}
        <span ref={readout} />
      </div>
      <Canvas
        renderer={rendererProps}
        orthographic
        camera={{ position: [0, 0, 10], zoom: 0.8 }}
        background="#1b1e23"
      >
        <Driver batch={batch} rects={rects} mode={mode} readout={readout} />
        <primitive object={batch} />
      </Canvas>
    </>
  )
}
