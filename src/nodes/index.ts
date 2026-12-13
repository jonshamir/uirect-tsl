// uirect-tsl/nodes: pure TSL functions with no scene objects, reusable from any NodeMaterial.
// All lengths are in the caller's local units; pixel widths are in the same units.
export { edgeCoverage, smoothRamp } from './ramp.ts'
export type { FloatNode, Vec2Node, Vec3Node, Vec4Node } from './types.ts'
export { sdgRoundedBox } from './sdf.ts'
export { border } from './border.ts'
export { linearToSrgb, over, srgbToLinear } from './color.ts'
export { sdfPixelWidth } from './pixelWidth.ts'
export { blurredRoundedBoxCoverage, erf, roundedBoxShadow } from './shadow.ts'
export { roundedClipCoverage } from './clip.ts'
export {
  BEVEL_REFINE_STEPS,
  BEVEL_SEARCH_STEPS,
  bevel,
  bevelHeight,
  bevelParallax,
} from './bevel.ts'
