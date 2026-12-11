// React Three Fiber bindings. Runtime imports are React only; R3F is used for types, so the
// components run under R3F v9 and v10 alike.
export { STYLE_KEYS, diffStyle, pickStyle } from './diffStyle.ts'
export {
  UIRect,
  UIRectBatch,
  useUIRectBatch,
  type UIRectBatchProps,
  type UIRectProps,
} from './components.tsx'
export { UIRectMask, useRoundedClip, useUIRectMask, type UIRectMaskProps } from './mask.tsx'
