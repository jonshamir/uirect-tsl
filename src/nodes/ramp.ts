import { Fn, abs, clamp, float, max, select } from 'three/tsl'
import type { FloatNode } from './types.ts'

/** Smallest edge separation; closer edges are pushed apart to this, keeping their order. */
const MIN_RAMP_WIDTH = 1e-6

const smoothRampFn = Fn(([edge0, edge1, x]: [FloatNode, FloatNode, FloatNode]) => {
  const d = edge1.sub(edge0)
  const safeD = select(
    abs(d).lessThan(MIN_RAMP_WIDTH),
    select(d.lessThan(0), float(-MIN_RAMP_WIDTH), float(MIN_RAMP_WIDTH)),
    d,
  )
  const t = clamp(x.sub(edge0).div(safeD), 0, 1)
  return t.mul(t).mul(float(3).sub(t.mul(2)))
}).setLayout({
  name: 'uirectSmoothRamp',
  type: 'float',
  inputs: [
    { name: 'edge0', type: 'float' },
    { name: 'edge1', type: 'float' },
    { name: 'x', type: 'float' },
  ],
})

/**
 * Hermite ramp `t²(3 − 2t)` with `t = clamp((x − edge0) / (edge1 − edge0), 0, 1)`.
 * Unlike `smoothstep`, it is defined for reversed edges (`edge0 > edge1`), and equal edges
 * become an upward step at `edge0`. Callers that build reversed edges `(e, e − w)` from
 * a width `w` that may be 0 must guard `w`. Use it wherever Unity's HLSL passes reversed edges to smoothstep.
 */
export function smoothRamp(edge0: FloatNode, edge1: FloatNode, x: FloatNode): FloatNode {
  return smoothRampFn(edge0, edge1, x) as FloatNode
}

const edgeCoverageFn = Fn(([dist, outerDist, pixelWidth]: [FloatNode, FloatNode, FloatNode]) =>
  smoothRamp(outerDist, outerDist.sub(max(pixelWidth, MIN_RAMP_WIDTH)), dist),
).setLayout({
  name: 'uirectEdgeCoverage',
  type: 'float',
  inputs: [
    { name: 'dist', type: 'float' },
    { name: 'outerDist', type: 'float' },
    { name: 'pixelWidth', type: 'float' },
  ],
})

/**
 * Antialiased coverage of a shape edge: 0 at the outer iso-line `outerDist`, 1 one pixel
 * inside it. The ramp sits inside the shape, as in Unity. A zero pixel width is a hard step.
 */
export function edgeCoverage(
  dist: FloatNode,
  outerDist: FloatNode,
  pixelWidth: FloatNode,
): FloatNode {
  return edgeCoverageFn(dist, outerDist, pixelWidth) as FloatNode
}
