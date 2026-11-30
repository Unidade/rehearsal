import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    // The application boots through @fastify/autoload, which imports plugins
    // and routes at runtime with native `import()`, outside the runner's
    // transform pipeline. Those modules — and anything else reached natively,
    // since the forks also run with `--conditions development` — use `.js`
    // relative specifiers that plain Node cannot serve for TypeScript files.
    // Loading tsx in every fork gives the whole native graph the same
    // TS-aware resolution the dev server (`tsx watch`) already relies on.
    execArgv: ['--import', 'tsx'],
    // Each integration test boots the whole application; under the full
    // parallel suite that takes longer than the default 5 seconds.
    testTimeout: 30_000,
  },
})
