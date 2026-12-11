import { defineConfig } from 'vitest/config'
import { playwright } from '@vitest/browser-playwright'

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          environment: 'node',
          include: ['tests/unit/**/*.test.ts'],
        },
      },
      {
        optimizeDeps: {
          include: [
            'three/webgpu',
            'three/tsl',
            'react',
            'react-dom/client',
            '@react-three/fiber',
            'r3f9',
          ],
        },
        test: {
          name: 'gpu',
          // Read by tests/gpu/helpers/golden.ts.
          provide: {
            ci: !!process.env.CI,
            updateGoldens: process.env.UPDATE_GOLDENS === '1',
            platform: process.platform,
          },
          include: ['tests/gpu/**/*.test.{ts,tsx}'],
          testTimeout: 30_000,
          browser: {
            enabled: true,
            headless: true,
            provider: playwright({
              launchOptions: {
                // Full Chromium in new headless mode: chrome-headless-shell cannot present
                // a WebGPU canvas, which the canvas readback tests need.
                channel: 'chromium',
                args: ['--enable-unsafe-webgpu'],
              },
            }),
            instances: [{ browser: 'chromium' }],
          },
        },
      },
    ],
  },
})
