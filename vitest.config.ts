import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['tests/**/*.spec.ts'],
    environment: 'node',
    // The plugin publishes `<DSH_HOME>/laputa/runtime.json` whenever `apply()` mounts its
    // internal channel. Tests must never do that against the real home: the running host
    // keeps its own token in memory, and an overwritten file makes every component call
    // answer 401 (AutoDream reports it as `component_unavailable`).
    setupFiles: ['tests/isolate-home.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**'],
      reporter: ['text', 'lcov'],
      thresholds: { lines: 80, functions: 75 },
    },
  },
})
