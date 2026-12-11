// Port of UIRect's SphereMenu sample (Samples~/SphereMenu.unity, SphereMenu.cs,
// SphereMenuItem.cs): 42 round items on an icosphere. Drag to spin it with inertia; hover draws
// a white border; pressing pushes an item in; a click sends a shrink ripple outward from it,
// which grows back two seconds later.
//
// Unlike the Unity sample, items sit at different depths in one batch, and a batch paints in
// its own order (per-frame depth sorting is planned for M7), so the demo sorts them by camera
// distance each frame through zIndex.
import { useEffect, useMemo, useRef } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Group, Quaternion, Vector2, Vector3, type Object3D } from 'three/webgpu'
import type { UIRect as CoreUIRect } from 'uirect-tsl'
import { UIRect, UIRectBatch } from 'uirect-tsl/react'
import { rendererProps } from '../backend.ts'

// SphereMenu.cs defaults as set in the sample scene.
const RADIUS = 200
const SUBDIVISIONS = 1
const ROTATION_SPEED = 0.03 // degrees per pixel per frame, before conversion to velocity
const DRAG = 5
const VELOCITY_SMOOTHING = 0.2
const PALETTE = [
  '#4B3329',
  '#3A2E36',
  '#A56A6B',
  '#5B2C38',
  '#6E4A53',
  '#4A3669',
  '#BC5C46',
  '#7C5F7C',
]
// Click scale wave.
const SCALE_DOWN = 0.6
const SCALE_DURATION = 0.2
const STAGGER_PER_UNIT = 0.0015
const SCALE_HOLD = 2
// SphereMenuItem.cs.
const HOVER_BORDER = 4
const HOVER_DURATION = 0.1
const PUSH_DEPTH = 10
const PUSH_DURATION = 0.06
// MenuItem.prefab: 50 × 50, radius 118.8 (clamped: a circle), border outside.
const ITEM_SIZE = 50

/** Icosphere vertices, as SphereMenu.GenerateIcosphereVertices builds them. */
function icosphere(subdivisions: number): Vector3[] {
  const t = (1 + Math.sqrt(5)) / 2
  const v = [
    [-1, t, 0],
    [1, t, 0],
    [-1, -t, 0],
    [1, -t, 0],
    [0, -1, t],
    [0, 1, t],
    [0, -1, -t],
    [0, 1, -t],
    [t, 0, -1],
    [t, 0, 1],
    [-t, 0, -1],
    [-t, 0, 1],
  ].map(([x, y, z]) => new Vector3(x, y, z).normalize())
  let faces = [
    [0, 11, 5],
    [0, 5, 1],
    [0, 1, 7],
    [0, 7, 10],
    [0, 10, 11],
    [1, 5, 9],
    [5, 11, 4],
    [11, 10, 2],
    [10, 7, 6],
    [7, 1, 8],
    [3, 9, 4],
    [3, 4, 2],
    [3, 2, 6],
    [3, 6, 8],
    [3, 8, 9],
    [4, 9, 5],
    [2, 4, 11],
    [6, 2, 10],
    [8, 6, 7],
    [9, 8, 1],
  ]
  for (let s = 0; s < subdivisions; s++) {
    const cache = new Map<string, number>()
    const mid = (a: number, b: number) => {
      const key = a < b ? `${a},${b}` : `${b},${a}`
      let i = cache.get(key)
      if (i === undefined) {
        i = v.length
        v.push(v[a]!.clone().add(v[b]!).multiplyScalar(0.5).normalize())
        cache.set(key, i)
      }
      return i
    }
    faces = faces.flatMap(([a, b, c]) => {
      const ab = mid(a!, b!)
      const bc = mid(b!, c!)
      const ca = mid(c!, a!)
      return [
        [a!, ab, ca],
        [b!, bc, ab],
        [c!, ca, bc],
        [ab, bc, ca],
      ]
    })
  }
  return v
}

const smoothstep = (t: number) => t * t * (3 - 2 * t)

