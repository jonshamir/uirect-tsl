import {
  BufferAttribute,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  type Matrix4,
} from 'three/webgpu'

/** Per-instance style slots, read by name in the material. See docs/spec.md §Instance data. */
export const STYLE_SLOTS = ['a0', 'a1', 'a2', 'a3', 'a4'] as const
/** The four columns of the rect's matrix relative to the batch. */
export const MATRIX_SLOTS = ['m0', 'm1', 'm2', 'm3'] as const

/** Floats per instance: nine vec4 slots, interleaved in one buffer. */
export const FLOATS_PER_INSTANCE = (MATRIX_SLOTS.length + STYLE_SLOTS.length) * 4

export type StyleSlot = (typeof STYLE_SLOTS)[number]
export type MatrixSlot = (typeof MATRIX_SLOTS)[number]

export enum RectMode {
  Fill = 0,
  DropShadow = 1,
  InsetShadow = 2,
  /** A fill that samples its batch's `map`. */
  TexturedFill = 3,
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

/**
 * A unit quad (corners at ±0.5, z = 0) with per-instance slots `m0..m3` (matrix columns) and
 * `a0..a4` (style). All nine slots are vec4 views of one interleaved buffer, stride 36
 * floats: WebGPU allows only 8 vertex buffers per pipeline, and one buffer per slot plus
 * `position` would need 10.
 */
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
  const buffer = new InstancedInterleavedBuffer(
    new Float32Array(capacity * FLOATS_PER_INSTANCE),
    FLOATS_PER_INSTANCE,
    1,
  )
  // StaticDrawUsage on purpose: three r187 re-uploads a DynamicDrawUsage buffer on every
  // render whether or not it changed. Writes bump the version and add update ranges instead.
  ;[...MATRIX_SLOTS, ...STYLE_SLOTS].forEach((name, s) =>
    geometry.setAttribute(name, new InterleavedBufferAttribute(buffer, 4, s * 4)),
  )
  geometry.instanceCount = 0
  return geometry
}

/**
 * Writes one instance and schedules an upload of just its 36 floats. For bulk writes, write
 * the array directly and set `needsUpdate` without ranges to upload it whole.
 */
export function writeInstance(
  geometry: InstancedBufferGeometry,
  index: number,
  rec: InstanceRecord,
): void {
  const buffer = (geometry.getAttribute('m0') as InterleavedBufferAttribute).data
  const array = buffer.array as Float32Array
  const base = index * FLOATS_PER_INSTANCE
  array.set(rec.matrix.elements, base) // columns m0..m3
  STYLE_SLOTS.forEach((name, s) => array.set(rec[name], base + 16 + s * 4))
  buffer.addUpdateRange(base, FLOATS_PER_INSTANCE)
  buffer.needsUpdate = true
}
