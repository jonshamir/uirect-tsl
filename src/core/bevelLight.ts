import { Vector3 } from 'three/webgpu'
import { uniform } from 'three/tsl'

/** Where {@link bevelLight} is read: the world, or each rect's own frame. */
export type BevelLightSpace = 'world' | 'rect'

/**
 * Direction toward the bevel light, shared by every bevelled rect. In world space by default,
 * so a panel that turns catches the light on different edges; with `'rect'` it is read in
 * each rect's own frame (+y up, +z toward the viewer) and turns with the rect, as UIRect's
 * `LIGHT_DIR`. Change it with {@link setBevelLight}; no shader recompiles.
 */
export const bevelLight = uniform(new Vector3(0, Math.SQRT1_2, Math.SQRT1_2))

/** 1 when {@link bevelLight} is in world space, 0 when it is read in each rect's frame. */
export const bevelLightInWorld = uniform(1)

/**
 * Points the bevel light along (x, y, z), normalised, in `space` (default `'world'`). A zero
 * vector is ignored.
 */
export function setBevelLight(
  x: number,
  y: number,
  z: number,
  space: BevelLightSpace = 'world',
): void {
  const length = Math.hypot(x, y, z)
  if (!(length > 0) || !Number.isFinite(length)) return
  bevelLight.value.set(x / length, y / length, z / length)
  bevelLightInWorld.value = space === 'world' ? 1 : 0
}
