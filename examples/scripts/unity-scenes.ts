// Converts UIRect's Unity demo scenes (Assets/Scenes/*.unity) to JSON for the `#/unity` demo.
//
//   node examples/scripts/unity-scenes.ts /path/to/UIRect
//
// Writes examples/src/unity/scenes/<Scene>.json and index.ts. Each scene is one world-space
// Canvas; layout groups are re-run here, because Unity saves driven RectTransforms zeroed.
import { readFileSync, readdirSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'
import {
  gridLayout,
  horizontalLayout,
  placeFromTopLeft,
  resolveRect,
  rotate,
  toThreePosition,
  toThreeQuaternion,
  type CurveKey,
  type GridLayoutData,
  type HorizontalLayoutData,
  type Placement,
  type Quat,
  type V2,
  type V3,
} from '../src/unity/layout.ts'
import type { RGBA, SceneNode, SceneShadow, SceneStyle, UnityScene } from '../src/unity/types.ts'

const GUID = {
  image: '43a4c8311706848cd95b1afa728176a9',
  mask: '47102842675194989b6ca9fa17ad63cb',
  grid: '8a8695521f0d02e499659fee002a26c2',
  horizontal: '30649d3a9faa99c48a7b1166b86bf2a0',
  tmp: 'f4688fdb7df04437aeb418b961361dc5',
  rotato: '3b1beb0342d0d471b91b6b786af6dfc6',
  roundedGrid: '8b916a73feb654af89afdc143646af57',
}
/** Scripts with nothing to draw: uGUI plumbing, and Test.cs (a play-mode restyle loop left on most rects). */
const IGNORED = new Set([
  '32efa467b91b0469a952a02b139e97f8', // Test.cs
  'dc42784cf147c0c48a680349fa168899', // GraphicRaycaster
  '76c392e42b5098c458856cdf6ecaaaa1', // EventSystem
  '4f231c4fb786f3946a6b90b886c48677', // StandaloneInputModule
  '0cd44c1031e13a943bb63640046fad76', // CanvasScaler
  GUID.roundedGrid, // its cells are saved in the scene
])
const ALIGN = ['middle', 'outside', 'inside'] as const // Unity's BorderAlign enum order

type Data = Record<string, any>
interface Doc {
  id: string
  type: string
  data: Data
}

/** Splits a Unity YAML file into documents keyed by fileID. fileIDs stay strings (they pass 2^53). */
function parseUnity(text: string): Map<string, Doc> {
  const docs = new Map<string, Doc>()
  const parts = text.split(/^--- !u!\d+ &(-?\d+)(?: stripped)?\s*$/m)
  for (let i = 1; i < parts.length; i += 2) {
    const id = parts[i]!
    const body = parts[i + 1]!.replace(/fileID: (-?\d+)/g, 'fileID: "$1"')
    const parsed = parse(body, { uniqueKeys: false }) as Data
    const type = Object.keys(parsed)[0]!
    docs.set(id, { id, type, data: parsed[type] ?? {} })
  }
  return docs
}

const v2 = (o: Data | undefined, d: V2 = [0, 0]): V2 => (o ? [+o.x, +o.y] : d)
const v3 = (o: Data | undefined): V3 => (o ? [+o.x, +o.y, +o.z] : [0, 0, 0])
const quat = (o: Data | undefined): Quat => (o ? [+o.x, +o.y, +o.z, +o.w] : [0, 0, 0, 1])
const rgba = (o: Data | undefined, d: RGBA = [1, 1, 1, 1]): RGBA =>
  o ? [+o.r, +o.g, +o.b, +o.a] : d
const ref = (o: Data | undefined): string => String(o?.fileID ?? '0')
const round = (v: number) => Math.round(v * 1e4) / 1e4 + 0 // + 0 turns -0 into 0
const roundAll = <T extends number[]>(a: T): T => a.map(round) as T
const isIdentityQ = (q: Quat) => q[0] === 0 && q[1] === 0 && q[2] === 0 && q[3] === 1
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const mul = (a: V3, b: V3): V3 => [a[0] * b[0], a[1] * b[1], a[2] * b[2]]

class SceneReader {
  readonly docs: Map<string, Doc>
  readonly unsupported = new Set<string>()
  readonly warnings: string[] = []
  /** fileID of an animated UIRectImage → its curves, from the scene's PlayableDirector. */
  readonly curves = new Map<string, { corner: number; keys: CurveKey[] }[]>()

  readonly name: string
  private project: string
  private guidPaths: Map<string, string>

  constructor(name: string, text: string, project: string, guidPaths: Map<string, string>) {
    this.name = name
    this.project = project
    this.guidPaths = guidPaths
    this.docs = parseUnity(text)
  }

  doc(id: string): Doc | undefined {
    return this.docs.get(id)
  }

  components(goId: string): Doc[] {
    const go = this.doc(goId)
    return ((go?.data.m_Component ?? []) as Data[])
      .map((c) => this.doc(ref(c.component)))
      .filter((d): d is Doc => !!d)
  }

  script(goId: string, guid: string): Data | undefined {
    const d = this.components(goId).find(
      (c) => c.type === 'MonoBehaviour' && c.data.m_Script?.guid === guid,
    )
    return d && +d.data.m_Enabled !== 0 ? d.data : undefined
  }

  warn(message: string) {
    this.warnings.push(message)
  }

  convert(): UnityScene {
    const camera = this.camera()
    const canvasDoc = [...this.docs.values()].find(
      (d) => d.type === 'Canvas' && +d.data.m_RenderMode === 2,
    )
    if (!canvasDoc) throw new Error(`${this.name}: no world-space canvas`)
    const goId = ref(canvasDoc.data.m_GameObject)
    const rt = this.components(goId).find((c) => c.type === 'RectTransform')!
    this.readTimeline()
    this.checkScripts()

    // The root canvas: its RectTransform's localPosition is its pivot in the world.
    const pivot = v2(rt.data.m_Pivot, [0.5, 0.5])
    const size = v2(rt.data.m_SizeDelta)
    const root = this.node(
      rt,
      { pivotPos: [0, 0], size },
      [0, 0, 0],
      1,
      v3(rt.data.m_LocalPosition),
    )
    if (!root) throw new Error(`${this.name}: canvas is inactive`)
    if (pivot[0] !== 0.5 || pivot[1] !== 0.5) this.warn('canvas pivot is not centred')
    return { name: this.name, camera, root, unsupported: [...this.unsupported] }
  }

  camera(): UnityScene['camera'] {
    const cam = [...this.docs.values()].find((d) => d.type === 'Camera' && +d.data.m_Enabled !== 0)
    if (!cam) throw new Error(`${this.name}: no camera`)
    const t = this.components(ref(cam.data.m_GameObject)).find((c) => c.type === 'Transform')!
    if (+cam.data.orthographic) this.warn('orthographic camera')
    return {
      position: roundAll(toThreePosition(v3(t.data.m_LocalPosition))),
      quaternion: roundAll(toThreeQuaternion(quat(t.data.m_LocalRotation))),
      fov: +cam.data['field of view'],
      near: +cam.data['near clip plane'],
      far: +cam.data['far clip plane'],
      background: roundAll(rgba(cam.data.m_BackGroundColor)),
    }
  }

  /** Every script on an active object that the web version knows nothing about. */
  checkScripts() {
    const known = new Set([...Object.values(GUID), ...IGNORED])
    for (const d of this.docs.values()) {
      if (d.type !== 'MonoBehaviour') continue
      const guid = d.data.m_Script?.guid
      if (!guid || known.has(guid)) continue
      const go = this.doc(ref(d.data.m_GameObject))
      if (!go) continue // a Timeline asset, for example
      const path = this.guidPaths.get(guid) ?? guid
      if (guid === '36c56370cbd154cd28053093e45d0099' || /Blur/i.test(path))
        this.unsupported.add('backdrop blur capture (no longer part of UIRect)')
      else this.warn(`unknown script ${path} on ${go.data.m_Name}`)
    }
  }

  /** PlayableDirector → Timeline asset → infinite-clip float curves on a UIRectImage's radius. */
  readTimeline() {
    for (const d of this.docs.values()) {
      if (d.type !== 'PlayableDirector' || +d.data.m_Enabled === 0) continue
      const path = this.guidPaths.get(d.data.m_PlayableAsset?.guid)
      if (!path) continue
      const timeline = parseUnity(readFileSync(join(this.project, path), 'utf8'))
      for (const binding of d.data.m_SceneBindings ?? []) {
        const track = timeline.get(ref(binding.key))
        const clip = track && timeline.get(ref(track.data.m_InfiniteClip))
        const animator = this.doc(ref(binding.value))
        if (!clip || !animator) continue
        const image = this.components(ref(animator.data.m_GameObject)).find(
          (c) => c.type === 'MonoBehaviour' && c.data.m_Script?.guid === GUID.image,
        )
        for (const curve of clip.data.m_FloatCurves ?? []) {
          const m = /^radius\.([xyzw])$/.exec(curve.attribute)
          if (!image || curve.path || !m) {
            this.warn(`animated ${curve.path}/${curve.attribute} is not ported`)
            continue
          }
          const keys = (curve.curve.m_Curve as Data[]).map(
            (k) => [+k.time, +k.value, +k.inSlope, +k.outSlope] as CurveKey,
          )
          const list = this.curves.get(image.id) ?? []
          list.push({ corner: 'xyzw'.indexOf(m[1]!), keys })
          this.curves.set(image.id, list)
        }
      }
      if (+d.data.m_WrapMode === 2)
        this.unsupported.add('the Timeline plays once in Unity; here it loops')
    }
  }

  /**
   * One RectTransform and its subtree. `placement` is where it sits in its parent's pivot
   * frame; `parentOffset` is the parent's rect centre (plus translate) in that same frame;
   * `alpha` is the inherited CanvasGroup alpha. Returns undefined for an inactive object.
   */
  node(
    rt: Doc,
    placement: Placement,
    parentOffset: V3,
    alpha: number,
    rootPosition?: V3,
  ): SceneNode | undefined {
    const goId = ref(rt.data.m_GameObject)
    const go = this.doc(goId)!.data
    if (+go.m_IsActive === 0) return undefined
    const name = String(go.m_Name)
    const { size } = placement
    const pivot = v2(rt.data.m_Pivot, [0.5, 0.5])
    const q = quat(rt.data.m_LocalRotation)
    const scale = v3(rt.data.m_LocalScale)
    const group = this.components(goId).find((c) => c.type === 'CanvasGroup' && +c.data.m_Enabled)
    if (group) alpha *= +group.data.m_Alpha

    const image = this.components(goId).find(
      (c) =>
        c.type === 'MonoBehaviour' && c.data.m_Script?.guid === GUID.image && +c.data.m_Enabled,
    )
    const translate = image ? v3(image.data.translate) : ([0, 0, 0] as V3)
    // This rect's centre, plus translate, in its own pivot frame.
    const offset: V3 = [(0.5 - pivot[0]) * size[0], (0.5 - pivot[1]) * size[1], 0]
    const centre = add(offset, translate)
    const pivotPos: V3 = rootPosition ?? [
      placement.pivotPos[0],
      placement.pivotPos[1],
      +(rt.data.m_LocalPosition?.z ?? 0),
    ]
    const position = add(sub(pivotPos, parentOffset), rotate(q, mul(scale, centre)))

    const node: SceneNode = {
      name,
      position: roundAll(toThreePosition(position)),
      size: roundAll([...size] as V2),
    }
    if (!isIdentityQ(q)) node.quaternion = roundAll(toThreeQuaternion(q))
    if (scale.some((s) => s !== 1)) node.scale = roundAll(scale)
    if (image) {
      node.style = this.style(image.data, alpha)
      const curves = this.curves.get(image.id)
      if (curves) node.radiusCurves = curves
    }

    const mask = this.script(goId, GUID.mask)
    if (mask) {
      const pad = Object.values(mask.m_Padding ?? {}).some((v) => +(v as number) !== 0)
      const soft = Object.values(mask.m_Softness ?? {}).some((v) => +(v as number) !== 0)
      if (pad) this.unsupported.add('UIRectMask padding')
      if (soft) this.unsupported.add('UIRectMask softness')
      if (image && translate.some((t) => t !== 0)) this.warn(`${name}: mask on a translated rect`)
      node.mask = image
        ? { source: true }
        : { size: node.size, borderRadius: roundAll(v3x4(mask.radius)) }
    }

    const tmp = this.script(goId, GUID.tmp)
    if (tmp) node.text = this.text(tmp, alpha)

    const rotato = this.script(goId, GUID.rotato)
    if (rotato) {
      if (offset[0] !== 0 || offset[1] !== 0) this.warn(`${name}: Rotato on an off-centre pivot`)
      node.rotato = {
        x: +rotato.xAmplitude,
        y: +rotato.yAmplitude,
        speed: +rotato.speed,
        start: roundAll(q),
      }
    }

    const children = this.children(rt, goId, size, pivot, centre, alpha)
    if (children.length) node.children = children
    return node
  }

  children(rt: Doc, goId: string, size: V2, pivot: V2, centre: V3, alpha: number): SceneNode[] {
    const kids = ((rt.data.m_Children ?? []) as Data[])
      .map((c) => this.doc(ref(c)))
      .filter((d): d is Doc => !!d && d.type === 'RectTransform')
    const active = kids.filter((k) => +this.doc(ref(k.data.m_GameObject))!.data.m_IsActive !== 0)
    const placements = new Map<Doc, Placement>()

    const grid = this.script(goId, GUID.grid)
    const horizontal = this.script(goId, GUID.horizontal)
    if (grid) {
      const g: GridLayoutData = {
        padding: padding(grid.m_Padding),
        cellSize: v2(grid.m_CellSize),
        spacing: v2(grid.m_Spacing),
        startCorner: +grid.m_StartCorner,
        startAxis: +grid.m_StartAxis,
        constraint: +grid.m_Constraint,
        constraintCount: +grid.m_ConstraintCount,
        childAlignment: +grid.m_ChildAlignment,
      }
      gridLayout(size, g, active.length).forEach(([left, top], i) => {
        const k = active[i]!
        placements.set(
          k,
          placeFromTopLeft(size, pivot, left, top, g.cellSize, v2(k.data.m_Pivot, [0.5, 0.5])),
        )
      })
    } else if (horizontal) {
      if (
        +horizontal.m_ChildControlWidth ||
        +horizontal.m_ChildControlHeight ||
        +horizontal.m_ChildForceExpandWidth ||
        +horizontal.m_ChildForceExpandHeight ||
        +horizontal.m_ChildScaleWidth ||
        +horizontal.m_ChildScaleHeight
      )
        this.warn('HorizontalLayoutGroup that controls, expands or scales its children')
      const h: HorizontalLayoutData = {
        padding: padding(horizontal.m_Padding),
        spacing: +horizontal.m_Spacing,
        childAlignment: +horizontal.m_ChildAlignment,
        reverseArrangement: !!+horizontal.m_ReverseArrangement,
      }
      const sizes = active.map((k) => v2(k.data.m_SizeDelta))
      horizontalLayout(size, h, sizes).forEach(([left, top], i) => {
        const k = active[i]!
        placements.set(
          k,
          placeFromTopLeft(size, pivot, left, top, sizes[i]!, v2(k.data.m_Pivot, [0.5, 0.5])),
        )
      })
    }

    const out: SceneNode[] = []
    for (const k of kids) {
      const placement =
        placements.get(k) ??
        resolveRect(size, pivot, {
          anchorMin: v2(k.data.m_AnchorMin),
          anchorMax: v2(k.data.m_AnchorMax),
          anchoredPosition: v2(k.data.m_AnchoredPosition),
          sizeDelta: v2(k.data.m_SizeDelta),
          pivot: v2(k.data.m_Pivot, [0.5, 0.5]),
        })
      const child = this.node(k, placement, centre, alpha)
      if (child) out.push(child)
    }
    return out
  }

  /** A UIRectImage as style props. The Graphic tint (m_Color) multiplies fill and shadows. */
  style(d: Data, alpha: number): SceneStyle {
    const tint = rgba(d.m_Color)
    const tinted = (c: RGBA): RGBA => [c[0] * tint[0], c[1] * tint[1], c[2] * tint[2], c[3]]
    const style: SceneStyle = {
      backgroundColor: roundAll(tinted(rgba(d.fillColor))),
      borderRadius: roundAll(v3x4(d.radius)),
    }
    const opacity = tint[3] * alpha
    if (opacity !== 1) style.opacity = round(opacity)
    if (+d.borderWidth > 0) {
      style.borderWidth = +d.borderWidth
      style.borderColor = roundAll(rgba(d.borderColor))
      style.borderAlign = ALIGN[+d.borderAlign] ?? 'inside'
    }
    const shadows: Data[] = [...(d.shadows ?? [])]
    // UIRectShadowMigration: the pre-list single shadow becomes the topmost entry.
    if (+d.hasShadow)
      shadows.unshift({
        isInner: 0,
        color: d.shadowColor,
        size: d.shadowSize,
        spread: d.shadowSpread,
        offset: d.shadowOffset,
      })
    const boxShadow: SceneShadow[] = []
    for (const s of shadows) {
      const offset = v3(s.offset)
      const visible = +s.size > 0 || +s.spread !== 0 || offset.some((o) => o !== 0)
      const color = rgba(s.color, [0, 0, 0, 0.5])
      if (!visible || color[3] === 0) continue
      if (+s.spread < 0) this.unsupported.add('negative shadow spread (clamped to 0)')
      const shadow: SceneShadow = {
        color: roundAll(tinted(color)),
        blur: round(+s.size),
        spread: round(+s.spread),
        offset: roundAll(toThreePosition(offset)),
      }
      if (+s.isInner) shadow.inset = true
      boxShadow.push(shadow)
    }
    if (boxShadow.length) style.boxShadow = boxShadow
    if (+d.bevelWidth > 0 && +d.bevelStrength > 0) {
      style.bevelWidth = round(+d.bevelWidth)
      style.bevelStrength = round(+d.bevelStrength)
    }
    return style
  }

  text(d: Data, alpha: number): SceneNode['text'] {
    const tint = rgba(d.m_Color)
    const font = rgba(d.m_fontColor)
    const h = +d.m_HorizontalAlignment
    const v = +d.m_VerticalAlignment
    const m = d.m_margin ?? { x: 0, y: 0, z: 0, w: 0 }
    return {
      text: String(d.m_text ?? ''),
      fontSize: +d.m_fontSize,
      color: roundAll([
        font[0] * tint[0],
        font[1] * tint[1],
        font[2] * tint[2],
        font[3] * tint[3] * alpha,
      ]),
      bold: (+d.m_fontStyle & 1) === 1,
      // TMP: 1 left, 2 centre, 4 right, 8 justified; 256 top, 512 middle, 1024 bottom.
      alignX: h === 2 ? 0.5 : h === 4 ? 1 : 0,
      alignY: v === 512 ? 0.5 : v === 1024 ? 1 : 0,
      margin: [+m.x, +m.y, +m.z, +m.w],
    }
  }
}

function v3x4(o: Data | undefined): [number, number, number, number] {
  return o ? [+o.x, +o.y, +o.z, +o.w] : [0, 0, 0, 0]
}

function padding(o: Data | undefined) {
  return {
    left: +(o?.m_Left ?? 0),
    right: +(o?.m_Right ?? 0),
    top: +(o?.m_Top ?? 0),
    bottom: +(o?.m_Bottom ?? 0),
  }
}

/** guid → project-relative path, for every .meta under Assets and Packages. */
function indexGuids(project: string): Map<string, string> {
  const out = new Map<string, string>()
  const walk = (dir: string) => {
    for (const e of readdirSync(join(project, dir), { withFileTypes: true })) {
      const rel = join(dir, e.name)
      if (e.isDirectory()) walk(rel)
      else if (e.name.endsWith('.meta')) {
        const m = /^guid: (\w+)/m.exec(readFileSync(join(project, rel), 'utf8'))
        if (m) out.set(m[1]!, rel.slice(0, -5))
      }
    }
  }
  walk('Assets')
  walk('Packages')
  return out
}

function main() {
  const project = process.argv[2]
  if (!project || !existsSync(join(project, 'Assets/Scenes'))) {
    console.error('usage: node examples/scripts/unity-scenes.ts <UIRect Unity project>')
    process.exit(1)
  }
  const out = fileURLToPath(new URL('../src/unity/scenes/', import.meta.url))
  mkdirSync(out, { recursive: true })
  const guids = indexGuids(project)
  const names: string[] = []
  const files = readdirSync(join(project, 'Assets/Scenes'))
    .filter((f) => f.endsWith('.unity'))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
  for (const file of files) {
    const name = basename(file, '.unity')
    const reader = new SceneReader(
      name,
      readFileSync(join(project, 'Assets/Scenes', file), 'utf8'),
      project,
      guids,
    )
    const scene = reader.convert()
    writeFileSync(join(out, `${name}.json`), JSON.stringify(scene) + '\n')
    names.push(name)
    const count = countRects(scene.root)
    const notes = [...scene.unsupported.map((u) => `unsupported: ${u}`), ...reader.warnings]
    console.log(`${name}: ${count} rects${notes.length ? `\n  ${notes.join('\n  ')}` : ''}`)
  }
  // Quoted keys only where needed, and short lines, as Prettier writes them.
  const key = (n: string) => (/^[A-Za-z_$][\w$]*$/.test(n) ? n : `'${n}'`)
  const index = [
    '// Generated by examples/scripts/unity-scenes.ts. Do not edit.',
    "import type { UnityScene } from '../types.ts'",
    '',
    'const load = (json: Promise<{ default: unknown }>) => json.then((m) => m.default as UnityScene)',
    '',
    'export const scenes: Record<string, () => Promise<UnityScene>> = {',
    ...names.map((n) => `  ${key(n)}: () => load(import('./${n}.json')),`),
    '}',
    '',
  ].join('\n')
  writeFileSync(join(out, 'index.ts'), index)
}

function countRects(n: SceneNode): number {
  return (n.style ? 1 : 0) + (n.children ?? []).reduce((s, c) => s + countRects(c), 0)
}

main()