/** A tween from the value at its start to `to`, like SphereMenu.ScaleTo / AnimateTo. */
class Tween {
  from = 0
  to: number
  start = -Infinity
  constructor(
    public value: number,
    public duration: number,
  ) {
    this.to = value
  }
  set(to: number, now: number) {
    this.from = this.value
    this.to = to
    this.start = now
  }
  update(now: number): boolean {
    if (this.value === this.to) return false
    const t = Math.min(1, (now - this.start) / this.duration)
    this.value = this.from + (this.to - this.from) * smoothstep(t)
    return true
  }
}

interface ItemState {
  rect: CoreUIRect | null
  anchor: Group
  border: Tween
  push: Tween
  scale: Tween
  /** Scheduled scale changes from a click ripple: [time, target]. */
  wave: [number, number][]
}

const _world = new Vector3()
const _normal = new Vector3()
const _toCamera = new Vector3()

function facesCamera(item: ItemState, camera: Object3D): boolean {
  item.anchor.getWorldPosition(_world)
  _normal.set(0, 0, 1).applyQuaternion(item.anchor.getWorldQuaternion(new Quaternion()))
  return _toCamera.copy(camera.position).sub(_world).dot(_normal) > 0
}

function Menu() {
  const container = useRef<Group>(null)
  const camera = useThree((s) => s.camera)
  const renderer = useThree((s) => s.renderer) as unknown as { domElement: HTMLElement }
  const vertices = useMemo(() => icosphere(SUBDIVISIONS), [])
  const items = useMemo<ItemState[]>(
    () =>
      vertices.map(() => ({
        rect: null,
        anchor: new Group(),
        border: new Tween(0, HOVER_DURATION),
        push: new Tween(0, PUSH_DURATION),
        scale: new Tween(1, SCALE_DURATION),
        wave: [],
      })),
    [vertices],
  )
  const colours = useMemo(
    () => vertices.map(() => PALETTE[Math.floor(Math.random() * PALETTE.length)]!),
    [vertices],
  )
  const drag = useRef({ active: false, moved: 0, last: new Vector2(), velocity: new Vector2() })

  const onItemClick = (clicked: number) => {
    const now = performance.now() / 1000
    const origin = vertices[clicked]!.clone().multiplyScalar(RADIUS)
    items.forEach((item, i) => {
      const ripple =
        vertices[i]!.clone().multiplyScalar(RADIUS).distanceTo(origin) * STAGGER_PER_UNIT
      item.wave = [
        [now + ripple, SCALE_DOWN],
        [now + SCALE_HOLD + ripple, 1],
      ]
    })
  }

  useFrame((_, delta) => {
    const now = performance.now() / 1000
    const d = drag.current
    // Always decay; while dragging the pointer handler refreshes the velocity.
    d.velocity.multiplyScalar(Math.exp(-DRAG * delta))
    if (container.current && d.velocity.lengthSq() > 0.001) {
      const rx = ((d.velocity.x * delta) / 180) * Math.PI
      const ry = ((d.velocity.y * delta) / 180) * Math.PI
      container.current.rotateOnWorldAxis(new Vector3(1, 0, 0), rx)
      container.current.rotateOnWorldAxis(new Vector3(0, 1, 0), ry)
      container.current.updateMatrixWorld()
    }
    items.forEach((item) => {
      while (item.wave.length && item.wave[0]![0] <= now) item.scale.set(item.wave.shift()![1], now)
      if (item.scale.update(now)) item.anchor.scale.setScalar(item.scale.value)
      if (item.push.update(now) && item.rect) item.rect.position.z = -item.push.value
      if (item.border.update(now)) item.rect?.setStyle({ borderWidth: item.border.value })
      // Depth sort: farther items paint first.
      item.anchor.getWorldPosition(_world)
      const zIndex = -Math.round(_world.distanceTo(camera.position) * 10)
      if (item.rect && item.rect.style.zIndex !== zIndex) item.rect.setStyle({ zIndex })
    })
  })

  const pointer = {
    onPointerDown: (e: PointerEvent) => {
      const d = drag.current
      d.active = true
      d.moved = 0
      d.velocity.set(0, 0)
      d.last.set(e.clientX, e.clientY)
    },
    onPointerMove: (e: PointerEvent, delta: number) => {
      const d = drag.current
      if (!d.active) return
      const dx = e.clientX - d.last.x
      const dy = e.clientY - d.last.y
      d.last.set(e.clientX, e.clientY)
      d.moved += Math.abs(dx) + Math.abs(dy)
      // Unity: (delta.y, −delta.x) · speed with screen y up; DOM y points down.
      const frame = new Vector2(-dy, -dx).multiplyScalar(ROTATION_SPEED / Math.max(delta, 1 / 240))
      d.velocity.lerp(frame, VELOCITY_SMOOTHING)
    },
    onPointerUp: () => (drag.current.active = false),
  }

  // Drag anywhere on the canvas, as the Unity sample's drag handler on the menu's canvas.
  useEffect(() => {
    let lastTime = performance.now()
    const el = renderer.domElement
    const down = (e: PointerEvent) => pointer.onPointerDown(e)
    const move = (e: PointerEvent) => {
      const t = performance.now()
      pointer.onPointerMove(e, (t - lastTime) / 1000)
      lastTime = t
    }
    const up = () => pointer.onPointerUp()
    el.addEventListener('pointerdown', down)
    addEventListener('pointermove', move)
    addEventListener('pointerup', up)
    return () => {
      el.removeEventListener('pointerdown', down)
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', up)
    }
    // The handlers only touch refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [renderer])

  return (
    <group ref={container}>
      {vertices.map((v, i) => {
        const item = items[i]!
        const position = v.clone().multiplyScalar(RADIUS)
        return (
          <primitive
            key={i}
            object={item.anchor}
            position={position}
            // Face outward: +z along the normal, as LookRotation(outwardNormal, up).
            quaternion={new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), v)}
          >
            <UIRect
              ref={(rect: CoreUIRect | null) => {
                item.rect = rect
              }}
              size={[ITEM_SIZE, ITEM_SIZE]}
              borderRadius={ITEM_SIZE / 2}
              backgroundColor={colours[i]}
              borderAlign="outside"
              borderColor="#ffffff"
              onPointerOver={(e) => {
                // Only camera-facing items take hover, as the sample's UpdateItemHoverFacing.
                if (!facesCamera(item, camera)) return
                e.stopPropagation()
                item.border.set(HOVER_BORDER, performance.now() / 1000)
                document.body.style.cursor = 'pointer'
              }}
              onPointerOut={() => {
                item.border.set(0, performance.now() / 1000)
                item.push.set(0, performance.now() / 1000)
                document.body.style.cursor = ''
              }}
              onPointerDown={(e) => {
                if (!facesCamera(item, camera)) return
                e.stopPropagation()
                item.push.set(PUSH_DEPTH, performance.now() / 1000)
              }}
              onPointerUp={() => item.push.set(0, performance.now() / 1000)}
              onClick={(e) => {
                if (!facesCamera(item, camera) || drag.current.moved > 6) return
                e.stopPropagation()
                onItemClick(i)
              }}
            />
          </primitive>
        )
      })}
    </group>
  )
}

export function SphereMenu() {
  return (
    <>
      <p
        style={{
          position: 'absolute',
          bottom: 8,
          left: 12,
          zIndex: 1,
          margin: 0,
          color: '#4b3329',
        }}
      >
        Drag to spin; hover an item for its border; click for the ripple. Port of UIRect's
        SphereMenu sample.
      </p>
      <Canvas
        renderer={rendererProps}
        camera={{ position: [0, 0, 760], fov: 40, near: 1, far: 5000 }}
        background="#efe6dc"
      >
        <UIRectBatch>
          <Menu />
        </UIRectBatch>
      </Canvas>
    </>
  )
}
