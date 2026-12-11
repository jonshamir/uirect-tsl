import { describe, expect, test } from 'vitest'
import { InstancedBufferAttribute, Matrix4 } from 'three/webgpu'
import {
  MATRIX_SLOTS,
  STYLE_SLOTS,
  createInstanceGeometry,
  writeInstance,
} from '../../src/core/instanceGeometry.ts'

describe('createInstanceGeometry', () => {
  test('has a unit quad plus nine instanced vec4 attributes', () => {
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
    for (const name of slots) {
      const attr = geometry.getAttribute(name)
      expect(attr).toBeInstanceOf(InstancedBufferAttribute)
      expect(attr.itemSize).toBe(4)
      expect(attr.count).toBe(1)
    }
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
    const m3 = geometry.getAttribute('m3').array
    expect(Array.from(m3.slice(8, 12))).toEqual(matrix.elements.slice(12, 16))
    const m0 = geometry.getAttribute('m0').array
    expect(Array.from(m0.slice(8, 12))).toEqual(matrix.elements.slice(0, 4))
    const a2 = geometry.getAttribute('a2').array
    expect(Array.from(a2.slice(8, 12))).toEqual(Array.from(new Float32Array([0.1, 0.2, 0.3, 0.4])))
    expect(Array.from(geometry.getAttribute('a4').array.slice(8, 12))).toEqual([0.5, 0, 0, -1])
    // untouched neighbour
    expect(Array.from(a2.slice(4, 8))).toEqual([0, 0, 0, 0])
  })

  test('flags written attributes for upload', () => {
    const geometry = createInstanceGeometry(1)
    const before = (geometry.getAttribute('a0') as InstancedBufferAttribute).version
    writeInstance(geometry, 0, {
      matrix: new Matrix4(),
      a0: [1, 1, 0, 0],
      a1: [0, 0, 0, 0],
      a2: [1, 1, 1, 1],
      a3: [0, 0, 0, 0],
      a4: [0, 0, 0, -1],
    })
    expect((geometry.getAttribute('a0') as InstancedBufferAttribute).version).toBeGreaterThan(
      before,
    )
  })
})
