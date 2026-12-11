import { Vector3 } from 'three/webgpu'
import { uniform } from 'three/tsl'

/**
 * Direction toward the bevel light, read in each rect's own frame (+y up, +z toward the
 * viewer), as UIRect's `LIGHT_DIR`. Shared by every bevelled rect. Change it with
 * {@link setBevelLight}; no shader recompiles.
 */
export const bevelLight = uniform(new Vector3(0, Math.SQRT1_2, Math.SQRT1_2))

/** Points the bevel light along (x, y, z), normalised. A zero vector is ignored. */
export function setBevelLight(x: number, y: number, z: number): void {
  const length = Math.hypot(x, y, z)
  if (!(length > 0) || !Number.isFinite(length)) return
  bevelLight.value.set(x / length, y / length, z / length)
}
