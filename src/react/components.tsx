import {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from 'react'
import type { ThreeElement } from '@react-three/fiber'
import type { Object3D, Texture } from 'three/webgpu'
import { UIRect as CoreUIRect } from '../core/UIRect.ts'
import { UIRectBatch as CoreUIRectBatch, type UIRectBatchOptions } from '../core/UIRectBatch.ts'
import type { UIRectStyle } from '../core/style.ts'
import { diffStyle, pickStyle } from './diffStyle.ts'

const BatchContext = createContext<CoreUIRectBatch | null>(null)
/** The enclosing batch's texture, as rendered (the batch's own `map` updates in an effect). */
const MapContext = createContext<Texture | null>(null)

/** @internal The nearest enclosing `<UIRect>`'s core rect: a `<UIRectMask>`'s default source. */
export const RectContext = createContext<CoreUIRect | null>(null)

/** The batch that `<UIRect>`s below this point register with, or `null` outside any batch. */
export function useUIRectBatch(): CoreUIRectBatch | null {
  return useContext(BatchContext)
}

/** Object3D props as R3F types them (transforms, `visible`, events, `name`, `userData`, ...). */
type ObjectProps = Omit<ThreeElement<typeof Object3D>, 'args' | 'object' | 'ref' | 'children'>

export type UIRectBatchProps = UIRectBatchOptions &
  ObjectProps & {
    ref?: Ref<CoreUIRectBatch>
    children?: ReactNode
  }

/**
 * Draws every `<UIRect>` below it in one call. Renders a core `UIRectBatch` (an Object3D), so
 * it takes the usual object props. The batch lives as long as the component; `capacity` and
 * `order` are read once, `map` follows the prop. Rects paint in React tree order (a parent under its children,
 * siblings in order) unless `zIndex` says otherwise.
 */
export function UIRectBatch({
  capacity,
  order = 'tree',
  map = null,
  ref,
  children,
  ...rest
}: UIRectBatchProps) {
  const [batch] = useState(() => new CoreUIRectBatch({ capacity, order, map }))
  useLayoutEffect(() => {
    batch.map = map
  }, [batch, map])
  // Frees the GPU buffer on unmount, and only that: a hide/show (<Activity>, a re-suspending
  // <Suspense>) reuses the batch, and rects created on it imperatively must still be there.
  // three re-creates the buffer from its CPU copy on the next draw. Each <UIRect> unregisters
  // itself.
  useLayoutEffect(() => () => batch._release(), [batch])
  return (
    <BatchContext.Provider value={batch}>
      <MapContext.Provider value={map}>
        <primitive object={batch} ref={ref} {...rest}>
          {children}
        </primitive>
      </MapContext.Provider>
    </BatchContext.Provider>
  )
}

export type UIRectProps = UIRectStyle &
  ObjectProps & {
    ref?: Ref<CoreUIRect>
    children?: ReactNode
  }

/**
 * A rounded rect. Style props (`size`, `backgroundColor`, `borderRadius`, `boxShadow`, ...)
 * map to `setStyle` on change only, compared by value, so arrays rebuilt every render are
 * free and imperative `ref.current.setStyle(...)` animation of other keys is left alone. A
 * prop that is removed reverts to its default.
 *
 * Inside a `<UIRectBatch>` it draws with that batch. Outside one it creates a private batch,
 * which its nested `<UIRect>`s share: one draw call for the rect, its shadows and children.
 *
 * A rect with a `map` (one texture per batch) draws with the enclosing batch if that batch has
 * the same texture (`<UIRectBatch map>`, or a textured parent's private batch), and otherwise
 * with a private batch for its texture, which its nested rects share. Changing the texture keeps that batch;
 * adding or removing `map` inside a `<UIRectBatch>` moves the rect between batches, which
 * remounts its children.
 */
export function UIRect({ ref, children, ...props }: UIRectProps) {
  const [style, rest] = pickStyle(props)
  const context = useContext(BatchContext)
  const [rect] = useState(() => new CoreUIRect())
  const map = style.map ?? null
  const contextMap = useContext(MapContext)
  const needsOwn = !context || (map !== null && map !== contextMap)
  const own = useMemo(
    () => (needsOwn ? new CoreUIRectBatch({ capacity: 16, order: 'tree' }) : null),
    [needsOwn],
  )
  const batch = own ?? context!
  useLayoutEffect(() => {
    if (own) own.map = map
  }, [own, map])

  const declared = useRef<UIRectStyle | undefined>(undefined)
  useLayoutEffect(() => {
    const patch = diffStyle(declared.current, style)
    declared.current = style
    if (patch) rect.setStyle(patch)
  })

  useLayoutEffect(() => {
    batch.addRect(rect)
    return () => batch.removeRect(rect)
  }, [batch, rect])

  useLayoutEffect(() => (own ? () => own._release() : undefined), [own])

  const node = (
    <primitive object={rect} ref={ref} {...rest}>
      <RectContext.Provider value={rect}>{children}</RectContext.Provider>
    </primitive>
  )
  if (!own) return node
  return (
    <BatchContext.Provider value={own}>
      <MapContext.Provider value={map}>
        <primitive object={own}>{node}</primitive>
      </MapContext.Provider>
    </BatchContext.Provider>
  )
}
