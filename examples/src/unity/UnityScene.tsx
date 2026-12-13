// UIRect's Unity demo scenes (Assets/Scenes/*.unity), converted by scripts/unity-scenes.ts and
// drawn here from JSON: one world-space canvas per scene, seen from the scene's own camera.
// Pick a scene from the list, or open #/unity/<Scene>. `?orbit` adds drag-to-orbit.
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import {
  CanvasTexture,
  MeshBasicNodeMaterial,
  SRGBColorSpace,
  type Group,
  type Object3D,
  type PerspectiveCamera,
} from 'three/webgpu'
import { UIRectMaskTable, type UIRect as CoreUIRect } from 'uirect-tsl'
import { UIRect, UIRectBatch, UIRectMask, useRoundedClip } from 'uirect-tsl/react'
import { rendererProps } from '../backend.ts'
import { Orbit, orbit } from '../orbit.tsx'
import { evaluateCurve, multiply, toThreeQuaternion, unityEuler } from './layout.ts'
import { scenes } from './scenes/index.ts'
import type { SceneNode, SceneText, UnityScene as SceneData } from './types.ts'

const NAMES = Object.keys(scenes)
/** Pause at the end of a looping Timeline before it starts again, in seconds. */
const CURVE_HOLD = 1
/** Text labels draw after every batch. */
const LABEL_ORDER = 1000

/** A run of sibling nodes; with `order`, drawn by its own batch at that render order. */
interface Chunk {
  nodes: SceneNode[]
  order?: number
}

const maskCounts = new WeakMap<SceneNode, number>()
function masksIn(n: SceneNode): number {
  let count = maskCounts.get(n)
  if (count === undefined) {
    count = (n.mask ? 1 : 0) + (n.children ?? []).reduce((sum, c) => sum + masksIn(c), 0)
    maskCounts.set(n, count)
  }
  return count
}

/**
 * A batch holds 16 masks (UIRectMaskTable.CAPACITY), and Grid2 and Grid6 have 25 and 64. Where
 * a subtree has more, its children are split into runs, each drawn by its own batch, with
 * render orders that keep the tree's paint order between the runs. (Content of an outer batch
 * that follows a split subtree in tree order would paint under it; no scene has any.)
 */
function planBatches(root: SceneNode): Map<SceneNode, Chunk[]> {
  const plan = new Map<SceneNode, Chunk[]>()
  let order = 0
  const visit = (n: SceneNode, outer: number) => {
    const kids = n.children ?? []
    const inner = outer + (n.mask ? 1 : 0)
    const room = UIRectMaskTable.CAPACITY - inner
    if (outer + masksIn(n) <= UIRectMaskTable.CAPACITY || !kids.length) {
      kids.forEach((c) => visit(c, inner))
      return
    }
    const chunks: Chunk[] = []
    let run: SceneNode[] = []
    let count = 0
    const flush = () => {
      if (run.length) chunks.push({ nodes: run, order: 0 })
      run = []
      count = 0
    }
    for (const c of kids) {
      const m = masksIn(c)
      if (m > room) {
        flush()
        chunks.push({ nodes: [c] }) // splits further down
        continue
      }
      if (count + m > room) flush()
      run.push(c)
      count += m
    }
    flush()
    plan.set(n, chunks)
    // Orders in tree order: a run before the subtrees that follow it.
    for (const chunk of chunks) {
      if (chunk.order !== undefined) chunk.order = ++order
      chunk.nodes.forEach((c) => visit(c, inner))
    }
  }
  visit(root, 0)
  return plan
}

const PlanContext = createContext<Map<SceneNode, Chunk[]>>(new Map())

