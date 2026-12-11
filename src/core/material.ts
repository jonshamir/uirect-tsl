import { DoubleSide, InterpolationSamplingType, MeshBasicNodeMaterial } from 'three/webgpu'
import {
  Fn,
  If,
  attribute,
  clamp,
  mat4,
  max,
  min,
  positionGeometry,
  select,
  varying,
  vec2,
  vec4,
} from 'three/tsl'
import { border } from '../nodes/border.ts'
import { linearToSrgb, over, srgbToLinear } from '../nodes/color.ts'
import { sdfPixelWidth } from '../nodes/pixelWidth.ts'
import { edgeCoverage } from '../nodes/ramp.ts'
import { sdgRoundedBox } from '../nodes/sdf.ts'
import { blurredRoundedBoxCoverage } from '../nodes/shadow.ts'
import { RectMode } from './instanceGeometry.ts'
import type { FloatNode, Vec2Node, Vec3Node, Vec4Node } from '../nodes/types.ts'

/** Optional shader features. Each combination compiles to its own cached material. */
export interface UIRectMaterialFeatures {
  bevel?: boolean
  map?: boolean
  mask?: boolean
}

const cache = new Map<string, MeshBasicNodeMaterial>()

/**
 * The material every batch draws with: reads the per-instance slots `m0..m3` and `a0..a4`
 * (see `createInstanceGeometry`) by name, so one instance serves every batch with the same
 * features. Draws fills (with borders) and drop shadows; bevel, map and mask arrive in 0.2.
 */
export function createUIRectMaterial(features: UIRectMaterialFeatures = {}): MeshBasicNodeMaterial {
  const { bevel = false, map = false, mask = false } = features
  if (bevel || map || mask) throw new Error('uirect-tsl: bevel, map and mask arrive in 0.2')
  const key = `b${+bevel}m${+map}k${+mask}`
  let material = cache.get(key)
  if (!material) {
    material = buildMaterial()
    cache.set(key, material)
  }
  return material
}

const flat = <T extends Vec4Node>(name: string): T =>
  varying(attribute(name, 'vec4'), `uirect_${name}`).setInterpolation(
    InterpolationSamplingType.FLAT,
  ) as unknown as T

function buildMaterial(): MeshBasicNodeMaterial {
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
    const out = vec4(0).toVar('uirect_out')
    If(a0.z.equal(RectMode.Fill), () => {
      const band = border(dist, pwv, a0.w as FloatNode, a4.x as FloatNode)
      // Composite border over fill in sRGB, as Unity's gamma-space UI and CSS do.
      const fill = vec4(linearToSrgb(a2.xyz as Vec3Node), a2.w) as Vec4Node
      const stroke = vec4(linearToSrgb(a3.xyz as Vec3Node), a3.w.mul(band.y)) as Vec4Node
      const composite = over(fill, stroke)
      const alpha = composite.w.mul(edgeCoverage(dist, band.x as FloatNode, pwv))
      out.assign(vec4(srgbToLinear(composite.xyz as Vec3Node), alpha))
    }).ElseIf(a0.z.equal(RectMode.DropShadow), () => {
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
    return out
  })() as Vec4Node

  material.colorNode = vec4(shade.xyz, 1)
  material.opacityNode = shade.w
  return material
}
