import { clamp, dot, float, int, max, min, select, vec2, vec4 } from 'three/tsl'
import { sdfPixelWidth } from '../nodes/pixelWidth.ts'
import { sdgRoundedBox } from '../nodes/sdf.ts'
import type { FloatNode, Vec2Node, Vec3Node, Vec4Node } from '../nodes/types.ts'
import type { UIRectMaskTable } from './maskTable.ts'

/** Nested masks a rect is clipped by, at most (`maskChain`'s default depth). */
export const MASK_DEPTH = 4

/**
 * Coverage of the world point `world` by the chain of masks starting at table slot
 * `firstSlot` (−1 for none): the minimum over up to four levels, each following its parent
 * slot. The levels are unrolled with no loop or branch, so the derivatives inside
 * (`sdfPixelWidth`) are taken in uniform control flow; call it before any `If`.
 *
 * Each level applies `roundedClipCoverage`'s ramp to the SDF it already has, rather than
 * calling the node, which would evaluate the SDF a second time.
 */
export function maskCoverage(
  table: UIRectMaskTable,
  firstSlot: FloatNode,
  world: Vec3Node,
): FloatNode {
  const values = table.node
  const p = vec4(world, 1)
  let slot: FloatNode = firstSlot
  let total: FloatNode = float(1)
  for (let level = 0; level < MASK_DEPTH; level++) {
    const valid = slot.greaterThanEqual(0)
    const base = int(max(slot, 0)).mul(4)
    const row0 = values.element(base) as unknown as Vec4Node
    const row1 = values.element(base.add(1)) as unknown as Vec4Node
    const info = values.element(base.add(2)) as unknown as Vec4Node // halfW, halfH, parent slot
    const radii = values.element(base.add(3)) as unknown as Vec4Node
    const local = vec2(dot(row0, p), dot(row1, p)) as Vec2Node
    const sdg = sdgRoundedBox(local, info.xy as Vec2Node, radii)
    const pw = sdfPixelWidth(local, sdg.yz as Vec2Node)
    const coverage = clamp(float(0.5).sub(sdg.x.div(max(pw, 1e-6))), 0, 1)
    total = min(total, select(valid, coverage, 1)) as FloatNode
    slot = select(valid, info.z, -1) as FloatNode
  }
  return total
}
