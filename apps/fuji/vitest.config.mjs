import { defineConfig } from 'vitest/config'

// Pure-logic tests only: no React Native, no native modules. Anything that
// needs the RN runtime is checked on a device.
export default defineConfig({
  test: {
    include: ['lib/**/*.test.ts'],
    environment: 'node',
  },
})
