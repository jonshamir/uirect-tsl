import { expect, test } from 'vitest'

test('the nodes entry loads', async () => {
  const nodes = await import('../../src/nodes/index.ts')
  expect(nodes).toBeTypeOf('object')
})
