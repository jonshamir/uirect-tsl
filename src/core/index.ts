// uirect-tsl: batch, rect object, material factory and style helpers.
export {
  FLOATS_PER_INSTANCE,
  MATRIX_SLOTS,
  RectMode,
  STYLE_SLOTS,
  createInstanceGeometry,
  writeInstance,
  type InstanceRecord,
  type MatrixSlot,
  type StyleSlot,
  type Vec4,
} from './instanceGeometry.ts'
export { createUIRectMaterial, type UIRectMaterialFeatures } from './material.ts'
export { UIRectBatch, type UIRectBatchOptions } from './UIRectBatch.ts'
export { UIRect } from './UIRect.ts'
export {
  ALIGN_VALUE,
  DEFAULT_SHADOW,
  DEFAULT_STYLE,
  hasBevel,
  isShadowVisible,
  mergeStyle,
  resolveStyle,
  type BorderAlign,
  type ResolvedShadow,
  type ResolvedStyle,
  type ShadowStyle,
  type UIRectStyle,
} from './style.ts'
export { lerpStyle } from './lerp.ts'
export { bevelLight, bevelLightInWorld, setBevelLight, type BevelLightSpace } from './bevelLight.ts'
export { parseColor, type ColorInput, type RGBA } from './colorInput.ts'
export { UIRectMask, type UIRectMaskOptions } from './UIRectMask.ts'
export { UIRectMaskTable } from './maskTable.ts'
export { applyRoundedClip } from './applyRoundedClip.ts'
