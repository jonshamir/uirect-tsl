import { afterEach, describe, expect, test, vi } from 'vitest'
import { UIRectMask } from '../../src/core/UIRectMask.ts'
import { UIRectMaskTable } from '../../src/core/maskTable.ts'

const mask = (name: string) => Object.assign(new UIRectMask({ size: [40, 20] }), { name })

afterEach(() => vi.restoreAllMocks())

describe('UIRectMaskTable', () => {
  test('holds 16 masks in 64 vec4s', () => {
    const table = new UIRectMaskTable()
    expect(UIRectMaskTable.CAPACITY).toBe(16)
    expect(table.node.array).toHaveLength(64)
    expect(table.size).toBe(0)
  })

  test('assign keeps slots stable and reports changes', () => {
    const [a, b] = [mask('A'), mask('B')]
    const table = new UIRectMaskTable()
    expect(table.assign([a, b])).toBe(true)
    expect([table.slotOf(a), table.slotOf(b)]).toEqual([0, 1])
    expect(table.assign([a, b])).toBe(false)
    expect(table.assign([b])).toBe(true)
    expect(table.slotOf(b)).toBe(1)
    expect(table.slotOf(a)).toBe(-1)
    expect(table.size).toBe(1)
    expect(table.slotOf(null)).toBe(-1)
  })

  test('refresh writes rows, half size, parent slot and radii', () => {
    const [a, b] = [mask('A'), mask('B')]
    b.borderRadius = 6
    a.add(b)
    b.position.x = 10
    a.updateMatrixWorld()
    const table = new UIRectMaskTable()
    table.assign([a, b])
    table.refresh()
    const at = (slot: number, k: number) =>
      (table.node.array[slot * 4 + k] as { toArray(): number[] }).toArray().map((v) => v + 0)
    const sb = table.slotOf(b)
    expect(at(sb, 0)).toEqual([1, 0, 0, -10])
    expect(at(sb, 1)).toEqual([0, 1, 0, 0])
    expect(at(sb, 2)).toEqual([20, 10, table.slotOf(a), 0])
    expect(at(sb, 3)).toEqual([6, 6, 6, 6])
    expect(at(table.slotOf(a), 2)).toEqual([20, 10, -1, 0])
  })

  test('a parent mask outside the table is no parent', () => {
    const [a, b] = [mask('A'), mask('B')]
    a.add(b)
    const table = new UIRectMaskTable()
    table.assign([b])
    table.refresh()
    expect((table.node.array[table.slotOf(b) * 4 + 2] as { z: number }).z).toBe(-1)
  })

  test('past 16 masks, the first 16 listed get slots (kept where held) and it warns once', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const masks = Array.from({ length: 17 }, (_, i) => mask(`M${i}`))
    const table = new UIRectMaskTable()
    table.assign(masks)
    expect(masks.slice(0, 16).every((m) => table.slotOf(m) >= 0)).toBe(true)
    expect(table.slotOf(masks[16])).toBe(-1)
    const held = masks.map((m) => table.slotOf(m))
    table.assign([...masks].reverse())
    expect(table.slotOf(masks[0])).toBe(-1)
    expect(table.slotOf(masks[16])).toBe(held[0])
    expect(masks.slice(1, 16).map((m) => table.slotOf(m))).toEqual(held.slice(1, 16))
    expect(warn).toHaveBeenCalledTimes(1)
  })
})