function sceneFromHash(): string {
  const name = decodeURIComponent(location.hash.replace(/^#\/?unity\/?/, ''))
  return NAMES.includes(name) ? name : NAMES[0]!
}

const css = ([r, g, b]: readonly number[]) =>
  `rgb(${Math.round(r! * 255)}, ${Math.round(g! * 255)}, ${Math.round(b! * 255)})`

function SceneCamera({ camera: c }: { camera: SceneData['camera'] }) {
  const camera = useThree((s) => s.camera) as PerspectiveCamera
  useLayoutEffect(() => {
    camera.position.set(...c.position)
    camera.quaternion.set(...c.quaternion)
    camera.fov = c.fov
    camera.near = c.near
    camera.far = c.far
    camera.updateProjectionMatrix()
  }, [camera, c])
  return null
}

/** TextMeshPro text as a textured plane over the node's rect, clipped by any enclosing mask. */
function Label({ text: t, size }: { text: SceneText; size: [number, number] }) {
  const material = useMemo(() => {
    const scale = Math.min(4, 4096 / Math.max(size[0], size[1]))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(size[0] * scale))
    canvas.height = Math.max(1, Math.round(size[1] * scale))
    const g = canvas.getContext('2d')!
    g.scale(scale, scale)
    g.font = `${t.bold ? 700 : 500} ${t.fontSize}px "IBM Plex Mono", ui-monospace, monospace`
    g.fillStyle = `rgba(${t.color.slice(0, 3).map((v) => Math.round(v * 255))}, ${t.color[3]})`
    g.textBaseline = 'top'
    const [ml, mt, mr, mb] = t.margin
    const width = size[0] - ml - mr
    // Word wrap, as TMP does with wrapping on.
    const lines: string[] = []
    for (const paragraph of t.text.split('\n')) {
      let line = ''
      for (const word of paragraph.split(' ')) {
        const next = line ? `${line} ${word}` : word
        if (line && g.measureText(next).width > width) {
          lines.push(line)
          line = word
        } else line = next
      }
      lines.push(line)
    }
    const lineHeight = t.fontSize * 1.3
    const block = lines.length * lineHeight
    const top = mt + (size[1] - mt - mb - block) * t.alignY
    lines.forEach((line, i) => {
      const w = g.measureText(line).width
      g.fillText(line, ml + (width - w) * t.alignX, top + i * lineHeight + t.fontSize * 0.15)
    })
    const map = new CanvasTexture(canvas)
    map.colorSpace = SRGBColorSpace
    return new MeshBasicNodeMaterial({ map, transparent: true, depthWrite: false })
  }, [t, size])
  useEffect(() => () => (material.map?.dispose(), material.dispose()), [material])
  useRoundedClip(material)
  return (
    <mesh material={material} renderOrder={LABEL_ORDER}>
      <planeGeometry args={size} />
    </mesh>
  )
}

/** Rotato.cs: start rotation × Euler(sin(t)·x, cos(t + 0.1π)·y, 0). */
function useRotato(node: SceneNode, target: { current: Object3D | null }) {
  const r = node.rotato
  useFrame(({ elapsed }) => {
    if (!r || !target.current) return
    const t = elapsed * r.speed
    const q = multiply(r.start, unityEuler(Math.sin(t) * r.x, Math.cos(t + Math.PI * 0.1) * r.y, 0))
    target.current.quaternion.set(...toThreeQuaternion(q))
  })
}

/** The Timeline's radius curves, looped, through setStyle (no React renders). */
function useRadiusCurves(node: SceneNode, rect: { current: CoreUIRect | null }) {
  const curves = node.radiusCurves
  const end = useMemo(
    () => Math.max(0, ...(curves ?? []).flatMap((c) => c.keys.map((k) => k[0]))),
    [curves],
  )
  useFrame(({ elapsed }) => {
    if (!curves || !rect.current || !node.style) return
    const t = elapsed % (end + CURVE_HOLD)
    const radius = [...node.style.borderRadius] as [number, number, number, number]
    for (const c of curves) radius[c.corner] = evaluateCurve(c.keys, t)
    rect.current.setStyle({ borderRadius: radius })
  })
}

function Node({ node }: { node: SceneNode }): ReactNode {
  const object = useRef<Group>(null)
  const rect = useRef<CoreUIRect>(null)
  useRotato(node, node.style ? rect : object)
  useRadiusCurves(node, rect)

  const chunks = useContext(PlanContext).get(node)
  const kids = chunks
    ? chunks.map((chunk, i) =>
        chunk.order === undefined ? (
          <Node key={i} node={chunk.nodes[0]!} />
        ) : (
          <UIRectBatch key={i} renderOrder={chunk.order}>
            {chunk.nodes.map((c, j) => (
              <Node key={j} node={c} />
            ))}
          </UIRectBatch>
        ),
      )
    : node.children?.map((c, i) => <Node key={i} node={c} />)
  let content: ReactNode = kids
  if (node.mask)
    content =
      'source' in node.mask ? (
        <UIRectMask>{kids}</UIRectMask>
      ) : (
        <UIRectMask size={node.mask.size} borderRadius={node.mask.borderRadius}>
          {kids}
        </UIRectMask>
      )
  const label = node.text && <Label text={node.text} size={node.size} />
  const transform = { position: node.position, quaternion: node.quaternion, scale: node.scale }
  if (!node.style)
    return (
      <group ref={object} name={node.name} {...transform}>
        {label}
        {content}
      </group>
    )
  return (
    <UIRect ref={rect} name={node.name} size={node.size} {...node.style} {...transform}>
      {label}
      {content}
    </UIRect>
  )
}

export function UnityScene() {
  const [name, setName] = useState(sceneFromHash)
  const [scene, setScene] = useState<SceneData | null>(null)
  const plan = useMemo(() => (scene ? planBatches(scene.root) : new Map()), [scene])
  useEffect(() => {
    const onHash = () => setName(sceneFromHash())
    addEventListener('hashchange', onHash)
    return () => removeEventListener('hashchange', onHash)
  }, [])
  useEffect(() => {
    let live = true
    scenes[name]!().then((s) => live && setScene(s))
    return () => {
      live = false
    }
  }, [name])

  return (
    <>
      <div
        style={{
          position: 'absolute',
          bottom: 8,
          left: 12,
          zIndex: 1,
          display: 'flex',
          gap: 12,
          alignItems: 'center',
          padding: '4px 8px',
          borderRadius: 6,
          background: '#000a',
        }}
      >
        <select
          value={name}
          onChange={(e) => (location.hash = `#/unity/${e.target.value}`)}
          aria-label="Unity scene"
        >
          {NAMES.map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
        <span>
          UIRect's Unity scene <code>Assets/Scenes/{name}.unity</code>.
          {scene?.unsupported.length ? ` Not ported: ${scene.unsupported.join('; ')}.` : ''}{' '}
          {orbit ? (
            <a href={location.hash} style={{ color: '#9cf' }}>
              scene camera
            </a>
          ) : (
            <a href={`?orbit${location.hash}`} style={{ color: '#9cf' }}>
              orbit
            </a>
          )}
        </span>
      </div>
      {scene && scene.name === name && (
        <Canvas key={name} renderer={rendererProps} background={css(scene.camera.background)}>
          <SceneCamera camera={scene.camera} />
          {orbit && <Orbit />}
          <PlanContext.Provider value={plan}>
            <UIRectBatch>
              <Node node={scene.root} />
            </UIRectBatch>
          </PlanContext.Provider>
        </Canvas>
      )}
    </>
  )
}
