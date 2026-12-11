import { describe, expect, test } from 'vitest'
import { InstancedInterleavedBuffer, InterleavedBufferAttribute, Matrix4 } from 'three/webgpu'
import {
  FLOATS_PER_INSTANCE,
  MATRIX_SLOTS,
  STYLE_SLOTS,
  createInstanceGeometry,
  writeInstance,
} from '../../src/core/instanceGeometry.ts'

const component = (attr: InterleavedBufferAttribute, index: number) => [
  attr.getX(index),
  attr.getY(index),
  attr.getZ(index),
  attr.getW(index),
]

describe('createInstanceGeometry', () => {
  test('has a unit quad plus nine vec4 views of one interleaved instance buffer', () => {
    const geometry = createInstanceGeometry(1)
    const position = geometry.getAttribute('position')
    expect(position.count).toBe(4)
    for (let i = 0; i < 4; i++) {
      expect(Math.abs(position.getX(i))).toBe(0.5)
      expect(Math.abs(position.getY(i))).toBe(0.5)
      expect(position.getZ(i)).toBe(0)
    }
    expect(geometry.getIndex()?.count).toBe(6)
    const slots = [...MATRIX_SLOTS, ...STYLE_SLOTS]
    expect(slots).toHaveLength(9)
    expect(FLOATS_PER_INSTANCE).toBe(36)
    // One GPU vertex buffer for all slots: WebGPU allows only 8 vertex buffers per pipeline.
    const buffers = new Set<unknown>()
    slots.forEach((name, s) => {
      const attr = geometry.getAttribute(name) as InterleavedBufferAttribute
      expect(attr).toBeInstanceOf(InterleavedBufferAttribute)
      expect(attr.itemSize).toBe(4)
      expect(attr.offset).toBe(s * 4)
      expect(attr.count).toBe(1)
      buffers.add(attr.data)
    })
    expect(buffers.size).toBe(1)
    const [buffer] = buffers as Set<InstancedInterleavedBuffer>
    expect(buffer).toBeInstanceOf(InstancedInterleavedBuffer)
    expect(buffer!.stride).toBe(36)
    expect(geometry.instanceCount).toBe(0)
  })
})

describe('writeInstance', () => {
  test('writes matrix columns and style slots at the instance offset', () => {
    const geometry = createInstanceGeometry(4)
    const matrix = new Matrix4().makeTranslation(3, 4, 5)
    writeInstance(geometry, 2, {
      matrix,
      a0: [10, 20, 0, 1],
      a1: [1, 2, 3, 4],
      a2: [0.1, 0.2, 0.3, 0.4],
      a3: [0.5, 0.6, 0.7, 0.8],
      a4: [0.5, 0, 0, -1],
    })
    const get = (name: string, i: number) =>
      component(geometry.getAttribute(name) as InterleavedBufferAttribute, i)
    expect(get('m0', 2)).toEqual(matrix.elements.slice(0, 4))
    expect(get('m3', 2)).toEqual(matrix.elements.slice(12, 16))
    expect(get('a2', 2)).toEqual(Array.from(new Float32Array([0.1, 0.2, 0.3, 0.4])))
    expect(get('a4', 2)).toEqual([0.5, 0, 0, -1])
    expect(get('a2', 1)).toEqual([0, 0, 0, 0]) // untouched neighbour
  })

  test('flags the instance buffer for upload', () => {
    const geometry = createInstanceGeometry(1)
    const buffer = (geometry.getAttribute('a0') as InterleavedBufferAttribute).data
    const before = buffer.version
    writeInstance(geometry, 0, {
      matrix: new Matrix4(),
      a0: [1, 1, 0, 0],
      a1: [0, 0, 0, 0],
      a2: [1, 1, 1, 1],
      a3: [0, 0, 0, 0],
      a4: [0, 0, 0, -1],
    })
    expect(buffer.version).toBeGreaterThan(before)
  })
})
