import {
  BufferAttribute,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  type Matrix4,
} from 'three/webgpu'

/** Per-instance style slots, read by name in the material. See docs/spec.md §Instance data. */
export const STYLE_SLOTS = ['a0', 'a1', 'a2', 'a3', 'a4'] as const
/** The four columns of the rect's matrix relative to the batch. */
export const MATRIX_SLOTS = ['m0', 'm1', 'm2', 'm3'] as const

export type StyleSlot = (typeof STYLE_SLOTS)[number]
export type MatrixSlot = (typeof MATRIX_SLOTS)[number]

export enum RectMode {
  Fill = 0,
  DropShadow = 1,
  InsetShadow = 2,
}

export type Vec4 = readonly [number, number, number, number]

/**
 * One instance's raw slot values.
 * - a0: width, height, mode, effect (border width or shadow blur)
 * - a1: radii top-left, top-right, bottom-right, bottom-left
 * - a2: fill (or shadow) colour, linear, alpha × opacity
 * - a3: border colour (fill) · spread (drop shadow) · offset xyz + spread (inset shadow)
 * - a4: border align (0 inside, 0.5 middle, 1 outside), bevel width, bevel strength, mask index
 */
export interface InstanceRecord {
  matrix: Matrix4
  a0: Vec4
  a1: Vec4
  a2: Vec4
  a3: Vec4
  a4: Vec4
}

export function createInstanceGeometry(capacity: number): InstancedBufferGeometry {
  const geometry = new InstancedBufferGeometry()
  geometry.setAttribute(
    'position',
    new BufferAttribute(
      new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]),
      3,
    ),
  )
  geometry.setIndex([0, 1, 2, 0, 2, 3])
  for (const name of [...MATRIX_SLOTS, ...STYLE_SLOTS]) {
    const attr = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4)
    attr.setUsage(DynamicDrawUsage)
    geometry.setAttribute(name, attr)
  }
  geometry.instanceCount = 0
  return geometry
}

export function writeInstance(
  geometry: InstancedBufferGeometry,
  index: number,
  rec: InstanceRecord,
): void {
  const offset = index * 4
  const e = rec.matrix.elements
  for (let c = 0; c < 4; c++) {
    const attr = geometry.getAttribute(MATRIX_SLOTS[c]!) as InstancedBufferAttribute
    ;(attr.array as Float32Array).set(e.slice(c * 4, c * 4 + 4), offset)
    attr.needsUpdate = true
  }
  for (const name of STYLE_SLOTS) {
    const attr = geometry.getAttribute(name) as InstancedBufferAttribute
    ;(attr.array as Float32Array).set(rec[name], offset)
    attr.needsUpdate = true
  }
}
