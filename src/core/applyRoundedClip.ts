import type { NodeMaterial } from 'three/webgpu'
import { float, materialOpacity, positionWorld, uniform } from 'three/tsl'
import type { FloatNode, Vec3Node } from '../nodes/types.ts'
import { maskCoverage } from './clip.ts'
import { UIRectMaskTable } from './maskTable.ts'
import { maskChain, type UIRectMask } from './UIRectMask.ts'

const applied = new WeakMap<NodeMaterial, () => void>()

/**
 * Clips any `NodeMaterial` (a text mesh's, say) to `mask` and the masks around it, exactly as
 * the rects below the mask are clipped: same shape, same antialiased edge, up to four nested
 * masks. The clip follows the mask every frame.
 *
 * Multiplies `opacityNode` (or the material's opacity) by the coverage and sets `transparent`.
 * Calling it again on the same material replaces the earlier clip. Returns a function that
 * restores `opacityNode` and `transparent`. Raycasts against the mesh are not clipped.
 */
export function applyRoundedClip(material: NodeMaterial, mask: UIRectMask): () => void {
  applied.get(material)?.()
  const previous = { opacityNode: material.opacityNode, transparent: material.transparent }
  const table = new UIRectMaskTable()
  const refresh = () => {
    table.assign(maskChain(mask))
    table.refresh()
    return table.slotOf(mask)
  }
  // Filled now so the first frame is clipped; refreshed on every render after that.
  const first = uniform(refresh()).onRenderUpdate(refresh)
  const coverage = maskCoverage(table, first as unknown as FloatNode, positionWorld as Vec3Node)
  const opacity = (previous.opacityNode ?? materialOpacity) as unknown as FloatNode
  material.opacityNode = float(opacity).mul(coverage)
  material.transparent = true
  material.needsUpdate = true
  const undo = () => {
    if (applied.get(material) !== undo) return
    applied.delete(material)
    material.opacityNode = previous.opacityNode
    material.transparent = previous.transparent
    material.needsUpdate = true
  }
  applied.set(material, undo)
  return undo
}
