import { expect, test } from 'vitest'
import * as core from '../../src/core/index.ts'

test('uirect-tsl exports the M2 API', () => {
  for (const name of [
    'UIRectBatch',
    'UIRect',
    'mergeStyle',
    'resolveStyle',
    'lerpStyle',
    'parseColor',
    'DEFAULT_STYLE',
    'DEFAULT_SHADOW',
    'createUIRectMaterial',
    'createInstanceGeometry',
    'writeInstance',
    'RectMode',
  ]) {
    expect(core, name).toHaveProperty(name)
  }
  const batch = new core.UIRectBatch()
  expect(batch.createRect({ backgroundColor: '#fff' })).toBeInstanceOf(core.UIRect)
})
