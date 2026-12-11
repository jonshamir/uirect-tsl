// Test and demo helper: a batch of rects drawn through the real material, before M2's
// UIRectBatch exists. Positions are rect centres in the mesh's local units.
import { Matrix4, Mesh } from 'three/webgpu'
import {
  createInstanceGeometry,
  writeInstance,
  type Vec4,
} from '../../../src/core/instanceGeometry.ts'
import { createUIRectMaterial } from '../../../src/core/material.ts'

export interface TestRect {
  position?: [number, number, number]
  size: [number, number]
  radii?: Vec4
  /** Linear RGBA, alpha already multiplied by opacity. */
  fill: Vec4
  border?: { width: number; color: Vec4; align: 0 | 0.5 | 1 }
}

export function makeRectMesh(rects: TestRect[]): Mesh {
  const geometry = createInstanceGeometry(Math.max(rects.length, 1))
  const matrix = new Matrix4()
  rects.forEach((rect, i) => {
    const [x, y, z] = rect.position ?? [0, 0, 0]
    matrix.makeTranslation(x, y, z)
    const b = rect.border ?? { width: 0, color: [0, 0, 0, 0] as const, align: 0 as const }
    writeInstance(geometry, i, {
      matrix,
      a0: [rect.size[0], rect.size[1], 0, b.width],
      a1: rect.radii ?? [0, 0, 0, 0],
      a2: rect.fill,
      a3: b.color,
      a4: [b.align, 0, 0, -1],
    })
  })
  geometry.instanceCount = rects.length
  const mesh = new Mesh(geometry, createUIRectMaterial())
  mesh.frustumCulled = false
  return mesh
}
