// CPU twins of src/nodes/ramp.ts. Keep the two in step: tests/gpu/nodes compares them.

/** Smallest edge separation; closer edges are pushed apart to this, keeping their order. */
export const MIN_RAMP_WIDTH = 1e-6

/**
 * Hermite ramp `t²(3 − 2t)` with `t = clamp((x − edge0) / (edge1 − edge0), 0, 1)`.
 * Unlike GLSL/WGSL `smoothstep`, it is defined for reversed edges (`edge0 > edge1`), and
 * equal edges become an upward step at `edge0`. Callers that
 * build reversed edges `(e, e − w)` from a width `w` that may be 0 must guard `w`.
 */
export function smoothRamp(edge0: number, edge1: number, x: number): number {
  let d = edge1 - edge0
  if (Math.abs(d) < MIN_RAMP_WIDTH) d = d < 0 ? -MIN_RAMP_WIDTH : MIN_RAMP_WIDTH
  const t = Math.min(Math.max((x - edge0) / d, 0), 1)
  return t * t * (3 - 2 * t)
}

/**
 * Antialiased coverage of a shape edge: 0 at the outer iso-line `outerDist`, 1 one pixel
 * inside it. The ramp sits inside the shape, as in Unity. A zero pixel width is a hard step.
 */
export function edgeCoverage(dist: number, outerDist: number, pixelWidth: number): number {
  return smoothRamp(outerDist, outerDist - Math.max(pixelWidth, MIN_RAMP_WIDTH), dist)
}
