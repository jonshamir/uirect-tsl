import {
  DoubleSide,
  InterpolationSamplingType,
  MeshBasicNodeMaterial,
  type Texture,
} from 'three/webgpu'
import {
  Fn,
  If,
  attribute,
  cameraProjectionMatrix,
  clamp,
  dot,
  float,
  mat4,
  max,
  min,
  mix,
  modelViewMatrix,
  modelWorldMatrix,
  normalize,
  positionGeometry,
  select,
  texture,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { border } from '../nodes/border.ts'
import { linearToSrgb, over, srgbToLinear } from '../nodes/color.ts'
import { sdfPixelWidth } from '../nodes/pixelWidth.ts'
import { edgeCoverage } from '../nodes/ramp.ts'
import { sdgRoundedBox } from '../nodes/sdf.ts'
import { blurredRoundedBoxCoverage } from '../nodes/shadow.ts'
import { bevel as bevelNode } from '../nodes/bevel.ts'
import { bevelLight, bevelLightInWorld } from './bevelLight.ts'
import { RectMode } from './instanceGeometry.ts'
import type { FloatNode, Vec2Node, Vec3Node, Vec4Node } from '../nodes/types.ts'
import { maskCoverage } from './clip.ts'
import type { UIRectMaskTable } from './maskTable.ts'

/** Optional shader features. Each combination compiles to its own cached material. */
export interface UIRectMaterialFeatures {
  /** Shade fills with their bevel (`a4.y`, `a4.z`), lit by {@link bevelLight}. */
  bevel?: boolean
  /** Sample this texture in fills packed as `TexturedFill` (one material per texture). */
  map?: Texture
  /** Clip each instance by the mask chain at its `a4.w` slot in this table (one material per table). */
  mask?: UIRectMaskTable
}

/** Stands for "no mask table" and "no texture" in the cache's weak maps. */
const NONE = {}
/**
 * texture → mask table → bevel → material: each combination is built once. Disposing a texture
 * disposes and forgets its materials (they hold the texture through the renderer's caches).
 */
const cache = new WeakMap<object, WeakMap<object, Map<boolean, MeshBasicNodeMaterial>>>()
const ofTexture = new WeakMap<Texture, MeshBasicNodeMaterial[]>()

function forgetTexture(this: Texture): void {
  this.removeEventListener('dispose', forgetTexture)
  cache.delete(this)
  for (const material of ofTexture.get(this) ?? []) material.dispose()
  ofTexture.delete(this)
}

/**
 * The material every batch draws with: reads the per-instance slots `m0..m3` and `a0..a4`
 * (see `createInstanceGeometry`) by name, so one instance serves every batch with the same
 * features. Draws fills (with borders), drop shadows and inset shadows. With `mask`, each
 * instance is also clipped by its mask chain in that table; batches set this themselves.
 * Bevel and map arrive in 0.2.
 */
export function createUIRectMaterial(features: UIRectMaterialFeatures = {}): MeshBasicNodeMaterial {
  const { bevel = false, map, mask } = features
  let byMask = cache.get(map ?? NONE)
  if (!byMask) {
    cache.set(map ?? NONE, (byMask = new WeakMap()))
    map?.addEventListener('dispose', forgetTexture)
  }
  let byBevel = byMask.get(mask ?? NONE)
  if (!byBevel) byMask.set(mask ?? NONE, (byBevel = new Map()))
  let material = byBevel.get(bevel)
  if (!material) {
    byBevel.set(bevel, (material = buildMaterial({ table: mask, bevel, map })))
    if (map) {
      const list = ofTexture.get(map) ?? []
      list.push(material)
      ofTexture.set(map, list)
    }
  }
  return material
}

/** Column `i` of a mat4 node (`.element()` exists at runtime but @types/three omits it). */
const columnOf = (m: unknown, i: number) => (m as { element(index: number): Vec4Node }).element(i)

const flat = <T extends Vec4Node>(name: string): T =>
  varying(attribute(name, 'vec4'), `uirect_${name}`).setInterpolation(
    InterpolationSamplingType.FLAT,
  ) as unknown as T

interface BuildOptions {
  table?: UIRectMaskTable | undefined
  bevel: boolean
  map?: Texture | undefined
}

function buildMaterial({ table, bevel, map }: BuildOptions): MeshBasicNodeMaterial {
  const material = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: DoubleSide,
  })
  material.toneMapped = false
  // three draws transparent double-sided materials twice (back faces, then front faces). A
  // flat quad shows one side at a time, so one pass draws the same image at half the cost.
  material.forceSinglePass = true

  // Vertex: grow the unit quad by what draws outside the rect, then place it. A fill grows by
  // the outside part of its border; a drop shadow by its ±3σ blur reach (σ = blur / 2) plus
  // spread; an inset shadow stays inside.
  const a0v = attribute('a0', 'vec4') as Vec4Node
  const a3v = attribute('a3', 'vec4') as Vec4Node
  const a4v = attribute('a4', 'vec4') as Vec4Node
  const pad = select(
    a0v.z.equal(RectMode.DropShadow),
    max(a0v.w.mul(1.5).add(a3v.x), 0),
    a4v.x.mul(a0v.w),
  )
  const p = positionGeometry.xy.mul(a0v.xy.add(pad.mul(2))) as Vec2Node
  const matrix = mat4(
    attribute('m0', 'vec4'),
    attribute('m1', 'vec4'),
    attribute('m2', 'vec4'),
    attribute('m3', 'vec4'),
  )
  material.positionNode = matrix.mul(vec4(p, 0, 1)).xyz
  const vWorld = table
    ? (varying(modelWorldMatrix.mul(matrix.mul(vec4(p, 0, 1))).xyz, 'uirect_world') as Vec3Node)
    : null

  // Vertex-to-camera vector in rect-local units, for the inset shadow's depth parallax.
  // Built in view space: toward the eye for a perspective camera, along +z for an orthographic
  // one (P[3][3] is 1 for orthographic, 0 for perspective). Mapped to the rect's frame by
  // projecting on the columns of modelView · instance, which needs no inverse for rotation and
  // scale (shear is ignored).
  const toView = modelViewMatrix.mul(matrix)
  const positionView = toView.mul(vec4(p, 0, 1)).xyz
  const orthographic = columnOf(cameraProjectionMatrix, 3).w
  const eye = mix(positionView.negate(), vec3(0, 0, 1), orthographic)
  const column = (i: number) => columnOf(toView, i).xyz
  const toLocal = (i: number) => dot(eye, column(i)).div(max(dot(column(i), column(i)), 1e-30))
  const vView = varying(vec3(toLocal(0), toLocal(1), toLocal(2)), 'uirect_view') as Vec3Node

  // The bevel light in the rect's frame: a world direction projected on the columns of
  // modelWorld · instance, as the view vector is, or taken as it is when read in the rect's frame.
  let vLight: Vec3Node | null = null
  if (bevel) {
    const toWorld = modelWorldMatrix.mul(matrix)
    const worldColumn = (i: number) => columnOf(toWorld, i).xyz
    const lightLocal = (i: number) =>
      dot(bevelLight, worldColumn(i)).div(max(dot(worldColumn(i), worldColumn(i)), 1e-30))
    const fromWorld = vec3(lightLocal(0), lightLocal(1), lightLocal(2))
    vLight = varying(
      select(bevelLightInWorld.greaterThan(0.5), fromWorld, bevelLight),
      'uirect_light',
    ) as Vec3Node
  }

  // Fragment. Style slots arrive flat; derivatives are taken before any branch.
  const vP = varying(p, 'uirect_p') as Vec2Node
  const a0 = flat('a0') // width, height, mode, effect (border width or blur)
  const a1 = flat('a1') // radii tl, tr, br, bl
  const a2 = flat('a2') // fill or shadow colour, linear, alpha × opacity
  const a3 = flat('a3') // border colour; drop shadow: spread; inset: offset xyz, spread
  const a4 = flat('a4') // border align, bevel width, bevel strength, mask index

  const half = a0.xy.mul(0.5) as Vec2Node
  const radii = clamp(a1, 0, min(half.x, half.y)) as Vec4Node
  const sdg = sdgRoundedBox(vP, half, radii)
  const dist = sdg.x as FloatNode
  const pw = sdfPixelWidth(vP, sdg.yz as Vec2Node)

  const shade = Fn(() => {
    // Hoisted above the branches: derivatives must not be taken in non-uniform control flow.
    const pwv = pw.toVar('uirect_pw')
    const clip =
      table && vWorld ? maskCoverage(table, a4.w as FloatNode, vWorld).toVar('uirect_clip') : null
    // Rect UV (+y up, as three's flipY images); beyond 0..1 under an outside border. Sampled
    // here, before the branch, for its implicit derivatives.
    const uv = vP.div(max(a0.xy, vec2(1e-6))).add(0.5)
    const texel = map ? (texture(map, uv) as unknown as Vec4Node).toVar('uirect_texel') : null
    const out = vec4(0).toVar('uirect_out')
    If(a0.z.equal(RectMode.Fill).or(a0.z.equal(RectMode.TexturedFill)), () => {
      const band = border(dist, pwv, a0.w as FloatNode, a4.x as FloatNode)
      // The texture, tinted, inside the rect only: an outside border band shows the tint.
      const inside = uv.x
        .greaterThanEqual(0)
        .and(uv.x.lessThanEqual(1))
        .and(uv.y.greaterThanEqual(0))
        .and(uv.y.lessThanEqual(1))
      const tint = texel
        ? (a2.mul(
            select(a0.z.equal(RectMode.TexturedFill).and(inside), texel, vec4(1)),
          ) as Vec4Node)
        : a2
      // Composite border over fill in sRGB, as Unity's gamma-space UI and CSS do.
      const fill = vec4(linearToSrgb(tint.xyz as Vec3Node), tint.w) as Vec4Node
      const stroke = vec4(linearToSrgb(a3.xyz as Vec3Node), a3.w.mul(band.y)) as Vec4Node
      const composite = over(fill, stroke)
      const alpha = composite.w.mul(edgeCoverage(dist, band.x as FloatNode, pwv))
      // The bevel shades the composite while it is still sRGB, as Unity does.
      const rgb = vLight
        ? bevelNode(
            composite.xyz as Vec3Node,
            vP,
            half,
            radii,
            band.x as FloatNode,
            a4.y as FloatNode,
            a4.z as FloatNode,
            normalize(vView) as Vec3Node,
            normalize(vLight) as Vec3Node,
          )
        : (composite.xyz as Vec3Node)
      out.assign(vec4(srgbToLinear(rgb), alpha))
    })
      .ElseIf(a0.z.equal(RectMode.DropShadow), () => {
        // The rect moved by the offset (in the matrix) and grown by CSS spread. As in UIRect,
        // the box shrinks by a pixel so a hard shadow hides under the fill's antialiased edge,
        // and σ never drops below a third of a pixel.
        const sigma = max(a0.w.mul(0.5), pwv.div(3)) as FloatNode
        const grow = a3.x.sub(pwv)
        const box = max(half.add(grow), vec2(0)) as Vec2Node
        const boxRadii = clamp(radii.add(grow), 0, min(box.x, box.y)) as Vec4Node
        const coverage = blurredRoundedBoxCoverage(vP, box, sigma, boxRadii)
        out.assign(vec4(a2.xyz, a2.w.mul(coverage)))
      })
      .Else(() => {
        // Inset: the rect shrunk by spread and moved by the offset, plus parallax for its depth
        // offset (negative z is behind the surface). Shadow is drawn where that box does not
        // cover, inside the rect only.
        const spread = a3.w
        const sigma = max(a0.w.mul(0.5), pwv.div(3)) as FloatNode
        const innerHalf = half.sub(spread) as Vec2Node
        const innerRadii = clamp(
          radii.sub(spread),
          0,
          max(min(innerHalf.x, innerHalf.y), 0),
        ) as Vec4Node
        const view = normalize(vView)
        // Push z off zero on its own side, so an edge-on view stays finite and a view from
        // behind mirrors the parallax instead of flipping through infinity.
        const zSafe = select(view.z.greaterThanEqual(0), max(view.z, 1e-4), min(view.z, -1e-4))
        const parallax = view.xy.negate().div(zSafe).mul(a3.z)
        const q = vP.sub(a3.xy).sub(parallax) as Vec2Node
        const coverage = blurredRoundedBoxCoverage(q, innerHalf, sigma, innerRadii)
        const inside = edgeCoverage(dist, float(0), pwv)
        out.assign(vec4(a2.xyz, a2.w.mul(coverage.oneMinus()).mul(inside)))
      })
    return clip ? vec4(out.xyz, out.w.mul(clip)) : out
  })() as Vec4Node

  material.colorNode = vec4(shade.xyz, 1)
  material.opacityNode = shade.w
  return material
}
