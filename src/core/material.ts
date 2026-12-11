import { DoubleSide, InterpolationSamplingType, MeshBasicNodeMaterial } from 'three/webgpu'
import {
  attribute,
  clamp,
  float,
  mat4,
  min,
  positionGeometry,
  select,
  varying,
  vec4,
} from 'three/tsl'
import { border } from '../nodes/border.ts'
import { linearToSrgb, over, srgbToLinear } from '../nodes/color.ts'
import { sdfPixelWidth } from '../nodes/pixelWidth.ts'
import { edgeCoverage } from '../nodes/ramp.ts'
import { sdgRoundedBox } from '../nodes/sdf.ts'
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
 * features. Fill mode only in this release; bevel, map and mask arrive in 0.2.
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

  // Vertex: grow the unit quad by the outside part of the border, then place it.
  const a0v = attribute('a0', 'vec4') as Vec4Node
  const a4v = attribute('a4', 'vec4') as Vec4Node
  const pad = a4v.x.mul(a0v.w)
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
  const a0 = flat('a0') // width, height, mode, border width
  const a1 = flat('a1') // radii tl, tr, br, bl
  const a2 = flat('a2') // fill, linear, alpha × opacity
  const a3 = flat('a3') // border colour
  const a4 = flat('a4') // border align, bevel width, bevel strength, mask index

  const half = a0.xy.mul(0.5) as Vec2Node
  const radii = clamp(a1, 0, min(half.x, half.y)) as Vec4Node
  const sdg = sdgRoundedBox(vP, half, radii)
  const dist = sdg.x as FloatNode
  const pw = sdfPixelWidth(vP, sdg.yz as Vec2Node)

  const band = border(dist, pw, a0.w as FloatNode, a4.x as FloatNode)
  // Composite border over fill in sRGB, as Unity's gamma-space UI and CSS do.
  const fill = vec4(linearToSrgb(a2.xyz as Vec3Node), a2.w) as Vec4Node
  const stroke = vec4(linearToSrgb(a3.xyz as Vec3Node), a3.w.mul(band.y)) as Vec4Node
  const composite = over(fill, stroke)

  material.colorNode = vec4(srgbToLinear(composite.xyz as Vec3Node), 1)
  // Shadow instances (modes 1 and 2) are packed from M2 on but drawn from M3; until then they
  // contribute nothing.
  const isFill = select(a0.z.equal(0), float(1), float(0))
  material.opacityNode = composite.w.mul(edgeCoverage(dist, band.x as FloatNode, pw)).mul(isFill)
  return material
}
