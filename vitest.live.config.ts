import { defineConfig } from 'vitest/config';

// Live smoke test against the real Moodle. Uses the local .env; never runs in CI.
export default defineConfig({
  test: {
    include: ['test/live/**/*.test.ts'],
    environment: 'node',
    testTimeout: 60_000,
  },
});
