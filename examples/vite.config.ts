import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'

const root = (p: string) => fileURLToPath(new URL(p, import.meta.url))

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: [
      { find: /^uirect-tsl\/nodes$/, replacement: root('../src/nodes/index.ts') },
      { find: /^uirect-tsl\/react$/, replacement: root('../src/react/index.ts') },
      { find: /^uirect-tsl$/, replacement: root('../src/core/index.ts') },
      { find: /^@test-helpers\/(.*)$/, replacement: root('../tests/gpu/helpers/$1') },
    ],
    dedupe: ['three', 'react', 'react-dom'],
  },
})
