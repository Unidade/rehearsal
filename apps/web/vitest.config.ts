import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    // The web suite tests browser-adjacent logic (machines, coordinators,
    // transcript normalization, audio playback handles) through injected fakes
    // in a plain Node environment. It deliberately contains no DOM rendering:
    // UI correctness is covered by macro/integration flows against the real
    // application, not by render unit tests.
    environment: 'node',
    include: ['test/**/*.test.ts', 'src/**/*.test.ts'],
  },
})
