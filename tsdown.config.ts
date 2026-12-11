import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: {
    index: 'src/core/index.ts',
    nodes: 'src/nodes/index.ts',
    react: 'src/react/index.ts',
  },
  format: 'esm',
  dts: true,
  clean: true,
  platform: 'browser',
  external: [/^three/, /^react/, /^@react-three\//],
})
