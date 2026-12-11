// M0 spike: a hard-coded rounded-rect SDF material reading per-instance slots by name.
// Throwaway; the real material is src/core/material.ts.
import { MeshBasicNodeMaterial } from 'three/webgpu'
import {
  abs,
  attribute,
  clamp,
  dFdx,
  dFdy,
  dot,
  length,
  mat4,
  max,
  min,
  positionGeometry,
  select,
  varying,
  vec2,
  vec4,
} from 'three/tsl'

export function createSpikeMaterial(): MeshBasicNodeMaterial {
  const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false })
  material.toneMapped = false
  const a0 = attribute('a0', 'vec4')
  const a1 = attribute('a1', 'vec4')
  const a2 = attribute('a2', 'vec4')
  const size = a0.xy
  const p = positionGeometry.xy.mul(size)
  const matrix = mat4(
    attribute('m0', 'vec4'),
    attribute('m1', 'vec4'),
    attribute('m2', 'vec4'),
    attribute('m3', 'vec4'),
  )
  material.positionNode = matrix.mul(vec4(p, 0, 1)).xyz

  const vP = varying(p, 'vP')
  const half = varying(size.mul(0.5), 'vHalf')
  const radius = varying(a1.x, 'vRadius')
  const fill = varying(a2, 'vFill')
  const q = abs(vP).sub(half).add(radius)
  const outside = max(q, 0)
  const d = length(outside)
    .add(min(max(q.x, q.y), 0))
    .sub(radius)
  // Unit SDF gradient, then pixel width = |dp/dx·g| + |dp/dy·g|. Equals fwidth(d) where d is
  // smooth, but stays stable on the medial axis, where fwidth(d) doubles and fine vs coarse
  // derivatives make the two backends disagree.
  const sign2 = vec2(select(vP.x.lessThan(0), -1, 1), select(vP.y.lessThan(0), -1, 1))
  const g = select(
    max(q.x, q.y).greaterThan(0),
    outside.div(max(length(outside), 1e-6)),
    select(q.x.greaterThan(q.y), vec2(1, 0), vec2(0, 1)),
  ).mul(sign2)
  const pw = dot(dFdx(vP), g)
    .abs()
    .add(dot(dFdy(vP), g).abs())
    .mul(1.1)
  const coverage = clamp(d.negate().div(max(pw, 1e-6)), 0, 1)
  material.colorNode = vec4(fill.rgb, 1)
  material.opacityNode = fill.w.mul(coverage)
  return material
}
