// CPU twin of src/nodes/border.ts. Keep the two in step: tests/gpu/nodes compares them.
import { smoothRamp } from './ramp.ts'

/**
 * A border band on a shape's SDF. Returns `[outerDist, alpha]`: the iso-line the shape's
 * edge antialiasing should use (the border's outer edge), and the border's coverage at
 * `dist`, excluding the border colour's own alpha. `align` is 0 inside, 0.5 middle,
 * 1 outside. A border thinner than a pixel is drawn one pixel wide and faded by
 * `width / pixelWidth`, as in UIRect.
 */
export function border(
  dist: number,
  pixelWidth: number,
  width: number,
  align: number,
): [outerDist: number, alpha: number] {
  const w = Math.max(width, pixelWidth)
  const ratio = width / Math.max(w, 1e-6)
  const outer = ratio * w * align
  const inner = -w + (-w * (1 - align) + w) * ratio // mix(−w, −w(1 − align), ratio)
  // Rises over one pixel up to the inner iso-line. Written with increasing edges so that a
  // zero pixel width is a step in the right direction (equal edges step upward).
  const alpha = ratio * smoothRamp(inner - pixelWidth, inner, dist)
  return [outer, alpha]
}
