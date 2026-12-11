import {
  createContext,
  useContext,
  useLayoutEffect,
  useState,
  type ReactNode,
  type Ref,
} from 'react'
import type { ThreeElement } from '@react-three/fiber'
import type { NodeMaterial, Object3D } from 'three/webgpu'
import { applyRoundedClip } from '../core/applyRoundedClip.ts'
import { UIRectMask as CoreUIRectMask } from '../core/UIRectMask.ts'
import { RectContext } from './components.tsx'

const MaskContext = createContext<CoreUIRectMask | null>(null)

/** The nearest enclosing `<UIRectMask>`'s core mask, or `null`. */
export function useUIRectMask(): CoreUIRectMask | null {
  return useContext(MaskContext)
}

type ObjectProps = Omit<ThreeElement<typeof Object3D>, 'args' | 'object' | 'ref' | 'children'>

export type UIRectMaskProps = ObjectProps & {
  /** Explicit shape in the mask's own frame. Without it, the enclosing `<UIRect>` is the shape. */
  size?: [number, number]
  /** With `size`: (tl, tr, br, bl), or one radius for all four. */
  borderRadius?: number | [number, number, number, number]
  ref?: Ref<CoreUIRectMask>
  children?: ReactNode
}

/**
 * Clips the `<UIRect>`s below it to a rounded rect, antialiased, at any rotation; nested masks
 * intersect, up to four deep. Inside a `<UIRect>` it takes that rect's shape, inset by its
 * border, and follows it as it changes. Elsewhere, give it `size` (and `borderRadius`). Other
 * materials below it clip with {@link useRoundedClip}.
 */
export function UIRectMask({ size, borderRadius, ref, children, ...rest }: UIRectMaskProps) {
  const source = useContext(RectContext)
  const [mask] = useState(() => new CoreUIRectMask())
  // Read by the batches on their next update; cheap to reassign every render.
  if (size) {
    mask.source = null
    mask.size = size
    mask.borderRadius = borderRadius ?? 0
  } else {
    mask.source = source
    mask.size = null
  }
  return (
    <MaskContext.Provider value={mask}>
      <primitive object={mask} ref={ref} {...rest}>
        {children}
      </primitive>
    </MaskContext.Provider>
  )
}

/**
 * Clips `material` to the nearest enclosing `<UIRectMask>` (see `applyRoundedClip`) while the
 * calling component is mounted. Does nothing outside a mask or without a material.
 */
export function useRoundedClip(material: NodeMaterial | null | undefined): void {
  const mask = useContext(MaskContext)
  useLayoutEffect(() => {
    if (!material || !mask) return
    return applyRoundedClip(material, mask)
  }, [material, mask])
}
